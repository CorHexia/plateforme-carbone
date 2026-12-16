// The Outlook sync's worker (docs/outlook-sync.md, sections 4, 5 and 10). Woken by the database
// (pg_net on a change, pg_cron every minute while jobs or readings are due), never by a browser: the
// call must carry the token the database holds (X-Outlook-Worker). It answers once its run is over
// (45 seconds at most; what is left waits for the next wake-up, a minute later at most).
//
// For each link with due work (leased, so two runs never hold one link): the tokens are unsealed
// and refreshed when near expiry. Then, stage 2: when the calendar is due to be read (every five
// minutes), the copies changed in Outlook since the last reading are merged back into the platform
// (outlook_worker_apply, as the person), and those deleted there are withdrawn. Then, stage 1: for
// each job the database says what the copy should be (outlook_worker_plan), this does it in Outlook,
// and reports (done, skip, failed); a copy is read before it is overwritten, so an edit made in
// Outlook meanwhile is merged first, not lost. A token Microsoft refuses puts the link on
// "reconnect" (the person is told).

import {
    asService,
    EVENT_FIELDS,
    GrantRefused,
    graph,
    GraphError,
    type GraphEvent,
    json,
    mergeEdit,
    missingSecrets,
    outlookEvent,
    type PlannedEvent,
    readPreferences,
    refresh,
    sameText,
    seal,
    type Shape,
    shapeOf,
    type Tokens,
    unseal,
    workerSettings,
} from '../_shared/outlook.ts';

type Poll = { delta_link: string | null; window_start: string; window_end: string };
type Job = { event_id: string; generation: number };
type Claimed = { link_id: string; user_id: string; status: string; sealed: string; poll: Poll | null; jobs: Job[] };
type Plan = {
    action: 'none' | 'forget' | 'delete' | 'upsert';
    withdrawn?: boolean;
    outlook_id?: string | null;
    event?: PlannedEvent;
    hash?: string;
    updated_at?: string;
    change_key?: string | null;
    snapshot?: Shape | null;
    synced_hash?: string | null;
};
type Copy = { event_id: string; outlook_id: string; change_key: string | null; withdrawn: boolean };
type DeltaPage = {
    value?: (GraphEvent & { '@removed'?: unknown })[];
    '@odata.nextLink'?: string;
    '@odata.deltaLink'?: string;
};

const BUDGET_MS = 45_000;
let running = false;

class LinkRefused extends Error {}

/** One link's access token, refreshed (and stored again) when it is within a minute of expiry or refused once. */
class Access {
    constructor(
        private linkId: string,
        private tokens: Tokens,
    ) {}

    async token(force = false) {
        if (force || this.tokens.expires_at - 60_000 < Date.now()) {
            try {
                this.tokens = await refresh(this.tokens);
            } catch (error) {
                if (error instanceof GrantRefused) throw new LinkRefused(error.message);
                throw error;
            }
            await asService('outlook_worker_store_tokens', { p_link_id: this.linkId, p_sealed: await seal(this.tokens) });
        }
        return this.tokens.access_token;
    }

    /** A Graph call, with one fresh token after a 401. */
    async call<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
        try {
            return await graph<T>(await this.token(), method, path, body, headers);
        } catch (error) {
            if (!(error instanceof GraphError) || error.status !== 401) throw error;
            try {
                return await graph<T>(await this.token(true), method, path, body, headers);
            } catch (again) {
                if (again instanceof GraphError && again.status === 401) throw new LinkRefused(again.message);
                throw again;
            }
        }
    }
}

const gone = (error: unknown) => error instanceof GraphError && (error.status === 404 || error.status === 410);
const eventPath = (outlookId: string) => `/me/events/${encodeURIComponent(outlookId)}`;
const plan = (linkId: string, eventId: string) => asService<Plan>('outlook_worker_plan', { p_link_id: linkId, p_event_id: eventId });

// Outlook → platform ---------------------------------------------------------------------------------------

/**
 * One copy read in Outlook and merged back. Deleted there: withdrawn. Changed since it was last
 * seen: merged and applied as the person (again, up to three times, while the meeting changes on the
 * platform meanwhile). Answers false when the copy is gone from Outlook.
 */
const readBack = async (access: Access, linkId: string, eventId: string) => {
    for (let attempt = 0; attempt < 3; attempt++) {
        const current = await plan(linkId, eventId);
        // No longer meant for this calendar (or withdrawn already): its job sees to it.
        if (!current.event || !current.outlook_id || !current.updated_at) return true;
        let item: GraphEvent;
        try {
            item = (await access.call<GraphEvent>('GET', `${eventPath(current.outlook_id)}?$select=${EVENT_FIELDS}`, undefined, readPreferences(current.event)))!;
        } catch (error) {
            if (!gone(error)) throw error;
            await asService('outlook_worker_withdrawn', { p_link_id: linkId, p_event_id: eventId });
            return false;
        }
        if (item.changeKey && item.changeKey === current.change_key) return true;
        const edit = mergeEdit(current.event, current.snapshot ?? null, current.synced_hash === current.hash, item);
        const answer = await asService<string>('outlook_worker_apply', {
            p_link_id: linkId,
            p_event_id: eventId,
            p_updated_at: current.updated_at,
            p_change_key: item.changeKey ?? null,
            p_changes: edit.changes,
            p_lost: edit.lost,
            p_snapshot: edit.snapshot,
            p_push: edit.push,
        });
        if (answer !== 'retry') return true;
    }
    return true;
};

/**
 * Reads the calendar from where the last reading stopped (Graph's calendarView delta on the
 * window), notes the copies changed or removed there, merges them back, then stores where to go on
 * from. Past the deadline it stops without storing: the next run reads from the same place.
 */
const readCalendar = async (access: Access, link: Claimed, poll: Poll, deadline: number) => {
    const copies = await asService<Copy[]>('outlook_worker_copies', { p_link_id: link.link_id });
    const byOutlookId = new Map(copies.filter((copy) => !copy.withdrawn).map((copy) => [copy.outlook_id, copy]));
    const start = () =>
        `/me/calendarView/delta?startDateTime=${encodeURIComponent(poll.window_start)}&endDateTime=${encodeURIComponent(poll.window_end)}`;
    let next = poll.delta_link ?? start();
    let restarted = !poll.delta_link;
    const touched = new Map<string, Copy>();
    let deltaLink: string | undefined;
    try {
        while (!deltaLink) {
            if (Date.now() > deadline) return;
            let page: DeltaPage;
            try {
                page = (await access.call<DeltaPage>('GET', next, undefined, { Prefer: 'odata.maxpagesize=100' })) ?? {};
            } catch (error) {
                // The place is too old (or Microsoft asks to start again): read the window from the start.
                const stale = error instanceof GraphError && (error.status === 410 || /syncStateNotFound|resyncRequired/i.test(error.message));
                if (!stale || restarted) throw error;
                restarted = true;
                next = start();
                continue;
            }
            for (const item of page.value ?? []) {
                const copy = byOutlookId.get(item.id);
                if (!copy) continue;
                if (item['@removed'] !== undefined || item.changeKey !== copy.change_key) touched.set(item.id, copy);
                else touched.delete(item.id);
            }
            if (page['@odata.nextLink']) next = page['@odata.nextLink'];
            else if (page['@odata.deltaLink']) deltaLink = page['@odata.deltaLink'];
            else throw new Error('Graph delta: neither a next page nor an end');
        }
        for (const copy of touched.values()) {
            if (Date.now() > deadline) return;
            await readBack(access, link.link_id, copy.event_id);
        }
    } catch (error) {
        if (error instanceof LinkRefused) throw error;
        console.error('outlook-sync read', link.link_id, error);
        await asService('outlook_worker_polled', {
            p_link_id: link.link_id,
            p_delta_link: null,
            p_window_start: null,
            p_window_end: null,
            p_error: error instanceof Error ? error.message : String(error),
        });
        return;
    }
    await asService('outlook_worker_polled', {
        p_link_id: link.link_id,
        p_delta_link: deltaLink,
        p_window_start: poll.window_start,
        p_window_end: poll.window_end,
    });
};

// Platform → Outlook ---------------------------------------------------------------------------------------

const create = async (access: Access, event: PlannedEvent) => (await access.call<{ id: string; changeKey?: string }>('POST', '/me/events', outlookEvent(event, true)))!;

/** Does one job; returns nothing, reports to the database. */
const runJob = async (access: Access, linkId: string, job: Job) => {
    const ids = { p_link_id: linkId, p_event_id: job.event_id, p_generation: job.generation };
    try {
        let current = await plan(linkId, job.event_id);
        // Read before overwriting: an edit made in Outlook since is merged first, a copy deleted
        // there is withdrawn (not made again).
        if (current.action === 'upsert' && current.outlook_id) {
            let seen: { changeKey?: string } | null;
            try {
                seen = await access.call<{ changeKey?: string }>('GET', `${eventPath(current.outlook_id)}?$select=changeKey`);
            } catch (error) {
                if (!gone(error)) throw error;
                seen = null;
            }
            if (!seen) {
                await asService('outlook_worker_withdrawn', ids);
                return;
            }
            if (seen.changeKey !== current.change_key) {
                if (!(await readBack(access, linkId, job.event_id))) {
                    await asService('outlook_worker_skip', ids);
                    return;
                }
                current = await plan(linkId, job.event_id);
            }
        }

        if (current.action === 'none') {
            await asService('outlook_worker_skip', ids);
        } else if (current.action === 'forget') {
            await asService('outlook_worker_done', ids);
        } else if (current.action === 'delete') {
            try {
                await access.call('DELETE', eventPath(current.outlook_id!));
            } catch (error) {
                // Already gone from Outlook (deleted by the person): nothing left to remove.
                if (!gone(error)) throw error;
            }
            await asService('outlook_worker_done', ids);
        } else {
            const event = current.event!;
            let saved: { id: string; changeKey?: string };
            if (current.outlook_id) {
                try {
                    saved = (await access.call<{ id: string; changeKey?: string }>('PATCH', eventPath(current.outlook_id), outlookEvent(event, false)))!;
                } catch (error) {
                    // Deleted in Outlook a moment ago: withdrawn, as the person chose.
                    if (!gone(error)) throw error;
                    await asService('outlook_worker_withdrawn', ids);
                    return;
                }
            } else {
                saved = await create(access, event);
            }
            await asService('outlook_worker_done', {
                ...ids,
                p_outlook_id: saved.id,
                p_change_key: saved.changeKey ?? null,
                p_hash: current.hash,
                p_snapshot: shapeOf(event),
            });
        }
    } catch (error) {
        if (error instanceof LinkRefused) throw error;
        const retry = error instanceof GraphError ? error.retryAfter : null;
        await asService('outlook_worker_failed', { ...ids, p_error: error instanceof Error ? error.message : String(error), p_retry_after: retry });
        // Throttled: the rest of this link waits for the next run.
        if (error instanceof GraphError && (error.status === 429 || error.status === 503)) throw error;
    }
};

const runLink = async (link: Claimed, deadline: number) => {
    try {
        const access = new Access(link.link_id, await unseal(link.sealed));
        if (link.poll) await readCalendar(access, link, link.poll, deadline);
        for (const job of link.jobs) {
            if (Date.now() > deadline) break;
            await runJob(access, link.link_id, job);
        }
    } catch (error) {
        if (error instanceof LinkRefused) {
            await asService('outlook_worker_link_refused', { p_link_id: link.link_id, p_error: error.message });
        } else if (!(error instanceof GraphError)) {
            console.error('outlook-sync', link.link_id, error);
        }
    } finally {
        await asService('outlook_worker_release', { p_link_id: link.link_id });
    }
};

const run = async () => {
    if (running) return;
    running = true;
    const deadline = Date.now() + BUDGET_MS;
    try {
        while (Date.now() < deadline) {
            const links = await asService<Claimed[]>('outlook_worker_claim', { p_links: 5, p_jobs: 100 });
            if (!links.length) break;
            await Promise.all(links.map((link) => runLink(link, deadline)));
        }
    } catch (error) {
        console.error('outlook-sync', error);
    } finally {
        running = false;
    }
};

Deno.serve(async (request) => {
    if (request.method !== 'POST') return json({ error: 'METHOD' }, 405);
    if (missingSecrets().length) return json({ error: 'OUTLOOK_NOT_CONFIGURED' }, 503);
    const settings = await workerSettings();
    if (!sameText(request.headers.get('x-outlook-worker') ?? '', settings.worker_token)) return json({ error: 'FORBIDDEN' }, 403);
    if (!settings.enabled) return json({ ok: true, enabled: false });
    await run();
    return json({ ok: true });
});
