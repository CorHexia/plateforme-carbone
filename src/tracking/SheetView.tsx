import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { useLocaleState, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { useOrgList } from '../orgLists/orgLists';
import { TriStateDot } from '../common/fields';
import { asNumber, estimatedTotal, farmIncentives, observedTotal, type FarmPractice } from '../farmPractices/incentives';
import { PracticeStatusChip } from '../farmPractices/parts';
import { formatDate, formatMoney, formatNumber } from '../lib/format';
import { PracticeChip } from '../practices/PracticeChip';
import { WithdrawnMark } from '../program/EnrollmentStatus';
import { ASSESSMENT_INTENSITY, INTENSITY_DIGITS, PRACTICE_INTENSITY, intensityKindsOf, intensityValue, type IntensityKind } from '../program/intensity';
import { tint, tokens } from '../theme';
import { eligibilityOf, isFieldPractice, practiceYear, type Farm, type Tracking } from './data';

type Cell = { text?: string; node?: ReactNode; align?: 'right' };
type Column<Row> = { key: string; label: string; group: string; render: (row: Row) => Cell; minWidth?: number };

/** A table with the workbook's two header rows (groups, then columns) and the first column pinned. */
const WideTable = <Row,>({
    columns,
    rows,
    rowKey,
    onRowClick,
    isTotal,
    empty,
}: {
    columns: Column<Row>[];
    rows: Row[];
    rowKey: (row: Row) => string;
    onRowClick?: (row: Row) => void;
    isTotal?: (row: Row) => boolean;
    empty: string;
}) => {
    const groups: { label: string; span: number }[] = [];
    for (const column of columns) {
        const last = groups[groups.length - 1];
        if (last && last.label === column.group) last.span += 1;
        else groups.push({ label: column.group, span: 1 });
    }
    const pinned = { position: 'sticky' as const, left: 0, zIndex: 1 };
    return (
        <Box sx={{ overflow: 'auto', maxHeight: 'calc(100vh - 290px)', border: `1px solid ${tokens.divider}`, borderRadius: 2.5, bgcolor: 'background.paper' }}>
            <Box component="table" sx={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: '100%', fontSize: 13.5 }}>
                <Box component="thead" sx={{ position: 'sticky', top: 0, zIndex: 2 }}>
                    <tr>
                        {groups.map((group, index) => (
                            <Box
                                component="th"
                                key={`${group.label}-${index}`}
                                colSpan={group.span}
                                sx={{
                                    ...(index === 0 ? { ...pinned, zIndex: 3 } : {}),
                                    px: 1.25,
                                    py: 0.75,
                                    textAlign: 'left',
                                    whiteSpace: 'nowrap',
                                    fontWeight: 800,
                                    bgcolor: tokens.surfaceSunken,
                                    borderBottom: `1px solid ${tokens.divider}`,
                                    borderLeft: index === 0 ? 0 : `2px solid ${tokens.border}`,
                                }}
                            >
                                {group.label}
                            </Box>
                        ))}
                    </tr>
                    <tr>
                        {columns.map((column, index) => (
                            <Box
                                component="th"
                                key={column.key}
                                sx={{
                                    ...(index === 0 ? { ...pinned, zIndex: 3 } : {}),
                                    px: 1.25,
                                    py: 0.75,
                                    textAlign: 'left',
                                    fontWeight: 700,
                                    color: 'text.secondary',
                                    bgcolor: tokens.surface,
                                    borderBottom: `1px solid ${tokens.divider}`,
                                    minWidth: column.minWidth ?? 90,
                                    verticalAlign: 'bottom',
                                }}
                            >
                                {column.label}
                            </Box>
                        ))}
                    </tr>
                </Box>
                <tbody>
                    {rows.length === 0 && (
                        <tr>
                            <Box component="td" colSpan={columns.length} sx={{ p: 3, color: 'text.secondary' }}>
                                {empty}
                            </Box>
                        </tr>
                    )}
                    {rows.map((row) => {
                        const total = isTotal?.(row) ?? false;
                        return (
                            <Box
                                component="tr"
                                key={rowKey(row)}
                                onClick={onRowClick ? () => onRowClick(row) : undefined}
                                sx={{
                                    cursor: onRowClick ? 'pointer' : 'default',
                                    '& td': { bgcolor: total ? tokens.surface : 'background.paper', fontWeight: total ? 800 : 500 },
                                    '&:hover td': { bgcolor: total ? tokens.surface : tint(tokens.primary, 4, tokens.paper) },
                                }}
                            >
                                {columns.map((column, index) => {
                                    const cell = column.render(row);
                                    return (
                                        <Box
                                            component="td"
                                            key={column.key}
                                            sx={{
                                                ...(index === 0 ? pinned : {}),
                                                px: 1.25,
                                                py: 0.9,
                                                borderBottom: `1px solid ${tokens.divider}`,
                                                textAlign: cell.align ?? 'left',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            {cell.node ?? (cell.text || <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>)}
                                        </Box>
                                    );
                                })}
                            </Box>
                        );
                    })}
                </tbody>
            </Box>
        </Box>
    );
};

type PracticeRow = { kind: 'practice'; practice: FarmPractice; farm: Farm } | { kind: 'total'; farm: Farm; practices: FarmPractice[] };

/**
 * The workbook's sheets as they are, one column per cell of the file: what
 * people used to Excel know, at the price of scrolling sideways.
 */
export const SheetView = ({
    tab,
    tracking,
    onOpenPractice,
}: {
    tab: 'dashboard' | 'practices';
    tracking: Tracking;
    /** Opens a practice over the page; without it, a click goes to the practice on its farm. */
    onOpenPractice?: (practice: FarmPractice) => void;
}) => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const [locale] = useLocaleState();
    const clientTypes = useOrgList('client_types');
    const { project, producerName, assessmentsOf } = tracking;

    const tri = (value: string | null | undefined): Cell => ({ node: value ? <TriStateDot value={value} /> : undefined });
    const num = (value: number | string | null | undefined, digits = 1): Cell => ({
        text: value === null || value === undefined || value === '' ? '' : formatNumber(asNumber(value), locale, digits),
        align: 'right',
    });
    const text = (value: string | number | null | undefined): Cell => ({ text: value === null || value === undefined ? '' : String(value) });
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    const yearLabel = (key: string, year: number) => translate('app.tracking.col.year_suffix', { label: col(key), year });
    // The workbook's "kg CO2eq/kg lait", and "kg CO2eq/kg viande" when beef farms are followed.
    const intensityKey = (kind: IntensityKind) => (kind === 'milk' ? 'intensity' : 'intensity_meat');

    if (tab === 'dashboard') {
        const years = tracking.dashboardYears;
        const g = {
            farm: translate('app.tracking.group_farm'),
            experts: translate('app.tracking.group_experts'),
            reference: translate('app.tracking.group_reference'),
            approach: translate('app.tracking.group_approach'),
            project: translate('app.tracking.group_project'),
        };
        const reference = (farm: Farm) => assessmentsOf(farm).reference;
        const followUp = (farm: Farm, year: number) => assessmentsOf(farm).years.get(year);
        const kinds = intensityKindsOf(
            tracking.farms,
            tracking.farms.flatMap((farm) => [reference(farm), ...assessmentsOf(farm).years.values()]),
        );
        const columns: Column<Farm>[] = [
            {
                key: 'farm',
                label: col('farm'),
                group: g.farm,
                minWidth: 180,
                // A withdrawn farm keeps its row, after the others and marked.
                render: (farm) => ({
                    node: (
                        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 1 }}>
                            <Box component="span" sx={{ fontWeight: 800 }}>
                                {farm.name}
                            </Box>
                            {tracking.isWithdrawn(farm) && <WithdrawnMark />}
                        </Box>
                    ),
                }),
            },
            { key: 'producer', label: col('producer'), group: g.farm, minWidth: 150, render: (farm) => text(producerName(farm.producer_id)) },
            { key: 'address', label: col('address'), group: g.farm, minWidth: 160, render: (farm) => text([farm.address_line1, farm.city].filter(Boolean).join(', ')) },
            {
                key: 'activity',
                label: col('activity'),
                group: g.farm,
                render: (farm) => text((farm.production_types ?? []).map((code) => translate(`app.production_type.${code}`)).join(', ')),
            },
            { key: 'coop', label: col('coop'), group: g.farm, render: (farm) => text(farm.cooperative) },
            { key: 'agro', label: col('agro'), group: g.experts, minWidth: 130, render: (farm) => text(farm.expert_agro) },
            { key: 'crops', label: col('crops'), group: g.experts, minWidth: 130, render: (farm) => text(farm.expert_crops) },
            { key: 'dairy', label: col('dairy'), group: g.experts, minWidth: 130, render: (farm) => text(farm.expert_dairy) },
            { key: 'client', label: col('client_type'), group: g.farm, minWidth: 150, render: (farm) => text(clientTypes.label(farm.client_type)) },
            { key: 'ref_year', label: col('reference_year'), group: g.reference, render: (farm) => text(reference(farm)?.year) },
            { key: 'ref_collection', label: col('collection_year'), group: g.reference, render: (farm) => text(reference(farm)?.collection_year) },
            { key: 'ref_t', label: col('t'), group: g.reference, render: (farm) => num(reference(farm)?.total_t_co2e, 0) },
            ...kinds.map(
                (kind): Column<Farm> => ({
                    key: `ref_${intensityKey(kind)}`,
                    label: col(intensityKey(kind)),
                    group: g.reference,
                    render: (farm) => num(reference(farm)?.[ASSESSMENT_INTENSITY[kind]], 2),
                }),
            ),
            { key: 'ref_report', label: col('report'), group: g.reference, render: (farm) => tri(reference(farm)?.report_status) },
            { key: 'plan', label: col('plan'), group: g.approach, render: (farm) => tri(farm.decarbonization_plan) },
            { key: 'practices', label: col('practices'), group: g.approach, render: (farm) => tri(farm.reduction_practices) },
            ...years.flatMap((year): Column<Farm>[] => [
                {
                    key: `y${year}_collection`,
                    label: translate('app.tracking.col.collection_year_of', { year }),
                    group: g.project,
                    render: (farm) => text(followUp(farm, year)?.collection_year),
                },
                { key: `y${year}_t`, label: yearLabel('t', year), group: g.project, render: (farm) => num(followUp(farm, year)?.total_t_co2e, 0) },
                ...kinds.map(
                    (kind): Column<Farm> => ({
                        key: `y${year}_${intensityKey(kind)}`,
                        label: yearLabel(intensityKey(kind), year),
                        group: g.project,
                        render: (farm) => num(followUp(farm, year)?.[ASSESSMENT_INTENSITY[kind]], 2),
                    }),
                ),
                { key: `y${year}_report`, label: yearLabel('report', year), group: g.project, render: (farm) => tri(followUp(farm, year)?.report_status) },
            ]),
            { key: 'comments', label: col('comments'), group: col('comments'), minWidth: 240, render: (farm) => text(farm.notes) },
        ];
        return (
            <WideTable
                columns={columns}
                rows={tracking.farms}
                rowKey={(farm) => String(farm.id)}
                onRowClick={(farm) => navigate(`/farms/${farm.id}/show/program`)}
                empty={translate('app.tracking.empty')}
            />
        );
    }

    const years = tracking.practiceYears;
    const rows: PracticeRow[] = tracking.groups.flatMap(({ farm, practices }) => [
        ...practices.map((practice) => ({ kind: 'practice' as const, practice, farm })),
        { kind: 'total' as const, farm, practices },
    ]);
    const p = {
        practice: translate('app.tracking.group_practice'),
        estimated: translate('app.tracking.group_estimated'),
        support: translate('app.tracking.group_support'),
        observed:
            years.length > 0
                ? translate('app.tracking.group_observed', { from: years[0], to: years[years.length - 1] })
                : translate('app.tracking.group_observed_none'),
        totals: translate('app.tracking.group_totals'),
    };
    const forPractice = (render: (practice: FarmPractice) => Cell) => (row: PracticeRow): Cell => (row.kind === 'practice' ? render(row.practice) : {});
    // Whether performance incentives are confirmed by a person here (the database keeps confirmations).
    const confirmable = Boolean(project) && tracking.groups.some((group) => farmIncentives(group.practices, project).confirmable);
    // Beside t CO2 eq and %: the estimated reduction of the intensity, per kg of milk and of meat.
    const practiceKinds = intensityKindsOf(
        tracking.groups.map((group) => group.farm),
        tracking.groups.flatMap((group) => group.practices),
        PRACTICE_INTENSITY,
    );
    const columns: Column<PracticeRow>[] = [
        {
            key: 'farm',
            label: col('farm'),
            group: p.practice,
            minWidth: 190,
            render: (row) =>
                row.kind === 'total'
                    ? { text: translate('app.tracking.farm_total', { farm: row.farm.name }) }
                    : { node: <Box component="span" sx={{ fontWeight: 700 }}>{row.farm.name}</Box> },
        },
        { key: 'producer', label: col('producer'), group: p.practice, render: forPractice((practice) => text(producerName(practice.producer_id))) },
        {
            key: 'practice',
            label: col('practice'),
            group: p.practice,
            minWidth: 260,
            render: forPractice((practice) => ({ node: <PracticeChip practice={practice.practice} size="small" tooltip={false} /> })),
        },
        {
            key: 'status',
            label: col('status'),
            group: p.practice,
            minWidth: 140,
            render: forPractice((practice) => ({ node: <PracticeStatusChip status={practice.status} /> })),
        },
        { key: 'planned', label: col('planned'), group: p.practice, render: forPractice((practice) => text(practice.planned_year)) },
        { key: 'implemented', label: col('implemented'), group: p.practice, render: forPractice((practice) => text(practice.implemented_year)) },
        {
            key: 'duration',
            label: col('duration'),
            group: p.practice,
            render: forPractice((practice) => text(practice.duration_years ? translate('app.farm_practices.years', { smart_count: practice.duration_years }) : '')),
        },
        { key: 'fields', label: col('fields'), group: p.practice, render: forPractice((practice) => text(isFieldPractice(practice) ? practice.fields : 'NA')) },
        { key: 'area', label: col('area'), group: p.practice, render: forPractice((practice) => (isFieldPractice(practice) ? num(practice.area_ha, 2) : text('NA'))) },
        {
            key: 't',
            label: col('t'),
            group: p.estimated,
            render: (row) =>
                row.kind === 'total'
                    ? num(row.practices.reduce((sum, practice) => sum + estimatedTotal(practice), 0), 1)
                    : {
                          align: 'right',
                          text:
                              row.practice.estimated_reduction_t != null
                                  ? `${formatNumber(asNumber(row.practice.estimated_reduction_t), locale, 2)} ${translate('app.units.t_co2e')}`
                                  : '',
                      },
        },
        {
            key: 'pct',
            label: col('pct'),
            group: p.estimated,
            render: (row) =>
                row.kind === 'total'
                    ? num(row.practices.reduce((sum, practice) => sum + asNumber(practice.estimated_reduction_pct), 0), 1)
                    : num(row.practice.estimated_reduction_pct, 1),
        },
        ...practiceKinds.map(
            (kind): Column<PracticeRow> => ({
                key: `estimated_${intensityKey(kind)}`,
                label: col(intensityKey(kind)),
                group: p.estimated,
                // The farm's total adds the practices' reductions up, once one of them has one.
                render: (row) =>
                    row.kind === 'total'
                        ? row.practices.some((practice) => intensityValue(practice[PRACTICE_INTENSITY[kind]]) !== null)
                            ? num(row.practices.reduce((sum, practice) => sum + asNumber(practice[PRACTICE_INTENSITY[kind]]), 0), INTENSITY_DIGITS)
                            : {}
                        : num(row.practice[PRACTICE_INTENSITY[kind]], INTENSITY_DIGITS),
            }),
        ),
        { key: 'follow_up', label: col('follow_up'), group: p.support, render: forPractice((practice) => tri(practice.follow_up)) },
        { key: 'cost', label: col('cost'), group: p.support, render: forPractice((practice) => text(practice.cost_level ? translate(`app.cost_level.${practice.cost_level}`) : '')) },
        { key: 'subsidy', label: col('subsidy'), group: p.support, render: forPractice((practice) => tri(practice.subsidy)) },
        ...years.flatMap((year): Column<PracticeRow>[] => [
            { key: `y${year}_t`, label: yearLabel('t', year), group: p.observed, render: forPractice((practice) => num(practiceYear(practice, year)?.reduction_t, 1)) },
            { key: `y${year}_pct`, label: yearLabel('pct', year), group: p.observed, render: forPractice((practice) => num(practiceYear(practice, year)?.reduction_pct, 1)) },
            { key: `y${year}_proof`, label: yearLabel('proof', year), group: p.observed, render: forPractice((practice) => tri(practiceYear(practice, year)?.proof_received)) },
            { key: `y${year}_verified`, label: yearLabel('verified', year), group: p.observed, render: forPractice((practice) => tri(practiceYear(practice, year)?.advisor_verified)) },
            {
                key: `y${year}_eligible`,
                label: yearLabel('eligible', year),
                group: p.observed,
                // The total row shows that year's adoption incentive, as the workbook does.
                render: (row) => {
                    if (row.kind === 'practice') return tri(eligibilityOf(row.practice, year));
                    if (!project) return {};
                    const paid = farmIncentives(row.practices, project).adoptionYears.includes(year);
                    return { text: paid ? formatMoney(asNumber(project.adoption_incentive), locale) : '', align: 'right' };
                },
            },
        ]),
        {
            key: 'observed',
            label: col('total_observed'),
            group: p.totals,
            render: (row) => num(row.kind === 'total' ? row.practices.reduce((sum, practice) => sum + observedTotal(practice), 0) : observedTotal(row.practice), 1),
        },
        {
            key: 'estimated',
            label: col('total_estimated'),
            group: p.totals,
            render: (row) => num(row.kind === 'total' ? row.practices.reduce((sum, practice) => sum + estimatedTotal(practice), 0) : estimatedTotal(row.practice), 1),
        },
        { key: 'perf_eligible', label: col('performance_eligible'), group: p.totals, render: forPractice((practice) => tri(practice.performance_eligible)) },
        {
            key: 'perf_amount',
            label: col('performance_amount'),
            group: p.totals,
            // The workbook's formula, whether or not the amount is confirmed yet.
            render: (row) =>
                row.kind === 'total' && project
                    ? { text: formatMoney(Math.round(farmIncentives(row.practices, project).calculated), locale), align: 'right' }
                    : { text: row.kind === 'practice' ? 'NA' : '' },
        },
        // Not in the workbook: the amount once someone confirmed it (the one that counts), and when.
        ...(confirmable
            ? ([
                  {
                      key: 'perf_confirmed',
                      label: translate('app.performance.col_confirmed'),
                      group: p.totals,
                      render: (row) => {
                          const confirmation = row.kind === 'total' && project ? farmIncentives(row.practices, project).confirmation : null;
                          return confirmation
                              ? { text: formatMoney(confirmation.amount, locale, Number.isInteger(confirmation.amount) ? 0 : 2), align: 'right' }
                              : {};
                      },
                  },
                  {
                      key: 'perf_confirmed_on',
                      label: translate('app.performance.col_confirmed_on'),
                      group: p.totals,
                      render: (row) => {
                          const confirmation = row.kind === 'total' && project ? farmIncentives(row.practices, project).confirmation : null;
                          return confirmation?.at ? { text: formatDate(confirmation.at, locale) } : {};
                      },
                  },
              ] satisfies Column<PracticeRow>[])
            : []),
    ];
    return (
        <WideTable
            columns={columns}
            rows={rows}
            rowKey={(row) => (row.kind === 'total' ? `total-${row.farm.id}` : String(row.practice.id))}
            isTotal={(row) => row.kind === 'total'}
            onRowClick={(row) => {
                if (row.kind === 'practice' && onOpenPractice) onOpenPractice(row.practice);
                else navigate(row.kind === 'practice' ? `/farms/${row.farm.id}/show/practices?practice=${row.practice.id}` : `/farms/${row.farm.id}/show/practices`);
            }}
            empty={translate('app.tracking.empty')}
        />
    );
};
