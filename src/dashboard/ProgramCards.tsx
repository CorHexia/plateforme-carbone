import { useId, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, ButtonBase, Collapse, Link, Stack, Typography } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { useLocaleState, useTranslate } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { TRI_STATE_COLORS } from '../domain';
import { PracticesIcon, ProgramIcon } from '../icons';
import { formatNumber, formatPercent } from '../lib/format';
import { PracticeChip } from '../practices/PracticeChip';
import { tokens } from '../theme';
import { STEP_STATES, TODO_KINDS, type Lever, type ProgramFigures, type StepCounts, type StepState, type TodoItem, type TodoKind } from './figures';
import { SegmentedBar, Swatch, Turning } from './parts';

// The late and blocked livrables, once lines of an "À faire" card here, are in
// the overview's Livrables card (DeliverablesCard.tsx); the farms' to-dos are
// at the foot of "Démarche des fermes".

/** Every card in a row of the overview takes the row's height (the grid stretches them). */
const FILL_ROW = { height: '100%' } as const;

const STEP_COLORS: Record<StepState, string> = { yes: TRI_STATE_COLORS.yes, pending: TRI_STATE_COLORS.pending, no: TRI_STATE_COLORS.no, none: tokens.borderStrong };

const useStateLabel = () => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    return (state: StepState) => (state === 'none' ? translate('app.dashboard.unanswered') : translate(`app.tri_state.${state}`)).toLocaleLowerCase(locale);
};

const SeeTracking = () => {
    const translate = useTranslate();
    return (
        <Button size="small" component={RouterLink} to="/tracking">
            {translate('app.dashboard.see_tracking')}
        </Button>
    );
};

type StepRow = { key: keyof ProgramFigures['steps']; label: string };

/** On a phone: the three steps side by side (each its count, its bar and its parts), one legend under them. */
const StepColumns = ({ figures, rows, describe }: { figures: ProgramFigures; rows: StepRow[]; describe: (counts: StepCounts) => string[] }) => {
    const [locale] = useLocaleState();
    const stateLabel = useStateLabel();
    const used = STEP_STATES.filter((state) => rows.some((row) => figures.steps[row.key][state] > 0));
    return (
        <>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', columnGap: 1.5 }}>
                {rows.map((row) => {
                    const counts = figures.steps[row.key];
                    return (
                        <Box key={row.key} sx={{ minWidth: 0 }}>
                            <Typography
                                variant="caption"
                                component="p"
                                sx={{
                                    fontWeight: 600,
                                    color: 'text.secondary',
                                    lineHeight: 1.25,
                                    minHeight: '2.5em',
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: 'hidden',
                                }}
                            >
                                {row.label}
                            </Typography>
                            <Typography sx={{ fontSize: 17, fontWeight: 800, lineHeight: 1.3, mt: 0.25, mb: 0.5, fontVariantNumeric: 'tabular-nums' }}>
                                {formatNumber(counts.yes, locale)}
                                <Box component="span" sx={{ color: 'text.secondary', fontSize: 13, fontWeight: 500 }}>
                                    {' '}/ {formatNumber(figures.farms, locale)}
                                </Box>
                            </Typography>
                            <SegmentedBar
                                label={`${row.label} : ${describe(counts).join(', ')}`}
                                parts={STEP_STATES.map((state) => ({ key: state, value: counts[state], color: STEP_COLORS[state], label: stateLabel(state) }))}
                            />
                            <Stack direction="row" columnGap={0.75} flexWrap="wrap" sx={{ mt: 0.5, typography: 'caption', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                                {STEP_STATES.filter((state) => counts[state] > 0).map((state) => (
                                    <Swatch key={state} color={STEP_COLORS[state]}>
                                        {formatNumber(counts[state], locale)}
                                    </Swatch>
                                ))}
                            </Stack>
                        </Box>
                    );
                })}
            </Box>
            <Stack
                direction="row"
                columnGap={1.5}
                rowGap={0.25}
                flexWrap="wrap"
                sx={{ mt: 1.25, pt: 1, borderTop: `1px solid ${tokens.divider}`, typography: 'caption', color: 'text.secondary' }}
            >
                {used.map((state) => (
                    <Swatch key={state} color={STEP_COLORS[state]}>
                        {stateLabel(state)}
                    </Swatch>
                ))}
            </Stack>
        </>
    );
};

/**
 * Where the farms are in the program's first steps: the workbook's three
 * yes / no / pending columns (reference GHG report, decarbonization plan,
 * reduction practices), one bar each over the farms taking part.
 */
export const StepsCard = ({ figures }: { figures: ProgramFigures }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const compact = useCompact();
    const stateLabel = useStateLabel();
    const rows: StepRow[] = [
        { key: 'report', label: translate('app.dashboard.step.report') },
        { key: 'plan', label: translate('app.dashboard.step.plan') },
        { key: 'practices', label: translate('app.dashboard.step.practices') },
    ];
    const describe = (counts: StepCounts) =>
        STEP_STATES.filter((state) => counts[state] > 0).map((state) => `${formatNumber(counts[state], locale)} ${stateLabel(state)}`);
    // Projects without any farm yet: no bar to draw over nobody, said in their place.
    if (figures.farms === 0)
        return (
            <SectionCard title="app.dashboard.steps_title" icon={<ProgramIcon />} sx={FILL_ROW}>
                <Box sx={{ py: 3, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 30, lineHeight: 1 }} aria-hidden>
                        🏡
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 360, mx: 'auto' }}>
                        {translate('app.project_empty.no_farm_in_program')}
                    </Typography>
                </Box>
            </SectionCard>
        );
    if (compact)
        return (
            <SectionCard
                title="app.dashboard.steps_title"
                subtitle={translate('app.dashboard.farms_taking_part', { smart_count: figures.farms })}
                icon={<ProgramIcon />}
                action={<SeeTracking />}
            >
                <StepColumns figures={figures} rows={rows} describe={describe} />
                <FarmTodo figures={figures} />
            </SectionCard>
        );
    return (
        <SectionCard
            title="app.dashboard.steps_title"
            subtitle={translate('app.dashboard.farms_taking_part', { smart_count: figures.farms })}
            icon={<ProgramIcon />}
            action={<SeeTracking />}
            sx={FILL_ROW}
        >
            <Stack gap={2.25}>
                {rows.map((row) => {
                    const counts = figures.steps[row.key];
                    return (
                        <Box key={row.key}>
                            <Stack direction="row" alignItems="baseline" gap={1} sx={{ mb: 0.75 }}>
                                <Typography variant="body2" sx={{ fontWeight: 600, flex: 1 }}>
                                    {row.label}
                                </Typography>
                                <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                    {formatNumber(counts.yes, locale)}
                                    <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                                        {' '}/ {formatNumber(figures.farms, locale)}
                                    </Box>
                                </Typography>
                            </Stack>
                            <SegmentedBar
                                label={`${row.label} : ${describe(counts).join(', ')}`}
                                parts={STEP_STATES.map((state) => ({
                                    key: state,
                                    value: counts[state],
                                    color: STEP_COLORS[state],
                                    label: `${stateLabel(state)} · ${formatNumber(counts[state], locale)} · ${formatPercent(counts[state] / Math.max(1, figures.farms), locale)}`,
                                }))}
                            />
                            <Stack direction="row" columnGap={1.5} rowGap={0.25} flexWrap="wrap" sx={{ mt: 0.75, typography: 'caption', color: 'text.secondary' }}>
                                {STEP_STATES.filter((state) => counts[state] > 0).map((state) => (
                                    <Swatch key={state} color={STEP_COLORS[state]}>
                                        {formatNumber(counts[state], locale)} {stateLabel(state)}
                                    </Swatch>
                                ))}
                            </Stack>
                        </Box>
                    );
                })}
            </Stack>
            <FarmTodo figures={figures} />
        </SectionCard>
    );
};

/** The farms a to-do line opens to, at most this many (the rest are in "Suivi du programme"). */
const SHOWN_FARMS = 5;

/** How many things of one kind are waiting, in a small box. */
const CountBadge = ({ count }: { count: number }) => (
    <Box
        sx={{
            minWidth: 32,
            height: 28,
            px: 0.75,
            borderRadius: '9px',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
            bgcolor: tokens.surface,
            border: `1px solid ${tokens.divider}`,
            fontWeight: 700,
            fontSize: 14,
        }}
    >
        {count}
    </Box>
);

/** A line per kind (its count, its name); a clicked one shows why it is waiting and its farms, each a link. One open at a time. */
const TodoLines = ({ todo, kinds }: { todo: ProgramFigures['todo']; kinds: TodoKind[] }) => {
    const translate = useTranslate();
    const [open, setOpen] = useState<TodoKind | null>(null);
    const base = useId();
    const detail = (item: TodoItem) =>
        item.code
            ? `${item.code} · ${item.year}`
            : item.reference
              ? translate('app.dashboard.todo.reference', { year: item.year ?? '' }).trim()
              : String(item.year ?? '');
    return (
        <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mx: -1 }}>
            {kinds.map((kind, index) => {
                const items = todo[kind];
                const isOpen = open === kind;
                const panel = `${base}-${kind}`;
                return (
                    <Box component="li" key={kind} sx={{ borderTop: index === 0 ? 0 : `1px solid ${tokens.divider}` }}>
                        <ButtonBase
                            onClick={() => setOpen(isOpen ? null : kind)}
                            aria-expanded={isOpen}
                            aria-controls={panel}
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
                            <CountBadge count={items.length} />
                            <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }}>
                                {translate(`app.dashboard.todo.${kind}`)}
                            </Typography>
                            <Turning open={isOpen} />
                        </ButtonBase>
                        <Collapse in={isOpen} id={panel} unmountOnExit>
                            <Box sx={{ pl: 'calc(8px + 32px + 10px)', pr: 1, pb: 1.25 }}>
                                <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.25 }}>
                                    {translate(`app.dashboard.todo.${kind}_hint`)}
                                </Typography>
                                <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                                    {items.slice(0, SHOWN_FARMS).map((item) => (
                                        <li key={item.key}>
                                            <Link
                                                component={RouterLink}
                                                to={item.to}
                                                underline="none"
                                                sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 34, typography: 'body2', fontWeight: 600, color: 'text.primary' }}
                                            >
                                                <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {item.farm}
                                                </Box>
                                                <Box component="span" sx={{ typography: 'caption', color: 'text.secondary', whiteSpace: 'nowrap' }}>
                                                    {detail(item)}
                                                </Box>
                                                <ChevronRightRoundedIcon aria-hidden sx={{ ml: 'auto', fontSize: 18, color: 'text.secondary' }} />
                                            </Link>
                                        </li>
                                    ))}
                                </Stack>
                                {items.length > SHOWN_FARMS && (
                                    <Link component={RouterLink} to="/tracking" variant="caption" underline="hover" sx={{ fontWeight: 600 }}>
                                        {translate('app.dashboard.todo.more', { smart_count: items.length - SHOWN_FARMS })}
                                    </Link>
                                )}
                            </Box>
                        </Collapse>
                    </Box>
                );
            })}
        </Stack>
    );
};

/**
 * What the farms are waiting on, at the foot of "Démarche des fermes":
 * assessments and reports, then each practice's yearly follow-up, proof and
 * verification. Each line opens to its farms.
 */
const FarmTodo = ({ figures }: { figures: ProgramFigures }) => {
    const translate = useTranslate();
    const kinds = TODO_KINDS.filter((kind) => figures.todo[kind].length > 0);
    return (
        <Box sx={{ mt: 2, pt: 1.5, borderTop: `1px solid ${tokens.divider}` }}>
            <Typography component="h4" sx={{ mb: 0.5, typography: 'caption', fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                {translate('app.dashboard.todo_title')}
            </Typography>
            {kinds.length === 0 ? (
                <Stack direction="row" gap={1} alignItems="center" sx={{ color: 'text.secondary', py: 0.5 }}>
                    <CheckCircleOutlineIcon sx={{ color: TRI_STATE_COLORS.yes }} />
                    <Typography variant="body2">{translate('app.dashboard.todo_empty')}</Typography>
                </Stack>
            ) : (
                <TodoLines todo={figures.todo} kinds={kinds} />
            )}
        </Box>
    );
};

/** The practices named one by one; the others make one grey part of the bar, listed on demand. */
const SHOWN_LEVERS = 4;

const LINES = {
    display: 'grid',
    rowGap: 0.25,
    columnGap: 4,
    gridTemplateColumns: 'minmax(0, 1fr)',
    '@container (min-width: 620px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
} as const;

/**
 * Where the program's planned reductions come from: their yearly total, one
 * bar split by practice, then the biggest practices with their tonnes and
 * their share. Estimates that barely move from month to month, so the card
 * stays small; the rest of the practices open in place.
 */
export const LeversCard = ({ figures }: { figures: ProgramFigures }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [all, setAll] = useState(false);
    const restId = useId();
    const { levers } = figures;
    const total = levers.reduce((sum, lever) => sum + lever.yearly, 0);
    const top = levers.slice(0, SHOWN_LEVERS);
    const rest = levers.slice(SHOWN_LEVERS);
    const restTotal = rest.reduce((sum, lever) => sum + lever.yearly, 0);
    const tonnes = (value: number) => `${formatNumber(value, locale, value < 10 ? 1 : 0)} t`;
    const share = (value: number) => formatPercent(total > 0 ? value / total : 0, locale);
    const others = translate('app.dashboard.levers_others', { smart_count: rest.length });
    const segments = [
        ...top.map((lever) => ({
            key: lever.practice.id,
            value: lever.yearly,
            color: lever.practice.color,
            label: `${lever.practice.code} · ${lever.practice.name} · ${tonnes(lever.yearly)} · ${share(lever.yearly)}`,
        })),
        ...(restTotal > 0 ? [{ key: 'rest', value: restTotal, color: tokens.borderStrong, label: `${others} · ${tonnes(restTotal)} · ${share(restTotal)}` }] : []),
    ];
    const line = (lever: Lever) => (
        <Box
            key={lever.practice.id}
            title={[
                translate('app.farm.count', { smart_count: lever.farms }),
                lever.verified > 0 ? translate('app.dashboard.verified', { smart_count: lever.verified }) : null,
            ]
                .filter(Boolean)
                .join(' · ')}
            sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto 38px', alignItems: 'center', columnGap: 1, minHeight: 30 }}
        >
            <PracticeChip practice={lever.practice} withName={false} size="small" tooltip={false} />
            <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
                {lever.practice.name}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {tonnes(lever.yearly)}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {share(lever.yearly)}
            </Typography>
        </Box>
    );
    return (
        <SectionCard title="app.dashboard.levers_title" subtitle={translate('app.dashboard.levers_hint')} icon={<PracticesIcon />} sx={FILL_ROW}>
            {levers.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                    {translate('app.dashboard.no_levers')}
                </Typography>
            ) : (
                <>
                    <Typography component="p" sx={{ fontSize: 26, fontWeight: 800, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>
                        {formatNumber(total, locale, 0)}{' '}
                        <Box component="span" sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary' }}>
                            {translate('app.units.t_co2e')}
                        </Box>
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="p">
                        {translate('app.dashboard.levers_total', { smart_count: levers.length })}
                    </Typography>
                    <Box sx={{ mt: 1.5, mb: 1.25 }}>
                        <SegmentedBar height={12} label={segments.map((segment) => segment.label).join(', ')} parts={segments} />
                    </Box>
                    {/* One column; two when the card has the whole row. */}
                    <Box sx={{ containerType: 'inline-size' }}>
                        <Box sx={LINES}>{top.map(line)}</Box>
                        {rest.length > 0 && (
                            <Box>
                                <Collapse in={all} id={restId}>
                                    <Box sx={LINES}>{rest.map(line)}</Box>
                                </Collapse>
                                <Button
                                    size="small"
                                    onClick={() => setAll(!all)}
                                    aria-expanded={all}
                                    aria-controls={restId}
                                    endIcon={<Turning open={all} sx={{ color: 'inherit' }} />}
                                    sx={{ ml: -1, mt: 0.25 }}
                                >
                                    {all ? translate('app.dashboard.levers_less') : translate('app.dashboard.levers_more', { smart_count: rest.length })}
                                </Button>
                            </Box>
                        )}
                    </Box>
                    {figures.abandoned > 0 && (
                        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
                            {translate('app.dashboard.abandoned', { smart_count: figures.abandoned })}
                        </Typography>
                    )}
                </>
            )}
        </SectionCard>
    );
};
