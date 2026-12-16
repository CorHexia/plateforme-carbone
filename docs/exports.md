# Excel exports

People choose what goes into an Excel file from the projects' data, and keep
that choice as a template to make the same file again later with the day's data.
The page is **Exports Excel** (`/exports`, in the Programme section of the menu).
A project's page has an **Exporter** button that runs any template for that
project only, or starts a new export filtered on it.

## What a person chooses

1. **One row per**: project, farm (a farm in a project: a farm in two projects
   has two rows), practice, or deliverable (livrable).
2. **Columns**, in the order wanted, each with the heading it gets in the file
   (the column's own heading unless renamed). A row carries the parts above it:
   a practice row also offers its farm's, producer's, project's and partners'
   columns. A project row offers totals (farms taking part, practices,
   estimated and observed reductions, confirmed performance incentives,
   deliverables done, late, progress). The organization's own project fields
   (Paramètres → Champs des projets, [project-fields.md](project-fields.md))
   are columns too, under **Champs personnalisés**, headed with each field's
   name; an archived field is still offered, marked "archivé".
3. **Filters**: projects, project status, partners (the projects they take part
   in), whether farms withdrawn from a project are kept (marked "(retirée)", as
   in the program workbook), practices and practice status (practice rows),
   deliverable status (deliverable rows), and the years of the per-year columns.

**Per-year columns** (the yearly follow-up of practices, the yearly carbon
assessments) give one column per year: the years of the filter, or every year
that has data. Per-year columns that follow one another are laid out year by
year, as the program workbook lays out its follow-up
("Réduction 2028, Preuve 2028, Réduction 2029, Preuve 2029").

A preview shows the first 20 rows and the total.

## The file

Written in the browser with `src/lib/xlsx.ts` (no library), on the program
workbook's theme and green table style (`TableStyleMedium21`): one sheet of
data as an Excel table (filters on every heading, banded rows, frozen headings
and first column), real numbers, amounts, percentages and dates; a second
sheet, "À propos", with the template, the date, who exported, the row level,
the number of rows and the filters. The writer is fetched only when someone
exports.

## Who sees what

- The data is read with the person's own session, through the normal data path
  (`readAll` in `src/providers/dataProvider.ts`, every row, in steps): each
  table's rules (RLS) decide what the file holds. An advisor's file only holds
  the producers assigned to them. There is no database function behind the
  export.
- Partner users have no export (they read no program table; their portal is
  curated).
- Templates (`public.export_templates`, migration `20261214130000`, test
  `supabase/tests/037_export_templates.sql`):
  - everyone on the team (admin, manager, advisor, viewer) saves **personal**
    templates, seen by their author only (not even by admins);
  - a **shared** template is seen by the whole team; sharing one, changing a
    shared one or deleting it takes the permission `exports.share` (admins and
    managers). Everyone can copy a shared template into their own;
  - names are unique among the shared templates, and among each person's own;
  - every change is in the change history (`audit_log`).

A template holds only the choice (JSON, version 1: level, columns with their
headings, filters), never data. The database checks its shape (an object, a
level, 1 to 500 columns, 64 KiB at most).

## Code

| File | What it holds |
|---|---|
| `src/exports/registry.ts` | The types: parts of a row (`Entity`), tables, column definition, the loaded data (`World`), value helpers |
| `src/exports/sources/*.ts` | The columns, one file per source of data; `sources/index.ts` lists them |
| `src/exports/sources/custom.ts` | One column per custom project field (`project.custom.<field id>`), made from the fields read |
| `src/exports/levels.ts` | The row levels: the parts a row carries, the tables always read, the filters that apply, the default columns, the rows in order |
| `src/exports/definition.ts` | A template's JSON: read leniently, written compactly |
| `src/exports/table.ts` | Definition → the file's columns (per-year columns spread over their years) and rows; the tables to read |
| `src/exports/load.ts` | Reads the tables needed, nothing else; a table the database does not have yet counts as empty |
| `src/exports/run.ts` | Builds the file and downloads it (lazy) |
| `src/exports/workbook.ts` | The workbook itself (lazy) |
| `src/exports/ExportsPage.tsx`, `ExportBuilder.tsx` | The page: templates, builder, preview, saving |
| `src/exports/ProjectExportButton.tsx` | The project page's button |
| `src/exports/i18n.ts` | The texts (`app.exports.*`), French and English |

## Adding columns

A column is an entry in a source file:

```ts
{ key: 'farm.city', label: 'app.exports.col.farm_city', type: 'text', width: 22, value: (farm) => text(farm.city) }
```

- `key` is what templates keep: never change it, never reuse one for another
  meaning. A key that disappears is skipped when a template is opened or run,
  with a notice ("1 colonne de ce modèle n'existe plus").
- `type` is how the file writes it: `text`, `integer`, `decimal`, `money`,
  `percent` (0–100, written as an Excel percentage), `date` (YYYY-MM-DD or a
  timestamp, written as an Excel date), `year`.
- `value(row, ctx, { record, year })` reads its part of the row; `ctx.world`
  holds every table read, indexed; `ctx.translate` the texts.
- `needs` names tables read besides the part's own (a verifier's name: `external_parties`).
- `perYear: { years }` makes it a per-year column; `years` says which years a row has data for.

Add the label to `src/exports/i18n.ts` (French and English), and, for a new
source, spread its columns into `COLUMNS` in `sources/index.ts`. A column whose
heading the organization writes itself (a custom field) gives it in `title`,
shown as it is instead of `label`; `mark` adds a short mark in the picker.

The columns on offer are a catalogue: `COLUMNS` plus the organization's custom
fields (`catalogueOf(fields)` in `sources/index.ts`), so the picker, the preview
and the file read the fields before a template is opened. A custom field's key
holds the field's id: a renamed field keeps its place in every template, a
deleted one is skipped like any column that disappears. A new kind of
row is a level in `levels.ts`. Nothing else changes: the picker, the preview,
the file and the templates follow.

**Project changes** (removing a project field, adding one): add or remove the
entry in `sources/project.ts`. **Livrables**: `sources/deliverables.ts` follows
`public.deliverables`, its steps and its links (20261214120100) and takes the
module's rules for progress, state and lateness from `src/deliverables/model.ts`
(docs/deliverables.md), so the file and the screens always agree. A livrable
that concerns two projects has a row in each and counts in both projects'
totals; one that concerns no project has a row without a project, unless the
filters keep only some projects.

## Checking it

- Database: `supabase/tests/037_export_templates.sql` and
  `037_project_fields.sql` (with `000_catalog_safety.sql`), with the repo's
  throwaway stack: `./scripts/test-stack.sh` (selfhost/test-stack). Next to
  another check, give it a name and a port of its own:
  `COMPOSE_PROJECT_NAME=<name> TEST_DB_PORT=<port> ./scripts/test-stack.sh`
  (set both on every call: without the port, Compose remakes the database on
  55432 and its data is gone). Both files read only the rows they make, so they
  also pass on an installed platform.
- The engine (rows, totals, filters, per-year layout, the file) can be checked
  without a browser: bundle `src/exports` with esbuild for Node (with
  `providers/dataProvider` replaced by a stub), feed `assembleWorld` some
  rows, run `buildTable` and `buildExportWorkbook`, and open the file with
  any .xlsx reader.
