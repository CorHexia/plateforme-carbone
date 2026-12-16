import { useMemo, type ReactNode } from 'react';
import { Box, ButtonBase, Chip, LinearProgress, Stack, Tooltip, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import HourglassEmptyRoundedIcon from '@mui/icons-material/HourglassEmptyRounded';
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded';
import { useLocaleState, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { TriStateDot } from '../common/fields';
import { PRODUCTION_EMOJI, TRI_STATE_COLORS, type EligibilityState } from '../domain';
import { addIncentives, asNumber, estimatedTotal, farmIncentives, observedTotal, practiceTotals, type FarmPractice } from '../farmPractices/incentives';
import { PerformancePill } from '../farmPractices/PerformanceDialog';
import { PracticeStatusChip } from '../farmPractices/parts';
import { formatMoney, formatNumber, formatPercent } from '../lib/format';
import { PracticeChip } from '../practices/PracticeChip';
import { tint, tokens } from '../theme';
import { WithdrawnMark } from '../program/EnrollmentStatus';
import { ASSESSMENT_INTENSITY, INTENSITY_DIGITS, INTENSITY_KINDS, PRACTICE_INTENSITY, intensityUnit, intensityValue } from '../program/intensity';
import { eligibilityOf, isFieldPractice, practiceYear, type Assessment, type Farm, type FarmGroup, type Project, type Tracking } from './data';
import { OptionValue } from '../orgLists/orgLists';

// The sheets made readable without scrolling sideways: one card per farm
// (or per practice), the years of the project as a strip of small tiles,
// the details on hover. The Excel view keeps every column for those who
// want the workbook as it is.

const STATE_ICONS: Record<EligibilityState, typeof CheckRoundedIcon> = {
    yes: CheckRoundedIcon,
    no: CloseRoundedIcon,
    pending: HourglassEmptyRoundedIcon,
    na: RemoveRoundedIcon,
};

/** A yes / no / pending / NA answer as a small round mark: a colour and a symbol, never the colour alone. */
const StateMark = ({ value, size = 16 }: { value: EligibilityState | null | undefined; size?: number }) => {
    const translate = useTranslate();
    if (!value) {
        return (
            <Box
                component="span"
                role="img"
                aria-label={translate('app.tracking.organized.not_set')}
                sx={{ width: size, height: size, borderRadius: '50%', border: `1.5px solid ${tokens.borderStrong}`, display: 'inline-block', flexShrink: 0 }}
            />
        );
    }
    const Icon = STATE_ICONS[value];
    return (
        <Box
            component="span"
            role="img"
            aria-label={translate(`app.tri_state.${value}`)}
            sx={{
                width: size,
                height: size,
                borderRadius: '50%',
                bgcolor: TRI_STATE_COLORS[value],
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
            }}
        >
            <Icon sx={{ fontSize: Math.round(size * 0.72) }} />
        </Box>
    );
};

const Caption = ({ children, sx }: { children: ReactNode; sx?: object }) => (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 600, lineHeight: 1.5, ...sx }} noWrap>
        {children}
    </Typography>
);

const Unit = ({ children }: { children: ReactNode }) => (
    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary', ml: 0.4 }}>
        {children}
    </Box>
);

/** A label and its value on one line, for the small facts of a row. */
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
    <Stack direction="row" gap={0.75} alignItems="center" sx={{ typography: 'caption', lineHeight: 1.7, minWidth: 0 }}>
        <Box component="span" sx={{ color: 'text.secondary', fontWeight: 600, whiteSpace: 'nowrap' }}>
            {label}
        </Box>
        <Box component="span" sx={{ fontWeight: 700, minWidth: 0 }}>
            {children}
        </Box>
    </Stack>
);

/** Observed against estimated: the fill on a lighter track of the same green. */
const Meter = ({ share, label }: { share: number | null; label: string }) => (
    <LinearProgress
        variant="determinate"
        value={share === null ? 0 : Math.min(100, Math.max(0, share * 100))}
        aria-label={label}
        sx={{ mt: 0.5, height: 6, borderRadius: '3px', bgcolor: tint(tokens.primary, 16, tokens.paper), '& .MuiLinearProgress-bar': { borderRadius: '3px' } }}
    />
);

const TILE_MIN = 66;
const strip = { display: 'flex', gap: 0.75, flexWrap: 'wrap' } as const;

/** One year of the project: a small card; its top edge takes the year's state colour. */
const Tile = ({ tone, muted, tooltip, children }: { tone?: string; muted?: boolean; tooltip: ReactNode; children: ReactNode }) => (
    <Tooltip title={tooltip} arrow placement="top" disableInteractive>
        <Box
            sx={{
                flex: '1 1 0',
                minWidth: TILE_MIN,
                px: 0.9,
                pt: 0.5,
                pb: 0.6,
                borderRadius: '10px',
                border: `1px solid ${tokens.divider}`,
                borderTop: `3px solid ${tone ?? tokens.border}`,
                bgcolor: muted ? tokens.surface : 'background.paper',
            }}
        >
            {children}
        </Box>
    </Tooltip>
);

const TileYear = ({ year, mark }: { year: number; mark?: ReactNode }) => (
    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={0.5} sx={{ minHeight: 18 }}>
        <Typography variant="caption" sx={{ fontWeight: 800, color: 'text.secondary', lineHeight: 1.4 }}>
            {year}
        </Typography>
        {mark}
    </Stack>
);

const Dash = () => (
    <Box component="span" sx={{ color: 'text.disabled' }}>
        —
    </Box>
);

const TooltipLines = ({ title, lines }: { title: string; lines: (string | null | false | undefined)[] }) => (
    <Box sx={{ py: 0.25 }}>
        <Box sx={{ fontWeight: 800, mb: 0.25 }}>{title}</Box>
        {lines.filter(Boolean).map((line, index) => (
            <Box key={index}>{line}</Box>
        ))}
    </Box>
);

/** The column titles of a grid, shown on wide screens where the grid has its columns. */
const HeaderRow = ({ grid, cells }: { grid: object; cells: { area: string; label: string }[] }) => (
    <Box sx={{ ...grid, display: { xs: 'none', lg: 'grid' }, px: 2, pb: 0.25 }}>
        {cells.map((cell) => (
            <Typography key={cell.area} variant="overline" color="text.secondary" sx={{ gridArea: cell.area, lineHeight: 1.4, fontWeight: 700 }} noWrap>
                {cell.label}
            </Typography>
        ))}
    </Box>
);

const Legend = ({ items }: { items: ReactNode[] }) => (
    <Stack direction="row" gap={{ xs: 1, md: 2.5 }} flexWrap="wrap" alignItems="center" sx={{ typography: 'caption', color: 'text.secondary', px: 0.5 }}>
        {items.map((item, index) => (
            <Stack key={index} direction="row" gap={0.75} alignItems="center" flexWrap="wrap">
                {item}
            </Stack>
        ))}
    </Stack>
);

const StateKey = ({ states }: { states: EligibilityState[] }) => {
    const translate = useTranslate();
    return (
        <>
            {states.map((state) => (
                <Box key={state} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                    <StateMark value={state} size={14} />
                    {translate(`app.tri_state.${state}`)}
                </Box>
            ))}
        </>
    );
};

const Figure = ({ label, value, hint, children }: { label: string; value: ReactNode; hint?: ReactNode; children?: ReactNode }) => (
    <Box sx={{ minWidth: 0, p: 1.5, borderRadius: '14px', border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper' }}>
        <Caption>{label}</Caption>
        <Typography sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.25 }}>{value}</Typography>
        {hint && (
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.25 }}>
                {hint}
            </Typography>
        )}
        {children}
    </Box>
);

const Summary = ({ children }: { children: ReactNode }) => (
    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' } }}>{children}</Box>
);

const rowHover = { '&:hover': { bgcolor: tint(tokens.primary, 3, tokens.paper) }, '&.Mui-focusVisible': { bgcolor: tint(tokens.primary, 7, tokens.paper) } };

// The "Tableau de bord" sheet ---------------------------------------------------------------------------

const FARM_GRID = {
    display: 'grid',
    columnGap: 2.5,
    rowGap: 1.5,
    alignItems: 'start',
    gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'minmax(0, 1.45fr) minmax(0, 1fr) minmax(0, 0.95fr) minmax(0, 2.6fr)' },
    gridTemplateAreas: { xs: '"farm farm" "reference approach" "years years"', lg: '"farm reference approach years"' },
} as const;

const AssessmentTile = ({ year, assessment, reference }: { year: number; assessment: Assessment | undefined; reference: number | null }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    if (!assessment) {
        return (
            <Tile muted tooltip={translate('app.tracking.organized.no_assessment', { year })}>
                <TileYear year={year} />
                <Typography sx={{ fontWeight: 800, fontSize: 14, lineHeight: 1.4 }}>
                    <Dash />
                </Typography>
            </Tile>
        );
    }
    const total = assessment.total_t_co2e != null ? asNumber(assessment.total_t_co2e) : null;
    // Per kg of corrected milk, per kg of meat: the ones entered.
    const intensities = INTENSITY_KINDS.flatMap((kind) => {
        const value = intensityValue(assessment[ASSESSMENT_INTENSITY[kind]]);
        return value !== null ? [{ kind, value }] : [];
    });
    const change = total !== null && reference ? (total - reference) / reference : null;
    const trend = change === null ? null : `${change <= 0 ? '▼' : '▲'} ${formatPercent(Math.abs(change), locale, 1)}`;
    const report = assessment.report_status;
    return (
        <Tile
            tooltip={
                <TooltipLines
                    title={translate('app.tracking.organized.assessment_of', { year })}
                    lines={[
                        assessment.collection_year != null && `${col('collection_year')} : ${assessment.collection_year}`,
                        total !== null && `${formatNumber(total, locale, 0)} t CO₂e`,
                        trend && `${trend} ${translate('app.program.versus_reference')}`,
                        ...intensities.map(({ kind, value }) => `${formatNumber(value, locale, 2)} ${translate(intensityUnit(kind))}`),
                        `${col('report')} : ${report ? translate(`app.tri_state.${report}`) : '—'}`,
                    ]}
                />
            }
        >
            <TileYear year={year} mark={<StateMark value={report} size={15} />} />
            <Typography sx={{ fontWeight: 800, fontSize: 14, lineHeight: 1.4, whiteSpace: 'nowrap' }}>
                {total !== null ? (
                    <>
                        {formatNumber(total, locale, 0)}
                        <Unit>t</Unit>
                    </>
                ) : (
                    <Dash />
                )}
            </Typography>
            {trend ? (
                <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, lineHeight: 1.4, color: change! <= 0 ? 'success.main' : 'error.main' }} noWrap>
                    {trend}
                </Typography>
            ) : (
                intensities.length > 0 && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4 }} noWrap>
                        {formatNumber(intensities[0].value, locale, 2)} kg/kg
                    </Typography>
                )
            )}
        </Tile>
    );
};

const FarmCard = ({ farm, tracking, practiceCount }: { farm: Farm; tracking: Tracking; practiceCount: number }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    const { reference, years: followUps } = tracking.assessmentsOf(farm);
    const referenceTotal = reference?.total_t_co2e != null ? asNumber(reference.total_t_co2e) : null;
    const intensities = INTENSITY_KINDS.flatMap((kind) => {
        const value = intensityValue(reference?.[ASSESSMENT_INTENSITY[kind]]);
        return value !== null ? [{ kind, value }] : [];
    });
    const place = farm.city || farm.address_line1;
    const experts = (
        [
            ['agro', farm.expert_agro],
            ['crops', farm.expert_crops],
            ['dairy', farm.expert_dairy],
        ] as const
    ).filter(([, name]) => name);
    const years = tracking.dashboardYears;
    return (
        <ButtonBase
            component="div"
            role="link"
            onClick={() => navigate(`/farms/${farm.id}/show/program`)}
            sx={{ display: 'block', width: '100%', textAlign: 'left', p: 2, borderRadius: '14px', border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper', ...rowHover }}
        >
            <Box sx={FARM_GRID}>
                <Box sx={{ gridArea: 'farm', minWidth: 0 }}>
                    <Stack direction="row" alignItems="baseline" gap={1} sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 800, fontSize: 16, lineHeight: 1.35, minWidth: 0 }} noWrap>
                            {farm.name}
                        </Typography>
                        {tracking.isWithdrawn(farm) && <WithdrawnMark />}
                    </Stack>
                    <Typography variant="body2" color="text.secondary" noWrap>
                        {[tracking.producerName(farm.producer_id), place].filter(Boolean).join(' · ') || '—'}
                    </Typography>
                    <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ mt: 0.75 }}>
                        {farm.cooperative && <Chip size="small" label={`🤝 ${farm.cooperative}`} title={col('coop')} />}
                        {farm.client_type && <OptionValue list="client_types" code={farm.client_type} />}
                        {(farm.production_types ?? []).map((code) => (
                            <Chip
                                key={code}
                                size="small"
                                variant="outlined"
                                label={`${PRODUCTION_EMOJI[code as keyof typeof PRODUCTION_EMOJI] ?? ''} ${translate(`app.production_type.${code}`)}`.trim()}
                            />
                        ))}
                    </Stack>
                </Box>

                <Box sx={{ gridArea: 'reference', minWidth: 0 }}>
                    <Caption>
                        {reference ? translate('app.tracking.organized.reference_of', { year: reference.year }) : translate('app.tracking.organized.reference')}
                    </Caption>
                    {reference ? (
                        <>
                            <Typography sx={{ fontWeight: 800, fontSize: 18, lineHeight: 1.3, whiteSpace: 'nowrap' }}>
                                {referenceTotal !== null ? formatNumber(referenceTotal, locale, 0) : '—'}
                                <Unit>t CO₂e</Unit>
                            </Typography>
                            {intensities.map(({ kind, value }) => (
                                <Typography key={kind} variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                                    {formatNumber(value, locale, 2)} {translate(intensityUnit(kind))}
                                </Typography>
                            ))}
                            <Fact label={col('report')}>
                                <TriStateDot value={reference.report_status} />
                            </Fact>
                            {reference.collection_year != null && reference.collection_year !== reference.year && (
                                <Caption>{translate('app.tracking.organized.collected', { year: reference.collection_year })}</Caption>
                            )}
                        </>
                    ) : (
                        <Typography variant="body2" color="text.disabled">
                            {translate('app.tracking.organized.no_reference')}
                        </Typography>
                    )}
                </Box>

                <Box sx={{ gridArea: 'approach', minWidth: 0 }}>
                    <Caption>{col('plan')}</Caption>
                    <Box sx={{ typography: 'body2', fontWeight: 700 }}>
                        <TriStateDot value={farm.decarbonization_plan} />
                    </Box>
                    <Caption sx={{ mt: 0.75 }}>{col('practices')}</Caption>
                    <Box sx={{ typography: 'body2', fontWeight: 700 }}>
                        <TriStateDot value={farm.reduction_practices} />
                    </Box>
                    {practiceCount > 0 && <Caption>{translate('app.tracking.organized.practices_count', { smart_count: practiceCount })}</Caption>}
                </Box>

                <Box sx={{ gridArea: 'years', minWidth: 0 }}>
                    <Caption sx={{ display: { lg: 'none' } }}>{translate('app.tracking.group_project')}</Caption>
                    {years.length === 0 ? (
                        <Typography variant="body2" color="text.disabled">
                            {translate('app.tracking.organized.no_years')}
                        </Typography>
                    ) : (
                        <Box sx={strip}>
                            {years.map((year) => (
                                <AssessmentTile key={year} year={year} assessment={followUps.get(year)} reference={referenceTotal} />
                            ))}
                        </Box>
                    )}
                </Box>
            </Box>

            {(experts.length > 0 || farm.notes) && (
                <Stack
                    direction={{ xs: 'column', md: 'row' }}
                    gap={{ xs: 0.5, md: 3 }}
                    sx={{ mt: 1.5, pt: 1.25, borderTop: `1px dashed ${tokens.divider}`, typography: 'caption', color: 'text.secondary' }}
                >
                    {experts.length > 0 && (
                        <Box sx={{ flexShrink: 0 }}>
                            <Box component="span" sx={{ fontWeight: 700 }}>
                                {translate('app.tracking.group_experts')} :{' '}
                            </Box>
                            {experts.map(([key, name]) => `${col(key)} ${name}`).join(' · ')}
                        </Box>
                    )}
                    {farm.notes && (
                        <Box sx={{ minWidth: 0, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} title={farm.notes}>
                            💬 {farm.notes}
                        </Box>
                    )}
                </Stack>
            )}
        </ButtonBase>
    );
};

const FarmsOverview = ({ tracking }: { tracking: Tracking }) => {
    const translate = useTranslate();
    // `farms` are the cards (a withdrawn farm keeps its own, last and marked); `counted` is what the figures add up.
    const { farms, counted, dashboardYears: years } = tracking;
    const counts = useMemo(() => new Map(tracking.groups.map((group) => [String(group.farm.id), group.practices.length])), [tracking.groups]);
    const withReference = counted.filter((farm) => tracking.assessmentsOf(farm).reference);
    const reports = withReference.filter((farm) => tracking.assessmentsOf(farm).reference?.report_status === 'yes').length;
    const count = (key: 'decarbonization_plan' | 'reduction_practices', value: string) => counted.filter((farm) => farm[key] === value).length;
    const withPractices = counted.filter((farm) => counts.has(String(farm.id))).length;
    const withdrawn = farms.length - counted.length;
    const s = (key: string, options?: object) => translate(`app.tracking.organized.summary.${key}`, options);

    if (farms.length === 0) {
        return <Typography sx={{ p: 3, color: 'text.secondary' }}>{translate('app.tracking.empty')}</Typography>;
    }
    return (
        <Stack gap={1.25}>
            <Summary>
                <Figure
                    label={s('farms')}
                    value={counted.length}
                    hint={[s('with_practices', { smart_count: withPractices }), withdrawn > 0 && translate('app.projects.withdrawn_count', { smart_count: withdrawn })].filter(Boolean).join(' · ')}
                />
                <Figure label={s('references')} value={`${withReference.length} / ${counted.length}`} hint={s('reports', { smart_count: reports })} />
                <Figure label={s('plans')} value={count('decarbonization_plan', 'yes')} hint={s('pending', { count: count('decarbonization_plan', 'pending') })} />
                <Figure label={s('practices_flag')} value={count('reduction_practices', 'yes')} hint={s('pending', { count: count('reduction_practices', 'pending') })} />
            </Summary>
            <Legend
                items={[
                    <>
                        <span>{translate('app.tracking.organized.legend_report')}</span>
                        <StateKey states={['yes', 'pending', 'no']} />
                    </>,
                    <span>{translate('app.tracking.organized.legend_trend')}</span>,
                ]}
            />
            <HeaderRow
                grid={FARM_GRID}
                cells={[
                    { area: 'farm', label: translate('app.tracking.group_farm') },
                    { area: 'reference', label: translate('app.tracking.group_reference') },
                    { area: 'approach', label: translate('app.tracking.group_approach') },
                    {
                        area: 'years',
                        label: years.length > 0 ? `${translate('app.tracking.group_project')} · ${years[0]} – ${years[years.length - 1]}` : translate('app.tracking.group_project'),
                    },
                ]}
            />
            {farms.map((farm) => (
                <FarmCard key={farm.id} farm={farm} tracking={tracking} practiceCount={counts.get(String(farm.id)) ?? 0} />
            ))}
        </Stack>
    );
};

// The "Pratiques de réduction" sheet ------------------------------------------------------------------

const PRACTICE_GRID = {
    display: 'grid',
    columnGap: 2.5,
    rowGap: 1.25,
    alignItems: 'center',
    gridTemplateColumns: {
        xs: 'repeat(3, minmax(0, 1fr))',
        lg: 'minmax(0, 2.05fr) minmax(0, 0.95fr) minmax(0, 0.95fr) minmax(0, 2.85fr) minmax(0, 1.1fr)',
    },
    gridTemplateAreas: {
        xs: '"practice practice practice" "estimate support totals" "years years years"',
        lg: '"practice estimate support years totals"',
    },
} as const;

const Flag = ({ letter, label, value }: { letter: string; label: string; value: EligibilityState | null | undefined }) => (
    <Box component="span" title={label} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.3, fontSize: 11, fontWeight: 800, color: 'text.secondary' }}>
        {letter}
        <StateMark value={value} size={12} />
    </Box>
);

const PracticeYearTile = ({ practice, year }: { practice: FarmPractice; year: number }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    const row = practiceYear(practice, year);
    const eligibility = eligibilityOf(practice, year);
    const reduction = row?.reduction_t != null ? asNumber(row.reduction_t) : null;
    const share = row?.reduction_pct != null ? asNumber(row.reduction_pct) : null;
    const word = (value: string | null | undefined) => (value ? translate(`app.tri_state.${value}`) : '—');
    const na = eligibility === 'na';
    return (
        <Tile
            tone={eligibility ? TRI_STATE_COLORS[eligibility] : undefined}
            muted={na || !row}
            tooltip={
                <TooltipLines
                    title={String(year)}
                    lines={[
                        `${col('t')} : ${reduction !== null ? formatNumber(reduction, locale, 1) : '—'}${share !== null ? ` (${formatNumber(share, locale, 1)} %)` : ''}`,
                        `${col('proof')} : ${word(row?.proof_received)}`,
                        `${col('verified')} : ${word(row?.advisor_verified)}`,
                        `${col('eligible')} : ${word(eligibility)}`,
                    ]}
                />
            }
        >
            <TileYear year={year} mark={eligibility && <StateMark value={eligibility} size={15} />} />
            <Typography sx={{ fontWeight: 800, fontSize: 14, lineHeight: 1.4, whiteSpace: 'nowrap' }}>
                {na ? (
                    <Box component="span" sx={{ color: 'text.secondary' }}>
                        NA
                    </Box>
                ) : reduction !== null ? (
                    <>
                        {formatNumber(reduction, locale, 1)}
                        <Unit>t</Unit>
                    </>
                ) : (
                    <Dash />
                )}
            </Typography>
            {!na && (
                <Stack direction="row" gap={0.75} sx={{ mt: 0.25 }}>
                    <Flag letter={translate('app.tracking.organized.proof_short')} label={col('proof')} value={row?.proof_received} />
                    <Flag letter={translate('app.tracking.organized.verified_short')} label={col('verified')} value={row?.advisor_verified} />
                </Stack>
            )}
        </Tile>
    );
};

const PracticeLine = ({ practice, farm, years, onOpen }: { practice: FarmPractice; farm: Farm; years: number[]; onOpen?: (practice: FarmPractice) => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    const estimate = practice.estimated_reduction_t != null ? asNumber(practice.estimated_reduction_t) : null;
    const share = practice.estimated_reduction_pct != null ? asNumber(practice.estimated_reduction_pct) : null;
    const observed = observedTotal(practice);
    const estimated = estimatedTotal(practice);
    const when = [
        practice.planned_year ? translate('app.farm_practices.planned', { year: practice.planned_year }) : null,
        practice.implemented_year ? translate('app.farm_practices.implemented', { year: practice.implemented_year }) : null,
        practice.duration_years ? translate('app.farm_practices.years', { smart_count: practice.duration_years }) : null,
    ].filter(Boolean);
    const field = isFieldPractice(practice) && (practice.fields || practice.area_ha != null);
    return (
        <ButtonBase
            component="div"
            role="link"
            onClick={() => (onOpen ? onOpen(practice) : navigate(`/farms/${farm.id}/show/practices?practice=${practice.id}`))}
            sx={{ display: 'block', width: '100%', textAlign: 'left', px: 2, py: 1.5, borderTop: `1px solid ${tokens.divider}`, ...rowHover }}
        >
            <Box sx={{ ...PRACTICE_GRID, opacity: practice.status === 'abandoned' ? 0.7 : 1 }}>
                <Box sx={{ gridArea: 'practice', minWidth: 0 }}>
                    <PracticeChip practice={practice.practice} size="small" tooltip={false} />
                    <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" sx={{ mt: 0.75 }}>
                        <PracticeStatusChip status={practice.status} />
                        {when.length > 0 && (
                            <Typography variant="caption" color="text.secondary">
                                {when.join(' · ')}
                            </Typography>
                        )}
                    </Stack>
                    {field && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }} noWrap>
                            {col('fields')} : {practice.fields || '—'}
                            {practice.area_ha != null ? ` · ${formatNumber(asNumber(practice.area_ha), locale, 2)} ha` : ''}
                        </Typography>
                    )}
                </Box>

                <Box sx={{ gridArea: 'estimate', minWidth: 0 }}>
                    <Caption sx={{ display: { lg: 'none' } }}>{translate('app.farm_practices.estimated')}</Caption>
                    <Typography sx={{ fontWeight: 800, lineHeight: 1.35, whiteSpace: 'nowrap' }}>
                        {estimate !== null ? formatNumber(estimate, locale, 2) : '—'}
                        <Unit>{translate('app.units.t_co2e')}</Unit>
                    </Typography>
                    {share !== null && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                            {formatNumber(share, locale, 1)} %
                        </Typography>
                    )}
                    {/* The reduction of the intensity, per kg of corrected milk or of meat, when estimated. */}
                    {INTENSITY_KINDS.map((kind) => {
                        const cut = intensityValue(practice[PRACTICE_INTENSITY[kind]]);
                        return cut !== null ? (
                            <Typography key={kind} variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                                −{formatNumber(cut, locale, INTENSITY_DIGITS)} {translate(intensityUnit(kind))}
                            </Typography>
                        ) : null;
                    })}
                    {estimated > 0 && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                            {translate('app.tracking.organized.over_duration', { total: formatNumber(estimated, locale, 1) })}
                        </Typography>
                    )}
                </Box>

                <Box sx={{ gridArea: 'support', minWidth: 0 }}>
                    <Fact label={translate('app.tracking.organized.follow_up_short')}>
                        <TriStateDot value={practice.follow_up} />
                    </Fact>
                    <Fact label={col('cost')}>{practice.cost_level ? translate(`app.cost_level.${practice.cost_level}`) : <Dash />}</Fact>
                    <Fact label={col('subsidy')}>
                        <TriStateDot value={practice.subsidy} />
                    </Fact>
                </Box>

                <Box sx={{ gridArea: 'years', minWidth: 0 }}>
                    <Caption sx={{ display: { lg: 'none' } }}>{translate('app.tracking.organized.observed')}</Caption>
                    {years.length === 0 ? (
                        <Typography variant="body2" color="text.disabled">
                            {translate('app.tracking.organized.no_years')}
                        </Typography>
                    ) : (
                        <Box sx={strip}>
                            {years.map((year) => (
                                <PracticeYearTile key={year} practice={practice} year={year} />
                            ))}
                        </Box>
                    )}
                </Box>

                <Box sx={{ gridArea: 'totals', minWidth: 0 }}>
                    <Caption sx={{ display: { lg: 'none' } }}>{translate('app.tracking.organized.observed_vs_estimated')}</Caption>
                    <Typography sx={{ fontWeight: 800, lineHeight: 1.35, whiteSpace: 'nowrap' }}>
                        {formatNumber(observed, locale, 1)}
                        <Unit>/ {formatNumber(estimated, locale, 1)} t</Unit>
                    </Typography>
                    <Meter share={estimated > 0 ? observed / estimated : null} label={translate('app.tracking.organized.observed_vs_estimated')} />
                    <Fact label={translate('app.tracking.organized.performance_short')}>
                        <TriStateDot value={practice.performance_eligible} />
                    </Fact>
                </Box>
            </Box>
        </ButtonBase>
    );
};

/** The sheet's "<farm> - Total" row: the farm's sums and, in a project, its incentives year by year. */
const FarmTotalLine = ({ group, project, years }: { group: FarmGroup; project: Project | null; years: number[] }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const totals = practiceTotals(group.practices);
    const share = group.practices.reduce((sum, practice) => sum + asNumber(practice.estimated_reduction_pct), 0);
    const incentives = project ? farmIncentives(group.practices, project) : null;
    return (
        <Box sx={{ px: 2, py: 1.25, borderTop: `1px solid ${tokens.divider}`, bgcolor: tokens.surface }}>
            <Box sx={PRACTICE_GRID}>
                <Box sx={{ gridArea: 'practice', minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 800 }} noWrap>
                        {translate('app.tracking.farm_total', { farm: group.farm.name })}
                    </Typography>
                    {incentives && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {translate('app.farm_practices.adoption_incentive')} : <b>{formatMoney(incentives.adoption, locale)}</b> (
                            {translate('app.farm_practices.adoption_years', { smart_count: incentives.adoptionYears.length })})
                        </Typography>
                    )}
                    {/* Confirmed by a person at the end of the project: where it stands, a click from its calculation. */}
                    {incentives?.confirmable && incentives.performanceAmount > 0 && (
                        <Stack direction="row" alignItems="center" columnGap={0.75} rowGap={0.25} flexWrap="wrap" sx={{ typography: 'caption', color: 'text.secondary', mt: 0.25 }}>
                            <span>{translate('app.farm_practices.performance_incentive')} :</span>
                            <PerformancePill practices={group.practices} project={project} />
                        </Stack>
                    )}
                </Box>
                <Box sx={{ gridArea: 'estimate', minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 800, lineHeight: 1.35, whiteSpace: 'nowrap' }}>
                        {formatNumber(totals.yearly, locale, 1)}
                        <Unit>{translate('app.units.t_co2e')}</Unit>
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                        {formatNumber(share, locale, 1)} %
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                        {translate('app.tracking.organized.over_duration', { total: formatNumber(totals.estimated, locale, 1) })}
                    </Typography>
                </Box>
                <Box sx={{ gridArea: 'support' }} />
                <Box sx={{ gridArea: 'years', minWidth: 0 }}>
                    {incentives && years.length > 0 && (
                        <Box sx={strip}>
                            {years.map((year) => {
                                const paid = incentives.adoptionYears.includes(year);
                                return (
                                    <Tooltip
                                        key={year}
                                        arrow
                                        disableInteractive
                                        title={
                                            paid
                                                ? translate('app.tracking.organized.adoption_paid', { year, amount: formatMoney(incentives.adoptionAmount, locale) })
                                                : translate('app.tracking.organized.adoption_unpaid', { year })
                                        }
                                    >
                                        <Box
                                            sx={{
                                                flex: '1 1 0',
                                                minWidth: TILE_MIN,
                                                textAlign: 'center',
                                                typography: 'caption',
                                                fontWeight: 800,
                                                py: 0.25,
                                                borderRadius: '8px',
                                                color: paid ? 'success.dark' : 'text.disabled',
                                                bgcolor: paid ? (theme) => tint(theme.palette.success.main, 12, tokens.paper) : 'transparent',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            {paid ? formatMoney(incentives.adoptionAmount, locale) : '—'}
                                        </Box>
                                    </Tooltip>
                                );
                            })}
                        </Box>
                    )}
                </Box>
                <Box sx={{ gridArea: 'totals', minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 800, lineHeight: 1.35, whiteSpace: 'nowrap' }}>
                        {formatNumber(totals.observed, locale, 1)}
                        <Unit>/ {formatNumber(totals.estimated, locale, 1)} t</Unit>
                    </Typography>
                    <Meter share={totals.ratio} label={translate('app.tracking.organized.observed_vs_estimated')} />
                    {incentives && !incentives.confirmable && (
                        <Fact label={translate('app.tracking.organized.performance_short')}>{formatMoney(incentives.performance, locale)}</Fact>
                    )}
                </Box>
            </Box>
        </Box>
    );
};

const PracticesOverview = ({ tracking, onOpenPractice }: { tracking: Tracking; onOpenPractice?: (practice: FarmPractice) => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    const { groups, project, practiceYears: years } = tracking;
    const s = (key: string, options?: object) => translate(`app.tracking.organized.summary.${key}`, options);
    if (groups.length === 0) {
        return <Typography sx={{ p: 3, color: 'text.secondary' }}>{translate('app.tracking.empty')}</Typography>;
    }
    const all = groups.flatMap((group) => group.practices);
    const totals = practiceTotals(all);
    const statusCount = (status: string) => all.filter((practice) => practice.status === status).length;
    // What counts (adoption, and the performance incentives confirmed), and the performance still to confirm.
    const incentives = project ? addIncentives(groups.map((group) => farmIncentives(group.practices, project))) : null;
    return (
        <Stack gap={1.25}>
            <Summary>
                <Figure label={s('practices')} value={all.length} hint={s('in_farms', { smart_count: groups.length })} />
                <Figure
                    label={s('progress')}
                    value={`${statusCount('verified')} / ${all.length}`}
                    hint={s('progress_hint', { implemented: statusCount('implemented'), planned: statusCount('planned') + statusCount('in_progress') })}
                />
                <Figure
                    label={s('estimated')}
                    value={
                        <>
                            {formatNumber(totals.yearly, locale, 1)}
                            <Unit>{translate('app.units.t_co2e')}</Unit>
                        </>
                    }
                    hint={translate('app.tracking.organized.over_duration', { total: formatNumber(totals.estimated, locale, 1) })}
                />
                {incentives ? (
                    <Figure
                        label={s('incentives')}
                        value={formatMoney(incentives.adoption + incentives.performance, locale)}
                        hint={s(incentives.pending > 0 ? 'incentives_hint_pending' : 'incentives_hint', {
                            adoption: formatMoney(incentives.adoption, locale),
                            performance: formatMoney(incentives.performance, locale),
                            pending: formatMoney(incentives.pending, locale),
                        })}
                    />
                ) : (
                    <Figure
                        label={s('observed')}
                        value={
                            <>
                                {formatNumber(totals.observed, locale, 1)}
                                <Unit>t CO₂e</Unit>
                            </>
                        }
                        hint={totals.ratio !== null ? s('of_estimated', { share: formatPercent(totals.ratio, locale) }) : undefined}
                    />
                )}
            </Summary>
            <Legend
                items={[
                    <>
                        <span>{translate('app.tracking.organized.legend_eligibility')}</span>
                        <StateKey states={['yes', 'pending', 'no', 'na']} />
                    </>,
                    <span>{translate('app.tracking.organized.legend_flags')}</span>,
                ]}
            />
            <HeaderRow
                grid={PRACTICE_GRID}
                cells={[
                    { area: 'practice', label: translate('app.tracking.organized.practice') },
                    { area: 'estimate', label: translate('app.farm_practices.estimated') },
                    { area: 'support', label: translate('app.tracking.organized.support') },
                    {
                        area: 'years',
                        label: years.length > 0 ? translate('app.tracking.group_observed', { from: years[0], to: years[years.length - 1] }) : translate('app.tracking.organized.observed'),
                    },
                    { area: 'totals', label: translate('app.tracking.organized.observed_vs_estimated') },
                ]}
            />
            {groups.map((group) => (
                <Box key={group.farm.id} sx={{ border: `1px solid ${tokens.divider}`, borderRadius: '14px', overflow: 'hidden', bgcolor: 'background.paper' }}>
                    <ButtonBase
                        component="div"
                        role="link"
                        onClick={() => navigate(`/farms/${group.farm.id}/show/practices`)}
                        sx={{ display: 'flex', width: '100%', textAlign: 'left', justifyContent: 'flex-start', alignItems: 'baseline', gap: 1.25, flexWrap: 'wrap', px: 2, py: 1.25, ...rowHover }}
                    >
                        <Typography sx={{ fontWeight: 800, fontSize: 16 }}>{group.farm.name}</Typography>
                        <Typography variant="body2" color="text.secondary">
                            {[tracking.producerName(group.farm.producer_id), translate('app.tracking.organized.practices_count', { smart_count: group.practices.length })]
                                .filter(Boolean)
                                .join(' · ')}
                        </Typography>
                        {tracking.isWithdrawn(group.farm) && <WithdrawnMark />}
                    </ButtonBase>
                    {group.practices.map((practice) => (
                        <PracticeLine key={practice.id} practice={practice} farm={group.farm} years={years} onOpen={onOpenPractice} />
                    ))}
                    <FarmTotalLine group={group} project={project} years={years} />
                </Box>
            ))}
        </Stack>
    );
};

export const OrganizedView = ({
    tab,
    tracking,
    onOpenPractice,
}: {
    tab: 'dashboard' | 'practices';
    tracking: Tracking;
    /** Opens a practice over the page; without it, a click goes to the practice on its farm. */
    onOpenPractice?: (practice: FarmPractice) => void;
}) => (tab === 'dashboard' ? <FarmsOverview tracking={tracking} /> : <PracticesOverview tracking={tracking} onOpenPractice={onOpenPractice} />);
