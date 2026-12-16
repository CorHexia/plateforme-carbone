import { isDueSoon, isLate, progressOf, stateOf, todayIso, type Deliverable } from '../deliverables/model';

// The overview's livrables, worked out with the Livrables page's own rules
// (src/deliverables/model.ts): what is late, blocked or due soon, and how far
// along. The counts lead to the same page, filtered, so they must match it.

export type DeliverableOverview = {
    total: number;
    done: number;
    open: number;
    late: number;
    blocked: number;
    /** Due within the next 30 days, not late. */
    soon: number;
    /** The average progress of every livrable (a done one counts 100 %), from 0 to 100; null when there is none. */
    progress: number | null;
    /** The livrables not done, most pressing first: late (most late first), then blocked, then by due date. */
    pressing: Deliverable[];
    /** Each project's livrables (those linked to it): how many, and their average progress from 0 to 100. */
    byProject: Map<string, { count: number; progress: number }>;
};

const average = (values: number[]) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);

export const deliverableOverview = (deliverables: Deliverable[], today = todayIso()): DeliverableOverview => {
    const open = deliverables.filter((deliverable) => !deliverable.done);
    const late = open.filter((deliverable) => isLate(deliverable, today));
    const blocked = open.filter((deliverable) => stateOf(deliverable) === 'blocked');
    // Late first (the oldest due date is the most late), then blocked, then by due date (undated last), then by name.
    const rank = (deliverable: Deliverable) => (isLate(deliverable, today) ? 0 : stateOf(deliverable) === 'blocked' ? 1 : 2);
    const pressing = [...open].sort(
        (a, b) =>
            rank(a) - rank(b) ||
            (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') ||
            a.name.localeCompare(b.name),
    );
    const perProject = new Map<string, number[]>();
    for (const deliverable of deliverables) {
        const progress = progressOf(deliverable);
        const projects = new Set((deliverable.links ?? []).map((link) => link.project_id).filter((id): id is string => Boolean(id)));
        for (const id of projects) perProject.set(id, [...(perProject.get(id) ?? []), progress]);
    }
    return {
        total: deliverables.length,
        done: deliverables.length - open.length,
        open: open.length,
        late: late.length,
        blocked: blocked.length,
        soon: open.filter((deliverable) => isDueSoon(deliverable, today)).length,
        progress: average(deliverables.map(progressOf)),
        pressing,
        byProject: new Map([...perProject].map(([id, values]) => [id, { count: values.length, progress: average(values) ?? 0 }])),
    };
};
