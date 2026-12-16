import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Box, Button, IconButton, Stack, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { useLocaleState, useTranslate } from 'react-admin';
import { Link } from 'react-router-dom';
import {
    CaptionCell,
    Col,
    Faint,
    HeadLabel,
    Legend,
    PhoneDetail,
    PhoneList,
    PhoneRow,
    StateGlyph,
    StatGrid,
    StatTile,
    TableFrame,
    TooltipLines,
    widthOf,
} from '../common/DataTable';
import { TriStateDot } from '../common/fields';
import { useCompact } from '../compact/useCompact';
import { asNumber, type FarmPractice } from '../farmPractices/incentives';
import { PracticeStats, PracticesTable, type PracticeGroup } from '../farmPractices/PracticesTable';
import { formatNumber, formatPercent } from '../lib/format';
import { tokens } from '../theme';
import { WithdrawnMark } from '../program/EnrollmentStatus';
import { ASSESSMENT_INTENSITY, INTENSITY_KINDS, intensityKinds, intensityUnit, intensityValue } from '../program/intensity';
import type { Assessment, Farm, Tracking } from './data';
import { OptionValue } from '../orgLists/orgLists';

// "Vue simple" of Suivi du programme: each sheet as a table with the columns
// that matter for following the farms; a farm's line opens onto the rest of
// its row of the workbook, a practice's line opens the practice.

// Fits a 1280 px screen with the menu open; roomier from 1536 px.
const W = {
    reference: { xs: 100, xl: 116 },
    flag: { xs: 108, xl: 124 },
    year: { xs: 72, xl: 84 },
    open: 40,
    farm: 200,
};

const tonnes = (value: number | string | null | undefined, locale: string) => (value === null || value === undefined || value === '' ? null : formatNumber(asNumber(value), locale, 0));

/** A label and its value, side by side, in the details of a farm. */
const Pair = ({ label, children }: { label: string; children: ReactNode }) => (
    <>
        <Box component="dt" sx={{ color: 'text.secondary', fontSize: 12.5, fontWeight: 500, m: 0 }}>
            {label}
        </Box>
        <Box component="dd" sx={{ fontSize: 13.5, m: 0, minWidth: 0, wordBreak: 'break-word' }}>
            {children === null || children === undefined || children === '' ? <Faint /> : children}
        </Box>
    </>
);

const DetailGroup = ({ title, children }: { title: string; children: ReactNode }) => (
    <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: 'text.secondary', mb: 1 }}>{title}</Typography>
        <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'minmax(84px, max-content) minmax(0, 1fr)', columnGap: 1.5, rowGap: 0.75, alignItems: 'baseline' }}>
            {children}
        </Box>
    </Box>
);

/** An assessment (the reference, or a year's): the GHG report's state and the emissions; the rest on hover. */
const AssessmentCell = ({
    title,
    assessment,
    reference,
    strong,
}: {
    title: string;
    assessment: Assessment | undefined;
    /** The reference's emissions, to give a year's change; null for the reference itself. */
    reference: number | null;
    strong?: boolean;
}) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    if (!assessment) return <Faint />;
    const total = assessment.total_t_co2e != null ? asNumber(assessment.total_t_co2e) : null;
    const change = total !== null && reference ? (total - reference) / reference : null;
    // Per kg of corrected milk, per kg of meat: the ones entered.
    const intensities = INTENSITY_KINDS.flatMap((kind) => {
        const value = intensityValue(assessment[ASSESSMENT_INTENSITY[kind]]);
        return value !== null ? [`${formatNumber(value, locale, 2)} ${translate(intensityUnit(kind))}`] : [];
    });
    return (
        <Tooltip
            arrow
            placement="top"
            disableInteractive
            title={
                <TooltipLines
                    title={title}
                    lines={[
                        assessment.collection_year != null && `${col('collection_year')} : ${assessment.collection_year}`,
                        total !== null && `${formatNumber(total, locale, 0)} t CO₂e`,
                        change !== null && `${change <= 0 ? '▼' : '▲'} ${formatPercent(Math.abs(change), locale, 1)} ${translate('app.program.versus_reference')}`,
                        ...intensities,
                        `${col('report')} : ${assessment.report_status ? translate(`app.tri_state.${assessment.report_status}`) : '—'}`,
                    ]}
                />
            }
        >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, whiteSpace: 'nowrap', fontWeight: strong ? 600 : undefined }}>
                <StateGlyph value={assessment.report_status} size={15} />
                {total !== null ? formatNumber(total, locale, 0) : <Faint />}
            </Box>
        </Tooltip>
    );
};

/** The rest of a farm's row of the "Tableau de bord" sheet, under its line. */
const FarmDetails = ({ farm, tracking }: { farm: Farm; tracking: Tracking }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const phone = useCompact();
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    const d = (key: string) => translate(`app.tracking.simple.${key}`);
    const { reference, years: followUps } = tracking.assessmentsOf(farm);
    const referenceTotal = reference?.total_t_co2e != null ? asNumber(reference.total_t_co2e) : null;
    const filled = tracking.dashboardYears.filter((year) => followUps.has(year));
    const kinds = intensityKinds(farm.production_types, [reference, ...followUps.values()]);
    const rows: { label: string; value: (assessment: Assessment) => ReactNode }[] = [
        { label: col('collection_year'), value: (assessment) => assessment.collection_year ?? <Faint /> },
        { label: 't CO₂e', value: (assessment) => tonnes(assessment.total_t_co2e, locale) ?? <Faint /> },
        {
            label: d('versus_reference'),
            value: (assessment) => {
                const total = assessment.total_t_co2e != null ? asNumber(assessment.total_t_co2e) : null;
                if (total === null || !referenceTotal) return <Faint />;
                const change = (total - referenceTotal) / referenceTotal;
                return (
                    <Box component="span" sx={{ color: change <= 0 ? 'success.main' : 'error.main', fontWeight: 600 }}>
                        {change <= 0 ? '▼' : '▲'} {formatPercent(Math.abs(change), locale, 1)}
                    </Box>
                );
            },
        },
        ...kinds.map((kind) => ({
            label: translate(intensityUnit(kind)),
            value: (assessment: Assessment) => {
                const value = intensityValue(assessment[ASSESSMENT_INTENSITY[kind]]);
                return value !== null ? formatNumber(value, locale, 2) : <Faint />;
            },
        })),
        { label: col('report'), value: (assessment) => <TriStateDot value={assessment.report_status} /> },
    ];
    return (
        <Box sx={{ px: { xs: 2, md: 3 }, py: 2.25, pl: { md: 6 } }}>
            <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' } }}>
                <DetailGroup title={d('details_farm')}>
                    <Pair label={col('producer')}>{tracking.producerName(farm.producer_id)}</Pair>
                    <Pair label={col('address')}>{[farm.address_line1, farm.city].filter(Boolean).join(', ')}</Pair>
                    <Pair label={col('activity')}>{(farm.production_types ?? []).map((code) => translate(`app.production_type.${code}`)).join(', ')}</Pair>
                    <Pair label={col('coop')}>{farm.cooperative}</Pair>
                    <Pair label={col('client_type')}>{farm.client_type ? <OptionValue list="client_types" code={farm.client_type} /> : null}</Pair>
                </DetailGroup>
                <DetailGroup title={translate('app.tracking.group_experts')}>
                    <Pair label={col('agro')}>{farm.expert_agro}</Pair>
                    <Pair label={col('crops')}>{farm.expert_crops}</Pair>
                    <Pair label={col('dairy')}>{farm.expert_dairy}</Pair>
                </DetailGroup>
                <DetailGroup title={d('reference')}>
                    {reference ? (
                        <>
                            <Pair label={col('reference_year')}>{reference.year}</Pair>
                            <Pair label={col('collection_year')}>{reference.collection_year}</Pair>
                            <Pair label="t CO₂e">{tonnes(reference.total_t_co2e, locale)}</Pair>
                            {kinds.map((kind) => {
                                const value = intensityValue(reference[ASSESSMENT_INTENSITY[kind]]);
                                return (
                                    <Pair key={kind} label={translate(intensityUnit(kind))}>
                                        {value !== null ? formatNumber(value, locale, 2) : null}
                                    </Pair>
                                );
                            })}
                            <Pair label={col('report')}>
                                <TriStateDot value={reference.report_status} />
                            </Pair>
                        </>
                    ) : (
                        <Typography sx={{ gridColumn: '1 / -1', fontSize: 13.5, color: 'text.secondary' }}>{translate('app.tracking.organized.no_reference')}</Typography>
                    )}
                </DetailGroup>
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: 'text.secondary', mb: 1 }}>
                        {col('comments')}
                    </Typography>
                    <Typography sx={{ fontSize: 13.5, whiteSpace: 'pre-wrap', color: farm.notes ? 'text.primary' : 'text.secondary' }}>{farm.notes || d('no_comments')}</Typography>
                </Box>
            </Box>

            <Box sx={{ mt: 2.5 }}>
                <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: 'text.secondary', mb: 1 }}>
                    {d('details_years')}
                </Typography>
                {filled.length === 0 ? (
                    <Typography sx={{ fontSize: 13.5, color: 'text.secondary' }}>{d('no_followups')}</Typography>
                ) : phone ? (
                    // A phone: each year's figures on their own lines, nothing to scroll sideways.
                    <Stack gap={1.25}>
                        {filled.map((year) => (
                            <DetailGroup key={year} title={String(year)}>
                                {rows.map((row) => (
                                    <Pair key={row.label} label={row.label}>
                                        {row.value(followUps.get(year)!)}
                                    </Pair>
                                ))}
                            </DetailGroup>
                        ))}
                    </Stack>
                ) : (
                    <Box sx={{ overflowX: 'auto' }}>
                        <Box
                            component="table"
                            sx={{
                                borderCollapse: 'collapse',
                                fontSize: 13.5,
                                fontVariantNumeric: 'tabular-nums',
                                '& th, & td': { px: 1.5, py: 0.6, textAlign: 'right', whiteSpace: 'nowrap', borderBottom: `1px solid ${tokens.divider}` },
                                '& th': { fontSize: 12.5, fontWeight: 600, color: 'text.secondary' },
                                '& th:first-of-type': { textAlign: 'left', pl: 0 },
                                '& tbody tr:last-of-type > *': { borderBottom: 0 },
                            }}
                        >
                            <thead>
                                <tr>
                                    <th />
                                    {filled.map((year) => (
                                        <th key={year}>{year}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.label}>
                                        <Box component="th" scope="row" sx={{ fontWeight: '500 !important' }}>
                                            {row.label}
                                        </Box>
                                        {filled.map((year) => (
                                            <td key={year}>{row.value(followUps.get(year)!)}</td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </Box>
                    </Box>
                )}
            </Box>

            <Stack direction="row" justifyContent="flex-end" sx={{ mt: 1.5 }}>
                <Button component={Link} to={`/farms/${farm.id}/show/program`} size="small" endIcon={<ArrowForwardRoundedIcon />}>
                    {d('open_farm')}
                </Button>
            </Stack>
        </Box>
    );
};

/** The "Tableau de bord" sheet: one line per farm, its details below it on demand. */
const FarmsTable = ({ tracking }: { tracking: Tracking }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const phone = useCompact();
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
    // `farms` are the lines (a withdrawn farm keeps its own, last and marked); `counted` is what the figures add up.
    const { farms, counted, dashboardYears: years } = tracking;
    const counts = useMemo(() => new Map(tracking.groups.map((group) => [String(group.farm.id), group.practices.length])), [tracking.groups]);
    const s = (key: string, options?: object) => translate(`app.tracking.organized.summary.${key}`, options);
    const d = (key: string, options?: object) => translate(`app.tracking.simple.${key}`, options);
    const withReference = counted.filter((farm) => tracking.assessmentsOf(farm).reference);
    const reports = withReference.filter((farm) => tracking.assessmentsOf(farm).reference?.report_status === 'yes').length;
    const count = (key: 'decarbonization_plan' | 'reduction_practices', value: string) => counted.filter((farm) => farm[key] === value).length;
    const withPractices = counted.filter((farm) => counts.has(String(farm.id))).length;
    const withdrawn = farms.length - counted.length;
    const widths = [W.reference, W.flag, W.flag, ...years.map(() => W.year), W.open];
    const columns = widths.length + 1;
    const toggle = (id: string) =>
        setExpanded((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    if (farms.length === 0) {
        return <Typography sx={{ p: 3, color: 'text.secondary' }}>{translate('app.tracking.empty')}</Typography>;
    }
    return (
        <Stack gap={1.5}>
            <StatGrid>
                <StatTile
                    label={s('farms')}
                    value={counted.length}
                    hint={[s('with_practices', { smart_count: withPractices }), withdrawn > 0 && translate('app.projects.withdrawn_count', { smart_count: withdrawn })].filter(Boolean).join(' · ')}
                />
                <StatTile label={s('references')} value={`${withReference.length} / ${counted.length}`} hint={s('reports', { smart_count: reports })} />
                <StatTile label={s('plans')} value={count('decarbonization_plan', 'yes')} hint={s('pending', { count: count('decarbonization_plan', 'pending') })} />
                <StatTile label={s('practices_flag')} value={count('reduction_practices', 'yes')} hint={s('pending', { count: count('reduction_practices', 'pending') })} />
            </StatGrid>
            <Stack gap={1}>
                <Legend>
                    <span>{d('legend')}</span>
                    {(['yes', 'pending', 'no'] as const).map((state) => (
                        <span key={state}>
                            <StateGlyph value={state} size={15} />
                            {translate(`app.tri_state.${state}`)}
                        </span>
                    ))}
                    {!phone && <span>{d('legend_hover')}</span>}
                </Legend>
                {phone ? (
                    <PhoneList>
                        {farms.map((farm) => {
                            const id = String(farm.id);
                            const open = expanded.has(id);
                            const { reference, years: followUps } = tracking.assessmentsOf(farm);
                            const referenceTotal = reference?.total_t_co2e != null ? asNumber(reference.total_t_co2e) : null;
                            const practiceCount = counts.get(id) ?? 0;
                            const place = farm.city || farm.address_line1;
                            const filled = years.filter((year) => followUps.has(year));
                            return (
                                <Fragment key={id}>
                                    <PhoneRow
                                        onClick={() => toggle(id)}
                                        main={
                                            <Box sx={{ minWidth: 0 }}>
                                                <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}>
                                                    <Typography sx={{ fontWeight: 650, fontSize: 15 }} noWrap>
                                                        {farm.name}
                                                    </Typography>
                                                    {tracking.isWithdrawn(farm) && <WithdrawnMark />}
                                                    {farm.notes && <ChatBubbleOutlineIcon aria-label={translate('app.tracking.col.comments')} sx={{ fontSize: 14, color: 'text.secondary', flexShrink: 0 }} />}
                                                </Stack>
                                                <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>
                                                    {[tracking.producerName(farm.producer_id), place].filter(Boolean).join(' · ') || '—'}
                                                </Typography>
                                            </Box>
                                        }
                                        details={
                                            <>
                                                <PhoneDetail label={d('reference_col')}>
                                                    {reference ? (
                                                        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                            <StateGlyph value={reference.report_status} size={14} />
                                                            {tonnes(reference.total_t_co2e, locale) ?? '—'} t · {reference.year}
                                                        </Box>
                                                    ) : (
                                                        <Faint />
                                                    )}
                                                </PhoneDetail>
                                                <PhoneDetail label={d('plan')}>
                                                    <TriStateDot value={farm.decarbonization_plan} />
                                                </PhoneDetail>
                                                <PhoneDetail label={d('practices')}>
                                                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                        <TriStateDot value={farm.reduction_practices} />
                                                        {practiceCount > 0 && <span>({practiceCount})</span>}
                                                    </Box>
                                                </PhoneDetail>
                                                {filled.map((year) => {
                                                    const assessment = followUps.get(year);
                                                    const total = assessment?.total_t_co2e != null ? asNumber(assessment.total_t_co2e) : null;
                                                    const change = total !== null && referenceTotal ? (total - referenceTotal) / referenceTotal : null;
                                                    return (
                                                        <PhoneDetail key={year} label={String(year)}>
                                                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                                <StateGlyph value={assessment?.report_status} size={14} />
                                                                {total !== null ? `${formatNumber(total, locale, 0)} t` : '—'}
                                                                {change !== null && (
                                                                    <Box component="span" sx={{ color: change <= 0 ? 'success.main' : 'error.main', fontWeight: 600 }}>
                                                                        {change <= 0 ? '▼' : '▲'}
                                                                        {formatPercent(Math.abs(change), locale, 1)}
                                                                    </Box>
                                                                )}
                                                            </Box>
                                                        </PhoneDetail>
                                                    );
                                                })}
                                            </>
                                        }
                                        end={
                                            <IconButton
                                                size="small"
                                                aria-expanded={open}
                                                aria-label={d(open ? 'hide_details' : 'show_details', { name: farm.name })}
                                                sx={{ color: 'text.secondary' }}
                                            >
                                                <ExpandMoreRoundedIcon sx={{ transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : 'none' }} />
                                            </IconButton>
                                        }
                                    />
                                    {open && (
                                        <Box sx={{ bgcolor: tokens.surface }}>
                                            <FarmDetails farm={farm} tracking={tracking} />
                                        </Box>
                                    )}
                                </Fragment>
                            );
                        })}
                    </PhoneList>
                ) : (
                    <TableFrame minWidth={widthOf(widths) + W.farm}>
                        <colgroup>
                            <Col />
                            {widths.map((width, index) => (
                                <Col key={index} width={width} />
                            ))}
                        </colgroup>
                        <TableHead>
                            <TableRow>
                                <CaptionCell colSpan={2} />
                                <CaptionCell colSpan={2} label={translate('app.tracking.group_approach')} />
                                {years.length > 0 && <CaptionCell colSpan={years.length} label={d('years_caption')} unit="t CO₂e" />}
                                <CaptionCell />
                            </TableRow>
                            <TableRow>
                                <TableCell className="pinned">
                                    <HeadLabel label={translate('app.tracking.col.farm')} />
                                </TableCell>
                                <TableCell className="num">
                                    <HeadLabel label={d('reference_col')} unit="t CO₂e" title={translate('app.tracking.group_reference')} />
                                </TableCell>
                                <TableCell>
                                    <HeadLabel label={d('plan')} title={translate('app.tracking.col.plan')} />
                                </TableCell>
                                <TableCell>
                                    <HeadLabel label={d('practices')} title={translate('app.tracking.col.practices')} />
                                </TableCell>
                                {years.map((year) => (
                                    <TableCell key={year} className="num">
                                        {year}
                                    </TableCell>
                                ))}
                                <TableCell />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {farms.map((farm) => {
                                const id = String(farm.id);
                                const open = expanded.has(id);
                                const { reference, years: followUps } = tracking.assessmentsOf(farm);
                                const referenceTotal = reference?.total_t_co2e != null ? asNumber(reference.total_t_co2e) : null;
                                const practiceCount = counts.get(id) ?? 0;
                                const place = farm.city || farm.address_line1;
                                return (
                                    <Fragment key={id}>
                                        <TableRow
                                            onClick={() => toggle(id)}
                                            sx={{
                                                bgcolor: open ? tokens.surface : 'background.paper',
                                                cursor: 'pointer',
                                                '&:hover, &:focus-within': { bgcolor: tokens.surface },
                                                '& > .MuiTableCell-root': open ? { borderBottomColor: 'transparent' } : undefined,
                                            }}
                                        >
                                            <TableCell className="pinned">
                                                <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
                                                    <IconButton
                                                        size="small"
                                                        aria-expanded={open}
                                                        aria-label={d(open ? 'hide_details' : 'show_details', { name: farm.name })}
                                                        sx={{ m: -0.5, color: 'text.secondary' }}
                                                    >
                                                        <ExpandMoreRoundedIcon fontSize="small" sx={{ transition: 'transform 0.15s', transform: open ? 'none' : 'rotate(-90deg)' }} />
                                                    </IconButton>
                                                    <Box sx={{ minWidth: 0 }}>
                                                        <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}>
                                                            <Box component="span" sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                {farm.name}
                                                            </Box>
                                                            {tracking.isWithdrawn(farm) && <WithdrawnMark />}
                                                            {farm.notes && (
                                                                <Tooltip title={farm.notes} arrow disableInteractive>
                                                                    <ChatBubbleOutlineIcon aria-label={translate('app.tracking.col.comments')} sx={{ fontSize: 14, color: 'text.secondary', flexShrink: 0 }} />
                                                                </Tooltip>
                                                            )}
                                                        </Stack>
                                                        <Box sx={{ fontSize: 12.5, fontWeight: 400, color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                            {[tracking.producerName(farm.producer_id), place].filter(Boolean).join(' · ') || '—'}
                                                        </Box>
                                                    </Box>
                                                </Stack>
                                            </TableCell>
                                            <TableCell className="num">
                                                {reference ? (
                                                    <>
                                                        <AssessmentCell
                                                            title={translate('app.tracking.organized.reference_of', { year: reference.year })}
                                                            assessment={reference}
                                                            reference={null}
                                                            strong
                                                        />
                                                        <Box sx={{ fontSize: 12.5, fontWeight: 400, color: 'text.secondary' }}>{reference.year}</Box>
                                                    </>
                                                ) : (
                                                    <Faint />
                                                )}
                                            </TableCell>
                                            <TableCell sx={{ fontSize: '13.5px !important' }}>
                                                <TriStateDot value={farm.decarbonization_plan} />
                                            </TableCell>
                                            <TableCell sx={{ fontSize: '13.5px !important' }}>
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap' }}>
                                                    <TriStateDot value={farm.reduction_practices} />
                                                    {practiceCount > 0 && (
                                                        <Box
                                                            component="span"
                                                            title={translate('app.tracking.organized.practices_count', { smart_count: practiceCount })}
                                                            sx={{ color: 'text.secondary', fontWeight: 400 }}
                                                        >
                                                            ({practiceCount})
                                                        </Box>
                                                    )}
                                                </Box>
                                            </TableCell>
                                            {years.map((year) => (
                                                <TableCell key={year} className="num" sx={{ px: '8px !important' }}>
                                                    <AssessmentCell
                                                        title={translate('app.tracking.organized.assessment_of', { year })}
                                                        assessment={followUps.get(year)}
                                                        reference={referenceTotal}
                                                    />
                                                </TableCell>
                                            ))}
                                            <TableCell sx={{ px: '4px !important', textAlign: 'center' }}>
                                                <Tooltip title={d('open_farm')} disableInteractive>
                                                    <IconButton
                                                        size="small"
                                                        component={Link}
                                                        to={`/farms/${farm.id}/show/program`}
                                                        aria-label={`${d('open_farm')} ${farm.name}`}
                                                        onClick={(event) => event.stopPropagation()}
                                                        sx={{ color: 'text.secondary' }}
                                                    >
                                                        <ArrowForwardRoundedIcon fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                            </TableCell>
                                        </TableRow>
                                        {open && (
                                            <TableRow sx={{ bgcolor: tokens.surface }}>
                                                <TableCell colSpan={columns} sx={{ p: '0 !important' }}>
                                                    <FarmDetails farm={farm} tracking={tracking} />
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </Fragment>
                                );
                            })}
                        </TableBody>
                    </TableFrame>
                )}
            </Stack>
        </Stack>
    );
};

/** The "Pratiques de réduction" sheet: the practices table, one group per farm. */
const PracticesSheet = ({ tracking, onOpenPractice }: { tracking: Tracking; onOpenPractice: (practice: FarmPractice) => void }) => {
    const translate = useTranslate();
    const groups: PracticeGroup[] = tracking.groups.map((group) => ({
        id: String(group.farm.id),
        title: group.farm.name,
        subtitle: [tracking.producerName(group.farm.producer_id), tracking.isWithdrawn(group.farm) && translate('app.enrollment_status.withdrawn')].filter(Boolean).join(' · '),
        to: `/farms/${group.farm.id}/show/practices`,
        toLabel: translate('app.tracking.simple.open_farm'),
        practices: group.practices,
        project: tracking.project,
    }));
    if (groups.length === 0) {
        return <Typography sx={{ p: 3, color: 'text.secondary' }}>{translate('app.tracking.empty')}</Typography>;
    }
    return (
        <Stack gap={1.5}>
            <PracticeStats groups={groups} />
            <PracticesTable groups={groups} years={tracking.practiceYears} onOpen={onOpenPractice} />
        </Stack>
    );
};

export const SimpleView = ({
    tab,
    tracking,
    onOpenPractice,
}: {
    tab: 'dashboard' | 'practices';
    tracking: Tracking;
    onOpenPractice: (practice: FarmPractice) => void;
}) => (tab === 'dashboard' ? <FarmsTable tracking={tracking} /> : <PracticesSheet tracking={tracking} onOpenPractice={onOpenPractice} />);
