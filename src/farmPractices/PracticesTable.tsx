import { Fragment, useState } from 'react';
import { Box, Button, ButtonBase, IconButton, Stack, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { useLocaleState, useTranslate } from 'react-admin';
import { Link } from 'react-router-dom';
import {
    CaptionCell,
    CodeBadge,
    Col,
    DotLabel,
    Faint,
    HeadLabel,
    Legend,
    Meter,
    StateGlyph,
    StatGrid,
    StatTile,
    TableFrame,
    TooltipLines,
    widthOf,
} from '../common/DataTable';
import { useCompact } from '../compact/useCompact';
import { PRACTICE_STATUS_COLORS } from '../domain';
import { formatCalendarDate, formatMoney, formatNumber, formatPercent } from '../lib/format';
import { countedYears } from '../projects/period';
import { tint, tokens } from '../theme';
import {
    addIncentives,
    asNumber,
    eligibilityOf,
    estimatedTotal,
    farmIncentives,
    followedYears,
    observedTotal,
    practiceTotals,
    practiceYear,
    type FarmPractice,
    type ProjectIncentives,
} from './incentives';
import { PerformancePill, usePerformanceText } from './PerformanceDialog';

// The practices as a table: one line per practice with what is needed to
// follow it (progress, the yearly estimate, each year's observed reduction and
// adoption eligibility, observed against estimated), grouped under their farm
// (or project) whose line carries the totals and the incentives. A click opens
// the practice with everything else; "Vue détaillée" and "Vue Excel" show it
// all at once.

export type PracticeGroup = {
    id: string;
    /** The farm (or the project) the practices belong to. */
    title: string;
    /** Who or what else: the producer… */
    subtitle?: string;
    /** The farm's or the project's page, for the arrow at the end of the group's line. */
    to?: string;
    toLabel?: string;
    practices: FarmPractice[];
    /** The project whose incentives the group earns; null outside a project (no incentives). */
    project: ProjectIncentives | null;
};

export type PracticeCounters = { notes: Map<string, number>; documents: Map<string, number> };

/**
 * The year columns of a list of practices: each practice's project years (else
 * from its start, for its duration), and any year it was followed.
 */
export const practiceColumns = (practices: FarmPractice[]) => {
    const years = new Set<number>();
    for (const practice of practices) {
        for (const year of followedYears(practice, countedYears(practice.project))) years.add(year);
        for (const row of practice.years ?? []) years.add(row.year);
    }
    return [...years].sort((a, b) => a - b);
};

/** The groups' key figures: practices, reductions and (in a project) incentives. */
export const PracticeStats = ({ groups }: { groups: PracticeGroup[] }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const s = (key: string, options?: object) => translate(`app.tracking.organized.summary.${key}`, options);
    const all = groups.flatMap((group) => group.practices);
    const totals = practiceTotals(all);
    const verified = all.filter((practice) => practice.status === 'verified').length;
    const inProject = groups.filter((group) => group.project);
    // What counts (adoption, and the performance incentives confirmed), and the performance still to confirm.
    const incentives = addIncentives(inProject.map((group) => farmIncentives(group.practices, group.project)));
    return (
        <StatGrid>
            <StatTile
                label={s('practices')}
                value={all.length}
                hint={`${s('verified_count', { smart_count: verified })} · ${s('in_farms', { smart_count: groups.length })}`}
            />
            <StatTile
                label={s('estimated')}
                value={formatNumber(totals.yearly, locale, 1)}
                unit={translate('app.units.t_co2e')}
                hint={translate('app.tracking.organized.over_duration', { total: formatNumber(totals.estimated, locale, 1) })}
            />
            <StatTile
                label={s('observed')}
                value={formatNumber(totals.observed, locale, 1)}
                unit="t CO₂e"
                hint={totals.ratio !== null ? s('of_estimated', { share: formatPercent(totals.ratio, locale) }) : undefined}
            />
            {inProject.length > 0 && (
                <StatTile
                    label={s('incentives')}
                    value={formatMoney(incentives.adoption + incentives.performance, locale)}
                    hint={s(incentives.pending > 0 ? 'incentives_hint_pending' : 'incentives_hint', {
                        adoption: formatMoney(incentives.adoption, locale),
                        performance: formatMoney(incentives.performance, locale),
                        pending: formatMoney(incentives.pending, locale),
                    })}
                />
            )}
        </StatGrid>
    );
};

// Fits a 1280 px screen with the menu open; roomier from 1536 px.
const W = {
    project: { xs: 88, xl: 104 },
    status: { xs: 134, xl: 152 },
    estimate: { xs: 76, xl: 100 },
    year: { xs: 58, xl: 72 },
    compactYear: 40,
    progress: { xs: 104, xl: 132 },
    incentives: { xs: 88, xl: 112 },
    open: 40,
    /** What the practice's name keeps at least before the table scrolls (phones). */
    name: 200,
};

/** A practice's year: its adoption eligibility and the reduction observed; the rest on hover. */
const YearCell = ({ practice, year, inSpan, compact }: { practice: FarmPractice; year: number; inSpan: boolean; compact: boolean }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const row = practiceYear(practice, year);
    // A year outside the practice's project (a farm's or a producer's other projects): nothing to say.
    if (!row && !inSpan) return null;
    const eligibility = eligibilityOf(practice, year);
    if (!row && !eligibility) return <Faint />;
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    const word = (value: string | null | undefined) => (value ? translate(`app.tri_state.${value}`) : '—');
    const reduction = row?.reduction_t != null ? asNumber(row.reduction_t) : null;
    const share = row?.reduction_pct != null ? asNumber(row.reduction_pct) : null;
    const na = eligibility === 'na' && reduction === null;
    return (
        <Tooltip
            arrow
            placement="top"
            disableInteractive
            title={
                <TooltipLines
                    title={`${practice.practice?.code ?? ''} · ${year}`}
                    lines={[
                        `${translate('app.tracking.organized.observed')} : ${reduction !== null ? `${formatNumber(reduction, locale, 1)} t CO₂e` : '—'}${
                            share !== null ? ` (${formatNumber(share, locale, 1)} %)` : ''
                        }`,
                        `${col('proof')} : ${word(row?.proof_received)}`,
                        `${col('verified')} : ${word(row?.advisor_verified)}`,
                        `${col('eligible')} : ${word(eligibility)}`,
                        row?.notes ? `💬 ${row.notes}` : null,
                    ]}
                />
            }
        >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: compact ? 'center' : 'flex-end', gap: 0.5, whiteSpace: 'nowrap' }}>
                {na ? (
                    <Faint>{translate('app.tri_state.na')}</Faint>
                ) : eligibility === 'na' ? (
                    // Followed before it was in place: the figure, without a mark.
                    <Box component="span" sx={{ color: 'text.secondary' }}>
                        {compact ? <Faint>{translate('app.tri_state.na')}</Faint> : formatNumber(reduction ?? 0, locale, 1)}
                    </Box>
                ) : (
                    <>
                        <StateGlyph value={eligibility} size={15} />
                        {!compact && (reduction !== null ? formatNumber(reduction, locale, 1) : <Faint />)}
                    </>
                )}
            </Box>
        </Tooltip>
    );
};

/**
 * The performance incentive, under the project's last year on the farm's line,
 * where the database does not keep confirmations yet: the amount × observed ÷
 * estimated reduction so far, counted as it stands. Where it does, the amount
 * is a button (PerformancePill) that opens the calculation and its confirmation.
 */
const PerformanceMark = ({ incentives, endDate, compact }: { incentives: ReturnType<typeof farmIncentives>; endDate: string; compact: boolean }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const o = (key: string, options?: object) => translate(`app.tracking.organized.${key}`, options);
    const tonnes = (value: number) => formatNumber(value, locale, 1);
    const none = incentives.estimated <= 0;
    const ended = endDate.slice(0, 10) < new Date().toISOString().slice(0, 10);
    const amount = formatMoney(incentives.performance, locale);
    return (
        <Tooltip
            arrow
            disableInteractive
            title={
                <TooltipLines
                    title={o('performance_title', { date: formatCalendarDate(endDate.slice(0, 10), locale) })}
                    lines={
                        none
                            ? [o('performance_none')]
                            : [
                                  translate('app.farm_practices.performance_formula', {
                                      amount: formatMoney(incentives.performanceAmount, locale),
                                      observed: tonnes(incentives.observed),
                                      estimated: tonnes(incentives.estimated),
                                  }),
                                  o('performance_result', { amount, share: formatPercent(incentives.ratio, locale) }),
                                  incentives.refused > 0 ? o('performance_refused', { smart_count: incentives.refused }) : null,
                                  ended ? null : o('performance_so_far'),
                              ]
                    }
                />
            }
        >
            {/* Right-aligned; an amount wider than its year column runs left, under the year before, which is empty there. */}
            <Box
                component="span"
                sx={{
                    display: 'flex',
                    justifyContent: compact ? 'center' : 'flex-end',
                    fontSize: 11.5,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    color: incentives.performance > 0 ? 'success.main' : 'text.disabled',
                }}
            >
                {compact ? '+$' : `+ ${amount}`}
            </Box>
        </Tooltip>
    );
};

/**
 * The practices of farms (or of projects) as a table grouped by farm: the
 * default view of every list of practices. `years` are the columns.
 */
export const PracticesTable = ({
    groups,
    years,
    onOpen,
    counters,
    showProject = false,
}: {
    groups: PracticeGroup[];
    years: number[];
    onOpen: (practice: FarmPractice) => void;
    /** Notes and documents per practice, shown after its name. */
    counters?: PracticeCounters;
    /** A "Projet" column, when the practices belong to several projects. */
    showProject?: boolean;
}) => {
    const phone = useCompact();
    if (phone) return <PracticesPhoneList groups={groups} years={years} onOpen={onOpen} counters={counters} showProject={showProject} />;
    return <PracticesWideTable groups={groups} years={years} onOpen={onOpen} counters={counters} showProject={showProject} />;
};

type PracticesTableProps = {
    groups: PracticeGroup[];
    years: number[];
    onOpen: (practice: FarmPractice) => void;
    counters?: PracticeCounters;
    showProject?: boolean;
};

const PracticesWideTable = ({ groups, years, onOpen, counters, showProject = false }: PracticesTableProps) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
    const t = (key: string, options?: object) => translate(`app.farm_practices.table.${key}`, options);
    const collapsible = groups.length > 1;
    const allCollapsed = collapsible && groups.every((group) => collapsed.has(group.id));
    const withIncentives = groups.some((group) => group.project);
    const withPerformance = groups.some((group) => asNumber(group.project?.performance_incentive) > 0);
    // Whether the performance incentive is confirmed by a person (the database keeps confirmations).
    const confirmable = groups.some((group) => group.project && farmIncentives(group.practices, group.project).confirmable);
    const performanceText = usePerformanceText();
    const compact = years.length > 8;
    const yearWidth = compact ? W.compactYear : W.year;
    const tonnes = (value: number) => formatNumber(value, locale, 1);
    const widths = [
        showProject ? W.project : undefined,
        W.status,
        W.estimate,
        ...years.map(() => yearWidth),
        W.progress,
        withIncentives ? W.incentives : undefined,
        W.open,
    ];
    const columns = widths.filter((width) => width !== undefined).length + 1;
    const toggle = (id: string) =>
        setCollapsed((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    // Indent the practices under their farm's name (past the chevron when there is one).
    const indent = collapsible ? 5.75 : 1.25;

    return (
        <Stack gap={1}>
            <Legend
                action={
                    collapsible ? (
                        <Button
                            size="small"
                            color="inherit"
                            onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((group) => group.id)))}
                            sx={{ color: 'text.secondary', flexShrink: 0 }}
                        >
                            {t(allCollapsed ? 'expand_all' : 'collapse_all')}
                        </Button>
                    ) : undefined
                }
            >
                <span>{translate('app.tracking.organized.legend_eligibility')}</span>
                {(['yes', 'pending', 'no'] as const).map((state) => (
                    <span key={state}>
                        <StateGlyph value={state} size={15} />
                        {translate(`app.tri_state.${state}`)}
                    </span>
                ))}
                <span>{t('legend_na')}</span>
                {/* What the second amount under a farm's last year is, and when it is paid. */}
                {withPerformance && !compact && (
                    <span>
                        <Box component="b" sx={{ color: 'success.main', fontWeight: 700 }}>
                            {confirmable ? '$' : '+ $'}
                        </Box>
                        {t(confirmable ? 'legend_performance_confirm' : 'legend_performance')}
                    </span>
                )}
            </Legend>
            <TableFrame minWidth={widthOf(widths) + W.name}>
                <colgroup>
                    <Col />
                    {widths.map((width, index) => (width === undefined ? null : <Col key={index} width={width} />))}
                </colgroup>
                <TableHead>
                    {years.length > 0 && (
                        <TableRow>
                            <CaptionCell colSpan={(showProject ? 2 : 1) + 2} />
                            <CaptionCell colSpan={years.length} label={t('years_caption')} unit="t CO₂e" />
                            <CaptionCell colSpan={(withIncentives ? 2 : 1) + 1} />
                        </TableRow>
                    )}
                    <TableRow>
                        <TableCell className="pinned">
                            <HeadLabel label={t('practice')} />
                        </TableCell>
                        {showProject && (
                            <TableCell>
                                <HeadLabel label={t('project')} />
                            </TableCell>
                        )}
                        <TableCell>
                            <HeadLabel label={t('status')} />
                        </TableCell>
                        <TableCell className="num">
                            <HeadLabel label={t('estimated')} unit={translate('app.units.t_co2e')} title={translate('app.tracking.group_estimated')} />
                        </TableCell>
                        {years.map((year) => (
                            <TableCell key={year} className={compact ? 'num center' : 'num'} sx={compact ? { px: '4px !important' } : undefined}>
                                {compact ? `’${String(year).slice(2)}` : year}
                            </TableCell>
                        ))}
                        <TableCell className="num">
                            <HeadLabel label={t('progress')} unit="t CO₂e" title={translate('app.tracking.organized.observed_vs_estimated')} />
                        </TableCell>
                        {withIncentives && (
                            <TableCell className="num">
                                <HeadLabel label={t('incentives')} />
                            </TableCell>
                        )}
                        <TableCell />
                    </TableRow>
                </TableHead>
                <TableBody>
                    {groups.map((group) => {
                        const open = !collapsed.has(group.id);
                        const totals = practiceTotals(group.practices);
                        const incentives = group.project ? farmIncentives(group.practices, group.project) : null;
                        const count = translate('app.tracking.organized.practices_count', { smart_count: group.practices.length });
                        const groupYears = new Set(
                            group.practices.flatMap((practice) => followedYears(practice, countedYears(practice.project))),
                        );
                        // The project's end: when the performance incentive is due. It sits under that year,
                        // or under the last year followed when the project has no end date.
                        const endDate = group.practices.find((practice) => practice.project?.end_date)?.project?.end_date ?? null;
                        const endYear = endDate ? Number(endDate.slice(0, 4)) : null;
                        const shownYears = years.filter((year) => groupYears.has(year));
                        const performanceYear = endYear !== null && shownYears.includes(endYear) ? endYear : (shownYears[shownYears.length - 1] ?? null);
                        return (
                            <Fragment key={group.id}>
                                <TableRow
                                    onClick={collapsible ? () => toggle(group.id) : undefined}
                                    sx={{
                                        bgcolor: tint(tokens.primary, 5, tokens.paper),
                                        cursor: collapsible ? 'pointer' : 'default',
                                        '& > .MuiTableCell-root': { py: 1.25 },
                                    }}
                                >
                                    <TableCell className="pinned">
                                        <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
                                            {collapsible && (
                                                <IconButton
                                                    size="small"
                                                    aria-expanded={open}
                                                    aria-label={t(open ? 'collapse' : 'expand', { name: group.title })}
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        toggle(group.id);
                                                    }}
                                                    sx={{ m: -0.5, color: 'text.secondary' }}
                                                >
                                                    <ExpandMoreRoundedIcon
                                                        fontSize="small"
                                                        sx={{ transition: 'transform 0.15s', transform: open ? 'none' : 'rotate(-90deg)' }}
                                                    />
                                                </IconButton>
                                            )}
                                            <Box title={group.title} sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                <Box component="span" sx={{ fontWeight: 700, fontSize: 14.5 }}>
                                                    {group.title}
                                                </Box>
                                                <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: 13, ml: 1 }}>
                                                    {[group.subtitle, count].filter(Boolean).join(' · ')}
                                                </Box>
                                            </Box>
                                        </Stack>
                                    </TableCell>
                                    {showProject && <TableCell />}
                                    <TableCell />
                                    <TableCell className="num" sx={{ fontWeight: '700 !important' }}>
                                        {tonnes(totals.yearly)}
                                    </TableCell>
                                    {years.map((year) => {
                                        if (!incentives || !groupYears.has(year)) return <TableCell key={year} />;
                                        const paid = incentives.adoptionYears.includes(year);
                                        return (
                                            <TableCell key={year} className={compact ? 'num center' : 'num'} sx={{ px: '6px !important' }}>
                                                <Tooltip
                                                    arrow
                                                    disableInteractive
                                                    title={
                                                        paid
                                                            ? translate('app.tracking.organized.adoption_paid', { year, amount: formatMoney(incentives.adoptionAmount, locale) })
                                                            : translate('app.tracking.organized.adoption_unpaid', { year })
                                                    }
                                                >
                                                    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', color: paid ? 'success.main' : 'text.disabled' }}>
                                                        {paid ? (compact ? '$' : formatMoney(incentives.adoptionAmount, locale)) : '—'}
                                                    </Box>
                                                </Tooltip>
                                                {incentives.performanceAmount > 0 &&
                                                    (incentives.confirmable
                                                        ? performanceYear !== null && (
                                                              // A second line in every year of the farm's line, so the years' amounts stay level;
                                                              // the button sits on it under its year, right-aligned: wider than the column, it
                                                              // runs left along that line, empty under the years before.
                                                              <Box sx={{ display: 'flex', justifyContent: compact ? 'center' : 'flex-end', alignItems: 'center', mt: 0.25, height: 24 }}>
                                                                  {year === performanceYear && (
                                                                      <PerformancePill practices={group.practices} project={group.project} short={compact} />
                                                                  )}
                                                              </Box>
                                                          )
                                                        : endDate && year === endYear && <PerformanceMark incentives={incentives} endDate={endDate} compact={compact} />)}
                                            </TableCell>
                                        );
                                    })}
                                    <TableCell>
                                        <Meter value={totals.observed} total={totals.estimated} strong format={tonnes} label={translate('app.tracking.organized.observed_vs_estimated')} />
                                    </TableCell>
                                    {withIncentives && (
                                        <TableCell className="num" sx={{ fontWeight: '700 !important' }}>
                                            {incentives ? (
                                                <Tooltip
                                                    arrow
                                                    disableInteractive
                                                    title={
                                                        <TooltipLines
                                                            title={translate('app.projects.incentives')}
                                                            lines={[
                                                                `${translate('app.farm_practices.adoption_incentive')} : ${formatMoney(incentives.adoption, locale)} (${translate(
                                                                    'app.farm_practices.adoption_years',
                                                                    { smart_count: incentives.adoptionYears.length },
                                                                )}${incentives.adoptionYears.length > 0 ? ` : ${incentives.adoptionYears.join(', ')}` : ''})`,
                                                                translate('app.farm_practices.adoption_formula', { amount: formatMoney(incentives.adoptionAmount, locale) }),
                                                                `${translate('app.farm_practices.performance_incentive')} : ${
                                                                    incentives.confirmable ? performanceText(incentives) : formatMoney(incentives.performance, locale)
                                                                }`,
                                                                translate('app.farm_practices.performance_formula', {
                                                                    amount: formatMoney(incentives.performanceAmount, locale),
                                                                    observed: tonnes(incentives.observed),
                                                                    estimated: tonnes(incentives.estimated),
                                                                }),
                                                            ]}
                                                        />
                                                    }
                                                >
                                                    <span>{formatMoney(incentives.adoption + incentives.performance, locale)}</span>
                                                </Tooltip>
                                            ) : (
                                                <Faint />
                                            )}
                                        </TableCell>
                                    )}
                                    <TableCell sx={{ px: '4px !important', textAlign: 'center' }}>
                                        {group.to && (
                                            <Tooltip title={group.toLabel ?? ''} disableInteractive>
                                                <IconButton
                                                    size="small"
                                                    component={Link}
                                                    to={group.to}
                                                    aria-label={`${group.toLabel ?? ''} ${group.title}`.trim()}
                                                    onClick={(event) => event.stopPropagation()}
                                                    sx={{ color: 'text.secondary' }}
                                                >
                                                    <ArrowForwardRoundedIcon fontSize="small" />
                                                </IconButton>
                                            </Tooltip>
                                        )}
                                    </TableCell>
                                </TableRow>
                                {open &&
                                    group.practices.map((practice) => {
                                        const notes = counters?.notes.get(String(practice.id)) ?? 0;
                                        const documents = counters?.documents.get(String(practice.id)) ?? 0;
                                        const span = new Set(followedYears(practice, countedYears(practice.project)));
                                        const estimate = practice.estimated_reduction_t != null ? asNumber(practice.estimated_reduction_t) : null;
                                        const abandoned = practice.status === 'abandoned';
                                        return (
                                            // The whole line opens the practice; its name is the button keyboards reach.
                                            <TableRow
                                                key={practice.id}
                                                onClick={() => onOpen(practice)}
                                                sx={{
                                                    bgcolor: 'background.paper',
                                                    cursor: 'pointer',
                                                    '&:hover, &:focus-within': { bgcolor: tokens.surface },
                                                    '& > .MuiTableCell-root > *': abandoned ? { opacity: 0.55 } : undefined,
                                                }}
                                            >
                                                <TableCell className="pinned" sx={{ pl: `${indent * 8}px !important` }}>
                                                    <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
                                                        <CodeBadge code={practice.practice?.code ?? '?'} color={practice.practice?.color ?? tokens.textSecondary} />
                                                        <Box
                                                            component="button"
                                                            type="button"
                                                            title={practice.practice?.name}
                                                            sx={{
                                                                p: 0,
                                                                m: 0,
                                                                border: 0,
                                                                bgcolor: 'transparent',
                                                                font: 'inherit',
                                                                color: 'inherit',
                                                                textAlign: 'left',
                                                                cursor: 'pointer',
                                                                minWidth: 0,
                                                                flex: 1,
                                                                overflow: 'hidden',
                                                                textOverflow: 'ellipsis',
                                                                whiteSpace: 'nowrap',
                                                                '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 2, borderRadius: '4px' },
                                                            }}
                                                        >
                                                            {practice.practice?.name}
                                                        </Box>
                                                        {(notes > 0 || documents > 0) && (
                                                            <Stack direction="row" gap={1} sx={{ flexShrink: 0, color: 'text.secondary', fontSize: 12.5 }}>
                                                                {notes > 0 && (
                                                                    <Box component="span" title={translate('app.farm_practices.notes')} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4 }}>
                                                                        <ChatBubbleOutlineIcon sx={{ fontSize: 14 }} />
                                                                        {notes}
                                                                    </Box>
                                                                )}
                                                                {documents > 0 && (
                                                                    <Box component="span" title={translate('app.tabs.documents')} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.2 }}>
                                                                        <AttachFileIcon sx={{ fontSize: 14, transform: 'rotate(45deg)' }} />
                                                                        {documents}
                                                                    </Box>
                                                                )}
                                                            </Stack>
                                                        )}
                                                    </Stack>
                                                </TableCell>
                                                {showProject && (
                                                    <TableCell sx={{ color: 'text.secondary !important', fontSize: '13px !important' }}>
                                                        <Box
                                                            component="span"
                                                            title={practice.project?.name}
                                                            sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                                        >
                                                            {practice.project ? practice.project.code || practice.project.name : translate('app.farm_practices.no_project')}
                                                        </Box>
                                                    </TableCell>
                                                )}
                                                <TableCell sx={{ fontSize: '13.5px !important' }}>
                                                    <DotLabel color={PRACTICE_STATUS_COLORS[practice.status]} label={translate(`app.practice_status.${practice.status}`)} />
                                                </TableCell>
                                                <TableCell className="num">
                                                    <span>{estimate !== null ? formatNumber(estimate, locale, 2) : <Faint />}</span>
                                                </TableCell>
                                                {years.map((year) => (
                                                    <TableCell key={year} className="num" sx={{ px: compact ? '4px !important' : '8px !important' }}>
                                                        <YearCell practice={practice} year={year} inSpan={span.has(year)} compact={compact} />
                                                    </TableCell>
                                                ))}
                                                <TableCell>
                                                    <Meter
                                                        value={observedTotal(practice)}
                                                        total={estimatedTotal(practice)}
                                                        format={tonnes}
                                                        label={translate('app.tracking.organized.observed_vs_estimated')}
                                                    />
                                                </TableCell>
                                                {withIncentives && <TableCell />}
                                                <TableCell />
                                            </TableRow>
                                        );
                                    })}
                            </Fragment>
                        );
                    })}
                    {groups.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={columns} sx={{ py: '24px !important', textAlign: 'center', color: 'text.secondary !important' }}>
                                {translate('app.farm_practices.empty')}
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </TableFrame>
        </Stack>
    );
};

/** On a phone, a practice's years as small pills that wrap: the year, its eligibility, the reduction observed. */
const YearPills = ({ practice, years }: { practice: FarmPractice; years: number[] }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const span = new Set(followedYears(practice, countedYears(practice.project)));
    const pills = years
        .map((year) => {
            const row = practiceYear(practice, year);
            if (!row && !span.has(year)) return null;
            const eligibility = eligibilityOf(practice, year);
            const reduction = row?.reduction_t != null ? asNumber(row.reduction_t) : null;
            return { year, eligibility, reduction };
        })
        .filter((pill): pill is NonNullable<typeof pill> => pill !== null);
    if (pills.length === 0) return null;
    return (
        <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ mt: 0.75 }} aria-label={translate('app.farm_practices.table.years_caption')}>
            {pills.map(({ year, eligibility, reduction }) => (
                <Box
                    key={year}
                    component="span"
                    title={`${year} · ${eligibility ? translate(`app.tri_state.${eligibility}`) : '—'}`}
                    sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.375,
                        px: 0.75,
                        height: 24,
                        borderRadius: '8px',
                        border: `1px solid ${tokens.divider}`,
                        bgcolor: tokens.surface,
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'text.secondary',
                        fontVariantNumeric: 'tabular-nums',
                    }}
                >
                    {year}
                    {eligibility && eligibility !== 'na' ? <StateGlyph value={eligibility} size={14} /> : eligibility === 'na' ? <Faint>{translate('app.tri_state.na')}</Faint> : null}
                    {reduction !== null && (
                        <Box component="span" sx={{ color: 'text.primary' }}>
                            {formatNumber(reduction, locale, 1)} t
                        </Box>
                    )}
                </Box>
            ))}
        </Stack>
    );
};

/**
 * The practices on a phone: one card per farm (or project) with its totals,
 * one line per practice (its name, status, estimate and years); a tap opens
 * the practice, as a click on a line of the table does. Nothing scrolls sideways.
 */
const PracticesPhoneList = ({ groups, years, onOpen, counters, showProject = false }: PracticesTableProps) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
    const t = (key: string, options?: object) => translate(`app.farm_practices.table.${key}`, options);
    const collapsible = groups.length > 1;
    const tonnes = (value: number) => formatNumber(value, locale, 1);
    const toggle = (id: string) =>
        setCollapsed((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    if (groups.length === 0) {
        return (
            <Box sx={{ py: 3, textAlign: 'center', color: 'text.secondary', border: `1px solid ${tokens.divider}`, borderRadius: '12px' }}>
                {translate('app.farm_practices.empty')}
            </Box>
        );
    }

    return (
        <Stack gap={1.25}>
            <Legend>
                <span>{translate('app.tracking.organized.legend_eligibility')}</span>
                {(['yes', 'pending', 'no'] as const).map((state) => (
                    <span key={state}>
                        <StateGlyph value={state} size={15} />
                        {translate(`app.tri_state.${state}`)}
                    </span>
                ))}
            </Legend>
            {groups.map((group) => {
                const open = !collapsed.has(group.id);
                const totals = practiceTotals(group.practices);
                const incentives = group.project ? farmIncentives(group.practices, group.project) : null;
                const count = translate('app.tracking.organized.practices_count', { smart_count: group.practices.length });
                return (
                    <Box key={group.id} sx={{ border: `1px solid ${tokens.divider}`, borderRadius: '14px', overflow: 'hidden', bgcolor: 'background.paper' }}>
                        <Box sx={{ px: 1.5, pt: 1.25, pb: 1.25, bgcolor: tint(tokens.primary, 5, tokens.paper) }}>
                            <Stack direction="row" alignItems="center" gap={0.75}>
                                {collapsible && (
                                    <IconButton
                                        size="small"
                                        aria-expanded={open}
                                        aria-label={t(open ? 'collapse' : 'expand', { name: group.title })}
                                        onClick={() => toggle(group.id)}
                                        sx={{ ml: -0.75, color: 'text.secondary' }}
                                    >
                                        <ExpandMoreRoundedIcon fontSize="small" sx={{ transition: 'transform 0.15s', transform: open ? 'none' : 'rotate(-90deg)' }} />
                                    </IconButton>
                                )}
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography sx={{ fontWeight: 700, fontSize: 15, lineHeight: 1.3 }} noWrap>
                                        {group.title}
                                    </Typography>
                                    <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>
                                        {[group.subtitle, count].filter(Boolean).join(' · ')}
                                    </Typography>
                                </Box>
                                {group.to && (
                                    <IconButton size="small" component={Link} to={group.to} aria-label={`${group.toLabel ?? ''} ${group.title}`.trim()} sx={{ color: 'text.secondary', mr: -0.5 }}>
                                        <ArrowForwardRoundedIcon fontSize="small" />
                                    </IconButton>
                                )}
                            </Stack>
                            <Stack direction="row" gap={1.5} alignItems="flex-end" sx={{ mt: 1 }}>
                                <Box sx={{ flexShrink: 0, fontSize: 12.5, color: 'text.secondary', lineHeight: 1.35 }}>
                                    {t('estimated')}
                                    <Box sx={{ fontSize: 14, fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
                                        {tonnes(totals.yearly)} {translate('app.units.t_co2e')}
                                    </Box>
                                </Box>
                                {incentives && (
                                    <Box sx={{ flexShrink: 0, fontSize: 12.5, color: 'text.secondary', lineHeight: 1.35 }}>
                                        {t('incentives')}
                                        <Box sx={{ fontSize: 14, fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
                                            {formatMoney(incentives.adoption + incentives.performance, locale)}
                                        </Box>
                                    </Box>
                                )}
                                <Box sx={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                                    <Meter value={totals.observed} total={totals.estimated} strong format={tonnes} label={translate('app.tracking.organized.observed_vs_estimated')} />
                                </Box>
                            </Stack>
                            {incentives?.confirmable && incentives.performanceAmount > 0 && (
                                <Stack direction="row" alignItems="center" columnGap={1} rowGap={0.5} flexWrap="wrap" sx={{ mt: 1, fontSize: 12.5, color: 'text.secondary' }}>
                                    <span>{translate('app.farm_practices.performance_incentive')}</span>
                                    <PerformancePill practices={group.practices} project={group.project} />
                                </Stack>
                            )}
                        </Box>
                        {open &&
                            group.practices.map((practice) => {
                                const notes = counters?.notes.get(String(practice.id)) ?? 0;
                                const documents = counters?.documents.get(String(practice.id)) ?? 0;
                                const estimate = practice.estimated_reduction_t != null ? asNumber(practice.estimated_reduction_t) : null;
                                return (
                                    <ButtonBase
                                        key={practice.id}
                                        onClick={() => onOpen(practice)}
                                        sx={{
                                            display: 'flex',
                                            alignItems: 'flex-start',
                                            gap: 1,
                                            width: '100%',
                                            textAlign: 'left',
                                            px: 1.5,
                                            py: 1.25,
                                            borderTop: `1px solid ${tokens.divider}`,
                                            opacity: practice.status === 'abandoned' ? 0.6 : 1,
                                            '&:active': { bgcolor: tokens.surface },
                                        }}
                                    >
                                        <Box sx={{ pt: 0.125 }}>
                                            <CodeBadge code={practice.practice?.code ?? '?'} color={practice.practice?.color ?? tokens.textSecondary} />
                                        </Box>
                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                            <Typography
                                                sx={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.35, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                                            >
                                                {practice.practice?.name}
                                            </Typography>
                                            <Stack
                                                direction="row"
                                                columnGap={1.25}
                                                rowGap={0.25}
                                                flexWrap="wrap"
                                                alignItems="center"
                                                sx={{ mt: 0.375, fontSize: 12.5, color: 'text.secondary', '& > *': { display: 'inline-flex', alignItems: 'center', gap: 0.4 } }}
                                            >
                                                <DotLabel color={PRACTICE_STATUS_COLORS[practice.status]} label={translate(`app.practice_status.${practice.status}`)} />
                                                {estimate !== null && (
                                                    <span>
                                                        {formatNumber(estimate, locale, 2)} {translate('app.units.t_co2e')}
                                                    </span>
                                                )}
                                                {showProject && <span>{practice.project ? practice.project.code || practice.project.name : translate('app.farm_practices.no_project')}</span>}
                                                {notes > 0 && (
                                                    <span title={translate('app.farm_practices.notes')}>
                                                        <ChatBubbleOutlineIcon sx={{ fontSize: 14 }} />
                                                        {notes}
                                                    </span>
                                                )}
                                                {documents > 0 && (
                                                    <span title={translate('app.tabs.documents')}>
                                                        <AttachFileIcon sx={{ fontSize: 14, transform: 'rotate(45deg)' }} />
                                                        {documents}
                                                    </span>
                                                )}
                                            </Stack>
                                            <YearPills practice={practice} years={years} />
                                        </Box>
                                        <ChevronRightRoundedIcon sx={{ color: 'text.disabled', mt: 0.25, flexShrink: 0 }} />
                                    </ButtonBase>
                                );
                            })}
                    </Box>
                );
            })}
        </Stack>
    );
};
