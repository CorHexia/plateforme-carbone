// A farm's reduction practice, its yearly follow-up (one column per year),
// and the farm's carbon assessments (the reference, then one per year).
import { answer, columnsOf, num, text, word, type AssessmentRow, type ExportContext, type FarmRow, type PracticeRow } from '../registry';
import { observedOf } from './project';

const yearOf = (practice: PracticeRow, year: number | undefined) => (practice.years ?? []).find((row) => row.year === year);
const practiceYears = (practice: PracticeRow) => (practice.years ?? []).map((row) => row.year);

const assessmentsOf = (ctx: ExportContext, farm: FarmRow) => ctx.world.assessments.get(farm.id);
const followUp = (ctx: ExportContext, farm: FarmRow, year: number | undefined): AssessmentRow | undefined =>
    year === undefined ? undefined : assessmentsOf(ctx, farm)?.years.get(year);
const followUpYears = (farm: FarmRow, ctx: ExportContext) => [...(assessmentsOf(ctx, farm)?.years.keys() ?? [])];

export const practiceColumns = [
    ...columnsOf('practice', 'practice', [
        { key: 'practice.code', label: 'app.exports.col.practice_code', type: 'text', width: 10, value: (practice) => practice.practice?.code ?? null },
        { key: 'practice.name', label: 'app.exports.col.practice_name', type: 'text', width: 36, value: (practice) => practice.practice?.name ?? null },
        { key: 'practice.status', label: 'app.exports.col.practice_status', type: 'text', value: (practice, ctx) => word(ctx, 'app.practice_status', practice.status) },
        { key: 'practice.planned_year', label: 'app.exports.col.practice_planned_year', type: 'year', value: (practice) => num(practice.planned_year) },
        { key: 'practice.implemented_year', label: 'app.exports.col.practice_implemented_year', type: 'year', value: (practice) => num(practice.implemented_year) },
        { key: 'practice.duration', label: 'app.exports.col.practice_duration', type: 'integer', value: (practice) => num(practice.duration_years) },
        { key: 'practice.fields', label: 'app.exports.col.practice_fields', type: 'text', width: 24, value: (practice) => text(practice.fields) },
        { key: 'practice.area', label: 'app.exports.col.practice_area', type: 'decimal', value: (practice) => num(practice.area_ha) },
        { key: 'practice.estimated_t', label: 'app.exports.col.practice_estimated_t', type: 'decimal', value: (practice) => num(practice.estimated_reduction_t) },
        {
            key: 'practice.estimated_pct',
            label: 'app.exports.col.practice_estimated_pct',
            type: 'percent',
            digits: 1,
            value: (practice) => num(practice.estimated_reduction_pct),
        },
        { key: 'practice.estimated_total', label: 'app.exports.col.practice_estimated_total', type: 'decimal', value: (practice) => num(practice.estimated_total_t) },
        {
            key: 'practice.estimated_milk',
            label: 'app.exports.col.practice_estimated_milk',
            type: 'decimal',
            value: (practice) => num(practice.estimated_reduction_kg_per_kg_milk),
        },
        {
            key: 'practice.estimated_meat',
            label: 'app.exports.col.practice_estimated_meat',
            type: 'decimal',
            value: (practice) => num(practice.estimated_reduction_kg_per_kg_meat),
        },
        { key: 'practice.follow_up', label: 'app.exports.col.practice_follow_up', type: 'text', value: (practice, ctx) => answer(ctx, practice.follow_up) },
        { key: 'practice.cost', label: 'app.exports.col.practice_cost', type: 'text', value: (practice, ctx) => word(ctx, 'app.tracking.sheet.cost', practice.cost_level) },
        { key: 'practice.subsidy', label: 'app.exports.col.practice_subsidy', type: 'text', value: (practice, ctx) => answer(ctx, practice.subsidy) },
        {
            key: 'practice.performance_eligible',
            label: 'app.exports.col.practice_performance_eligible',
            type: 'text',
            value: (practice, ctx) => answer(ctx, practice.performance_eligible),
        },
        {
            key: 'practice.observed_t',
            label: 'app.exports.col.practice_observed_t',
            type: 'decimal',
            needs: ['projects'],
            value: (practice, ctx) => observedOf(ctx, practice),
        },
    ]),
    ...columnsOf('practice', 'practice_year', [
        {
            key: 'practice_year.reduction_t',
            label: 'app.exports.col.year_reduction_t',
            type: 'decimal',
            perYear: { years: practiceYears },
            value: (practice, _ctx, { year }) => num(yearOf(practice, year)?.reduction_t),
        },
        {
            key: 'practice_year.reduction_pct',
            label: 'app.exports.col.year_reduction_pct',
            type: 'percent',
            digits: 1,
            perYear: { years: practiceYears },
            value: (practice, _ctx, { year }) => num(yearOf(practice, year)?.reduction_pct),
        },
        {
            key: 'practice_year.proof_received',
            label: 'app.exports.col.year_proof',
            type: 'text',
            perYear: { years: practiceYears },
            value: (practice, ctx, { year }) => answer(ctx, yearOf(practice, year)?.proof_received),
        },
        {
            key: 'practice_year.advisor_verified',
            label: 'app.exports.col.year_advisor',
            type: 'text',
            perYear: { years: practiceYears },
            value: (practice, ctx, { year }) => answer(ctx, yearOf(practice, year)?.advisor_verified),
        },
        {
            key: 'practice_year.third_party_verified',
            label: 'app.exports.col.year_third_party',
            type: 'text',
            perYear: { years: practiceYears },
            value: (practice, ctx, { year }) => answer(ctx, yearOf(practice, year)?.third_party_verified),
        },
        {
            key: 'practice_year.third_party_proof',
            label: 'app.exports.col.year_third_party_proof',
            type: 'text',
            perYear: { years: practiceYears },
            value: (practice, ctx, { year }) => answer(ctx, yearOf(practice, year)?.third_party_proof),
        },
        {
            key: 'practice_year.adoption_eligible',
            label: 'app.exports.col.year_adoption',
            type: 'text',
            perYear: { years: practiceYears },
            value: (practice, ctx, { year }) => answer(ctx, yearOf(practice, year)?.adoption_eligible),
        },
        {
            key: 'practice_year.notes',
            label: 'app.exports.col.year_notes',
            type: 'text',
            width: 36,
            perYear: { years: practiceYears },
            value: (practice, _ctx, { year }) => text(yearOf(practice, year)?.notes),
        },
    ]),
];

export const assessmentColumns = columnsOf(
    'farm',
    'assessment',
    [
        {
            key: 'assessment.reference_year',
            label: 'app.exports.col.assessment_reference_year',
            type: 'year',
            value: (farm, ctx) => num(assessmentsOf(ctx, farm)?.reference?.year),
        },
        {
            key: 'assessment.reference_t',
            label: 'app.exports.col.assessment_reference_t',
            type: 'decimal',
            value: (farm, ctx) => num(assessmentsOf(ctx, farm)?.reference?.total_t_co2e),
        },
        {
            key: 'assessment.reference_milk',
            label: 'app.exports.col.assessment_reference_milk',
            type: 'decimal',
            value: (farm, ctx) => num(assessmentsOf(ctx, farm)?.reference?.intensity_kg_per_kg_milk),
        },
        {
            key: 'assessment.reference_meat',
            label: 'app.exports.col.assessment_reference_meat',
            type: 'decimal',
            value: (farm, ctx) => num(assessmentsOf(ctx, farm)?.reference?.intensity_kg_per_kg_meat),
        },
        {
            key: 'assessment.reference_report',
            label: 'app.exports.col.assessment_reference_report',
            type: 'text',
            value: (farm, ctx) => answer(ctx, assessmentsOf(ctx, farm)?.reference?.report_status),
        },
        {
            key: 'assessment.total_t',
            label: 'app.exports.col.assessment_t',
            type: 'decimal',
            perYear: { years: followUpYears },
            value: (farm, ctx, { year }) => num(followUp(ctx, farm, year)?.total_t_co2e),
        },
        {
            key: 'assessment.milk',
            label: 'app.exports.col.assessment_milk',
            type: 'decimal',
            perYear: { years: followUpYears },
            value: (farm, ctx, { year }) => num(followUp(ctx, farm, year)?.intensity_kg_per_kg_milk),
        },
        {
            key: 'assessment.meat',
            label: 'app.exports.col.assessment_meat',
            type: 'decimal',
            perYear: { years: followUpYears },
            value: (farm, ctx, { year }) => num(followUp(ctx, farm, year)?.intensity_kg_per_kg_meat),
        },
        {
            key: 'assessment.collection_year',
            label: 'app.exports.col.assessment_collection_year',
            type: 'year',
            perYear: { years: followUpYears },
            value: (farm, ctx, { year }) => num(followUp(ctx, farm, year)?.collection_year),
        },
        {
            key: 'assessment.report',
            label: 'app.exports.col.assessment_report',
            type: 'text',
            perYear: { years: followUpYears },
            value: (farm, ctx, { year }) => answer(ctx, followUp(ctx, farm, year)?.report_status),
        },
    ],
    ['farm_carbon_assessments'],
);
