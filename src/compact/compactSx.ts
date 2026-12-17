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

// A record's banner on a computer: the name beside its key figures. The side menu leaves the page about 600 px
// in a 900 px window, where the figures used to take their whole width first and leave the name a column one
// letter wide. The name now keeps HERO_TEXT_MIN: when the figures no longer fit beside it, they take the next line.

/** The least width a banner's name keeps beside its figures. */
const HERO_TEXT_MIN = 300;

/** On the banner's row (name, then figures). */
export const heroRowSx = { flexWrap: { md: 'wrap' } } as const;

/** On the name's box. It grows 999 times faster than the figures: beside them, the spare room is the name's. */
export const heroTextSx = { flex: { xs: 1, md: `999 1 ${HERO_TEXT_MIN}px` }, minWidth: 0 } as const;

/** On the figures' row. Alone on their line they fill it (widened tiles); the phone's equal columns are included. */
export const heroStatsSx = {
    flexGrow: { md: 1 },
    '& > *': { flexGrow: { md: 1 } },
    [COMPACT_SEL]: heroStatsCompactSx,
} as const;
