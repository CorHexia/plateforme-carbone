// The organization's custom project fields (public.project_fields,
// 20261214130100): defined by admins in Paramètres → Champs des projets,
// filled in on each project (projects.custom_values, keyed by the field's id),
// and offered as columns by the Excel exports (src/exports/sources/custom.ts).
import { useMemo } from 'react';
import { useGetList } from 'react-admin';
import { formatCalendarDate, formatNumber } from '../lib/format';

export type ProjectFieldType = 'text' | 'number' | 'date' | 'list';

export const FIELD_TYPES: ProjectFieldType[] = ['text', 'number', 'date', 'list'];

export type ProjectField = {
    id: string;
    organization_id: string;
    name: string;
    description: string | null;
    field_type: ProjectFieldType;
    choices: string[];
    sort_order: number;
    active: boolean;
};

/** Limits the database holds too (projects.custom_values, project_fields). */
export const LIMITS = { text: 2000, name: 80, description: 300, choices: 100, choice: 80, number: 1e15 } as const;

/** A project's values, by field id (none for a database without custom fields). */
export const valuesOf = (record: object | null | undefined): Record<string, unknown> => {
    const values = (record as { custom_values?: unknown } | null | undefined)?.custom_values;
    return values && typeof values === 'object' && !Array.isArray(values) ? (values as Record<string, unknown>) : {};
};

export const hasValue = (value: unknown) => value !== null && value !== undefined && value !== '';

const byOrder = (a: ProjectField, b: ProjectField) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });

/** The fields, in their order; `active` are those offered on projects. */
export const useProjectFields = () => {
    const { data, isPending, refetch } = useGetList<ProjectField>(
        'project_fields',
        { pagination: { page: 1, perPage: 500 }, sort: { field: 'sort_order', order: 'ASC' } },
        { staleTime: 60_000, retry: false },
    );
    const fields = useMemo(() => [...(data ?? [])].sort(byOrder), [data]);
    const active = useMemo(() => fields.filter((field) => field.active), [fields]);
    return { fields, active, isPending, refetch };
};

/** A value as the project's page shows it. */
export const formatFieldValue = (field: Pick<ProjectField, 'field_type'>, value: unknown, locale: string): string | null => {
    if (!hasValue(value)) return null;
    if (field.field_type === 'number' && typeof value === 'number') return formatNumber(value, locale, 6);
    if (field.field_type === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatCalendarDate(value, locale);
    return String(value);
};

/** The choices of a list as typed in the editor, one per line: trimmed, blank lines left out. */
export const choicesFromText = (text: unknown) =>
    String(text ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
