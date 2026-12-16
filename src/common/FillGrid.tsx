import { Children, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Box, useTheme } from '@mui/material';

/**
 * Cards side by side that always fill their rows: as many columns as fit
 * (each at least `min` px wide), the rows balanced (5 cards with room for 4
 * → 3 + 2, never 4 + 1), and a short last row widened to close the gap.
 * Three projects with room for four take a third of the width each.
 * The children are elements of one type (cards): the last row is found with
 * :nth-last-of-type, which Emotion accepts (it warns on :nth-last-child).
 */
export const FillGrid = ({ children, min, gap = 2 }: { children: ReactNode; min: number; gap?: number }) => {
    const theme = useTheme();
    const ref = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const measure = () => setWidth(element.clientWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const count = Children.toArray(children).length;
    const space = parseFloat(theme.spacing(gap));
    // Measured before the first paint; until then, one row.
    const fit = width ? Math.max(1, Math.floor((width + space) / (min + space))) : Math.max(1, count);
    const rows = Math.max(1, Math.ceil(count / fit));
    const columns = Math.max(1, Math.ceil(count / rows));
    const last = count - (rows - 1) * columns;
    // A short last row: columns × last tracks; a full row's cards span `last` of them, the last row's span `columns`.
    const short = last > 0 && last < columns;
    return (
        <Box
            ref={ref}
            sx={{
                display: 'grid',
                gap,
                gridTemplateColumns: `repeat(${short ? columns * last : columns}, minmax(0, 1fr))`,
                ...(short && {
                    '& > *': { gridColumn: `span ${last}` },
                    [`& > :nth-last-of-type(-n+${last})`]: { gridColumn: `span ${columns}` },
                }),
            }}
        >
            {children}
        </Box>
    );
};
