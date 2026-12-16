// The program follow-up as an Excel workbook, from the platform's data: three
// sheets (Guide et légende, Tableau de bord, Pratiques de réduction) with
// their titles, columns, widths, drop-down lists and Excel tables in one
// table style and theme. Loaded only when someone exports.
import { asNumber, estimatedTotal, farmIncentives, observedTotal, type FarmPractice } from '../farmPractices/incentives';
import { formatDate, formatMoney } from '../lib/format';
import { XlsxWriter, columnName, rangeRef, sheetPrefix, type XlRow, type XlSheet, type XlValue } from '../lib/xlsx';
import type { Practice } from '../practices/PracticeChip';
import { ASSESSMENT_INTENSITY, PRACTICE_INTENSITY, intensityKindsOf, intensityValue, type IntensityKind } from '../program/intensity';
import { eligibilityOf, isFieldPractice, practiceYear, type Farm, type Tracking } from './data';
import { WORKBOOK_THEME } from './workbookTheme';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The workbook's table style: header and banded rows in the theme's green. */
const TABLE_STYLE = 'TableStyleMedium21';
const BODY = { name: 'Aptos Narrow', size: 11, theme: 1, scheme: 'minor' } as const;
const DATA = { ...BODY, size: 10 };
const HEADING = { name: 'Aptos Display', bold: true, theme: 3, scheme: 'major' } as const;
const DATA_ROW_HEIGHT = 20;

type Align = 'left' | 'center';
type Column<Row> = {
    label: string;
    width: number;
    align?: Align;
    /** The drop-down list the workbook puts on the column. */
    list?: string;
    /** Shown as "50/an": a yearly estimate. */
    perYear?: boolean;
    value: (row: Row) => XlValue;
    /** The farm's total row, in the practices sheet. */
    total?: (row: Row) => { value: XlValue; money?: boolean };
};

const round = (value: number) => Math.round(value * 1000) / 1000;
const num = (value: number | string | null | undefined): XlValue => (value === null || value === undefined || value === '' ? null : round(asNumber(value)));

export const buildProgramWorkbook = async ({
    tracking,
    catalogue,
    translate,
    locale,
    active,
    clientTypes,
}: {
    tracking: Tracking;
    catalogue: Practice[];
    translate: Translate;
    locale: string;
    active: 'dashboard' | 'practices';
    /** The organization's client types: the ones offered (the drop-down list) and how a code reads in the file. */
    clientTypes: { offered: string[]; word: (code: string) => string };
}): Promise<{ blob: Blob; fileName: string }> => {
    const { project } = tracking;
    const book = new XlsxWriter(WORKBOOK_THEME, BODY);
    const money = locale === 'en' ? '"$"#,##0' : '#,##0" $"';
    const style = {
        title: book.style({ font: { ...HEADING, size: 24 }, horizontal: 'left', vertical: 'center' }),
        group: book.style({ font: { ...HEADING, size: 18 }, horizontal: 'center', vertical: 'center' }),
        header: { left: book.style({ vertical: 'center', wrap: true }), center: book.style({ horizontal: 'center', vertical: 'center', wrap: true }) },
        data: { left: book.style({ font: DATA, vertical: 'center' }), center: book.style({ font: DATA, horizontal: 'center', vertical: 'center' }) },
        perYear: book.style({ font: DATA, horizontal: 'center', vertical: 'center', format: `General"${translate('app.tracking.sheet.per_year')}"` }),
        total: {
            left: book.style({ font: { ...DATA, bold: true }, vertical: 'center' }),
            center: book.style({ font: { ...DATA, bold: true }, horizontal: 'center', vertical: 'center' }),
            money: book.style({ font: { ...DATA, bold: true }, horizontal: 'center', vertical: 'center', format: money }),
        },
        guideHeading: book.style({ font: { ...BODY, bold: true } }),
        guideItem: book.style({ vertical: 'center' }),
        guideText: book.style({ font: { name: 'Calibri', size: 11, theme: 1 }, horizontal: 'left', vertical: 'top', wrap: true }),
        note: book.style({ font: { ...BODY, size: 10, italic: true, rgb: '6B7280' } }),
    };

    const word = (group: string, code: string | null | undefined) => (code ? translate(`app.tracking.sheet.${group}.${code}`) : null);
    // Excel's in-cell list is comma-separated and at most 255 characters: a list it cannot hold is left out.
    const dropDown = (items: string[]) => {
        const joined = items.join(',');
        return items.length > 0 && !items.some((item) => item.includes(',') || item.includes('"')) && joined.length <= 255 ? joined : undefined;
    };
    const answer = (code: string | null | undefined) => word('answers', code);
    const col = (key: string) => translate(`app.tracking.col.${key}`);
    // A farm that has withdrawn keeps its rows, and says so beside its name (the page marks it too, and leaves it out of its counts).
    const farmName = (farm: Farm) => (tracking.isWithdrawn(farm) ? translate('app.projects.farm_withdrawn', { name: farm.name }) : farm.name);
    const yearLabel = (key: string, year: number) => translate('app.tracking.col.year_suffix', { label: col(key), year });
    const lists = {
        answer: ['yes', 'no', 'pending'].map((code) => answer(code)!).join(','),
        eligibility: ['yes', 'no', 'pending', 'na'].map((code) => answer(code)!).join(','),
        cost: ['low', 'medium', 'high'].map((code) => word('cost', code)!).join(','),
        client: dropDown(clientTypes.offered.map(clientTypes.word)),
        status: ['planned', 'in_progress', 'implemented', 'verified', 'abandoned'].map((code) => translate(`app.practice_status.${code}`)).join(','),
    };

    /**
     * A sheet laid out like the workbook's: titles on row 1 over their
     * columns, the table's headers on row 2, then one row per record.
     */
    const tableSheet = <Row,>({
        name,
        table,
        title,
        groups,
        columns,
        rows,
        isTotal,
        freeze,
        headerHeight,
        titleHeight,
        practiceList,
    }: {
        name: string;
        table: string;
        title: string;
        groups: { label: string; from: number; to: number }[];
        columns: Column<Row>[];
        rows: Row[];
        isTotal?: (row: Row) => boolean;
        freeze: number;
        headerHeight: number;
        titleHeight: number;
        practiceList?: { column: number; source: string };
    }): XlSheet => {
        const last = columns.length - 1;
        const sheetRows: XlRow[] = [
            {
                height: titleHeight,
                cells: [{ value: title, style: style.title }, { style: style.title }],
            },
            { height: headerHeight, cells: columns.map((column) => ({ value: column.label, style: style.header[column.align ?? 'center'] })) },
        ];
        for (const group of groups) {
            for (let column = group.from; column <= group.to; column += 1) sheetRows[0].cells[column] = { style: style.group };
            sheetRows[0].cells[group.from] = { value: group.label, style: style.group };
        }
        for (const row of rows) {
            const total = isTotal?.(row) ?? false;
            sheetRows.push({
                height: DATA_ROW_HEIGHT,
                cells: columns.map((column) => {
                    const align = column.align ?? 'center';
                    if (total) {
                        const cell = column.total?.(row) ?? { value: null };
                        return { value: cell.value, style: cell.money ? style.total.money : style.total[align] };
                    }
                    const value = column.value(row);
                    return { value, style: column.perYear && typeof value === 'number' ? style.perYear : style.data[align] };
                }),
            });
        }
        // A table needs a row under its headers, even an empty one.
        if (rows.length === 0) sheetRows.push({ height: DATA_ROW_HEIGHT, cells: columns.map((column) => ({ style: style.data[column.align ?? 'center'] })) });
        const lastRow = sheetRows.length - 1;
        const byList = new Map<string, string[]>();
        columns.forEach((column, index) => {
            if (!column.list) return;
            byList.set(column.list, [...(byList.get(column.list) ?? []), `${columnName(index)}3:${columnName(index)}${lastRow + 1}`]);
        });
        return {
            name,
            widths: columns.map((column) => column.width),
            rows: sheetRows,
            merges: ['A1:B1', ...groups.filter((group) => group.to > group.from).map((group) => rangeRef(group.from, 0, group.to, 0))],
            freeze: { columns: freeze, rows: 2 },
            table: { name: table, ref: rangeRef(0, 1, last, lastRow), style: TABLE_STYLE },
            lists: [
                ...[...byList].map(([choices, refs]) => ({ ref: refs.join(' '), choices: choices.split(',') })),
                ...(practiceList ? [{ ref: `${columnName(practiceList.column)}3:${columnName(practiceList.column)}${lastRow + 1}`, source: practiceList.source }] : []),
            ],
        };
    };

    // "Guide et légende": the practices (the list the practice column offers) and the two incentives.
    const groups = tracking.groups;
    const used = new Map<string, Practice>();
    for (const group of groups) for (const practice of group.practices) if (practice.practice) used.set(practice.practice_id, practice.practice as Practice);
    const listed = [
        ...catalogue.filter((practice) => practice.active !== false || used.has(practice.id)),
        ...[...used.values()].filter((practice) => !catalogue.some((entry) => entry.id === practice.id)),
    ];
    const practiceName = (practice: Pick<Practice, 'code' | 'name'> | null | undefined) => (practice ? `${practice.code}: ${practice.name}` : null);
    // The project's amounts; across all projects, or when a project has none, "to be set".
    const amountOf = (value: number | string | null | undefined) =>
        value != null && value !== '' ? formatMoney(asNumber(value), locale) : translate('app.tracking.sheet.amount_unset');
    const adoptionText = translate('app.tracking.sheet.adoption_text', { amount: amountOf(project?.adoption_incentive) });
    const performanceText = translate('app.tracking.sheet.performance_text', { amount: amountOf(project?.performance_incentive) });
    const guideName = translate('app.tracking.sheet.guide');
    const guideRows: (XlRow | undefined)[] = [
        {
            cells: [
                {
                    value: [
                        translate('app.tracking.sheet.exported', { date: formatDate(new Date(), locale) }),
                        project
                            ? translate('app.tracking.sheet.project_line', { project: [project.code, project.name].filter(Boolean).join(' · ') })
                            : translate('app.tracking.all_projects'),
                    ].join(' · '),
                    style: style.note,
                },
            ],
        },
        undefined,
        {
            cells: [
                { value: translate('app.tracking.col.practice'), style: style.guideHeading },
                undefined,
                undefined,
                { value: translate('app.tracking.sheet.adoption_title'), style: style.guideHeading },
                undefined,
                { value: translate('app.tracking.sheet.performance_title'), style: style.guideHeading },
            ],
        },
    ];
    // The two texts sit beside the first practice; the row grows to show them whole.
    const textLines = Math.max(Math.ceil(adoptionText.length / 42), Math.ceil(performanceText.length / 30));
    listed.forEach((practice, index) => {
        guideRows.push({ cells: [{ value: practiceName(practice), style: style.guideItem }], height: index === 0 ? Math.max(57, textLines * 15 + 4) : undefined });
    });
    if (listed.length === 0) guideRows.push({ cells: [], height: Math.max(57, textLines * 15 + 4) });
    guideRows[3]!.cells[3] = { value: adoptionText, style: style.guideText };
    guideRows[3]!.cells[5] = { value: performanceText, style: style.guideText };
    book.addSheet({ name: guideName, widths: [50, undefined, undefined, 43.09, undefined, 31.45], rows: guideRows });

    // "Tableau de bord": one row per farm.
    const dashboardYears = tracking.dashboardYears;
    const reference = (farm: Farm) => tracking.assessmentsOf(farm).reference;
    const followUp = (farm: Farm, year: number) => tracking.assessmentsOf(farm).years.get(year);
    // The workbook's "kg CO2eq/kg lait", and "kg CO2eq/kg viande" when beef farms are followed.
    const intensityKey = (kind: IntensityKind) => (kind === 'milk' ? 'intensity' : 'intensity_meat');
    const assessmentKinds = intensityKindsOf(
        tracking.farms,
        tracking.farms.flatMap((farm) => [tracking.assessmentsOf(farm).reference, ...tracking.assessmentsOf(farm).years.values()]),
    );
    const dashboardColumns: Column<Farm>[] = [
        { label: col('farm'), width: 22.91, align: 'left', value: farmName },
        { label: col('producer'), width: 22.45, align: 'left', value: (farm) => tracking.producerName(farm.producer_id) },
        { label: col('address'), width: 31.27, align: 'left', value: (farm) => [farm.address_line1, farm.city].filter(Boolean).join(', ') },
        {
            label: col('activity'),
            width: 31.27,
            align: 'left',
            value: (farm) => (farm.production_types ?? []).map((code) => translate(`app.production_type.${code}`)).join(', '),
        },
        { label: col('coop'), width: 12, align: 'left', value: (farm) => farm.cooperative },
        { label: col('agro'), width: 17.82, value: (farm) => farm.expert_agro },
        { label: col('crops'), width: 17.82, value: (farm) => farm.expert_crops },
        { label: col('dairy'), width: 18.91, value: (farm) => farm.expert_dairy },
        { label: col('client_type'), width: 18.91, list: lists.client, value: (farm) => (farm.client_type ? clientTypes.word(farm.client_type) : null) },
        { label: col('reference_year'), width: 14.82, value: (farm) => reference(farm)?.year },
        { label: col('collection_year'), width: 16.54, value: (farm) => reference(farm)?.collection_year },
        { label: col('t'), width: 14.82, value: (farm) => num(reference(farm)?.total_t_co2e) },
        ...assessmentKinds.map((kind): Column<Farm> => ({
            label: col(intensityKey(kind)),
            width: 20.18,
            value: (farm) => num(reference(farm)?.[ASSESSMENT_INTENSITY[kind]]),
        })),
        { label: col('report'), width: 17.54, list: lists.answer, value: (farm) => answer(reference(farm)?.report_status) },
        { label: col('plan'), width: 20.36, list: lists.answer, value: (farm) => answer(farm.decarbonization_plan) },
        { label: col('practices'), width: 16.91, list: lists.answer, value: (farm) => answer(farm.reduction_practices) },
        ...dashboardYears.flatMap((year): Column<Farm>[] => [
            { label: translate('app.tracking.col.collection_year_of', { year }), width: 18.91, value: (farm) => followUp(farm, year)?.collection_year },
            { label: yearLabel('t', year), width: 14.91, value: (farm) => num(followUp(farm, year)?.total_t_co2e) },
            ...assessmentKinds.map((kind): Column<Farm> => ({
                label: yearLabel(intensityKey(kind), year),
                width: 19.82,
                value: (farm) => num(followUp(farm, year)?.[ASSESSMENT_INTENSITY[kind]]),
            })),
            { label: yearLabel('report', year), width: 17.54, list: lists.answer, value: (farm) => answer(followUp(farm, year)?.report_status) },
        ]),
        { label: col('comments'), width: 40, align: 'left', value: (farm) => farm.notes },
    ];
    const firstYear = 15 + assessmentKinds.length;
    const perYear = 3 + assessmentKinds.length;
    book.addSheet(
        tableSheet({
            name: translate('app.tracking.tab_dashboard'),
            table: 'TableauDeBord',
            title: translate('app.tracking.tab_dashboard'),
            groups: [
                { label: translate('app.tracking.group_experts'), from: 5, to: 7 },
                { label: translate('app.tracking.group_reference'), from: 9, to: 12 + assessmentKinds.length },
                ...(dashboardYears.length > 0 ? [{ label: translate('app.tracking.group_project'), from: firstYear, to: firstYear + dashboardYears.length * perYear - 1 }] : []),
            ],
            columns: dashboardColumns,
            rows: tracking.farms,
            freeze: 3,
            titleHeight: 46.5,
            headerHeight: 31.5,
        }),
    );

    // "Pratiques de réduction": one row per practice, then the farm's total row.
    type PracticeRow = { practice: FarmPractice | null; farm: Farm; practices: FarmPractice[] };
    const practiceRows: PracticeRow[] = groups.flatMap(({ farm, practices }) => [
        ...practices.map((practice) => ({ practice, farm, practices })),
        { practice: null, farm, practices },
    ]);
    const years = tracking.practiceYears;
    const of = (render: (practice: FarmPractice, row: PracticeRow) => XlValue) => (row: PracticeRow) => (row.practice ? render(row.practice, row) : null);
    const sum = (row: PracticeRow, value: (practice: FarmPractice) => number) => round(row.practices.reduce((total, practice) => total + value(practice), 0));
    const incentivesOf = (row: PracticeRow) => (project ? farmIncentives(row.practices, project) : null);
    // Whether performance incentives are confirmed by a person here (the database keeps confirmations).
    const confirmable = Boolean(project) && groups.some((group) => farmIncentives(group.practices, project).confirmable);
    // Beside t CO2 eq and %: the estimated reduction of the intensity, per kg of milk and of meat.
    const practiceKinds = intensityKindsOf(
        groups.map((group) => group.farm),
        groups.flatMap((group) => group.practices),
        PRACTICE_INTENSITY,
    );
    const practiceColumns: Column<PracticeRow>[] = [
        { label: col('farm'), width: 22.91, align: 'left', value: (row) => farmName(row.farm), total: (row) => ({ value: translate('app.tracking.farm_total', { farm: farmName(row.farm) }) }) },
        { label: col('producer'), width: 22.45, align: 'left', value: of((practice) => tracking.producerName(practice.producer_id)) },
        { label: col('practice'), width: 38.36, align: 'left', value: of((practice) => practiceName(practice.practice)) },
        { label: col('planned'), width: 17.54, value: of((practice) => practice.planned_year) },
        { label: col('implemented'), width: 16.45, value: of((practice) => practice.implemented_year) },
        {
            label: col('duration'),
            width: 14.73,
            value: of((practice) => (practice.duration_years ? translate('app.farm_practices.years', { smart_count: practice.duration_years }) : null)),
        },
        { label: col('fields'), width: 10.91, value: of((practice) => (isFieldPractice(practice) ? practice.fields : 'NA')) },
        { label: col('area'), width: 17.82, value: of((practice) => (isFieldPractice(practice) ? num(practice.area_ha) : 'NA')) },
        {
            label: col('t'),
            width: 18.82,
            perYear: true,
            value: of((practice) => num(practice.estimated_reduction_t)),
            // As in the workbook, the total row adds up the estimated totals.
            total: (row) => ({ value: sum(row, estimatedTotal) }),
        },
        {
            label: col('pct'),
            width: 21.73,
            value: of((practice) => num(practice.estimated_reduction_pct)),
            total: (row) => ({ value: sum(row, (practice) => asNumber(practice.estimated_reduction_pct)) }),
        },
        ...practiceKinds.map(
            (kind): Column<PracticeRow> => ({
                label: col(intensityKey(kind)),
                width: 20.18,
                value: of((practice) => num(practice[PRACTICE_INTENSITY[kind]])),
                // The farm's total adds the practices' reductions up, once one of them has one.
                total: (row) => ({
                    value: row.practices.some((practice) => intensityValue(practice[PRACTICE_INTENSITY[kind]]) !== null)
                        ? sum(row, (practice) => asNumber(practice[PRACTICE_INTENSITY[kind]]))
                        : null,
                }),
            }),
        ),
        { label: col('follow_up'), width: 22.63, list: lists.answer, value: of((practice) => answer(practice.follow_up)) },
        { label: col('cost'), width: 14.82, list: lists.cost, value: of((practice) => word('cost', practice.cost_level)) },
        { label: col('subsidy'), width: 20.18, list: lists.answer, value: of((practice) => answer(practice.subsidy)) },
        ...years.flatMap((year): Column<PracticeRow>[] => {
            // Before the practice was in place the year is NA, its reduction too.
            const notInPlace = (practice: FarmPractice) => eligibilityOf(practice, year) === 'na';
            const measured = (practice: FarmPractice, value: number | string | null | undefined) => num(value) ?? (notInPlace(practice) ? 'NA' : null);
            return [
                { label: yearLabel('t', year), width: 14.45, value: of((practice) => measured(practice, practiceYear(practice, year)?.reduction_t)) },
                { label: yearLabel('pct', year), width: 13.91, value: of((practice) => measured(practice, practiceYear(practice, year)?.reduction_pct)) },
                { label: yearLabel('proof', year), width: 15.5, list: lists.answer, value: of((practice) => answer(practiceYear(practice, year)?.proof_received)) },
                { label: yearLabel('verified', year), width: 23.54, list: lists.answer, value: of((practice) => answer(practiceYear(practice, year)?.advisor_verified)) },
                {
                    label: yearLabel('eligible', year),
                    width: 24.45,
                    list: lists.eligibility,
                    value: of((practice) => answer(eligibilityOf(practice, year))),
                    // The total row shows the adoption incentive paid that year, as the workbook does.
                    total: (row) => {
                        const incentives = incentivesOf(row);
                        return incentives?.adoptionYears.includes(year) ? { value: incentives.adoptionAmount, money: true } : { value: null };
                    },
                },
            ];
        }),
        {
            label: col('total_observed'),
            width: 22.82,
            value: of((practice) => round(observedTotal(practice))),
            total: (row) => ({ value: sum(row, observedTotal) }),
        },
        {
            label: col('total_estimated'),
            width: 22.82,
            value: of((practice) => round(estimatedTotal(practice))),
            total: (row) => ({ value: sum(row, estimatedTotal) }),
        },
        { label: col('performance_eligible'), width: 22.82, list: lists.answer, value: of((practice) => answer(practice.performance_eligible)) },
        {
            label: col('performance_amount'),
            width: 23.63,
            value: of(() => 'NA'),
            // The calculated amount (project's incentive × observed ÷ estimated), whether or not it is confirmed yet.
            total: (row) => {
                const incentives = incentivesOf(row);
                return incentives ? { value: Math.round(incentives.calculated), money: true } : { value: null };
            },
        },
        // Not in the workbook: the amount once someone confirmed it (the one that counts), and when.
        ...(confirmable
            ? ([
                  {
                      label: translate('app.performance.col_confirmed'),
                      width: 23.63,
                      value: () => null,
                      total: (row) => {
                          const confirmation = incentivesOf(row)?.confirmation;
                          return confirmation ? { value: confirmation.amount, money: true } : { value: null };
                      },
                  },
                  {
                      label: translate('app.performance.col_confirmed_on'),
                      width: 16,
                      value: () => null,
                      total: (row) => {
                          const confirmation = incentivesOf(row)?.confirmation;
                          return { value: confirmation?.at ? formatDate(confirmation.at, locale) : null };
                      },
                  },
              ] satisfies Column<PracticeRow>[])
            : []),
        // Not in the workbook: where the practice stands, so an abandoned one is not read as planned.
        { label: col('status'), width: 16, list: lists.status, value: of((practice) => translate(`app.practice_status.${practice.status}`)) },
    ];
    const observedFrom = 13 + practiceKinds.length;
    book.addSheet(
        tableSheet({
            name: translate('app.tracking.tab_practices'),
            table: 'PratiquesDeReduction',
            title: translate('app.tracking.tab_practices'),
            groups: [
                { label: translate('app.tracking.group_estimated'), from: 8, to: 9 + practiceKinds.length },
                ...(years.length > 0
                    ? [
                          {
                              label: translate('app.tracking.group_observed', { from: years[0], to: years[years.length - 1] }),
                              from: observedFrom,
                              to: observedFrom + years.length * 5 - 1,
                          },
                      ]
                    : []),
            ],
            columns: practiceColumns,
            rows: practiceRows,
            isTotal: (row) => row.practice === null,
            freeze: 2,
            titleHeight: 58,
            headerHeight: 45,
            practiceList: listed.length > 0 ? { column: 2, source: `${sheetPrefix(guideName)}$A$4:$A$${3 + listed.length}` } : undefined,
        }),
    );

    const stem = [translate('app.tracking.sheet.file'), project?.code?.replace(/[^\p{L}\p{N}_-]+/gu, '-'), new Date().toISOString().slice(0, 10)].filter(Boolean).join('-');
    const blob = await book.toBlob({
        active: active === 'dashboard' ? 1 : 2,
        title: [translate('app.tracking.title'), project?.code || project?.name].filter(Boolean).join(' · '),
        creator: 'Plateforme Carbone',
    });
    return { blob, fileName: `${stem}.xlsx` };
};
