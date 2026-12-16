// What the Outlook functions share (docs/outlook-sync.md). Only fetch and WebCrypto: no import,
// so a self-hosted runtime downloads nothing when it starts.
//
// Secrets (function secrets, never in the repo):
//   OUTLOOK_TENANT_ID, OUTLOOK_CLIENT_ID, OUTLOOK_CLIENT_SECRET  the client's Entra ID app
//   OUTLOOK_TOKEN_KEY  32 random bytes in base64: seals the Microsoft tokens (AES-GCM) before
//                      they reach the database, which never holds this key
//   APP_URL            the platform's address; Microsoft sends people back there, so the app's
//                      redirect URI in Entra ID is exactly this address, ending with /
// Given by Supabase: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
// For tests only: OUTLOOK_LOGIN_URL and OUTLOOK_GRAPH_URL point at a fake Microsoft, and
// OUTLOOK_AUTHORIZE_URL is the fake's address as the browser reaches it, when that differs.

const env = (name: string) => (Deno.env.get(name) ?? '').trim();
const trimSlash = (url: string) => url.replace(/\/+$/, '');

export const SECRET_NAMES = ['OUTLOOK_TENANT_ID', 'OUTLOOK_CLIENT_ID', 'OUTLOOK_CLIENT_SECRET', 'OUTLOOK_TOKEN_KEY', 'APP_URL'] as const;

/** The secrets missing (or, for the key, not 32 bytes). */
export const missingSecrets = (): string[] => {
    const missing: string[] = SECRET_NAMES.filter((name) => !env(name));
    if (env('OUTLOOK_TOKEN_KEY') && decodeBase64(env('OUTLOOK_TOKEN_KEY')).length !== 32) missing.push('OUTLOOK_TOKEN_KEY (32 bytes)');
    return missing;
};

const LOGIN_URL = () => trimSlash(env('OUTLOOK_LOGIN_URL') || 'https://login.microsoftonline.com');
const AUTHORIZE_URL = () => trimSlash(env('OUTLOOK_AUTHORIZE_URL')) || LOGIN_URL();
const GRAPH_URL = () => trimSlash(env('OUTLOOK_GRAPH_URL') || 'https://graph.microsoft.com/v1.0');
const SCOPES = 'offline_access https://graph.microsoft.com/Calendars.ReadWrite';

/** Where Microsoft sends the person back: the platform itself (its src/outlook/landing.ts). */
export const redirectUri = () => `${trimSlash(env('APP_URL'))}/`;

// Answers ------------------------------------------------------------------------------------------

export const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** A refusal with a code the app words itself (OUTLOOK_*, MFA_REQUIRED…). */
export class Refusal extends Error {
    constructor(
        public code: string,
        public status: number,
        message?: string,
    ) {
        super(message ?? code);
    }
}

// Bytes -------------------------------------------------------------------------------------------

const encoder = new TextEncoder();

export const decodeBase64 = (text: string): Uint8Array => {
    try {
        return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
    } catch {
        return new Uint8Array();
    }
};
const encodeBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const base64url = (bytes: Uint8Array) => encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
export const sha256Hex = async (text: string) => [...(await sha256(text))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** Constant-time comparison of two strings. */
export const sameText = (a: string, b: string) => {
    const left = encoder.encode(a);
    const right = encoder.encode(b);
    let difference = left.length ^ right.length;
    for (let index = 0; index < Math.max(left.length, right.length); index += 1) difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
    return difference === 0;
};

// Sealed tokens -------------------------------------------------------------------------------------

export type Tokens = { access_token: string; refresh_token: string; expires_at: number };

const sealKey = () => crypto.subtle.importKey('raw', decodeBase64(env('OUTLOOK_TOKEN_KEY')), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** base64(iv ‖ AES-GCM ciphertext) of the tokens. */
export const seal = async (tokens: Tokens): Promise<string> => {
    const iv = randomBytes(12);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(), encoder.encode(JSON.stringify(tokens))));
    const out = new Uint8Array(iv.length + sealed.length);
    out.set(iv);
    out.set(sealed, iv.length);
    return encodeBase64(out);
};

export const unseal = async (text: string): Promise<Tokens> => {
    const bytes = decodeBase64(text);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await sealKey(), bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain)) as Tokens;
};

// The database, through the API ----------------------------------------------------------------------

const isJwt = (key: string) => key.split('.').length === 3;

const callRpc = async <T>(name: string, args: Record<string, unknown>, headers: Record<string, string>): Promise<T> => {
    const response = await fetch(`${trimSlash(env('SUPABASE_URL'))}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
    });
    const text = await response.text();
    if (!response.ok) {
        let message = text;
        try {
            message = (JSON.parse(text) as { message?: string }).message ?? text;
        } catch {
            // not JSON: the text as it is
        }
        throw new Refusal(message, response.status === 401 || response.status === 403 ? 403 : response.status >= 500 ? 502 : 400, message);
    }
    return (text ? JSON.parse(text) : null) as T;
};

/** As the function itself (service key): the outlook_worker_* functions. */
export const asService = <T>(name: string, args: Record<string, unknown> = {}) => {
    const key = env('SUPABASE_SERVICE_ROLE_KEY');
    return callRpc<T>(name, args, { apikey: key, ...(isJwt(key) ? { Authorization: `Bearer ${key}` } : {}) });
};

/** As the person who called: their own token, so the database checks who they are and their second factor. */
export const asCaller = <T>(request: Request, name: string, args: Record<string, unknown> = {}) => {
    const authorization = request.headers.get('authorization') ?? '';
    if (!/^Bearer\s+\S+/i.test(authorization)) throw new Refusal('NOT_SIGNED_IN', 401);
    return callRpc<T>(name, args, { apikey: request.headers.get('apikey') || env('SUPABASE_ANON_KEY'), Authorization: authorization });
};

/** Tells the database where it reaches outlook-sync, and returns the settings. */
export const workerSettings = () => {
    const anon = env('SUPABASE_ANON_KEY');
    return asService<{ enabled: boolean; details: 'full' | 'few'; time_zone: string; worker_token: string }>('outlook_worker_settings', {
        p_url: env('OUTLOOK_WORKER_URL') || `${trimSlash(env('SUPABASE_URL'))}/functions/v1/outlook-sync`,
        p_auth: isJwt(anon) ? anon : null,
    });
};

// Microsoft sign-in ------------------------------------------------------------------------------------

/** A new link attempt: the state (sent to Microsoft), its hash (kept), and the PKCE pair. */
export const newAttempt = async () => {
    const state = `outlook.${base64url(randomBytes(32))}`;
    const verifier = base64url(randomBytes(32));
    return { state, stateHash: await sha256Hex(state), verifier, challenge: base64url(await sha256(verifier)) };
};

export const authorizeUrl = (state: string, challenge: string) => {
    const url = new URL(`${AUTHORIZE_URL()}/${encodeURIComponent(env('OUTLOOK_TENANT_ID'))}/oauth2/v2.0/authorize`);
    url.search = new URLSearchParams({
        client_id: env('OUTLOOK_CLIENT_ID'),
        response_type: 'code',
        response_mode: 'query',
        redirect_uri: redirectUri(),
        scope: SCOPES,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
    }).toString();
    return url.toString();
};

/** Microsoft refused the grant (code spent, token revoked, password changed…). */
export class GrantRefused extends Error {}

const tokenRequest = async (params: Record<string, string>): Promise<Tokens> => {
    const response = await fetch(`${LOGIN_URL()}/${encodeURIComponent(env('OUTLOOK_TENANT_ID'))}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env('OUTLOOK_CLIENT_ID'), client_secret: env('OUTLOOK_CLIENT_SECRET'), scope: SCOPES, ...params }),
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || typeof body.access_token !== 'string') {
        const error = String(body.error ?? `HTTP ${response.status}`);
        if (['invalid_grant', 'interaction_required', 'consent_required', 'unauthorized_client'].includes(error)) {
            throw new GrantRefused(`${error}: ${String(body.error_description ?? '').split('\r\n')[0]}`);
        }
        throw new Error(`token: ${error}`);
    }
    return {
        access_token: body.access_token,
        refresh_token: String(body.refresh_token ?? params.refresh_token ?? ''),
        expires_at: Date.now() + Number(body.expires_in ?? 3600) * 1000,
    };
};

export const redeemCode = (code: string, verifier: string) =>
    tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier });

export const refresh = (tokens: Tokens) => tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token });

// Graph ------------------------------------------------------------------------------------------------

export class GraphError extends Error {
    constructor(
        public status: number,
        message: string,
        public retryAfter: number | null,
    ) {
        super(message);
    }
}

/**
 * A Graph call. `path` is under GRAPH_URL, or one of the links Graph gives back (a delta's next
 * page): those are followed only when they lead to Graph itself, so the token goes nowhere else.
 */
export const graph = async <T>(accessToken: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T | null> => {
    const url = /^https?:\/\//.test(path) ? path : `${GRAPH_URL()}${path}`;
    if (!url.startsWith(`${GRAPH_URL()}/`)) throw new Error('a link outside Graph');
    const response = await fetch(url, {
        method,
        headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return null;
    const text = await response.text();
    if (!response.ok) {
        let message = `Graph ${response.status}`;
        try {
            const error = (JSON.parse(text) as { error?: { code?: string; message?: string } }).error;
            if (error) message = `Graph ${response.status} ${error.code ?? ''}: ${error.message ?? ''}`.trim();
        } catch {
            // the status says enough
        }
        const retry = Number(response.headers.get('retry-after'));
        throw new GraphError(response.status, message, Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : null);
    }
    return (text ? JSON.parse(text) : null) as T;
};

/** The address of the linked calendar's owner (Calendars.ReadWrite is enough to read it). */
export const calendarOwner = async (accessToken: string) => {
    const calendar = await graph<{ owner?: { address?: string } }>(accessToken, 'GET', '/me/calendar?$select=owner');
    return calendar?.owner?.address ?? null;
};

// A meeting as an Outlook event ---------------------------------------------------------------------------

/** What the database plans to send (public.outlook_worker_plan). */
export type PlannedEvent = {
    id: string;
    title: string;
    starts_at: string;
    ends_at: string;
    all_day: boolean;
    event_type: string;
    details: 'full' | 'few';
    time_zone: string;
    type_name?: string | null;
    status?: string | null;
    location?: string | null;
    description?: string | null;
    producer?: string | null;
    farm?: string | null;
};

/** The Windows names Graph documents, for the time zones the console offers. */
export const WINDOWS_ZONES: Record<string, string> = {
    'America/St_Johns': 'Newfoundland Standard Time',
    'America/Halifax': 'Atlantic Standard Time',
    'America/Moncton': 'Atlantic Standard Time',
    'America/Toronto': 'Eastern Standard Time',
    'America/Winnipeg': 'Central Standard Time',
    'America/Regina': 'Canada Central Standard Time',
    'America/Edmonton': 'Mountain Standard Time',
    'America/Vancouver': 'Pacific Standard Time',
    UTC: 'UTC',
};

/** The wall-clock time of an instant in a time zone: 2026-12-15T09:30:00. */
export const wallTime = (instant: Date, timeZone: string) => {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', {
            timeZone,
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        })
            .formatToParts(instant)
            .map((part) => [part.type, part.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
};

/**
 * The date an all-day meeting falls on. The platform stores midnight where the person's browser
 * was; rounding to the nearest midnight in the organization's time zone gives the same date from
 * anywhere within 12 hours of it.
 */
export const allDayDate = (stored: string, timeZone: string) => wallTime(new Date(Date.parse(stored) + 12 * 3_600_000), timeZone).slice(0, 10);

export const nextDay = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const STATUS_FR: Record<string, string> = { scheduled: 'Planifié', confirmed: 'Confirmé', completed: 'Terminé', cancelled: 'Annulé' };

export const CATEGORY = 'Plateforme Carbone';
// The platform's id of the meeting, on its copy (a single-value extended property, under our own GUID).
export const EVENT_ID_PROPERTY = 'String {6f1d9e4a-3c2b-4e8f-9a71-5b0c2d8e4f13} Name PlateformeCarboneEventId';

/** The meeting's page on the platform. */
export const meetingUrl = (id: string) => `${trimSlash(env('APP_URL'))}/#/calendar?event=${encodeURIComponent(id)}`;

/** The text under the description: the platform's details, then the link back. */
export const bodyText = (event: PlannedEvent) => {
    const lines: string[] = [];
    if (event.details === 'full') {
        if (event.type_name) lines.push(`Type : ${event.type_name}`);
        if (event.producer) lines.push(`Producteur : ${event.producer}`);
        if (event.farm) lines.push(`Ferme : ${event.farm}`);
        if (event.status && STATUS_FR[event.status]) lines.push(`Statut : ${STATUS_FR[event.status]}`);
    }
    lines.push(`Ouvrir dans Plateforme Carbone : ${meetingUrl(event.id)}`);
    const description = event.details === 'full' ? (event.description ?? '').trim() : '';
    return `${description ? `${description}\n\n` : ''}—\n${lines.join('\n')}`;
};

/** The Outlook event for a meeting (created, or sent whole on each change). */
/** The organization's time zone, if the console offers it; UTC otherwise. */
export const zoneOf = (event: PlannedEvent) => (WINDOWS_ZONES[event.time_zone] ? event.time_zone : 'UTC');

/** The meeting's days (all day: first day, day after the last) or instants, as they go to Outlook. */
const whenOf = (event: PlannedEvent) => {
    const timeZone = zoneOf(event);
    if (event.all_day) {
        const first = allDayDate(event.starts_at, timeZone);
        let after = allDayDate(event.ends_at, timeZone);
        if (after <= first) after = nextDay(first);
        return { allDay: true, first, after };
    }
    return { allDay: false, first: toSecond(event.starts_at), after: toSecond(event.ends_at) };
};

export const outlookEvent = (event: PlannedEvent, creating: boolean) => {
    const zone = WINDOWS_ZONES[event.time_zone] ?? 'UTC';
    const timeZone = zoneOf(event);
    const when = whenOf(event);
    const start = when.allDay ? `${when.first}T00:00:00` : wallTime(new Date(when.first), timeZone);
    const end = when.allDay ? `${when.after}T00:00:00` : wallTime(new Date(when.after), timeZone);
    return {
        subject: event.title,
        body: { contentType: 'text', content: bodyText(event) },
        start: { dateTime: start, timeZone: zone },
        end: { dateTime: end, timeZone: zone },
        isAllDay: event.all_day,
        location: { displayName: event.details === 'full' ? (event.location ?? '') : '' },
        showAs: event.event_type === 'out_of_office' ? 'oof' : 'busy',
        categories: [CATEGORY],
        ...(creating ? { singleValueExtendedProperties: [{ id: EVENT_ID_PROPERTY, value: event.id }] } : {}),
    };
};

// Edits made in Outlook (stage 2) --------------------------------------------------------------------------

/** An instant to the second, in UTC: 2026-12-15T14:30:00Z. */
export const toSecond = (instant: string | Date) => `${new Date(instant).toISOString().slice(0, 19)}Z`;

/** The instant a wall-clock time (2026-12-15T09:30:00[.0000000]) shows in a time zone. */
export const zonedInstant = (wall: string, timeZone: string) => {
    const wanted = Date.parse(`${wall.slice(0, 19)}Z`);
    let guess = wanted;
    // Twice: once for the offset, once more when that offset crosses a change of time.
    for (let i = 0; i < 2; i++) guess += wanted - Date.parse(`${wallTime(new Date(guess), timeZone)}Z`);
    return new Date(guess);
};

/**
 * What a copy shows that may be edited in Outlook and merged back: the title, the times (one
 * field: all day with its days, or the two instants) and, with full details, the location and the
 * description. Compared as text; kept by the database as the values both sides agreed on
 * (private.outlook_copies.snapshot).
 */
export type Shape = { title: string; when: string; location?: string; description?: string };
export type ShapeField = keyof Shape;

/** Text as compared: line ends, trailing spaces and runs of blank lines do not count. */
export const plainText = (text: string | null | undefined) =>
    (text ?? '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

const whenText = (allDay: boolean, first: string, after: string) => `${allDay ? 'day' : 'time'}|${first}|${after}`;

/** What the platform's meeting shows in Outlook. */
export const shapeOf = (event: PlannedEvent): Shape => {
    const when = whenOf(event);
    return {
        title: event.title.trim(),
        when: whenText(when.allDay, when.first, when.after),
        ...(event.details === 'full' ? { location: plainText(event.location), description: plainText(event.description) } : {}),
    };
};

/** An Outlook event, as read by the function (times in the organization's zone: see `readPreferences`). */
export type GraphEvent = {
    id: string;
    changeKey?: string;
    subject?: string | null;
    isAllDay?: boolean;
    start?: { dateTime: string; timeZone?: string };
    end?: { dateTime: string; timeZone?: string };
    location?: { displayName?: string | null } | null;
    body?: { contentType?: string; content?: string | null } | null;
};

export const EVENT_FIELDS = 'subject,isAllDay,start,end,location,body,changeKey';

/** Times in the organization's zone, the body as text. */
export const readPreferences = (event: PlannedEvent) => ({
    Prefer: `outlook.timezone="${WINDOWS_ZONES[zoneOf(event)] ?? 'UTC'}", outlook.body-content-type="text"`,
});

/** The description in a copy's body: what is above the platform's footer (bodyText). */
export const descriptionIn = (body: string | null | undefined) => {
    const text = (body ?? '').replace(/\r\n?/g, '\n');
    const at = text.startsWith('—\n') && text.lastIndexOf('\n—\n') < 0 ? 0 : text.lastIndexOf('\n—\n');
    return plainText(at >= 0 && text.slice(at).includes('Plateforme Carbone') ? text.slice(0, at) : text);
};

/** The zone Outlook gave a time in: the organization's (as asked), or UTC. */
const zoneOfReading = (given: string | undefined, event: PlannedEvent) => {
    const zone = zoneOf(event);
    if (!given || given === WINDOWS_ZONES[zone] || given === zone) return zone;
    return /utc/i.test(given) ? 'UTC' : zone;
};

/** What an Outlook event shows, in the same form as the platform's (shapeOf). */
export const shapeOfOutlook = (item: GraphEvent, event: PlannedEvent): Shape => {
    const start = item.start?.dateTime ?? '';
    const end = item.end?.dateTime ?? '';
    const when = item.isAllDay
        ? whenText(true, start.slice(0, 10), end.slice(0, 10))
        : whenText(
              false,
              toSecond(zonedInstant(start, zoneOfReading(item.start?.timeZone, event))),
              toSecond(zonedInstant(end, zoneOfReading(item.end?.timeZone, event))),
          );
    return {
        title: (item.subject ?? '').trim(),
        when,
        ...(event.details === 'full' ? { location: plainText(item.location?.displayName), description: descriptionIn(item.body?.content) } : {}),
    };
};

/**
 * The three-way merge, field by field, against the values both sides last agreed on:
 * changed in Outlook only, the Outlook value is taken; changed on both sides (differently),
 * the platform keeps its own and the Outlook value is lost. A field the agreed values lack (the
 * details setting changed since) is left as the platform has it.
 */
export const mergeShapes = (agreed: Shape, platform: Shape, outlook: Shape) => {
    const merged: Shape = { ...platform };
    const lost: Partial<Shape> = {};
    for (const field of Object.keys(platform) as ShapeField[]) {
        const before = agreed[field];
        const theirs = outlook[field];
        if (before === undefined || theirs === undefined || theirs === before) continue;
        if (platform[field] === before) merged[field] = theirs;
        else if (platform[field] !== theirs) lost[field] = theirs;
    }
    return { merged, lost };
};

/** The times of a `when` field, as the platform stores them (all day: midnights in the zone). */
const parseWhen = (when: string, timeZone: string) => {
    const [kind, first, after] = when.split('|');
    if (kind === 'day') {
        return { all_day: true, starts_at: zonedInstant(`${first}T00:00:00`, timeZone).toISOString(), ends_at: zonedInstant(`${after}T00:00:00`, timeZone).toISOString() };
    }
    return { all_day: false, starts_at: new Date(first).toISOString(), ends_at: new Date(after).toISOString() };
};

const validWhen = (when: string, timeZone: string) => {
    if (!/^(day\|\d{4}-\d{2}-\d{2}\|\d{4}-\d{2}-\d{2}|time\|[^|]+Z\|[^|]+Z)$/.test(when)) return false;
    const { starts_at, ends_at } = parseWhen(when, timeZone);
    return !Number.isNaN(Date.parse(starts_at)) && Date.parse(ends_at) >= Date.parse(starts_at);
};

/**
 * An edit read in Outlook, merged with the platform's meeting: what the platform takes (in its
 * columns), the Outlook values lost, the values agreed from now on, and whether the copy must be
 * sent again (Outlook does not show the result). What the platform cannot hold (an empty title,
 * an end before the start) is not taken, and the copy is put back.
 */
export const mergeEdit = (event: PlannedEvent, agreedOrNull: Shape | null, platformUnchanged: boolean, item: GraphEvent) => {
    const timeZone = zoneOf(event);
    const platform = shapeOf(event);
    const outlook = shapeOfOutlook(item, event);
    // Copies made before stage 2 have no agreed values: when the platform has not changed since it
    // was sent, it is what was agreed; otherwise Outlook's edits cannot be told apart and are not taken.
    const agreed = agreedOrNull ?? (platformUnchanged ? platform : outlook);
    const { merged, lost } = mergeShapes(agreed, platform, outlook);
    if (!merged.title) merged.title = platform.title;
    if (!validWhen(merged.when, timeZone)) merged.when = platform.when;

    const changes: Record<string, unknown> = {};
    if (merged.title !== platform.title) changes.title = merged.title;
    if (merged.when !== platform.when) Object.assign(changes, parseWhen(merged.when, timeZone));
    if (merged.location !== platform.location) changes.location = merged.location;
    if (merged.description !== platform.description) changes.description = merged.description;

    const lostValues: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(lost)) lostValues[field] = field === 'when' ? parseWhen(value as string, timeZone) : value;

    const push = (Object.keys(merged) as ShapeField[]).some((field) => merged[field] !== outlook[field]);
    return { changes, lost: lostValues, snapshot: merged, push };
};
