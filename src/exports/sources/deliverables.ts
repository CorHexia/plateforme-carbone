// Livrables (20261214120000, reshaped by 20261214120100): each one's columns,
// and the totals of the livrables that concern a project. The rules are the
// module's own (src/deliverables/model.ts, docs/deliverables.md): progress is
// the weight of the done steps over the weight of all the steps (a livrable
// without steps: 0 or 100 as it is ticked); a project's progress is the plain
// average of its livrables'; "late" is a due date that has passed on a
// livrable not done. Nothing is stored for either.
import { isLate, progressOf, stateOf, stepCounts, targetsOf, todayIso } from '../../deliverables/model';
import { columnsOf, text, word, yesNo, type DeliverableRow, type ExportContext, type ProjectRow } from '../registry';

const ofProject = (project: ProjectRow, ctx: ExportContext) => ctx.world.deliverablesByProject.get(project.id) ?? [];

const late = (row: DeliverableRow, ctx: ExportContext) => isLate(row, ctx.today);

export const deliverableColumns = [
    ...columnsOf(
        'project',
        'deliverable',
        [
            { key: 'deliverables.count', label: 'app.exports.col.deliverables_count', type: 'integer', value: (project, ctx) => ofProject(project, ctx).length },
            {
                key: 'deliverables.done',
                label: 'app.exports.col.deliverables_done',
                type: 'integer',
                value: (project, ctx) => ofProject(project, ctx).filter((row) => row.done).length,
            },
            {
                key: 'deliverables.progress',
                label: 'app.exports.col.deliverables_progress',
                type: 'percent',
                value: (project, ctx) => {
                    const rows = ofProject(project, ctx);
                    return rows.length === 0 ? null : Math.round(rows.reduce((total, row) => total + progressOf(row), 0) / rows.length);
                },
            },
            {
                key: 'deliverables.late',
                label: 'app.exports.col.deliverables_late',
                type: 'integer',
                value: (project, ctx) => ofProject(project, ctx).filter((row) => late(row, ctx)).length,
            },
        ],
        ['deliverables'],
    ),
    ...columnsOf('deliverable', 'deliverable', [
        { key: 'deliverable.name', label: 'app.exports.col.deliverable_name', type: 'text', width: 36, value: (row) => row.name },
        { key: 'deliverable.description', label: 'app.exports.col.deliverable_description', type: 'text', width: 50, value: (row) => text(row.description) },
        {
            key: 'deliverable.status',
            label: 'app.exports.col.deliverable_status',
            type: 'text',
            value: (row, ctx) => word(ctx, 'app.exports.deliverable_status', stateOf(row)),
        },
        { key: 'deliverable.percent', label: 'app.exports.col.deliverable_percent', type: 'percent', value: (row) => Math.round(progressOf(row)) },
        { key: 'deliverable.steps_done', label: 'app.exports.col.deliverable_steps_done', type: 'integer', value: (row) => stepCounts(row).done },
        { key: 'deliverable.steps_total', label: 'app.exports.col.deliverable_steps_total', type: 'integer', value: (row) => stepCounts(row).total },
        { key: 'deliverable.due_date', label: 'app.exports.col.deliverable_due_date', type: 'date', value: (row) => text(row.due_date) },
        { key: 'deliverable.late', label: 'app.exports.col.deliverable_late', type: 'text', value: (row, ctx) => yesNo(ctx, late(row, ctx)) },
        {
            // A moment: written as the day it was where the file is made.
            key: 'deliverable.done_at',
            label: 'app.exports.col.deliverable_done_at',
            type: 'date',
            value: (row) => (row.done && row.done_at ? todayIso(new Date(row.done_at)) : null),
        },
        {
            key: 'deliverable.responsible',
            label: 'app.exports.col.deliverable_responsible',
            type: 'text',
            width: 24,
            needs: ['profiles'],
            value: (row, ctx) => (typeof row.responsible_id === 'string' ? (ctx.world.people.get(row.responsible_id) ?? null) : null),
        },
        {
            key: 'deliverable.links',
            label: 'app.exports.col.deliverable_links',
            type: 'text',
            width: 50,
            value: (row) => targetsOf(row).map((target) => target.name).join(', ') || null,
        },
        { key: 'deliverable.shared', label: 'app.exports.col.deliverable_shared', type: 'text', value: (row, ctx) => yesNo(ctx, row.shared_with_partners) },
    ]),
];
