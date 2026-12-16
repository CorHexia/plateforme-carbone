// What a template keeps (public.export_templates.definition): the row
// level, the columns in their order with the headings given to them, and the
// filters. Version 1. Read back leniently: what is not understood is left
// out, so an older or newer template still opens.

export type ExportColumn = { key: string; label?: string };

export type ExportFilters = {
    /** Project ids; none = every project. */
    projects?: string[];
    projectStatuses?: string[];
    /** Partner ids: the projects any of them takes part in. */
    partners?: string[];
    /** Keep farms that have withdrawn from the row's project (true unless said otherwise). */
    withdrawn?: boolean;
    /** Catalogue practice ids. */
    practices?: string[];
    practiceStatuses?: string[];
    deliverableStatuses?: string[];
    /** The years of the per-year columns; none = those with data. */
    years?: { from: number; to: number } | null;
};

export type ExportDefinition = {
    version: 1;
    level: string;
    columns: ExportColumn[];
    filters: ExportFilters;
};

/** A row of public.export_templates. */
export type ExportTemplate = {
    id: string;
    organization_id: string;
    name: string;
    description: string | null;
    shared: boolean;
    definition: unknown;
    created_by: string | null;
    created_at: string;
    updated_at: string;
};

const strings = (value: unknown): string[] | undefined => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined);

const yearOrNull = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 1990 && value <= 2100 ? value : null);

/** A stored definition as the app can use it. */
export const readDefinition = (value: unknown): ExportDefinition => {
    const raw = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
    const columns = (Array.isArray(raw.columns) ? raw.columns : [])
        .map((column) => (column && typeof column === 'object' ? (column as Record<string, unknown>) : {}))
        .filter((column) => typeof column.key === 'string' && column.key !== '')
        .map((column) => ({ key: column.key as string, ...(typeof column.label === 'string' && column.label.trim() ? { label: column.label } : {}) }));
    const filters = (raw.filters && typeof raw.filters === 'object' ? raw.filters : {}) as Record<string, unknown>;
    const years = filters.years && typeof filters.years === 'object' ? (filters.years as Record<string, unknown>) : null;
    const from = yearOrNull(years?.from);
    const to = yearOrNull(years?.to);
    return {
        version: 1,
        level: typeof raw.level === 'string' ? raw.level : 'project',
        columns,
        filters: {
            projects: strings(filters.projects),
            projectStatuses: strings(filters.projectStatuses),
            partners: strings(filters.partners),
            withdrawn: typeof filters.withdrawn === 'boolean' ? filters.withdrawn : undefined,
            practices: strings(filters.practices),
            practiceStatuses: strings(filters.practiceStatuses),
            deliverableStatuses: strings(filters.deliverableStatuses),
            years: from !== null && to !== null ? { from: Math.min(from, to), to: Math.max(from, to) } : null,
        },
    };
};

/** What is saved: empty filters left out, so the JSON stays small and readable. */
export const writeDefinition = (definition: ExportDefinition): ExportDefinition => {
    const filters: ExportFilters = {};
    for (const [key, value] of Object.entries(definition.filters) as [keyof ExportFilters, unknown][]) {
        if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) continue;
        (filters as Record<string, unknown>)[key] = value;
    }
    return {
        version: 1,
        level: definition.level,
        columns: definition.columns.map((column) => (column.label?.trim() ? { key: column.key, label: column.label.trim() } : { key: column.key })),
        filters,
    };
};
