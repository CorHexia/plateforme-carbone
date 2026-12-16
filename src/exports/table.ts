// From a template's definition to the file's table: which columns it has
// (each per-year column spread over its years), what each row holds, and
// which tables must be read for it.
import type { ExportDefinition } from './definition';
import { levelOf, type LevelDef } from './levels';
import { ENTITY_TABLE, columnLabel, type CellValue, type ColumnDef, type ExportContext, type ExportRecord, type TableKey, type ValueType } from './registry';
import { BASE_CATALOGUE, catalogueOf, type Catalogue } from './sources';
import { isCustomKey } from './sources/custom';

/** More years than this in one block of per-year columns is surely a typo in the range: the last ones are kept. */
const MAX_YEARS = 30;

export type TableColumn = { key: string; header: string; type: ValueType; digits?: number; width?: number };
export type ExportTable = {
    columns: TableColumn[];
    rows: CellValue[][];
    /** All the rows the filters keep (the preview shows the first ones only). */
    total: number;
    /** Columns of the template the platform no longer offers on this level. */
    skipped: number;
    /** A table the level reads is not in this database: its rows cannot exist. */
    unavailable: boolean;
};

/** The columns a level offers: those whose part its rows carry. */
export const columnsForLevel = (level: LevelDef, catalogue: Catalogue = BASE_CATALOGUE) =>
    catalogue.columns.filter((column) => level.entities.includes(column.entity));

/** The template's columns this level knows, with the heading each one asked for. */
export const knownColumns = (definition: ExportDefinition, catalogue: Catalogue = BASE_CATALOGUE) => {
    const level = levelOf(definition.level);
    return definition.columns.flatMap((column) => {
        const def = catalogue.column.get(column.key);
        return def && level.entities.includes(def.entity) ? [{ def, label: column.label }] : [];
    });
};

/**
 * Every table the file needs: the level's own, each column's part and lookups, and the partner filter's links.
 * A custom field's column is known by its key alone: its fields are read with the project's rows.
 */
export const tablesFor = (definition: ExportDefinition): Set<TableKey> => {
    const tables = new Set<TableKey>(levelOf(definition.level).needs);
    for (const { def } of knownColumns(definition)) {
        tables.add(ENTITY_TABLE[def.entity]);
        for (const table of def.needs ?? []) tables.add(table);
    }
    if (definition.columns.some((column) => isCustomKey(column.key))) {
        tables.add('projects');
        tables.add('project_fields');
    }
    if (definition.filters.partners?.length) tables.add('project_partners');
    return tables;
};

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** The years of a block of per-year columns: those the filter names, else every year with data in the rows kept. */
const yearsOf = (block: ColumnDef[], records: ExportRecord[], definition: ExportDefinition, ctx: ExportContext) => {
    const asked = definition.filters.years;
    if (asked) return range(asked.from, asked.to).slice(-MAX_YEARS);
    const years = new Set<number>();
    for (const def of block) {
        for (const record of records) {
            const part = record[def.entity];
            if (part) for (const year of def.perYear!.years(part as never, ctx)) years.add(year);
        }
    }
    return [...years].sort((a, b) => a - b).slice(-MAX_YEARS);
};

export const buildTable = (definition: ExportDefinition, ctx: ExportContext, limit = Number.MAX_SAFE_INTEGER): ExportTable => {
    const level = levelOf(definition.level);
    const records = level.rows(ctx.world, definition.filters);
    const known = knownColumns(definition, catalogueOf(ctx.world.projectFields));

    // Per-year columns that follow one another make one block, laid out year by year as the program's
    // workbook lays out its follow-up: "Réduction 2028, Preuve 2028, Réduction 2029, Preuve 2029".
    const resolved: { def: ColumnDef; label?: string; year?: number }[] = [];
    for (let index = 0; index < known.length; ) {
        if (!known[index].def.perYear) {
            resolved.push(known[index]);
            index += 1;
            continue;
        }
        let end = index;
        while (end < known.length && known[end].def.perYear) end += 1;
        const block = known.slice(index, end);
        for (const year of yearsOf(
            block.map((column) => column.def),
            records,
            definition,
            ctx,
        ))
            for (const column of block) resolved.push({ ...column, year });
        index = end;
    }

    const columns = resolved.map(({ def, label, year }) => {
        const header = label?.trim() || columnLabel(def, ctx.translate);
        return { key: def.key, header: year === undefined ? header : `${header} ${year}`, type: def.type, digits: def.digits, width: def.width };
    });
    const rows = records.slice(0, limit).map((record) =>
        resolved.map(({ def, year }) => {
            const part = record[def.entity];
            return part ? def.value(part as never, ctx, { record, year }) : null;
        }),
    );
    const unavailable = level.needs.some((table) => ctx.world.missing.has(table));
    return { columns, rows, total: records.length, skipped: definition.columns.length - known.length, unavailable };
};
