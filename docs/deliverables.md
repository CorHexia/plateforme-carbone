# Livrables (deliverables)

A livrable is a thing the team has to deliver: a name, notes, a due date and a
responsible person. It holds a **checklist of steps**. Each step has a status
and a **weight**, and the livrable's progress follows from the steps that are
done. A livrable may concern any number of **projects, farms, producers,
partners and external parties**, in any mix, or nothing at all. It shows on
the page of each one.

- Database: `supabase/migrations/20261214120000_deliverables.sql` (first
  version), reshaped by `20261214120100_deliverables_todo.sql`
- Tests: `supabase/tests/036_deliverables.sql`
- App: `src/deliverables/` (rules in `model.ts`, shared with the Excel export)

Where people see them:

- **The Livrables page** (`/deliverables`, in the Programme section of the
  menu): every livrable, most urgent first. It has an add line at the top:
  type a name and press Enter. "Plus de détails" and "Nouveau livrable" open
  the full form. The filters are:
  - "Lié à": any project, farm, producer, partner or external party;
  - "Mes livrables": those where you are responsible for the livrable or for
    one of its steps;
  - late, and due within 30 days;
  - the four states.

  Links can open the page in a given state: `?open=<id>` opens one livrable,
  `?urgency=late` and `?state=blocked` set the filters (the overview's links
  use them), and `?new` opens the form.
- **A Livrables tab** on the page of a project, farm, producer, partner and
  external party. It lists the livrables linked to that record, with the
  count and the number late, and a "Terminés (n)" switch that shows the done
  ones. It has its own add line, and what is added there starts linked to the
  record. A producer's tab also lists the livrables of their farms.
- **The overview's "À faire" card** has a line for late livrables and a line
  for blocked ones. Each links to the filtered list.
- **The partner portal**: the livrables shared with partners, on the portal's
  home page and in a Livrables tab of each project. They are read only, and
  each one expands to show its steps.

A livrable opens in a centred dialog. Its top shows:

- what it concerns, as chips;
- the progress bar, its state and "2 étapes faites sur 4";
- a line saying whether it is late or when it is due.

The dialog has three tabs:

- **Étapes**: the checklist. A step can be ticked, given a status from its
  menu, given a weight, renamed in place, moved, edited (due date,
  responsible person) or deleted. "Tout marquer comme fait" ticks every step.
- **Détails**.
- **Historique**.

A livrable without steps has a "Marquer comme terminé" button instead of the
bar. In the lists, the round mark on the left ticks such a livrable in place;
for a livrable with steps it shows the progress as a ring and opens the
livrable.

Livrables added during a visit stay at the top of the list, under the add
line, until the page is left, so what was just typed is in sight.

## Tables

### `public.deliverables`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `organization_id` | uuid | The organization; fixed once set. |
| `name` | text | Required, 1–200 characters. |
| `description` | text | "Notes" in the app. Optional, up to 5,000 characters. |
| `due_date` | date, optional | When it is due. Decides whether it is late. |
| `done` | boolean | With steps: kept by the database (every step done). Without steps: ticked by hand. |
| `done_at`, `done_by` | | Set by the database when it becomes done; emptied when it is reopened. |
| `responsible_id` | uuid, optional | A `profiles.id`: an **active team member** (any role that reads the organization), never a partner user. Becomes empty if the profile is deleted. |
| `shared_with_partners` | boolean | Off by default. On: partners see it in their portal (see below). |
| `created_by`, `created_at`, `updated_at` | | Set by the database. |

### `public.deliverable_steps`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `organization_id` | uuid | Copied from the livrable. |
| `deliverable_id` | uuid | Its livrable; fixed. Deleting the livrable deletes its steps. |
| `name` | text | Required, 1–200 characters. |
| `status` | text | `todo`, `in_progress`, `blocked` or `done`. Default `todo`. |
| `weight` | int 1–100 | Default 1. How much the step counts in the livrable's progress. The app offers 1, 2, 3, 4, 5, 8 and 10 in its menu, and any value up to 100 in the step's form. |
| `due_date` | date, optional | The step's own date: shown on the step, red when passed and not done. |
| `responsible_id` | uuid, optional | Same rule as the livrable's. |
| `position` | int ≥ 0 | Its place in the checklist. A new step goes last. |
| `done_at`, `done_by` | | Set by the database when the step becomes `done`; emptied otherwise. |
| `created_by`, `created_at`, `updated_at` | | Set by the database. |

### `public.deliverable_links`

One row per thing a livrable concerns. A row names **exactly one** of
`project_id`, `farm_id`, `partner_id`, `external_party_id` or `producer_id`.
A farm's row also carries the farm's producer, filled in by the database, so
a producer's page finds the livrables of their farms.

- The same record cannot be linked twice to one livrable.
- The livrable and what it concerns must be of the same organization.
- Deleting a livrable deletes its links. Deleting a project, farm, producer,
  partner or external party deletes only its links: the livrable stays.
- Rows are added and deleted, never changed (the app compares the old and new
  lists when a livrable is edited).

### Statuses of a step

| Value | French | English |
| --- | --- | --- |
| `todo` | À faire | To do |
| `in_progress` | En cours | In progress |
| `blocked` | Bloqué | Blocked |
| `done` | Fait | Done |

## Computed values (never stored)

Today is the reader's local date (`YYYY-MM-DD`). Dates are compared as plain
calendar dates. `src/deliverables/model.ts` holds every rule below; the
Excel export uses the same functions.

- **Progress**: the weight of the done steps divided by the weight of all the
  steps. A livrable without steps is at 0 % or 100 %, depending on whether
  it is ticked. It is shown rounded to the nearest whole percent.
- **A step's share**: its weight divided by the weight of all the steps. The
  app shows it beside the weight ("×3 · 43 %").
- **State** of a livrable, in this order:
  1. done (Terminé) when ticked or when every step is done;
  2. otherwise blocked (Bloqué) when a step is blocked;
  3. otherwise in progress (En cours) when a step is in progress or done;
  4. otherwise to do (À faire).
- **Late**: not done, with a due date before today. A livrable due today is
  not late yet. **Days late** are counted from the due date to today.
- **Due soon**: not done, not late, due between today and 30 days from today.
- **A project's progress** (Excel export): the plain average of the progress
  of the livrables linked to the project.

Example: a livrable with three steps:

| Step | Weight | Status |
| --- | --- | --- |
| Transmettre les registres | 2 | done |
| Visite des fermes | 3 | blocked |
| Répondre aux constats | 2 | to do |

- Progress = 2 / (2 + 3 + 2) = 29 %.
- State = Bloqué.
- Once the visit is done: (2 + 3) / 7 = 71 %, and the state becomes En cours.

## What the database does on a save

- A step that becomes `done` gets `done_at` and `done_by`; one that stops
  being done loses them.
- After any step is added, deleted or changes status, the livrable's `done`
  follows: true when it has steps and all of them are done.
- On a livrable that has steps, `done` cannot be set by hand: the steps
  decide it. Without steps, the tick is what people set.
- A livrable that becomes done gets `done_at` and `done_by`; reopening it
  empties them.
- A step's `position` defaults to the next free place.
- A farm's link gets the farm's producer.
- The organization of a step and of a link is copied from the livrable.

## Who can do what

| Role | Read | Add, change, tick, link | Delete a livrable | History |
| --- | --- | --- | --- | --- |
| Admin | ✓ | ✓ | ✓ any | ✓ |
| Manager | ✓ | ✓ | ✓ any | ✓ |
| Advisor | ✓ | ✓ | the ones they added | ✓ |
| Viewer | ✓ | | | ✓ |
| Partner user | Shared livrables only, in the portal, with their steps and links | | | |

- Permissions (`role_permissions`): `deliverables.write` (admin, manager,
  advisor) adds and changes livrables, their steps and their links;
  `deliverables.manage` (admin, manager) deletes any livrable. Reading uses
  `organization.read`.
- **Partner users** read the livrables that have `shared_with_partners` on
  and that are linked to either:
  - a project they take part in that is not cancelled
    (`authz.partner_projects()`);
  - or their own partner.

  They read those livrables' steps and links, nothing else, and never the
  history (`authz.partner_deliverables()`). In the portal the chips only name
  what a livrable concerns: they do not link to the team's pages.
- Like every table: Row Level Security, the second factor required
  (`private.require_mfa_on`), nothing for anonymous visitors.

## History

Every insert, change and delete of the three tables goes into `audit_log`.
The whole team (`organization.read`) reads it; partner users do not. A
livrable's Historique tab shows its own changes, its steps' and its links'
("a ajouté l'étape…", "a lié le livrable à…"). A step's position, `done_at`
and `done_by` are not shown.

## From the first version (20261214120000)

The first version had activities (headings), five statuses with Annulé, a
percentage typed by hand, planned and actual dates, one project and one farm
per livrable. The migration converts what was there:

- Each activity becomes a livrable. Its livrables become the new livrable's
  steps, in their order, keeping their due date and responsible person, and
  À venir becomes À faire. Cancelled ones are left out.
- The new livrable is due when its last step is. Its responsible person is
  the one most of its steps had. It is shared with partners if any of the
  old ones was. It is linked to the project and to the steps' farms.
- A livrable without an activity stays a livrable without steps. It is done
  when it was done or cancelled, and it stays linked to its project and its
  farm.

The history keeps every old row as it was.

## For the Excel export

`src/exports/sources/deliverables.ts` reads the livrables with their steps
and links. It takes progress, state and lateness from
`src/deliverables/model.ts`, so the file and the screens agree.

- **"Livrable" level**: one row per livrable and per linked project; a
  livrable linked to no project has one row without a project.
- **Columns**:
  - name, notes, status (the state above) and progress;
  - steps done and number of steps;
  - due date, late, and the date it was done;
  - responsible person, "Lié à", and whether partners see it.
- **Project columns**: number of livrables, done, average progress, late.
- **Status filter**: À faire, En cours, Bloqué, Terminé.
