import type { RaRecord } from 'react-admin';

// Livrables (20261214120000, reshaped by 20261214120100): things to deliver,
// each with a checklist of steps. A step has a status and a weight; a
// livrable's progress is the weight of its done steps over the weight of all
// its steps, and it is done when every step is (the database keeps `done` in
// step). A livrable without steps is ticked by hand. A livrable may concern
// any number of projects, farms, producers, partners and external parties.
// docs/deliverables.md spells the rules out; whether it is late and how far
// along it is are worked out here, never stored.

export const STEP_STATUSES = ['todo', 'in_progress', 'blocked', 'done'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

/** How a livrable stands, from its steps (or its tick when it has none): the same four words as a step. */
export type DeliverableState = StepStatus;

/** Fixed colours, as for the other statuses of the app (src/domain.ts): they read on every theme. */
export const STATUS_COLORS: Record<StepStatus, string> = {
    todo: '#5b6b7f',
    in_progress: '#2a78d6',
    blocked: '#c98a00',
    done: '#1baf7a',
};

/** Late: the app's red. */
export const LATE_COLOR = '#c2416b';

/** How far ahead "à échéance" looks, in days. */
export const DUE_SOON_DAYS = 30;

/** The weights offered in a step's menu (any whole number from 1 to 100 is allowed). */
export const WEIGHT_CHOICES = [1, 2, 3, 4, 5, 8, 10] as const;

// What a livrable concerns ------------------------------------------------------------------------------------

/** In the order they are shown. */
export const LINK_KINDS = ['project', 'farm', 'producer', 'partner', 'external_party'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export const LINK_COLUMN = {
    project: 'project_id',
    farm: 'farm_id',
    producer: 'producer_id',
    partner: 'partner_id',
    external_party: 'external_party_id',
} as const satisfies Record<LinkKind, string>;

export const LINK_RESOURCE: Record<LinkKind, string> = {
    project: 'projects',
    farm: 'farms',
    producer: 'producers',
    partner: 'partners',
    external_party: 'external_parties',
};

export type DeliverableLink = RaRecord & {
    id: string;
    deliverable_id: string;
    project_id: string | null;
    farm_id: string | null;
    /** Filled in by the database for a farm (its producer). */
    producer_id: string | null;
    partner_id: string | null;
    external_party_id: string | null;
    // Embedded by the data provider (SELECTS); null when the reader may not see them.
    project?: { id: string; name: string; code: string | null; status: string } | null;
    farm?: { id: string; name: string } | null;
    producer?: { id: string; display_name: string } | null;
    partner?: { id: string; name: string } | null;
    external_party?: { id: string; name: string } | null;
};

/** One thing a livrable concerns, as a form holds it. */
export type LinkValue = { kind: LinkKind; id: string };

/** What a link points to: a farm's link carries its producer too, but it is a farm's. */
export const kindOf = (link: Pick<DeliverableLink, 'project_id' | 'farm_id' | 'producer_id' | 'partner_id' | 'external_party_id'>): LinkKind =>
    link.project_id ? 'project' : link.farm_id ? 'farm' : link.partner_id ? 'partner' : link.external_party_id ? 'external_party' : 'producer';

export const idOf = (link: DeliverableLink) => String(link[LINK_COLUMN[kindOf(link)]]);

/** A linked record, ready to show: its kind, its name, a short name for tight spots, its page. */
export type LinkTarget = LinkValue & { name: string; short: string; path: string; linkId: string };

export const targetOf = (link: DeliverableLink): LinkTarget => {
    const kind = kindOf(link);
    const id = idOf(link);
    const project = link.project;
    const name =
        kind === 'project'
            ? project
                ? [project.code, project.name].filter(Boolean).join(' · ')
                : ''
            : kind === 'farm'
              ? (link.farm?.name ?? '')
              : kind === 'producer'
                ? (link.producer?.display_name ?? '')
                : kind === 'partner'
                  ? (link.partner?.name ?? '')
                  : (link.external_party?.name ?? '');
    const short = kind === 'project' && project ? project.code || project.name : name;
    return { kind, id, name, short, path: `/${LINK_RESOURCE[kind]}/${id}/show`, linkId: String(link.id) };
};

/** A livrable's links in the order of LINK_KINDS, then by name; those the reader may not see are left out. */
export const targetsOf = (deliverable: Pick<Deliverable, 'links'>) =>
    (deliverable.links ?? [])
        .map(targetOf)
        .filter((target) => target.name)
        .sort((a, b) => LINK_KINDS.indexOf(a.kind) - LINK_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name));

/** "farm:…", the key a list filters links by. */
export const linkKey = (link: LinkValue) => `${link.kind}:${link.id}`;

// Steps and livrables ------------------------------------------------------------------------------------------

export type DeliverableStep = RaRecord & {
    id: string;
    organization_id: string;
    deliverable_id: string;
    name: string;
    status: StepStatus;
    weight: number;
    due_date: string | null;
    responsible_id: string | null;
    position: number;
    done_at: string | null;
    done_by: string | null;
    created_by: string | null;
    created_at: string;
    updated_at: string;
    responsible?: { id: string; full_name: string | null; email: string } | null;
};

/** What a list reads of each step (SELECTS): enough for the progress, the state and "Mes livrables". */
export type StepSummary = Pick<DeliverableStep, 'id' | 'status' | 'weight' | 'due_date' | 'responsible_id'>;

export type Deliverable = RaRecord & {
    id: string;
    organization_id: string;
    name: string;
    description: string | null;
    due_date: string | null;
    done: boolean;
    done_at: string | null;
    done_by: string | null;
    responsible_id: string | null;
    shared_with_partners: boolean;
    created_by: string | null;
    created_at: string;
    updated_at: string;
    // Embedded by the data provider (SELECTS).
    responsible?: { id: string; full_name: string | null; email: string } | null;
    steps?: StepSummary[];
    links?: DeliverableLink[];
};

/** The local day, as a date field writes it ("2026-12-13"). */
export const todayIso = (date = new Date()) =>
    [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;

/** Days from one SQL date to another (negative when the second comes first). */
export const daysBetween = (from: string, to: string) => Math.round(dayNumber(to) - dayNumber(from));

type Dated = { done: boolean; due_date: string | null };

/** Late: not done, and its due date has passed (due today is not late yet). */
export const isLate = (item: Dated, today = todayIso()) => !item.done && Boolean(item.due_date) && (item.due_date as string) < today;

/** How many days past its due date (0 when not late). */
export const daysLate = (item: Dated, today = todayIso()) => (isLate(item, today) ? daysBetween(item.due_date as string, today) : 0);

/** Due within the next days (today included), not done, not late. */
export const isDueSoon = (item: Dated, today = todayIso(), within = DUE_SOON_DAYS) =>
    !item.done && Boolean(item.due_date) && (item.due_date as string) >= today && daysBetween(today, item.due_date as string) <= within;

/** A step, read as dated: done when its status is. */
export const stepDated = (step: Pick<DeliverableStep, 'status' | 'due_date'>): Dated => ({ done: step.status === 'done', due_date: step.due_date });

const totalWeight = (steps: Pick<StepSummary, 'weight'>[]) => steps.reduce((sum, step) => sum + Math.max(1, Number(step.weight ?? 1)), 0);

/**
 * How far along, from 0 to 100: the weight of its done steps over the weight
 * of all its steps; without steps, 100 when ticked, 0 otherwise.
 */
export const progressOf = (deliverable: Pick<Deliverable, 'done' | 'steps'>) => {
    const steps = deliverable.steps ?? [];
    if (steps.length === 0) return deliverable.done ? 100 : 0;
    const done = totalWeight(steps.filter((step) => step.status === 'done'));
    return (done / totalWeight(steps)) * 100;
};

/** A step's share of its livrable's progress, in percent. */
export const shareOf = (step: Pick<StepSummary, 'weight'>, steps: Pick<StepSummary, 'weight'>[]) =>
    steps.length === 0 ? 0 : (Math.max(1, Number(step.weight ?? 1)) / totalWeight(steps)) * 100;

/** Whether its steps weigh differently (the weights are worth showing). */
export const isWeighted = (steps: Pick<StepSummary, 'weight'>[]) => steps.some((step) => Number(step.weight ?? 1) !== 1);

/**
 * How a livrable stands: done; blocked when a step is; in progress once a step
 * is started or done; to do otherwise.
 */
export const stateOf = (deliverable: Pick<Deliverable, 'done' | 'steps'>): DeliverableState => {
    if (deliverable.done) return 'done';
    const steps = deliverable.steps ?? [];
    if (steps.some((step) => step.status === 'blocked')) return 'blocked';
    if (steps.some((step) => step.status === 'in_progress' || step.status === 'done')) return 'in_progress';
    return 'todo';
};

/** "3 / 5": the steps done, and all of them. */
export const stepCounts = (deliverable: Pick<Deliverable, 'steps'>) => {
    const steps = deliverable.steps ?? [];
    return { done: steps.filter((step) => step.status === 'done').length, total: steps.length };
};

/** Who sees it through, by name. */
export const personName = (person: { full_name: string | null; email: string } | null | undefined) => person?.full_name || person?.email || null;

/** The people it is on: its responsible person and its steps'. */
export const peopleOf = (deliverable: Pick<Deliverable, 'responsible_id' | 'steps'>) =>
    [...new Set([deliverable.responsible_id, ...(deliverable.steps ?? []).map((step) => step.responsible_id)].filter((id): id is string => Boolean(id)))];

/** In the checklist's order: its place, then when it was added. */
export const byPosition = <T extends { position: number; created_at: string }>(a: T, b: T) => a.position - b.position || a.created_at.localeCompare(b.created_at);

/** Most urgent first: late (most late first), then by due date (undated after), then done ones, most recent first. */
export const byUrgency = (today = todayIso()) => (a: Deliverable, b: Deliverable) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.done) return (b.done_at ?? '').localeCompare(a.done_at ?? '') || a.name.localeCompare(b.name);
    const late = Number(isLate(b, today)) - Number(isLate(a, today));
    if (late !== 0) return late;
    return (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') || a.name.localeCompare(b.name);
};
