# Custom project fields

What an organization keeps about each project beyond the platform's own
information: a funding file number, a budget, a signing date, a region of the
program… Admins define the fields in **Paramètres → Champs des projets**; those
who manage projects fill them in on each project; the Excel exports offer each
field as a column ([exports.md](exports.md)).

## Who does what

| | Admin | Manager | Advisor, viewer | Partner user |
|---|---|---|---|---|
| Define, rename, reorder, archive, delete fields | yes | no | no | no |
| Fill the values in on a project | yes | yes | no | no |
| Read the values (project page, exports) | yes | yes | yes | no |

The same rules as the rest of the project: fields need `settings.manage`, values
need `projects.manage`, reading needs `organization.read`. Partner users read
no project row; their portal names the columns it gives, so the values stay
within the team.

## A field

- A **name** (80 characters, unique whatever its case, archived fields
  included) and an optional **hint** shown under the input.
- A **type**, chosen once: text (2,000 characters), number, date, or a list of
  1 to 100 choices (each given once, 80 characters at most). The type never
  changes afterwards: its values would no longer fit another one.
- A place in the order (the arrows in Paramètres), which is the order on the
  project's page and in the exports' picker.
- **Archived** or offered. An archived field is no longer on the project's form
  and takes no new value; the values already given stay, on the project's page
  (marked) and in the exports.

A field that holds a value on some project cannot be deleted, only archived,
as with the organization's lists. A choice removed from a list stays on the
projects that already have it ("Sud (retiré de la liste)" on the form); it can
no longer be chosen anew.

## Where they show

- The project's page: a **Champs personnalisés** card under the description,
  folded to one line while nothing is filled in, edited in place like the
  other cards. Nothing when the organization has no field.
- The new project form: a card across the page with the fields still offered,
  saved in the same call as the project (`public.create_project`).
- The Excel exports: one column per field under **Champs personnalisés**.

## Data

- `public.project_fields` (migration `20261214130100_project_fields.sql`):
  `name`, `description` (the hint), `field_type` (`text`, `number`, `date`,
  `list`), `choices`, `sort_order`, `active`.
- `public.projects.custom_values`: one JSON object per project, keyed by the
  field's id: `{"<field id>": "PAEF-2027-114", "<field id>": 12500.5}`. A number
  is a JSON number, a date `YYYY-MM-DD`, a list's value the choice's text.

The trigger `projects_custom_values` checks every value that is new or changed
(its field belongs to the project's organization, is offered, and the value fits
its type), drops emptied values and trims text. A value saved unchanged is not
checked again, which is how removed choices and archived fields keep their
values. Refusals answer `PROJECT_FIELD_UNKNOWN`, `PROJECT_FIELD_ARCHIVED` or
`PROJECT_FIELD_INVALID` (23514); deleting a field in use answers
`PROJECT_FIELD_IN_USE` (23503); changing a type `PROJECT_FIELD_TYPE_FIXED`.
Every change to a field, and every change to a project's values, is in the
change history (`audit_log`).

`public.create_project` is redefined by this migration with the body of
`20261214110000` plus `custom_values`. A later migration that redefines it must
keep `custom_values`: `037_project_fields.sql` checks it.

## Code

| File | What it holds |
|---|---|
| `src/projectFields/projectFields.ts` | Types, `useProjectFields`, how a value is shown, the limits |
| `src/projectFields/ProjectFieldsEditor.tsx` | Paramètres → Champs des projets |
| `src/projectFields/ProjectCustomFields.tsx` | The inputs, the project page's card, the new project form's card |
| `src/projectFields/i18n.ts` | The texts (`app.project_fields.*`), French and English |
| `src/exports/sources/custom.ts` | The exports' columns |

## Checking it

`supabase/tests/037_project_fields.sql`: who reads and defines fields, who
fills values in, what a field and a value may be, archived fields and removed
choices, deleting, `create_project`, people outside the team, the history. Run
it with `./scripts/test-stack.sh` ([exports.md](exports.md#checking-it)).
