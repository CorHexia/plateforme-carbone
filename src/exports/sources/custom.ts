// The organization's own project fields (Paramètres → Champs des projets,
// public.project_fields, 20261214130100): one column each, under "Champs
// personnalisés", headed with the field's name as the admin wrote it. The key
// holds the field's id, so a renamed field keeps its place in every template;
// a deleted one is skipped like any column the platform no longer offers. An
// archived field stays offered (its values are still on the projects), marked.
import { columnsOf, num, text, type ColumnDef, type ProjectFieldRow, type ValueType } from '../registry';

export const CUSTOM_PREFIX = 'project.custom.';

export const isCustomKey = (key: string) => key.startsWith(CUSTOM_PREFIX);

const TYPES: Record<ProjectFieldRow['field_type'], ValueType> = { text: 'text', number: 'decimal', date: 'date', list: 'text' };

export const customColumns = (fields: ProjectFieldRow[]): ColumnDef[] =>
    columnsOf(
        'project',
        'custom',
        fields.map((field) => ({
            key: `${CUSTOM_PREFIX}${field.id}`,
            label: 'app.exports.group.custom',
            title: field.name,
            mark: field.active ? undefined : 'app.exports.archived',
            type: TYPES[field.field_type] ?? 'text',
            width: field.field_type === 'text' ? 30 : undefined,
            value: (project) => {
                const value = project.custom_values?.[field.id];
                return field.field_type === 'number' ? num(value) : text(value);
            },
        })),
        ['project_fields'],
    );
