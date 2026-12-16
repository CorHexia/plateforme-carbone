import type { ReactNode } from 'react';
import { Box, LinearProgress, Stack, Table, TableCell, Typography, type SxProps, type Theme } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import HourglassEmptyRoundedIcon from '@mui/icons-material/HourglassEmptyRounded';
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded';
import { useTranslate } from 'react-admin';
import { TRI_STATE_COLORS, type EligibilityState } from '../domain';
import { textOn } from '../lib/color';
import { tint, tokens } from '../theme';

// The parts of the "simple" tables (Suivi du programme, the practices of a
// project, a farm or a producer): one row per item, the same columns from top
// to bottom, three sizes of text only (cell, secondary line, header), numbers
// right-aligned in tabular figures, and the details one click away.

/** Column widths: compact up to a 1536 px screen (or 1200 px, with `lg`), roomier above; or a share of the table ("40%"). */
export type Width = number | string | { xs: number; lg?: number; xl?: number };

const GLYPHS: Record<EligibilityState, typeof CheckRoundedIcon> = {
    yes: CheckRoundedIcon,
    no: CloseRoundedIcon,
    pending: HourglassEmptyRoundedIcon,
    na: RemoveRoundedIcon,
};

/** Oui / non / en attente / NA as a coloured symbol: the shape says it, the colour confirms it. */
export const StateGlyph = ({ value, size = 16 }: { value: EligibilityState | null | undefined; size?: number }) => {
    const translate = useTranslate();
    if (!value) return null;
    const Icon = GLYPHS[value];
    return <Icon role="img" aria-label={translate(`app.tri_state.${value}`)} sx={{ fontSize: size, color: TRI_STATE_COLORS[value], flexShrink: 0 }} />;
};

/** An empty cell: a faint dash, so a blank never looks like a missing column. */
export const Faint = ({ children = '—' }: { children?: ReactNode }) => (
    <Box component="span" sx={{ color: 'text.disabled', fontWeight: 400 }}>
        {children}
    </Box>
);

/** A status as a dot and its word, quieter than a chip. */
export const DotLabel = ({ color, label }: { color: string; label: string }) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0, maxWidth: '100%' }}>
        <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {label}
        </Box>
    </Box>
);

/** A practice's code on its colour, then its name, at the table's size. */
export const CodeBadge = ({ code, color, faded }: { code: string; color: string; faded?: boolean }) => (
    <Box
        component="span"
        sx={{
            flexShrink: 0,
            px: 0.75,
            borderRadius: '6px',
            bgcolor: color,
            color: textOn(color),
            fontSize: 11.5,
            fontWeight: 700,
            lineHeight: '20px',
            letterSpacing: 0.3,
            opacity: faded ? 0.6 : 1,
        }}
    >
        {code}
    </Box>
);

/** Observed against estimated: the figures, then a thin bar. */
export const Meter = ({ value, total, strong, label, format }: { value: number; total: number; strong?: boolean; label: string; format: (n: number) => string }) => (
    <Box sx={{ minWidth: 0 }}>
        <Box sx={{ textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <Box component="span" sx={{ fontWeight: strong ? 700 : 600 }}>
                {format(value)}
            </Box>
            <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                {' '}/ {format(total)}
            </Box>
        </Box>
        <LinearProgress
            variant="determinate"
            value={total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0}
            aria-label={label}
            sx={{ mt: 0.5, height: 4, borderRadius: 2, bgcolor: tint(tokens.primary, 14, tokens.paper), '& .MuiLinearProgress-bar': { borderRadius: 2 } }}
        />
    </Box>
);

/** The lines of a tooltip: a title, then label : value pairs. */
export const TooltipLines = ({ title, lines }: { title: ReactNode; lines: (ReactNode | null | false | undefined)[] }) => (
    <Box sx={{ py: 0.25 }}>
        <Box sx={{ fontWeight: 700, mb: 0.25 }}>{title}</Box>
        {lines.filter(Boolean).map((line, index) => (
            <Box key={index}>{line}</Box>
        ))}
    </Box>
);

/** A column title, with its unit on a second, lighter line. */
export const HeadLabel = ({ label, unit, title }: { label: string; unit?: string; title?: string }) => (
    <Box component="span" title={title} sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {label}
        {unit && (
            <Box component="span" sx={{ display: 'block', fontSize: 11.5, fontWeight: 400, color: 'text.secondary', opacity: 0.85 }}>
                {unit}
            </Box>
        )}
    </Box>
);

/** Above a group of columns (the project's years…): a small upper-case caption over a hairline; the unit keeps its case. */
export const CaptionCell = ({ label, unit, colSpan, align = 'center' }: { label?: string; unit?: string; colSpan?: number; align?: 'left' | 'center' }) => (
    <TableCell
        colSpan={colSpan}
        sx={{
            pt: 1,
            pb: 0.5,
            textAlign: align,
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: 0.6,
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            borderBottom: label ? `1px solid ${tokens.border}` : '0 !important',
        }}
    >
        {label}
        {unit && (
            <Box component="span" sx={{ textTransform: 'none', letterSpacing: 0, fontWeight: 600, ml: 0.75 }}>
                ({unit})
            </Box>
        )}
    </TableCell>
);

/** A column's width, as a <col>: the first column (no width) takes the rest. */
export const Col = ({ width }: { width?: Width }) => <Box component="col" sx={width === undefined ? undefined : { width }} />;

/** Adds up the columns' fixed widths at the compact size, to know when the table must scroll. */
export const widthOf = (widths: (Width | undefined)[]) =>
    widths.reduce<number>((sum, width) => sum + (width === undefined || typeof width === 'string' ? 0 : typeof width === 'number' ? width : width.xs), 0);

/**
 * The frame of a simple table: a hairline border, rounded corners, the header
 * on the surface colour, and a horizontal scroll only below `minWidth` (a
 * phone), with the first column pinned.
 */
export const TableFrame = ({ minWidth, children, sx }: { minWidth: number; children: ReactNode; sx?: SxProps<Theme> }) => (
    <Box sx={[{ border: `1px solid ${tokens.divider}`, borderRadius: '12px', overflowX: 'auto', bgcolor: 'background.paper' }, ...(Array.isArray(sx) ? sx : [sx])]}>
        <Table
            sx={{
                tableLayout: 'fixed',
                minWidth,
                borderCollapse: 'separate',
                borderSpacing: 0,
                '& .MuiTableCell-root': {
                    px: 1.25,
                    py: 1,
                    fontSize: 14,
                    lineHeight: 1.45,
                    fontWeight: 500,
                    color: 'text.primary',
                    borderBottom: `1px solid ${tokens.divider}`,
                    fontVariantNumeric: 'tabular-nums',
                },
                '& .MuiTableCell-head': {
                    bgcolor: tokens.surface,
                    color: 'text.secondary',
                    fontSize: 12.5,
                    fontWeight: 600,
                    lineHeight: 1.35,
                    py: 0.75,
                    verticalAlign: 'bottom',
                },
                '& tbody tr:last-of-type > .MuiTableCell-root': { borderBottom: 0 },
                '& .pinned': { position: 'sticky', left: 0, zIndex: 1, bgcolor: 'inherit' },
                '& thead .pinned': { zIndex: 2, bgcolor: tokens.surface },
                '& .num': { textAlign: 'right' },
                '& .center': { textAlign: 'center' },
            }}
        >
            {children}
        </Table>
    </Box>
);

/** A small grey line under or over a table: what the symbols mean. */
export const Legend = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
    <Stack direction="row" alignItems="center" gap={2} sx={{ minHeight: 32 }}>
        <Stack
            direction="row"
            gap={{ xs: 1, md: 1.75 }}
            flexWrap="wrap"
            alignItems="center"
            sx={{ flex: 1, minWidth: 0, fontSize: 12.5, color: 'text.secondary', '& > *': { display: 'inline-flex', alignItems: 'center', gap: 0.5 } }}
        >
            {children}
        </Stack>
        {action}
    </Stack>
);

/** A key figure above a table. */
export const StatTile = ({ label, value, unit, hint }: { label: string; value: ReactNode; unit?: string; hint?: ReactNode }) => (
    <Box sx={{ minWidth: 0, px: 2, py: 1.5, borderRadius: '12px', border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper' }}>
        <Typography sx={{ fontSize: 13, fontWeight: 500, color: 'text.secondary' }} noWrap>
            {label}
        </Typography>
        <Typography component="div" sx={{ fontSize: 24, fontWeight: 700, lineHeight: 1.3, mt: 0.25, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {value}
            {unit && (
                <Box component="span" sx={{ fontSize: 14, fontWeight: 500, color: 'text.secondary', ml: 0.75 }}>
                    {unit}
                </Box>
            )}
        </Typography>
        {hint && (
            <Typography component="div" sx={{ fontSize: 12.5, fontWeight: 400, color: 'text.secondary', mt: 0.25 }}>
                {hint}
            </Typography>
        )}
    </Box>
);

export const StatGrid = ({ children }: { children: ReactNode }) => (
    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(auto-fit, minmax(190px, 1fr))' } }}>{children}</Box>
);

// A table on a phone (src/compact): the same lines as a list, nothing that
// scrolls sideways. Each line keeps its main cell (the name) on top, the other
// cells as one wrapping line of details under it, its actions at the end.

/** The frame of a phone list: the table's hairline and rounded corners. */
export const PhoneList = ({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) => (
    <Box
        sx={[
            {
                border: `1px solid ${tokens.divider}`,
                borderRadius: '12px',
                overflow: 'hidden',
                bgcolor: 'background.paper',
                '& > * + *': { borderTop: `1px solid ${tokens.divider}` },
            },
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    >
        {children}
    </Box>
);

/** A group's line (a producer over its farms): tinted, its name bold, a count or a total beside it. */
export const PhoneGroup = ({ title, subtitle, start, end }: { title: ReactNode; subtitle?: ReactNode; start?: ReactNode; end?: ReactNode }) => (
    <Stack direction="row" alignItems="center" gap={1} sx={{ px: 1.5, py: 1, bgcolor: tint(tokens.primary, 5, tokens.paper), minHeight: 48 }}>
        {start}
        <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700, fontSize: 14.5, lineHeight: 1.3 }} noWrap>
                {title}
            </Typography>
            {subtitle && (
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>
                    {subtitle}
                </Typography>
            )}
        </Box>
        {end}
    </Stack>
);

/** One line: its main content, the details under it (wrapping), its actions at the end. */
export const PhoneRow = ({
    main,
    details,
    end,
    onClick,
    indent = false,
}: {
    main: ReactNode;
    details?: ReactNode;
    end?: ReactNode;
    onClick?: () => void;
    /** Under a group's line. */
    indent?: boolean;
}) => (
    <Stack
        direction="row"
        alignItems="flex-start"
        gap={1}
        onClick={onClick}
        sx={{
            px: 1.5,
            pl: indent ? 2.5 : 1.5,
            py: 1.25,
            minHeight: 52,
            cursor: onClick ? 'pointer' : undefined,
            '&:active': onClick ? { bgcolor: tokens.surface } : undefined,
        }}
    >
        <Box sx={{ flex: 1, minWidth: 0 }}>
            {main}
            {details && (
                <Stack
                    direction="row"
                    columnGap={1.25}
                    rowGap={0.5}
                    flexWrap="wrap"
                    alignItems="center"
                    sx={{ mt: 0.75, fontSize: 13, color: 'text.secondary', '& > *': { minWidth: 0 } }}
                >
                    {details}
                </Stack>
            )}
        </Box>
        {end && <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', mt: -0.25, mr: -0.5 }}>{end}</Box>}
    </Stack>
);

/** A detail's label before its value, on a phone line: "Inscrite le 1 oct. 2026". */
export const PhoneDetail = ({ label, children }: { label: string; children: ReactNode }) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
        <Box component="span" sx={{ color: 'text.secondary' }}>
            {label}
        </Box>
        <Box component="span" sx={{ color: 'text.primary', fontWeight: 500, minWidth: 0 }}>
            {children}
        </Box>
    </Box>
);
