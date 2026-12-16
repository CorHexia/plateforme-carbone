// A farm's enrollment in a project, the farm itself, and its producer.
import { answer, columnsOf, enrollmentKey, joinWords, num, sum, text, word, type ExportContext, type ExportRecord } from '../registry';
import { countedPractices, observedOf } from './project';

const farmPractices = (ctx: ExportContext, projectId: string, farmId: string) =>
    countedPractices(ctx, ctx.world.practicesByEnrollment.get(enrollmentKey(projectId, farmId)));

/** A farm that has withdrawn from the row's project keeps its row, marked as the program's workbook marks it. */
const withdrawn = (record: ExportRecord) => record.enrollment?.status === 'withdrawn';

const address = (row: Record<string, unknown>) => joinWords([text(row.address_line1), text(row.address_line2)]);

export const farmColumns = [
    ...columnsOf(
        'enrollment',
        'enrollment',
        [
            { key: 'enrollment.status', label: 'app.exports.col.enrollment_status', type: 'text', value: (row, ctx) => word(ctx, 'app.enrollment_status', row.status) },
            { key: 'enrollment.enrolled_on', label: 'app.exports.col.enrollment_enrolled_on', type: 'date', value: (row) => text(row.enrolled_on) },
            { key: 'enrollment.notes', label: 'app.exports.col.enrollment_notes', type: 'text', width: 40, value: (row) => text(row.notes) },
            {
                key: 'enrollment.practices',
                label: 'app.exports.col.enrollment_practices',
                type: 'integer',
                needs: ['farm_practices'],
                value: (row, ctx) => farmPractices(ctx, row.project_id, row.farm_id).length,
            },
            {
                key: 'enrollment.estimated_t',
                label: 'app.exports.col.enrollment_estimated_t',
                type: 'decimal',
                needs: ['farm_practices'],
                value: (row, ctx) => sum(farmPractices(ctx, row.project_id, row.farm_id).map((practice) => num(practice.estimated_reduction_t))),
            },
            {
                key: 'enrollment.observed_t',
                label: 'app.exports.col.enrollment_observed_t',
                type: 'decimal',
                needs: ['farm_practices'],
                value: (row, ctx) => sum(farmPractices(ctx, row.project_id, row.farm_id).map((practice) => observedOf(ctx, practice))),
            },
            {
                key: 'enrollment.performance_amount',
                label: 'app.exports.col.enrollment_performance_amount',
                type: 'money',
                value: (row) => num(row.performance_amount),
            },
            {
                key: 'enrollment.performance_confirmed_at',
                label: 'app.exports.col.enrollment_performance_confirmed_at',
                type: 'date',
                value: (row) => text(row.performance_confirmed_at),
            },
        ],
        ['projects'],
    ),
    ...columnsOf('farm', 'farm', [
        {
            key: 'farm.name',
            label: 'app.exports.col.farm_name',
            type: 'text',
            width: 30,
            value: (farm, ctx, { record }) => (withdrawn(record) ? ctx.translate('app.projects.farm_withdrawn', { name: farm.name }) : farm.name),
        },
        { key: 'farm.address', label: 'app.exports.col.farm_address', type: 'text', width: 32, value: (farm) => address(farm) },
        { key: 'farm.city', label: 'app.exports.col.farm_city', type: 'text', width: 22, value: (farm) => text(farm.city) },
        { key: 'farm.region', label: 'app.exports.col.farm_region', type: 'text', width: 22, value: (farm) => text(farm.region) },
        { key: 'farm.postal_code', label: 'app.exports.col.farm_postal_code', type: 'text', width: 12, value: (farm) => text(farm.postal_code) },
        {
            key: 'farm.productions',
            label: 'app.exports.col.farm_productions',
            type: 'text',
            width: 32,
            value: (farm, ctx) => joinWords(((farm.production_types as string[] | null) ?? []).map((code) => word(ctx, 'app.production_type', code))),
        },
        { key: 'farm.area', label: 'app.exports.col.farm_area', type: 'decimal', value: (farm) => num(farm.total_area_ha) },
        { key: 'farm.cooperative', label: 'app.exports.col.farm_cooperative', type: 'text', width: 24, value: (farm) => text(farm.cooperative) },
        {
            key: 'farm.client_type',
            label: 'app.exports.col.farm_client_type',
            type: 'text',
            width: 20,
            value: (farm, ctx) => (typeof farm.client_type === 'string' && farm.client_type ? ctx.clientType(farm.client_type) : null),
        },
        { key: 'farm.expert_agro', label: 'app.exports.col.farm_expert_agro', type: 'text', width: 24, value: (farm) => text(farm.expert_agro) },
        { key: 'farm.expert_crops', label: 'app.exports.col.farm_expert_crops', type: 'text', width: 24, value: (farm) => text(farm.expert_crops) },
        { key: 'farm.expert_dairy', label: 'app.exports.col.farm_expert_dairy', type: 'text', width: 24, value: (farm) => text(farm.expert_dairy) },
        { key: 'farm.plan', label: 'app.exports.col.farm_plan', type: 'text', value: (farm, ctx) => answer(ctx, farm.decarbonization_plan) },
        { key: 'farm.reduction_practices', label: 'app.exports.col.farm_reduction_practices', type: 'text', value: (farm, ctx) => answer(ctx, farm.reduction_practices) },
        { key: 'farm.notes', label: 'app.exports.col.farm_notes', type: 'text', width: 50, value: (farm) => text(farm.notes) },
    ]),
    ...columnsOf('producer', 'producer', [
        { key: 'producer.name', label: 'app.exports.col.producer_name', type: 'text', width: 30, value: (producer) => producer.display_name },
        { key: 'producer.legal_name', label: 'app.exports.col.producer_legal_name', type: 'text', width: 30, value: (producer) => text(producer.legal_name) },
        { key: 'producer.reference', label: 'app.exports.col.producer_reference', type: 'text', width: 14, value: (producer) => text(producer.reference) },
        {
            key: 'producer.business_number',
            label: 'app.exports.col.producer_business_number',
            type: 'text',
            width: 16,
            value: (producer) => text(producer.business_number),
        },
        { key: 'producer.email', label: 'app.exports.col.producer_email', type: 'text', width: 28, value: (producer) => text(producer.email) },
        { key: 'producer.phone', label: 'app.exports.col.producer_phone', type: 'text', width: 16, value: (producer) => text(producer.phone) },
        { key: 'producer.address', label: 'app.exports.col.producer_address', type: 'text', width: 32, value: (producer) => address(producer) },
        { key: 'producer.city', label: 'app.exports.col.producer_city', type: 'text', width: 22, value: (producer) => text(producer.city) },
        { key: 'producer.region', label: 'app.exports.col.producer_region', type: 'text', width: 22, value: (producer) => text(producer.region) },
        { key: 'producer.postal_code', label: 'app.exports.col.producer_postal_code', type: 'text', width: 12, value: (producer) => text(producer.postal_code) },
        { key: 'producer.status', label: 'app.exports.col.producer_status', type: 'text', value: (producer, ctx) => word(ctx, 'app.status', producer.status) },
        { key: 'producer.joined_on', label: 'app.exports.col.producer_joined_on', type: 'date', value: (producer) => text(producer.joined_on) },
    ]),
];
