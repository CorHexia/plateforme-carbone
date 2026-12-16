import { Fragment, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, ButtonBase, LinearProgress, Link, Stack, Tooltip, Typography } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import { useLocaleState, useTranslate } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { useDeliverableRights } from '../deliverables/data';
import { DUE_SOON_DAYS, LATE_COLOR, STATUS_COLORS, progressOf, stateOf, stepCounts, targetsOf, todayIso, type Deliverable } from '../deliverables/model';
import { LINK_ICONS, ProgressRing, progressColor, useDue } from '../deliverables/parts';
import { DeliverablesIcon } from '../icons';
import { formatNumber } from '../lib/format';
import { areaTint, tint, tokens } from '../theme';
import type { DeliverableOverview } from './deliverables';

// The overview's Livrables card: how far along they all are, what needs
// attention (late, blocked, due soon; each count opens the Livrables page so
// filtered), then the most pressing ones, each opening in that page.

const SHOWN = 5;
const SHOWN_PHONE = 3;

type CountKey = 'late' | 'blocked' | 'soon' | 'done';
const COUNTS: { key: CountKey; color: string; to: string }[] = [
    { key: 'late', color: LATE_COLOR, to: '/deliverables?urgency=late' },
    { key: 'blocked', color: STATUS_COLORS.blocked, to: '/deliverables?state=blocked' },
    { key: 'soon', color: STATUS_COLORS.in_progress, to: '/deliverables?urgency=soon' },
    { key: 'done', color: STATUS_COLORS.done, to: '/deliverables?state=done' },
];

/** The average progress in a ring, the number inside; its name inside too, or under a small ring (a phone's). */
const OverallRing = ({ value, size }: { value: number | null; size: number }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const text = value === null ? '—' : `${formatNumber(Math.round(value), locale)} %`;
    const roomy = size >= 96;
    const name = (
        <Typography component="span" aria-hidden sx={{ display: 'block', fontSize: 10.5, fontWeight: 600, color: 'text.secondary', mt: roomy ? 0.25 : 0.5, textAlign: 'center' }}>
            {translate('app.deliverables.progress')}
        </Typography>
    );
    return (
        <Tooltip title={translate('app.dashboard.deliverables.progress_hint')} arrow>
            <Box
                tabIndex={0}
                role="img"
                aria-label={`${translate('app.deliverables.progress')} : ${text}`}
                sx={{ flexShrink: 0, borderRadius: '12px', outline: 'none', '&:focus-visible': { boxShadow: `0 0 0 3px ${tint(tokens.primary, 35, 'transparent')}` } }}
            >
                <Box sx={{ position: 'relative', width: size, height: size }}>
                    <ProgressRing value={value ?? 0} color={tokens.primary} size={size} />
                    <Box aria-hidden sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                        <Typography component="span" sx={{ fontSize: roomy ? 23 : 18, fontWeight: 800, lineHeight: 1.05, fontVariantNumeric: 'tabular-nums' }}>
                            {text}
                        </Typography>
                        {roomy && name}
                    </Box>
                </Box>
                {!roomy && name}
            </Box>
        </Tooltip>
    );
};

/** One count that opens the list filtered: a coloured edge and dot when there is something, quiet at zero. On a phone, the edge only (the words need the room). */
const CountTile = ({ value, label, color, to, of, phone }: { value: number; label: string; color: string; to: string; of?: number; phone: boolean }) => {
    const [locale] = useLocaleState();
    const on = value > 0;
    return (
        <ButtonBase
            component={RouterLink}
            to={to}
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                justifyContent: 'center',
                textAlign: 'left',
                minWidth: 0,
                px: phone ? 1.25 : 1.5,
                py: 1,
                borderRadius: '12px',
                bgcolor: on ? tint(color, 8, tokens.paper) : tokens.surface,
                border: `1px solid ${on ? tint(color, 26, tokens.paper) : tokens.divider}`,
                boxShadow: on ? `inset 3px 0 0 ${color}` : 'none',
                transition: 'background-color 0.15s, border-color 0.15s',
                '&:hover, &.Mui-focusVisible': { bgcolor: tint(color, on ? 14 : 6, tokens.paper), borderColor: tint(color, 45, tokens.paper) },
            }}
        >
            <Typography component="span" sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.15, color: on ? 'text.primary' : 'text.disabled', fontVariantNumeric: 'tabular-nums' }}>
                {formatNumber(value, locale)}
                {of !== undefined && (
                    <Box component="span" sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary' }}>
                        {' '}/ {formatNumber(of, locale)}
                    </Box>
                )}
            </Typography>
            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, maxWidth: '100%', typography: 'caption', fontWeight: 600, color: 'text.secondary' }}>
                {!phone && <Box component="span" aria-hidden sx={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, bgcolor: on ? color : tokens.borderStrong }} />}
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {label}
                </Box>
            </Box>
        </ButtonBase>
    );
};

/** Bits of a caption line, with a dot between them. */
const Dotted = ({ parts }: { parts: ReactNode[] }) => (
    <>
        {parts.map((part, index) => (
            <Fragment key={index}>
                {index > 0 && (
                    <Box component="span" aria-hidden sx={{ flexShrink: 0 }}>
                        ·
                    </Box>
                )}
                {part}
            </Fragment>
        ))}
    </>
);

/**
 * A livrable on one line that opens it: its ring, its name, what it concerns
 * and its steps; on the right, when it is due (red once late). Every line has
 * the same two lines of text, so the card keeps its height.
 */
const PressingLine = ({ deliverable, today, phone }: { deliverable: Deliverable; today: string; phone: boolean }) => {
    const translate = useTranslate();
    const due = useDue()(deliverable, today);
    const targets = targetsOf(deliverable);
    const target = targets[0];
    const Icon = target ? LINK_ICONS[target.kind] : null;
    const steps = stepCounts(deliverable);
    const blocked = stateOf(deliverable) === 'blocked';
    const about: ReactNode[] = [];
    if (target && Icon)
        about.push(
            <Box key="target" component="span" title={targets.map((one) => one.name).join(' · ')} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                <Icon size={14} />
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {target.short}
                </Box>
                {targets.length > 1 && (
                    <Box component="span" sx={{ flexShrink: 0 }}>
                        {translate('app.deliverables.more_links', { smart_count: targets.length - 1 })}
                    </Box>
                )}
            </Box>,
        );
    if (!phone && steps.total > 0)
        about.push(
            <Box key="steps" component="span" sx={{ flexShrink: 0 }}>
                {translate('app.dashboard.deliverables.steps', { done: steps.done, smart_count: steps.total })}
            </Box>,
        );
    if (blocked)
        about.push(
            <Box key="blocked" component="span" sx={{ flexShrink: 0, fontWeight: 700, color: STATUS_COLORS.blocked }}>
                {translate('app.deliverables.status.blocked')}
            </Box>,
        );
    // On a phone the due date shares the second line.
    if (phone)
        about.push(
            <Box key="due" component="span" sx={{ flexShrink: 0, fontWeight: due.late ? 700 : 400, color: due.late ? LATE_COLOR : 'inherit' }}>
                {due.note}
            </Box>,
        );
    return (
        <ButtonBase
            component={RouterLink}
            to={`/deliverables?open=${deliverable.id}`}
            sx={{
                width: '100%',
                justifyContent: 'flex-start',
                gap: 1.25,
                px: 1,
                py: 0.75,
                borderRadius: '10px',
                textAlign: 'left',
                '&:hover, &.Mui-focusVisible': { bgcolor: tokens.surface },
            }}
        >
            <ProgressRing value={progressOf(deliverable)} color={progressColor(deliverable, today)} size={phone ? 26 : 30} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 600, lineHeight: 1.45 }}>
                    {deliverable.name}
                </Typography>
                <Stack
                    direction="row"
                    alignItems="center"
                    columnGap={0.75}
                    sx={{ minWidth: 0, minHeight: 18, overflow: 'hidden', whiteSpace: 'nowrap', typography: 'caption', color: 'text.secondary' }}
                >
                    {about.length > 0 ? <Dotted parts={about} /> : <span>{translate('app.deliverables.no_links')}</span>}
                </Stack>
            </Box>
            {!phone && (
                <Box sx={{ flexShrink: 0, width: 132, textAlign: 'right' }}>
                    <Typography noWrap sx={{ fontSize: 13, lineHeight: 1.45, fontWeight: due.late ? 700 : 500, color: due.late ? LATE_COLOR : due.date ? 'text.primary' : 'text.disabled' }}>
                        {due.date ?? '—'}
                    </Typography>
                    <Typography noWrap sx={{ fontSize: 12, lineHeight: 1.5, fontWeight: due.late ? 700 : 400, color: due.late ? LATE_COLOR : 'text.secondary' }}>
                        {due.note}
                    </Typography>
                </Box>
            )}
        </ButtonBase>
    );
};

const Empty = () => {
    const translate = useTranslate();
    const { canWrite } = useDeliverableRights();
    return (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', py: 3 }}>
            <Box sx={{ display: 'grid', placeItems: 'center', width: 56, height: 56, borderRadius: '16px', bgcolor: areaTint('projects') }}>
                <DeliverablesIcon size={30} />
            </Box>
            <Typography sx={{ fontWeight: 700, mt: 1.5 }}>{translate('app.dashboard.deliverables.empty_title')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 380 }}>
                {translate('app.dashboard.deliverables.empty_body')}
            </Typography>
            {canWrite && (
                <Button variant="outlined" size="small" component={RouterLink} to="/deliverables?new" sx={{ mt: 2 }}>
                    {translate('app.dashboard.deliverables.add')}
                </Button>
            )}
        </Box>
    );
};

/**
 * The livrables at a glance, as important on the overview as the projects:
 * their average progress, the late, blocked and soon-due ones and those done
 * (each count opens the list so filtered), then the most pressing.
 */
export const DeliverablesCard = ({ overview }: { overview: DeliverableOverview | null }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const today = todayIso();
    const shown = overview ? overview.pressing.slice(0, phone ? SHOWN_PHONE : SHOWN) : [];
    const more = overview ? overview.open - shown.length : 0;
    const label = (key: CountKey) => translate(`app.dashboard.deliverables.${key}`, { days: DUE_SOON_DAYS });
    return (
        <SectionCard
            title="app.dashboard.deliverables.title"
            subtitle={
                overview && overview.total > 0
                    ? translate('app.dashboard.deliverables.subtitle', { smart_count: overview.total, open: overview.open })
                    : undefined
            }
            icon={<DeliverablesIcon />}
            action={
                <Button size="small" component={RouterLink} to="/deliverables">
                    {translate('app.dashboard.deliverables.see_all')}
                </Button>
            }
            sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}
            contentSx={{ flex: 1, display: 'flex', flexDirection: 'column' }}
        >
            {!overview ? (
                <LinearProgress sx={{ my: 2 }} />
            ) : overview.total === 0 ? (
                <Empty />
            ) : (
                <>
                    <Stack direction="row" alignItems="center" gap={phone ? 1.25 : 2.5}>
                        <OverallRing value={overview.progress} size={phone ? 76 : 104} />
                        {/* Two by two; in a row when the card is wide. */}
                        <Box sx={{ flex: 1, minWidth: 0, containerType: 'inline-size' }}>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gap: 1,
                                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                                    '@container (min-width: 520px)': { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' },
                                }}
                            >
                                {COUNTS.map(({ key, color, to }) => (
                                    <CountTile
                                        key={key}
                                        value={overview[key]}
                                        of={key === 'done' ? overview.total : undefined}
                                        label={label(key)}
                                        color={color}
                                        to={to}
                                        phone={phone}
                                    />
                                ))}
                            </Box>
                        </Box>
                    </Stack>
                    <Typography
                        component="h4"
                        sx={{ mt: phone ? 2 : 2.5, mb: 0.5, typography: 'caption', fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: 0.6 }}
                    >
                        {translate('app.dashboard.deliverables.pressing')}
                    </Typography>
                    {shown.length === 0 ? (
                        <Stack direction="row" gap={1} alignItems="center" sx={{ color: 'text.secondary', py: 1 }}>
                            <CheckCircleOutlineIcon sx={{ color: STATUS_COLORS.done }} />
                            <Typography variant="body2">{translate('app.dashboard.deliverables.all_done')}</Typography>
                        </Stack>
                    ) : (
                        <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mx: -1 }}>
                            {shown.map((deliverable) => (
                                <li key={deliverable.id}>
                                    <PressingLine deliverable={deliverable} today={today} phone={phone} />
                                </li>
                            ))}
                        </Stack>
                    )}
                    {more > 0 && (
                        <Link
                            component={RouterLink}
                            to="/deliverables"
                            variant="body2"
                            underline="hover"
                            sx={{ mt: 'auto', pt: 1, alignSelf: 'flex-start', fontWeight: 600 }}
                        >
                            {translate('app.dashboard.deliverables.more', { smart_count: overview.open })}
                        </Link>
                    )}
                </>
            )}
        </SectionCard>
    );
};
