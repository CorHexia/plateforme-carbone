import { useCallback } from 'react';
import { useDataProvider, useGetIdentity, useGetList, useNotify, usePermissions } from 'react-admin';
import { useQueryClient } from '@tanstack/react-query';
import { LINK_COLUMN, byPosition, kindOf, idOf, type Deliverable, type DeliverableStep, type LinkKind, type LinkValue, type StepStatus } from './model';

// Reading and saving livrables, their steps and their links. Lists are read
// whole (the organization holds a few hundred livrables): the counts, the
// progress and the filters are worked out in the page.

const ALL = { page: 1, perPage: 5000 } as const;

/**
 * What the user may do: write (deliverables.write: add, change, tick, link;
 * admins, managers, advisors), and delete a livrable: their own, or anyone's
 * with deliverables.manage (admins, managers).
 */
export const useDeliverableRights = () => {
    const { permissions } = usePermissions<string[]>();
    const { identity } = useGetIdentity();
    const list = Array.isArray(permissions) ? permissions : [];
    const canManage = list.includes('deliverables.manage');
    const canWrite = canManage || list.includes('deliverables.write');
    const myId = identity?.id ? String(identity.id) : null;
    return {
        canWrite,
        canManage,
        myId,
        organizationId: (identity?.organizationId as string | undefined) ?? undefined,
        canDelete: (deliverable: Pick<Deliverable, 'created_by'>) => canManage || (canWrite && Boolean(myId) && deliverable.created_by === myId),
    };
};

/**
 * Livrables, with their steps and links (SELECTS). `filter` may name what
 * they concern: `{ farm_id: … }` reads those linked to that farm (a
 * producer's include their farms').
 */
export const useDeliverables = (filter: Partial<Record<`${LinkKind}_id` | 'shared_with_partners' | 'done', unknown>> = {}, enabled = true) => {
    const { data = [], isPending, error } = useGetList<Deliverable>(
        'deliverables',
        { filter, pagination: ALL, sort: { field: 'due_date', order: 'ASC' } },
        { enabled },
    );
    return { deliverables: data, isPending: enabled && isPending, error };
};

/** One livrable's steps, in the checklist's order. */
export const useDeliverableSteps = (deliverableId: string | undefined) => {
    const { data = [], isPending } = useGetList<DeliverableStep>(
        'deliverable_steps',
        { filter: { deliverable_id: deliverableId }, pagination: ALL, sort: { field: 'position', order: 'ASC' } },
        { enabled: Boolean(deliverableId) },
    );
    return { steps: [...data].sort(byPosition), isPending: Boolean(deliverableId) && isPending };
};

/** After a change the lists, counts and progress follow: a step's change can finish its livrable. */
export const useRefreshDeliverables = () => {
    const queryClient = useQueryClient();
    return useCallback(
        () =>
            Promise.all(
                ['deliverables', 'deliverable_steps', 'deliverable_links', 'audit_log'].map((resource) => queryClient.invalidateQueries({ queryKey: [resource] })),
            ),
        [queryClient],
    );
};

export type DeliverableValues = {
    name: string;
    description?: string | null;
    due_date?: string | null;
    responsible_id?: string | null;
    shared_with_partners?: boolean;
};

export type StepDraft = { name: string; weight?: number };

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ra.notification.http_error');

/**
 * Every save of the module, each followed by a fresh read of the lists. The
 * database fills in what follows from a change (a livrable done once its last
 * step is, who ticked it and when); errors are said in a notification.
 */
export const useDeliverableActions = () => {
    const dataProvider = useDataProvider();
    const notify = useNotify();
    const refresh = useRefreshDeliverables();
    const { organizationId } = useDeliverableRights();

    const guard = useCallback(
        async <T>(work: () => Promise<T>): Promise<T | undefined> => {
            try {
                return await work();
            } catch (error) {
                notify(errorText(error), { type: 'error' });
                return undefined;
            } finally {
                void refresh();
            }
        },
        [notify, refresh],
    );

    const addLinks = useCallback(
        (deliverableId: string, links: LinkValue[]) =>
            Promise.all(links.map((link) => dataProvider.create('deliverable_links', { data: { deliverable_id: deliverableId, [LINK_COLUMN[link.kind]]: link.id } }))),
        [dataProvider],
    );

    const addSteps = useCallback(
        async (deliverableId: string, steps: StepDraft[], from = 0) => {
            // One after the other: each takes the next place.
            let position = from;
            for (const step of steps) {
                await dataProvider.create('deliverable_steps', {
                    data: { deliverable_id: deliverableId, name: step.name, weight: step.weight ?? 1, position },
                });
                position += 1;
            }
        },
        [dataProvider],
    );

    /** A new livrable, its links and its first steps; its id once saved. */
    const create = useCallback(
        (values: DeliverableValues, links: LinkValue[] = [], steps: StepDraft[] = []) =>
            guard(async () => {
                const { data } = await dataProvider.create<Deliverable>('deliverables', { data: { ...values, organization_id: organizationId } });
                const id = String(data.id);
                await addLinks(id, links);
                await addSteps(id, steps);
                return id;
            }),
        [guard, dataProvider, organizationId, addLinks, addSteps],
    );

    /** A livrable's fields, and its links when given: those gone are removed, the new ones added. */
    const update = useCallback(
        (deliverable: Deliverable, values: Partial<DeliverableValues & { done: boolean }>, links?: LinkValue[]) =>
            guard(async () => {
                await dataProvider.update('deliverables', { id: deliverable.id, data: values, previousData: deliverable });
                if (!links) return;
                const current = deliverable.links ?? [];
                const wanted = new Set(links.map((link) => `${link.kind}:${link.id}`));
                const kept = new Set(current.map((link) => `${kindOf(link)}:${idOf(link)}`));
                const gone = current.filter((link) => !wanted.has(`${kindOf(link)}:${idOf(link)}`)).map((link) => link.id);
                if (gone.length > 0) await dataProvider.deleteMany('deliverable_links', { ids: gone });
                await addLinks(
                    String(deliverable.id),
                    links.filter((link) => !kept.has(`${link.kind}:${link.id}`)),
                );
            }),
        [guard, dataProvider, addLinks],
    );

    /** Ticked or unticked by hand (a livrable without steps). */
    const setDone = useCallback((deliverable: Deliverable, done: boolean) => update(deliverable, { done }), [update]);

    const remove = useCallback(
        (deliverable: Deliverable) =>
            guard(async () => {
                await dataProvider.delete('deliverables', { id: deliverable.id, previousData: deliverable });
                return true;
            }),
        [guard, dataProvider],
    );

    const addStep = useCallback(
        (deliverableId: string, step: StepDraft & Partial<Pick<DeliverableStep, 'status' | 'due_date' | 'responsible_id'>>) =>
            guard(() => dataProvider.create<DeliverableStep>('deliverable_steps', { data: { deliverable_id: deliverableId, weight: 1, ...step } })),
        [guard, dataProvider],
    );

    const updateStep = useCallback(
        (step: DeliverableStep, data: Partial<Pick<DeliverableStep, 'name' | 'status' | 'weight' | 'due_date' | 'responsible_id' | 'position'>>) =>
            guard(() => dataProvider.update('deliverable_steps', { id: step.id, data, previousData: step })),
        [guard, dataProvider],
    );

    const setStepStatus = useCallback((step: DeliverableStep, status: StepStatus) => updateStep(step, { status }), [updateStep]);

    /** Every step not done yet, done: the livrable is then done. */
    const finishSteps = useCallback(
        (steps: DeliverableStep[]) =>
            guard(async () => {
                for (const step of steps.filter((item) => item.status !== 'done')) {
                    await dataProvider.update('deliverable_steps', { id: step.id, data: { status: 'done' }, previousData: step });
                }
            }),
        [guard, dataProvider],
    );

    const removeStep = useCallback(
        (step: DeliverableStep) => guard(() => dataProvider.delete('deliverable_steps', { id: step.id, previousData: step })),
        [guard, dataProvider],
    );

    /** A step one place up or down: the checklist is numbered again from 0, in its new order. */
    const moveStep = useCallback(
        (steps: DeliverableStep[], step: DeliverableStep, by: -1 | 1) =>
            guard(async () => {
                const order = [...steps];
                const from = order.findIndex((item) => item.id === step.id);
                const to = from + by;
                if (from < 0 || to < 0 || to >= order.length) return;
                [order[from], order[to]] = [order[to], order[from]];
                for (const [position, item] of order.entries()) {
                    if (item.position !== position) await dataProvider.update('deliverable_steps', { id: item.id, data: { position }, previousData: item });
                }
            }),
        [guard, dataProvider],
    );

    return { create, update, setDone, remove, addStep, updateStep, setStepStatus, finishSteps, removeStep, moveStep };
};
