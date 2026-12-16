import { useMemo } from 'react';
import { useGetList, useTranslate } from 'react-admin';
import { daysLate, isLate, stateOf, targetsOf, todayIso, type Deliverable } from './model';

// The overview's "À faire" card (src/dashboard/ProgramCards.tsx) lists the
// late and the blocked livrables beside the programme's own to-dos.

export const DELIVERABLE_TODO_KINDS = ['deliverables_late', 'deliverables_blocked'] as const;
export type DeliverableTodoKind = (typeof DELIVERABLE_TODO_KINDS)[number];

/** Shaped like the card's own items: the line's name (`farm`), where it opens, and what is said beside it. */
export type DeliverableTodoItem = { key: string; farm: string; to: string; detail: string };

export const isDeliverableTodoKind = (kind: string): kind is DeliverableTodoKind => (DELIVERABLE_TODO_KINDS as readonly string[]).includes(kind);

/** Each kind's words (under app.deliverables.todo) and the list it opens, filtered. */
export const DELIVERABLE_TODO = {
    deliverables_late: { label: 'app.deliverables.todo.late', hint: 'app.deliverables.todo.late_hint', more: '/deliverables?urgency=late' },
    deliverables_blocked: { label: 'app.deliverables.todo.blocked', hint: 'app.deliverables.todo.blocked_hint', more: '/deliverables?state=blocked' },
} as const;

/** What a livrable is about, shortly: its first link ("LBC-2025"). */
const about = (deliverable: Deliverable) => targetsOf(deliverable)[0]?.short ?? '';

/** The livrables not done that are late (most late first) and those with a blocked step, as to-do lines. */
export const useDeliverableTodo = (): Record<DeliverableTodoKind, DeliverableTodoItem[]> => {
    const translate = useTranslate();
    const { data = [] } = useGetList<Deliverable>('deliverables', {
        filter: { done: false },
        pagination: { page: 1, perPage: 5000 },
        sort: { field: 'due_date', order: 'ASC' },
    });
    return useMemo(() => {
        const today = todayIso();
        const item = (deliverable: Deliverable, detail: string): DeliverableTodoItem => ({
            key: deliverable.id,
            farm: deliverable.name,
            to: `/deliverables?open=${deliverable.id}`,
            detail,
        });
        const late = data
            .filter((deliverable) => isLate(deliverable, today))
            .sort((a, b) => daysLate(b, today) - daysLate(a, today))
            .map((deliverable) =>
                item(
                    deliverable,
                    [about(deliverable), translate('app.deliverables.late_days', { smart_count: daysLate(deliverable, today) }).toLocaleLowerCase()]
                        .filter(Boolean)
                        .join(' · '),
                ),
            );
        const blocked = data.filter((deliverable) => stateOf(deliverable) === 'blocked').map((deliverable) => item(deliverable, about(deliverable)));
        return { deliverables_late: late, deliverables_blocked: blocked };
    }, [data, translate]);
};
