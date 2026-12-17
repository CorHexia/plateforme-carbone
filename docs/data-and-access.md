# Data model, access and documents

How the database is laid out, who may read and write what, and how files are stored. The rules are enforced by the database (RLS policies, constraints, triggers) and checked by the SQL tests in `supabase/tests`; the app only hides what a role cannot use. For the big picture, see [architecture.md](architecture.md).

## Data model

| Table | What it holds |
|---|---|
| `organizations`, `memberships`, `role_permissions` | Who belongs where, with which role |
| `profiles` | One per auth user, kept in sync by a trigger on `auth.users` |
| `producers` | The client: an individual or a company (`kind`), with a lifecycle `status` |
| `producer_contacts` | A producer's contact people: owners and their shares, successor, manager, accountant, agronomist; at most one primary |
| `producer_assignments` | Which advisor follows which producer |
| `farms` | The operations a producer runs; estimates are per farm. Productions follow SCIAN / NAICS Canada 2022 (`20261126190000_productions_scian`) |
| `livestock_inventories` | Average head count per farm, year and IPCC category, with the manure management system |
| `farm_inputs` | Per farm and year: synthetic and organic nitrogen, urea, limestone, dolomite, diesel, gasoline, propane |
| `emission_factor_sets`, `emission_factors`, `gwp_sets` | Reference data with sources (IPCC 2006 Tier 1, AR5/AR6); the farm engine's factor book is `emission_factor_sets.factors` |
| `emission_estimates` | A farm's results by year: typed in as they are, or calculated with every line and its numbers; never edited, a new one supersedes the old |
| `documents`, `document_versions` | Files about a producer (optionally a farm, or one of its practices), a project, a partner, any of these together, or the organization alone: title, description, category, document date; every uploaded version of the file |
| `calendar_events`, `calendar_event_members` | Team calendar: meetings, farm visits, data collection, training, time off; participants |
| `notifications` | One user's notifications (assignments, invitations, new documents, welcome), written by triggers |
| `partners` | The partners that fund, advise or buy in the projects (types, contact person, logo); the only outside organizations that can be given access to the platform |
| `external_parties`, `external_party_types` | The outside organizations that are not partners (auditors, laboratories, consultants, public bodies), each with one or more types of the organization's own list; those of type `verifier` can be named as a project's third-party verifier |
| `projects`, `project_partners`, `project_farms` | A project over a few years with its incentives and its optional third-party verifier (`verifier_id`); its partners (each with roles) and enrolled farms (with their producer). Always at least one of each |
| `farm_transfers` | A farm handed over to another producer: when, from whom, to whom, why. The farm moves with its data and keeps its projects |
| `practices` | Each organization's catalogue of reduction practices (A1 … V6 by default): code, name, description, colour, archived or not |
| `partner_types` | Each organization's list of partner types (the eight former built-in ones by default): name, description, emoji, colour, order, archived or not; `partners.partner_types` and `project_partners.roles` hold their codes |
| `client_types`, `event_types`, `document_categories` | The organization's other lists (`20261126190100_organization_lists`), same shape plus `system` (values the app relies on: they keep their name and stay offered); `farms.client_type`, `calendar_events.event_type` and `documents.category` hold their codes |
| `farm_practices`, `farm_practice_years`, `farm_practice_notes` | A practice on a farm, optionally under a project the farm is enrolled in: progress, years, estimated reduction, follow-up, cost, subsidy; its year-by-year observed reduction, proof, verification and incentive eligibility; its notes |
| `farm_carbon_assessments` | A farm's reference carbon assessment and yearly follow-ups (t CO₂e, kg CO₂e/kg milk, GHG report), typed in from the reports |
| `audit_log` | Every insert, update and delete, with old and new values and the author |
| `private.temporary_passwords` | Hash of a colleague's temporary password, until they choose their own |

## Access

Roles live in tables, never in the JWT, so a change applies on the next request.

| Role | Producers | Farms, practices, livestock, estimates | Partners, projects | Delete producers | History |
|---|---|---|---|---|---|
| admin | all, read and write | write | manage | yes | all, including membership changes |
| manager | all, read and write | write | manage | no | producers' history |
| advisor | assigned (and the ones they create) | write, for those | read | no | for those |
| viewer | all, read only | read only | read | no | producers' history |
| partner | the name and picture of their projects' producers | in their portal, read only: the enrolled farms, practices under those projects with their years, carbon assessments, the documents shared with their partner | their projects (no notes), co-partners' names and logos | no | none |

A partner user represents one partner (`memberships.partner_id`) and reads no table of the program directly: `public.partner_portal()` returns their portal (their projects, the farms enrolled in them, the practices' follow-up and carbon assessments, the documents shared with their partner, the meetings they are invited to), column by column, without the team's notes or the producers' details. A document reaches a partner only once shared with it (`document_shares`, by admins and managers); the database refuses a share to a partner outside the document's projects. Admins and managers open a partner's portal as its users see it (Partenaire → Portail). Everything the rest of the team sees of the organization as a whole requires the `organization.read` permission, which every role but partner has. Only admins change the practice catalogue and the organization's lists (`settings.manage`). An admin adds a partner user from the partner's Portail tab, or under Utilisateurs like a colleague, choosing the partner they represent. `supabase/tests/011_partner_portal.sql` checks the portal and the shares.

Every rule is enforced by RLS policies and checked by `supabase/tests/001_access_and_estimates.sql`; the app only hides what a role cannot use. On top of the roles, every request needs the second factor (see [security.md](security.md#sign-in-second-factor-and-sessions)). `000_catalog_safety.sql` fails if a table lacks RLS or the second-factor rule, or anything is granted to `anon`.

Rules that keep it that way:

- New tables get no API access automatically: grant what the app needs, to `authenticated` only, in the migration that creates the table, and enable RLS there.
- New functions: `revoke execute ... from public, anon` unless anonymous callers truly need them.
- Policies call the `authz.*` helpers as `= any ((select authz.orgs_with('…'))::uuid[])`. The cast is required, and the `select` makes Postgres evaluate the call once per query.
- Estimates are created only by `public.create_entered_estimate()` (a result typed in) and `public.create_emission_estimate()` (a calculation), both for whoever may write the farm's data; there is no insert, update or delete grant on the table.
- What a partner reaches is decided in two places that must agree: the `authz.partner_*` helpers (files, shared documents, co-partners' logos) and `privileged.partner_portal` (the portal's content, and the team's preview of it). Both show what is running: a cancelled project and a farm that withdrew from a project (`project_farms.status = 'withdrawn'`) leave the portal and its files, a completed project or enrollment stays, and a farm that left one project stays through another it is still in (`028_partner_running_scope.sql`).

## Documents

A document is about a producer (and maybe one of its farms or practices), a project (a third-party verification report, an agreement), a partner (`partner_id` says what it is about; partners still see only what is shared with them), an external party (`external_party_id`: the auditor's report, a laboratory's analysis; the link opens no right, migration `20261128235000_external_parties`), several of these, or the organization alone (migration `20261128233000_documents_without_producer`). A practice brings its farm and a farm its producer; all links are in the document's organization, which never changes, and they can be changed afterwards. Deleting a project, a partner or an external party leaves its documents to the organization; deleting a producer still deletes its documents. Who reads and writes: a producer's document follows the producer's rules (`producers.read_all` / `write_all`, or the producers assigned to the user); any other is read by the whole team (`organization.read`) and written by admins and managers (`producers.write_all`, or `projects.manage` for a project's, `partners.manage` for a partner's). An advisor can link their producer's document to a project but not take it out of the producer. A document without a producer cannot be shared with partners, and moving a document to another producer or farm withdraws the shares its new place no longer allows. `supabase/tests/022_documents_without_producer.sql` checks the rules.

Files live in the private Storage bucket `private`, a producer's document under `<organization>/producers/<producer>/<document>/<file>`, any other under `<organization>/documents/<document>/<file>`, and a new version in a `v-<id>/` folder inside its document's folder; the browser only ever gets signed links valid for an hour (one minute for downloads). A link shown in a page serves for 55 minutes, also after that page has closed (`useSignedUrl` in `src/documents/storage.ts`): the browser keeps a picture under its link, so coming back to a page does not fetch its pictures again; signing out empties what is kept. Upload order: the browser compresses photos (`src/lib/images.ts`: HEIC conversion, 1920 px, about 0.5 MB, plus a 320 px thumbnail), uploads the file, then inserts the row. The insert is refused unless the file is really in the document's own folder, and the size and type are read from Storage, not from the client. Storage policies apply the document's own read and write rules once its row exists, whatever folder the file is in (a document moved to another producer, or out of the producers, keeps its files where they were uploaded); before that, the folder decides (the producer's rules, or those who may add a document without a producer). The bucket accepts PDF, Office, CSV, text and image files only (no HTML or SVG), up to 20 MB.

In the app, Documents (the menu) lists every document the user can see and adds any document. The upload dialog's "Lié à" block offers a producer, a farm, a project, a partner and an external party, each in its own field and all optional: a farm brings its producer, and nothing chosen keeps the document as the organization's own. On a producer's, farm's, project's, partner's or external party's page, that link is set and the others are offered; a project's page offers only its farms and its partners. An advisor has to pick one of their producers. Lists show the links in one "Lié à" column (a project by its code) and filter by "Lié à…": a producer, farm, project, partner or external party, or "Sans lien". A document's page shows its links as chips and in a "Lié à" card where they can be changed; a practice's proof keeps its producer and farm. Each of those pages has a Documents tab (`DocumentsTab` in `src/documents/DocumentsGrid.tsx`); the pickers, labels and the rule for who may keep a document without a producer are in `src/documents/links.tsx`, mirrored in `authProvider.canAccess` for the buttons. The table fits the room it is given (a CSS container): the title takes what the other columns leave, and a narrow room (a laptop with the menu open) drops the size column, then the upload date.

`document_date` is the date of the document itself (received, issued, photo taken); `created_at` is the upload; `year` is the follow-up year a proof or GHG report is for (set by the row it was attached from, empty for other documents, which then count for the year of their date). A file is never replaced in place: "Nouvelle version" uploads into the document's folder and `public.add_document_version()` makes it current, either keeping the previous version (still listed, downloadable, deletable) or dropping it (the app then deletes its file). `public.delete_document_version()` refuses the current version. Deleting a document deletes the files of all its versions.

A producer's picture lives in `<organization>/producers/<producer>/avatar/`; a trigger refuses any other path or a file that was not uploaded. The browser shrinks it to 512 px first and removes the old file once the new one is saved.

Rows first, then their files. A file that a document or one of its versions points at cannot be deleted from Storage by anyone (`authz.file_in_use`, a restrictive policy): delete the document or the version, then its files, as the app does, so the deletion is in the history. The files a deleted producer or partner leaves behind (their rows are gone, so the usual rules no longer open their folder) can be read and removed by those who write every producer of the organization, or manage its partners (`authz.can_remove_leftover_object`), which is what lets the app's clean-up after a deletion work (`029_file_cleanup.sql`).
