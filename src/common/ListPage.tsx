import type { ReactNode } from 'react';
import { LinearProgress, List, useListContext, type ListProps } from 'react-admin';

// Until its first rows are in, react-admin can't tell an empty list from a full
// one: it painted the filters, then swapped them for its "nothing yet" page.
// Pending is only that first load: a new filter or page keeps the rows shown.
const OnceLoaded = ({ children }: { children: ReactNode }) => {
    const { isPending } = useListContext();
    // Nothing for the first second, then react-admin's slim bar if it is slow.
    return isPending ? <LinearProgress /> : <>{children}</>;
};

/**
 * react-admin's List for a page of its own: the filters and rows wait for the
 * first answer, so a list with nothing in it opens straight on its "nothing
 * yet" page. The title in the bar stays up meanwhile.
 */
export const ListPage = ({ children, ...props }: ListProps) => (
    <List {...props}>
        <OnceLoaded>{children}</OnceLoaded>
    </List>
);
