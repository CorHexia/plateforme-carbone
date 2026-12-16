import { useMemo } from 'react';
import { swatch, type Swatch } from '../domain';
import { useOrgList } from '../orgLists/orgLists';

/**
 * The organization's meeting types (Paramètres → Listes) with, for each code,
 * the calendar's tint of its colour: the card fill, its text and its strip.
 */
export const useEventTypes = () => {
    const types = useOrgList('event_types');
    return useMemo(() => {
        const swatches = new Map<string, Swatch>();
        const swatchOf = (code: string) => {
            let found = swatches.get(code);
            if (!found) {
                found = swatch(types.view(code).color);
                swatches.set(code, found);
            }
            return found;
        };
        return { ...types, swatchOf };
    }, [types]);
};
