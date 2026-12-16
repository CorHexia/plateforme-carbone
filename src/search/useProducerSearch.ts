import { useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { HttpError } from 'react-admin';
import type { ProducerKind, ProducerStatus } from '../domain';
import { callRpc } from '../providers/dataProvider';

export type SearchFarm = { id: string; name: string; city: string | null };

/** One row of public.search_producers(). */
export type SearchProducer = {
    id: string;
    organization_id: string;
    kind: ProducerKind;
    status: ProducerStatus;
    display_name: string;
    avatar_path: string | null;
    reference: string | null;
    email: string | null;
    phone: string | null;
    city: string | null;
    region: string | null;
    farms: SearchFarm[];
};

/**
 * PostgREST knows no public.search_producers(): the database is missing the
 * migration 20261123210000_producer_search. Trying again cannot help.
 */
const isNotInstalled = (error: unknown) => error instanceof HttpError && error.body?.code === 'PGRST202';

const PAGE_SIZE = 50;
/** Scrolling stops loading here: past a few hundred rows, typing a name is faster. */
const MAX_ROWS = 300;
const DEBOUNCE_MS = 250;

export const searchProducers = ({
    search = '',
    status = null,
    ids = null,
    limit = PAGE_SIZE,
    offset = 0,
}: {
    search?: string;
    status?: ProducerStatus | null;
    ids?: string[] | null;
    limit?: number;
    offset?: number;
}) =>
    callRpc<SearchProducer[]>('search_producers', {
        p_search: search,
        p_status: status,
        p_ids: ids,
        p_limit: limit,
        p_offset: offset,
    });

/**
 * The palette's results: debounced, cached per words and status, loaded page by
 * page as the list scrolls. Fetches only while `enabled` (the palette is open).
 */
export const useProducerSearch = (enabled: boolean) => {
    const [term, setTerm] = useState('');
    const [debounced, setDebounced] = useState('');
    const [status, setStatus] = useState<ProducerStatus | null>(null);

    useEffect(() => {
        const handle = setTimeout(() => setDebounced(term.trim()), DEBOUNCE_MS);
        return () => clearTimeout(handle);
    }, [term]);

    const query = useInfiniteQuery({
        queryKey: ['producer-search', debounced, status],
        queryFn: ({ pageParam }) => searchProducers({ search: debounced, status, offset: pageParam }),
        initialPageParam: 0,
        getNextPageParam: (last, pages) => {
            const loaded = pages.reduce((sum, page) => sum + page.length, 0);
            return last.length === PAGE_SIZE && loaded < MAX_ROWS ? loaded : undefined;
        },
        enabled,
        // The previous words' rows stay on screen while the new ones load.
        placeholderData: keepPreviousData,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // One more try for a network blip, then say so: a palette should not spin for seconds.
        retry: (failures, error) => failures < 1 && !isNotInstalled(error),
    });

    const pages = query.data?.pages;
    const producers = useMemo(() => {
        // A producer added between two pages could come twice.
        const seen = new Set<string>();
        return (pages ?? []).flat().filter((row) => !seen.has(row.id) && Boolean(seen.add(row.id)));
    }, [pages]);

    const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
    const loadMore = useCallback(() => {
        if (hasNextPage && !isFetchingNextPage) fetchNextPage();
    }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

    const reset = useCallback(() => {
        setTerm('');
        setDebounced('');
        setStatus(null);
    }, []);

    const typed = term.trim();
    /** Searches what is typed now, without waiting for the pause. */
    const flush = useCallback(() => setDebounced(typed), [typed]);

    return {
        term,
        setTerm,
        status,
        setStatus,
        reset,
        flush,
        producers,
        /** The rows on screen answer what is typed (not the previous words). */
        settled: typed === debounced && query.isSuccess && !query.isPlaceholderData,
        loading: enabled && (typed !== debounced || (query.isFetching && !isFetchingNextPage)),
        failed: query.isError,
        notInstalled: isNotInstalled(query.error),
        loadMore,
        /** More producers match than the list will load. */
        truncated: producers.length >= MAX_ROWS && (pages?.[pages.length - 1]?.length ?? 0) === PAGE_SIZE,
    };
};
