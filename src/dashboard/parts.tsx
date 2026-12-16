import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Card, LinearProgress, Link, Stack, Tooltip, Typography, type SxProps, type Theme } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { IconTile } from '../common/SectionCard';
import { tokens } from '../theme';

/** Time runs in slate; what has been achieved, in the app's green. */
export const TIME_COLOR = '#5b6b7f';
export const PROGRESS_COLOR = tokens.primary;

/** An (i) that explains a figure on hover or focus; the figure itself never depends on it. The tooltip names it for screen readers. */
export const Hint = ({ title }: { title: string }) => (
    <Tooltip title={title} arrow>
        <InfoOutlinedIcon tabIndex={0} role="img" aria-hidden={false} sx={{ fontSize: 16, color: 'text.secondary', cursor: 'help', verticalAlign: '-3px', ml: 0.5 }} />
    </Tooltip>
);

/** A chevron that turns over when what it points to is open. */
export const Turning = ({ open, sx }: { open: boolean; sx?: object }) => (
    <ExpandMoreRoundedIcon
        aria-hidden
        sx={{ color: 'text.secondary', flexShrink: 0, transition: 'transform 220ms ease', transform: open ? 'rotate(180deg)' : 'none', ...sx }}
    />
);

/** One ratio against its whole: the bar fills up to 100 % (beyond, the figure beside it says so). */
export const Meter = ({ value, label, color = PROGRESS_COLOR, sx }: { value: number; label: string; color?: string; sx?: SxProps<Theme> }) => (
    <LinearProgress
        variant="determinate"
        value={Math.min(100, Math.max(0, value * 100))}
        aria-label={label}
        sx={[
            { height: 8, borderRadius: 4, bgcolor: tokens.surfaceSunken, '& .MuiLinearProgress-bar': { borderRadius: 4, bgcolor: color } },
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    />
);

export type Segment = { key: string; value: number; color: string; label: string };

/** One whole split into parts, thin and without text: the counts are written beside it. */
export const SegmentedBar = ({ parts, label, height = 8 }: { parts: Segment[]; label: string; height?: number }) => {
    const shown = parts.filter((part) => part.value > 0);
    return (
        <Box
            role="img"
            aria-label={label}
            sx={{ display: 'flex', gap: '2px', height, borderRadius: height / 2, overflow: 'hidden', bgcolor: shown.length ? 'transparent' : tokens.surfaceSunken }}
        >
            {shown.map((part) => (
                <Tooltip key={part.key} title={part.label}>
                    <Box sx={{ flexGrow: part.value, flexBasis: 0, bgcolor: part.color }} />
                </Tooltip>
            ))}
        </Box>
    );
};

/** A coloured square beside its words: what a segment means. */
export const Swatch = ({ color, children }: { color: string; children: ReactNode }) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, whiteSpace: 'nowrap' }}>
        <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: color, flexShrink: 0 }} />
        {children}
    </Box>
);

/** A headline figure: what it is, the number, and a line (or a meter) that puts it in context. */
export const StatTile = ({
    icon,
    label,
    value,
    unit,
    detail,
    to,
    meter,
    hint,
}: {
    icon: ReactNode;
    label: string;
    value: string;
    unit?: string;
    detail?: ReactNode;
    to?: string;
    meter?: { value: number; label: string } | null;
    hint?: string;
}) => (
    <Card sx={{ p: 2, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
        <IconTile size={40}>{icon}</IconTile>
        <Box sx={{ minWidth: 0, flex: 1 }}>
            {/* The label and its (i) on one line. */}
            <Typography color="text.secondary" component="div" sx={{ fontSize: 13.5, fontWeight: 500, display: 'flex', alignItems: 'center', minWidth: 0 }}>
                <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {to ? (
                        <Link component={RouterLink} to={to} color="inherit" underline="hover">
                            {label}
                        </Link>
                    ) : (
                        label
                    )}
                </Box>
                {hint && <Hint title={hint} />}
            </Typography>
            {/* The number and its unit never break; the unit goes under the number when the tile is narrow. */}
            <Typography component="p" sx={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2, mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
                <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                    {value}
                </Box>
                {unit && (
                    <>
                        {' '}
                        <Box component="span" sx={{ fontSize: 13, fontWeight: 500, color: 'text.secondary', whiteSpace: 'nowrap' }}>
                            {unit}
                        </Box>
                    </>
                )}
            </Typography>
            {meter && <Meter value={meter.value} label={meter.label} sx={{ mt: 1 }} />}
            {detail && (
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
                    {detail}
                </Typography>
            )}
        </Box>
    </Card>
);

/** A section's title over cards that are not inside one (the projects). */
export const SectionHeading = ({ icon, title, subtitle, action }: { icon: ReactNode; title: string; subtitle?: ReactNode; action?: ReactNode }) => (
    <Stack direction="row" alignItems="center" gap={1.25} sx={{ mb: 1.5 }}>
        <IconTile>{icon}</IconTile>
        <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                {title}
            </Typography>
            {subtitle && (
                <Typography variant="caption" color="text.secondary" component="p">
                    {subtitle}
                </Typography>
            )}
        </Box>
        {action}
    </Stack>
);
