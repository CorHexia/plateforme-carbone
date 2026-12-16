// A project's own columns, its totals, and its partners.
import { takingPart } from '../../projects/participation';
import { firstCountedYear, yearCounts } from '../../projects/period';
import { columnsOf, joinWords, num, sum, text, word, type ExportContext, type PracticeRow, type ProjectRow } from '../registry';

/** The practices of the farms taking part, abandoned ones left out: what the project's figures count. */
export const countedPractices = (ctx: ExportContext, rows: PracticeRow[] | undefined) =>
    (rows ?? []).filter((row) => {
        if (row.status === 'abandoned') return false;
        const enrollment = row.project_id ? ctx.world.enrollment.get(`${row.project_id}:${row.farm_id}`) : undefined;
        return enrollment?.status !== 'withdrawn';
    });

/** t CO₂e observed over the years followed, a year before the project counts left out (as src/farmPractices/incentives.ts). */
export const observedOf = (ctx: ExportContext, practice: PracticeRow) => {
    const project = practice.project_id ? ctx.world.project.get(practice.project_id) : undefined;
    return sum((practice.years ?? []).filter((year) => yearCounts(project, year.year)).map((year) => num(year.reduction_t)));
};

const enrolled = (project: ProjectRow, ctx: ExportContext) => ctx.world.enrollmentsByProject.get(project.id) ?? [];

export const projectColumns = [
    ...columnsOf('project', 'project', [
        { key: 'project.code', label: 'app.exports.col.project_code', type: 'text', width: 14, value: (project) => text(project.code) },
        { key: 'project.name', label: 'app.exports.col.project_name', type: 'text', width: 32, value: (project) => project.name },
        { key: 'project.status', label: 'app.exports.col.project_status', type: 'text', value: (project, ctx) => word(ctx, 'app.project_status', project.status) },
        { key: 'project.description', label: 'app.exports.col.project_description', type: 'text', width: 50, value: (project) => text(project.description) },
        { key: 'project.start_date', label: 'app.exports.col.project_start_date', type: 'date', value: (project) => project.start_date },
        { key: 'project.end_date', label: 'app.exports.col.project_end_date', type: 'date', value: (project) => project.end_date },
        { key: 'project.reference_year', label: 'app.exports.col.project_reference_year', type: 'year', value: (project) => num(project.reference_year) },
        { key: 'project.first_counted_year', label: 'app.exports.col.project_first_counted_year', type: 'year', value: (project) => firstCountedYear(project) },
        { key: 'project.adoption_incentive', label: 'app.exports.col.project_adoption_incentive', type: 'money', value: (project) => num(project.adoption_incentive) },
        {
            key: 'project.performance_incentive',
            label: 'app.exports.col.project_performance_incentive',
            type: 'money',
            value: (project) => num(project.performance_incentive),
        },
        {
            key: 'project.verifier',
            label: 'app.exports.col.project_verifier',
            type: 'text',
            width: 28,
            needs: ['external_parties'],
            value: (project, ctx) => (project.verifier_id ? (ctx.world.verifiers.get(project.verifier_id) ?? null) : null),
        },
        { key: 'project.notes', label: 'app.exports.col.project_notes', type: 'text', width: 50, value: (project) => text(project.notes) },
    ]),
    // Totals, counted as the project's page counts them: withdrawn farms and abandoned practices left out.
    ...columnsOf(
        'project',
        'project',
        [
            { key: 'project.farms', label: 'app.exports.col.project_farms', type: 'integer', value: (project, ctx) => takingPart(enrolled(project, ctx)).length },
            {
                key: 'project.farms_withdrawn',
                label: 'app.exports.col.project_farms_withdrawn',
                type: 'integer',
                value: (project, ctx) => enrolled(project, ctx).length - takingPart(enrolled(project, ctx)).length,
            },
            {
                key: 'project.producers',
                label: 'app.exports.col.project_producers',
                type: 'integer',
                value: (project, ctx) => new Set(takingPart(enrolled(project, ctx)).map((row) => row.producer_id)).size,
            },
        ],
        ['project_farms'],
    ),
    ...columnsOf(
        'project',
        'project',
        [
            {
                key: 'project.practices',
                label: 'app.exports.col.project_practices',
                type: 'integer',
                value: (project, ctx) => countedPractices(ctx, ctx.world.practicesByProject.get(project.id)).length,
            },
            {
                key: 'project.estimated_t',
                label: 'app.exports.col.project_estimated_t',
                type: 'decimal',
                value: (project, ctx) => sum(countedPractices(ctx, ctx.world.practicesByProject.get(project.id)).map((row) => num(row.estimated_reduction_t))),
            },
            {
                key: 'project.observed_t',
                label: 'app.exports.col.project_observed_t',
                type: 'decimal',
                value: (project, ctx) => sum(countedPractices(ctx, ctx.world.practicesByProject.get(project.id)).map((row) => observedOf(ctx, row))),
            },
        ],
        ['farm_practices', 'project_farms'],
    ),
    ...columnsOf(
        'project',
        'project',
        [
            {
                key: 'project.performance_confirmed',
                label: 'app.exports.col.project_performance_confirmed',
                type: 'money',
                value: (project, ctx) => sum(enrolled(project, ctx).map((row) => num(row.performance_amount))),
            },
        ],
        ['project_farms'],
    ),
    ...columnsOf(
        'project',
        'partners',
        [
            {
                key: 'partners.names',
                label: 'app.exports.col.partners_names',
                type: 'text',
                width: 36,
                value: (project, ctx) => joinWords((ctx.world.partners.get(project.id) ?? []).map((link) => link.name)),
            },
            {
                key: 'partners.roles',
                label: 'app.exports.col.partners_roles',
                type: 'text',
                width: 50,
                value: (project, ctx) =>
                    (ctx.world.partners.get(project.id) ?? [])
                        .map((link) => (link.roles.length > 0 ? `${link.name} (${link.roles.map(ctx.partnerType).join(', ')})` : link.name))
                        .join('; ') || null,
            },
            {
                key: 'partners.count',
                label: 'app.exports.col.partners_count',
                type: 'integer',
                value: (project, ctx) => (ctx.world.partners.get(project.id) ?? []).length,
            },
        ],
        ['project_partners'],
    ),
];
