# Notes, own name, and smaller changes

## Notes

A page of its own ("Notes", in the menu under the calendar, `/notes`). A note is a
title (optional) and a text (up to 5,000 characters), written by one person, which
may be about one producer, one farm or one project.

**A note is private to its author.** Nobody else reads it, administrators included.
The author can share it:

| With | How | Who reads |
|---|---|---|
| the whole team | switch "Partager avec toute l'équipe" (`notes.shared_with_team`) | everyone with `organization.read` |
| chosen colleagues | `note_shares.user_id` | those colleagues, while they are active members of the team |
| chosen partners | `note_shares.partner_id`; only for a note about a project, and only partners taking part in that project | the partner's users, in the project page of their portal (card "Notes de l'équipe"), nothing else of the notes |

Only the author sees, adds and removes the shares, edits or deletes the note.

How the database holds to it (`supabase/migrations/20261214140100_notes.sql`, checked by
`supabase/tests/038_notes.sql`):

- `authz.can_read_note(...)` is the one reading rule; it is read at the moment of reading, so a
  colleague who leaves the team, a partner that leaves the project, or a note moved to another
  project simply stop seeing it (and the shares that no longer fit are removed).
- No back door: there is no organization-wide policy over notes.
- The change history (`audit_log`) records that a note or a share was created, changed or deleted, by
  whom and when, but never the title, the text or what the note is about (`private.audit_note_change`
  replaces the generic audit trigger, which copies whole rows and files them under their producer,
  readable by admins).
- A note is about something its author may read (an advisor links only the producers they follow).
- Deleting a producer, farm or project keeps the note (unlinked); deleting an account deletes its notes.
- Tables carry the second-factor rule like every table.

Not built: a "Notes" tab on producer, farm and project pages (the dialog accepts a starting subject,
`NoteDialog`'s `about` prop, for that); the team's preview of a partner's portal does not show notes
(it would show the previewer's own, not the partner's).

Files: `src/notes/` (page, dialog, helpers), `src/portal/PortalNotes.tsx`.

## Own name

Paramètres → Mon compte, pencil on the account card (`src/account/ChangeName.tsx`). It writes
`profiles.full_name` (already the person's to change), reloads the access and the identity, so the app
bar and the greeting follow at once. Migration `20261214140000_profile_name_mirror.sql` mirrors the name
into `auth.users.raw_user_meta_data.full_name` (the e-mail templates read it) and trims it; a blank name
removes it.

## Removed

- The quick calculator (`/calculator`, `src/calculator/`, its menu entry, texts and icon). The farm estimate
  engine stays: farm and producer pages (`EstimatesTable`, `NewEstimateButton`, `ExplainTooltip`,
  `latestPerFarm`), the estimate page (`EstimateShow`) and the sign-in page (`gasLabel`) use `src/estimates`.
  `public.preview_emission_estimate` is no longer called by any screen and was left in the database.
- The "Climat humide" switch on farms (form, quick create, farm page). `farms.wet_climate` stays, true by
  default; a farm already saved as dry keeps that value, which can no longer be changed in the app.
- On the overview: the "kg CO₂e/kg lait corrigé" line, the "Réductions réelles" and "Incitatifs" cards.
  "Émissions de référence" is now "Bilan carbone".
