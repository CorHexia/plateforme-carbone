import { useEffect } from 'react';
import { useGetIdentity, useRecordContext } from 'react-admin';
import type { SearchProducer } from './useProducerSearch';

// The producers a user opened last, shown first by the search palette. Kept in
// the browser per user and organization, with only what a result row shows
// (no e-mail or phone). The palette refreshes them from the database when it
// opens, so a renamed producer shows its new name, and a deleted one, or one
// the user may no longer see, disappears.

const MAX_RECENTS = 6;

type StoredProducer = Pick<
    SearchProducer,
    'id' | 'organization_id' | 'kind' | 'status' | 'display_name' | 'avatar_path' | 'reference' | 'city' | 'region'
>;

/** Who the list belongs to: `<user>:<organization>`, or null until the identity is known. */
export const useRecentsScope = () => {
    const { identity } = useGetIdentity();
    return identity?.id && identity.organizationId ? `${identity.id}:${identity.organizationId}` : null;
};

const keyOf = (scope: string) => `plateforme-carbone.search.recent.${scope}`;

const read = (scope: string): StoredProducer[] => {
    try {
        const parsed = JSON.parse(localStorage.getItem(keyOf(scope)) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter((row) => typeof row?.id === 'string') : [];
    } catch {
        return [];
    }
};

const write = (scope: string, rows: StoredProducer[]) => {
    try {
        localStorage.setItem(keyOf(scope), JSON.stringify(rows.slice(0, MAX_RECENTS)));
    } catch {
        // Private browsing or a full storage: the list is a convenience.
    }
};

const slim = (producer: Partial<SearchProducer> & { id: string; display_name: string }): StoredProducer => ({
    id: producer.id,
    organization_id: producer.organization_id ?? '',
    kind: producer.kind ?? 'individual',
    status: producer.status ?? 'prospect',
    display_name: producer.display_name,
    avatar_path: producer.avatar_path ?? null,
    reference: producer.reference ?? null,
    city: producer.city ?? null,
    region: producer.region ?? null,
});

/** The stored list, as rows the palette can show until it is refreshed. */
export const readRecents = (scope: string): SearchProducer[] =>
    read(scope).map((row) => ({ ...row, email: null, phone: null, farms: [] }));

export const pushRecent = (scope: string, producer: Partial<SearchProducer> & { id: string; display_name: string }) =>
    write(scope, [slim(producer), ...read(scope).filter((row) => row.id !== producer.id)]);

export const removeRecent = (scope: string, id: string) => write(scope, read(scope).filter((row) => row.id !== id));

/** Replaces the stored list with what the database returned for it, in the stored order. */
export const refreshRecents = (scope: string, fresh: SearchProducer[]) => {
    const byId = new Map(fresh.map((row) => [row.id, row]));
    const rows = read(scope)
        .map((row) => byId.get(row.id))
        .filter((row): row is SearchProducer => Boolean(row));
    write(scope, rows.map(slim));
    return rows;
};

/** Put in a producer's page: opening the page adds the producer to the list. */
export const RememberProducer = () => {
    const producer = useRecordContext();
    const scope = useRecentsScope();
    const id = producer?.id;
    useEffect(() => {
        if (scope && producer && typeof producer.display_name === 'string') {
            pushRecent(scope, { ...producer, id: String(producer.id), display_name: producer.display_name });
        }
        // Once per visit, not on every change of the record.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scope, id]);
    return null;
};
