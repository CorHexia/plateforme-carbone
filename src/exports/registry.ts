// The catalogue behind the Excel exports: what a row can be (levels), what
// a column can show (columns, grouped by where their data comes from), and
// the tables each one reads. Templates name columns by key only, so a column
// that is added, renamed in the interface or removed never breaks a saved
// template: an unknown key is skipped, with a notice.
//
// A column reads one part of a row ("entity"): a project, a farm's
// enrollment in it, the farm, its producer, a practice, a deliverable. A
// level lists the parts its rows carry, so a column is offered wherever its
// part is there: a practice row carries its farm, producer and project, so
// every farm, producer and project column is offered on it. A part that
// summarizes others (a project's number of farms) is a column of that part.
//
// Adding data to the exports (docs/exports.md): one file in ./sources with
// its columns, listed in ./sources/index.ts; a new kind of row is a level in
// ./levels.ts. Nothing else changes.
import type { DeliverableLink, StepSummary } from '../deliverables/model';

export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The parts of a row a column can read. */
export type Entity = 'project' | 'enrollment' | 'farm' | 'producer' | 'practice' | 'deliverable';

/** The tables the exports read, each through the person's own rights (RLS). */
export type TableKey =
    | 'projects'
    | 'project_partners'
    | 'project_farms'
    | 'farms'
    | 'producers'
    | 'farm_practices'
    | 'farm_carbon_assessments'
    | 'external_parties'
    | 'deliverables'
    | 'profiles'
    | 'project_fields';

/** How a value is written in the file: text, or a number with its format. */
export type ValueType = 'text' | 'integer' | 'decimal' | 'money' | 'percent' | 'date' | 'year';

export type CellValue = string | number | null | undefined;

type Row = Record<string, unknown> & { id: string };

export type ProjectRow = Row & {
    name: string;
    code: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
    incentives_start_year?: number | null;
    verifier_id?: string | null;
    /** The organization's own fields (public.project_fields), by the field's id. */
    custom_values?: Record<string, unknown> | null;
};
export type EnrollmentRow = Row & { project_id: string; farm_id: string; producer_id: string; status: string };
export type FarmRow = Row & { name: string; producer_id: string };
export type ProducerRow = Row & { display_name: string };
export type PracticeYearRow = Row & { year: number };
export type PracticeRow = Row & {
    farm_id: string;
    producer_id: string;
    practice_id: string;
    project_id: string | null;
    status: string;
    created_at: string;
    practice: { id: string; code: string; name: string } | null;
    years: PracticeYearRow[] | null;
};
export type AssessmentRow = Row & { farm_id: string; kind: 'reference' | 'follow_up'; year: number };
/** A livrable, with what a list reads of its steps and what it concerns (load.ts). */
export type DeliverableRow = Row & {
    name: string;
    description: string | null;
    due_date: string | null;
    done: boolean;
    done_at: string | null;
    responsible_id: string | null;
    shared_with_partners: boolean;
    steps?: StepSummary[];
    links?: DeliverableLink[];
};
export type PartnerLink = { partner_id: string; name: string; roles: string[] };
/** A custom project field an admin defined (Paramètres → Champs des projets). */
export type ProjectFieldRow = Row & {
    name: string;
    description: string | null;
    field_type: 'text' | 'number' | 'date' | 'list';
    choices: string[];
    sort_order: number;
    active: boolean;
};

/** Everything read for one export, indexed for the columns. Tables not needed stay empty. */
export type World = {
    projects: ProjectRow[];
    project: Map<string, ProjectRow>;
    partners: Map<string, PartnerLink[]>;
    enrollments: EnrollmentRow[];
    /** By `${project_id}:${farm_id}`. */
    enrollment: Map<string, EnrollmentRow>;
    enrollmentsByProject: Map<string, EnrollmentRow[]>;
    farms: Map<string, FarmRow>;
    producers: Map<string, ProducerRow>;
    practices: PracticeRow[];
    practicesByProject: Map<string, PracticeRow[]>;
    /** By `${project_id}:${farm_id}`: a farm's practices in one project. */
    practicesByEnrollment: Map<string, PracticeRow[]>;
    assessments: Map<string, { reference?: AssessmentRow; years: Map<number, AssessmentRow> }>;
    verifiers: Map<string, string>;
    deliverables: DeliverableRow[];
    /** The livrables that concern each project (through their links). */
    deliverablesByProject: Map<string, DeliverableRow[]>;
    people: Map<string, string>;
    /** The organization's custom project fields, in their order: each one is a column (sources/custom.ts). */
    projectFields: ProjectFieldRow[];
    /** Tables this database does not have (yet): their level and columns are left out. */
    missing: Set<TableKey>;
};

/** One row of the file: the parts it carries. */
export type ExportRecord = {
    project?: ProjectRow;
    enrollment?: EnrollmentRow;
    farm?: FarmRow;
    producer?: ProducerRow;
    practice?: PracticeRow;
    deliverable?: DeliverableRow;
};

export type EntityRows = {
    project: ProjectRow;
    enrollment: EnrollmentRow;
    farm: FarmRow;
    producer: ProducerRow;
    practice: PracticeRow;
    deliverable: DeliverableRow;
};

/** What a column's value can use besides its part: the words of the interface and the organization's lists. */
export type ExportContext = {
    translate: Translate;
    locale: string;
    world: World;
    /** The organization's own names for its codes (partner types, client types). */
    partnerType: (code: string) => string;
    clientType: (code: string) => string;
    /** Today, as YYYY-MM-DD: what "late" is measured against. */
    today: string;
};

export type ColumnAt = { record: ExportRecord; year?: number };

export type ColumnDef<E extends Entity = Entity> = {
    /** Stable: templates keep it. Never reuse a key for another meaning. */
    key: string;
    /** The picker's heading it sits under (app.exports.group.<group>). */
    group: string;
    entity: E;
    /** An i18n key. */
    label: string;
    /** A heading the organization wrote itself (a custom field's name): shown as it is, instead of `label`. */
    title?: string;
    /** An i18n key of a short mark the picker shows beside the column ("archivé"). */
    mark?: string;
    type: ValueType;
    /** Decimals shown for a percentage (0 by default). */
    digits?: number;
    /** Tables read besides the part's own (a verifier's name, a responsible person's). */
    needs?: TableKey[];
    /**
     * One column per year: the years come from the filter, or from the data
     * (`years`, the years this part has values for).
     */
    perYear?: { years: (row: EntityRows[E], ctx: ExportContext) => number[] };
    /** A wider or narrower column than its type gives (Excel's unit: characters). */
    width?: number;
    value: (row: EntityRows[E], ctx: ExportContext, at: ColumnAt) => CellValue;
};

/** A column's heading in the interface's language, or as the organization wrote it. */
export const columnLabel = (def: Pick<ColumnDef, 'label' | 'title'>, translate: Translate) => def.title ?? translate(def.label);

/** The table each part comes from. */
export const ENTITY_TABLE: Record<Entity, TableKey> = {
    project: 'projects',
    enrollment: 'project_farms',
    farm: 'farms',
    producer: 'producers',
    practice: 'farm_practices',
    deliverable: 'deliverables',
};

/** Several columns of one part, under one heading of the picker. */
export const columnsOf = <E extends Entity>(
    entity: E,
    group: string,
    columns: Omit<ColumnDef<E>, 'entity' | 'group'>[],
    needs: TableKey[] = [],
): ColumnDef[] =>
    columns.map((column) => ({ ...column, entity, group, needs: [...needs, ...(column.needs ?? [])] }) as unknown as ColumnDef);

// Value helpers shared by the sources -----------------------------------------------------------

/** A number from Postgres (numeric comes as a string), or nothing. */
export const num = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

export const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : value == null ? null : String(value));

/** oui / non / en attente / NA, as the program's workbook writes them. */
export const answer = (ctx: ExportContext, code: unknown) => (typeof code === 'string' && code ? ctx.translate(`app.tracking.sheet.answers.${code}`, { _: code }) : null);

export const yesNo = (ctx: ExportContext, value: unknown) => (value === null || value === undefined ? null : ctx.translate(value ? 'app.exports.yes' : 'app.exports.no'));

/** A code's word from an i18n group, the code itself when the group does not know it. */
export const word = (ctx: ExportContext, group: string, code: unknown) => (typeof code === 'string' && code ? ctx.translate(`${group}.${code}`, { _: code }) : null);

export const joinWords = (words: (string | null | undefined)[]) => words.filter(Boolean).join(', ') || null;

export const sum = (values: (number | null)[]) => {
    const present = values.filter((value): value is number => value !== null);
    return present.length === 0 ? null : Math.round(present.reduce((total, value) => total + value, 0) * 1000) / 1000;
};

export const enrollmentKey = (projectId: string, farmId: string) => `${projectId}:${farmId}`;
