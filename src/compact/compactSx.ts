// Emotion turns `&` into the element's class, so this reads
// `html[data-compact] .css-xxx`: the CSS twin of useCompact().
export const COMPACT_SEL = 'html[data-compact] &';

/** The computer layout only. */
export const DESKTOP_SEL = 'html:not([data-compact]) &';

/** A record's key figures in its banner, on a phone: equal columns instead of a wrapping row (three, or two by two). */
export const heroStatsCompactSx = {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: 0.75,
    '&:has(> :nth-of-type(4)):not(:has(> :nth-of-type(5)))': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
    '&:has(> :nth-of-type(2)):not(:has(> :nth-of-type(3)))': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
} as const;
