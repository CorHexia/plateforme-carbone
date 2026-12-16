import { useGetList } from 'react-admin';
import type { Practice } from './PracticeChip';

/** The organization's practice catalogue, in its order (RLS keeps it to the user's organization). */
export const usePracticeCatalogue = () => {
    const { data = [], isPending, refetch } = useGetList<Practice & { organization_id: string }>('practices', {
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'sort_order', order: 'ASC' },
    });
    const sorted = [...data].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.code.localeCompare(b.code));
    return { practices: sorted, isPending, refetch };
};
