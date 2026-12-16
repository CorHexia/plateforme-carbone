// Every column the exports offer, in the order the picker lists them. A new
// source of data is one more file here, spread into COLUMNS (docs/exports.md).
// The organization's custom project fields are columns too, known only once
// its fields are read: a catalogue is the platform's columns plus those
// (catalogueOf), placed right after the project's own.
import type { ColumnDef, ProjectFieldRow } from '../registry';
import { customColumns } from './custom';
import { deliverableColumns } from './deliverables';
import { farmColumns } from './farm';
import { assessmentColumns, practiceColumns } from './practice';
import { projectColumns } from './project';

/** The platform's own columns. */
export const COLUMNS: ColumnDef[] = [...projectColumns, ...farmColumns, ...practiceColumns, ...assessmentColumns, ...deliverableColumns];

export type Catalogue = {
    columns: ColumnDef[];
    column: Map<string, ColumnDef>;
    /** The picker's headings, in the order their first column comes. */
    groups: string[];
};

const afterProject = COLUMNS.reduce((at, column, index) => (column.group === 'project' ? index + 1 : at), 0);

/** The platform's columns and the organization's custom fields. */
export const catalogueOf = (fields: ProjectFieldRow[] = []): Catalogue => {
    const columns = fields.length === 0 ? COLUMNS : [...COLUMNS.slice(0, afterProject), ...customColumns(fields), ...COLUMNS.slice(afterProject)];
    return { columns, column: new Map(columns.map((column) => [column.key, column])), groups: [...new Set(columns.map((column) => column.group))] };
};

/** The platform's columns alone: what is known before the custom fields are read. */
export const BASE_CATALOGUE = catalogueOf();
export const COLUMN = BASE_CATALOGUE.column;
export const GROUPS = BASE_CATALOGUE.groups;
