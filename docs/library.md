# Library (Bibliothèque)

A page of its own ("Bibliothèque", in the menu under "Outils", `/library`): the team's references,
readings, documents and links, and each person's own. It replaces the programme Guide (`src/guide/`, the
`/guide` route and the help button on a farm's "Démarche" card, all removed).

## What an entry is

| Kind | What it holds |
|---|---|
| **Link** | a web address (required), a title, a description |
| **Reference** | a title, authors, year, source, notes, and optionally a web address |
| **Document** | a title and either an **uploaded file** or a **link to a file**, never both |

Every entry also has a description and **free tags** (lower case, at most 20 of 40 characters; the
tags already in use are suggested). The list searches title, description, authors, source, notes,
address and tags, and filters by kind, by who it is shared with ("Équipe" / "Personnelle"), by tag, and
"Ajoutées par moi". An entry opens in a centred modal (`?entry=<id>` in the address, so it can be
shared) with the tabs Détails (changed in place), Fichier (documents with a file: preview, download,
versions) and Informations (who added it, when, who may change it). On a phone the modal is full
screen with the tabs on top, and the list is one line per entry.

## Nothing is ever fetched from a linked site

No preview, favicon, thumbnail or "page title" lookup: an address is only text until the person
chooses to open it, in a **new tab** (`target="_blank"`, `rel="noopener noreferrer"`,
`referrerPolicy="no-referrer"`). Only `http` and `https` addresses are accepted: the screen refuses
anything else, and so does the database (`library_entries.url` check), so a `javascript:`, `data:`,
`file:` or `ftp:` address cannot be stored. An address typed without a scheme ("www.exemple.org") is
saved with `https://`. The page loads nothing from outside the platform (checked in a browser: no request
to any other origin while adding, listing, opening and deleting entries).

## Who may do what

Permissions (`role_permissions`): `library.write` for admin, manager and advisor; `library.manage`
for admin and manager. Reading needs `organization.read` (so the viewer reads; partner users have
no access to the library).

| | Shared entry | Personal entry |
|---|---|---|
| Read | everyone of the team | its author only |
| Add | `library.write` | `library.write` |
| Change, delete | its author; and `library.manage` (admin, manager) | its author only |
| Make personal or shared again | its author only (the database refuses anyone else) | its author only |

A **personal** entry ("Personnelle" switch) is invisible to everyone else, administrators included, and
so is its file (documents list, versions, Storage object). Deleting an account deletes its personal
entries and their files; its shared entries stay, with no author.

## Files

An uploaded file is an ordinary `documents` row tied to its entry by `documents.library_entry_id`
(one file per entry, no producer, farm, project, partner or external party; its title and description
follow the entry's). It uses the same Storage bucket, versions and file cleanup as every document, and
is never shared with partners. Deleting the entry deletes the file, its versions and (from the screen) the
stored files. The Documents and Photos pages leave library files out (`library_entry_id@is: null`).
If saving the file fails when adding a document, the new entry is removed again.

## How the database holds to it

`supabase/migrations/20261214150000_library.sql`, checked by `supabase/tests/039_library.sql`:

- `public.library_entries` with row-level security through `authz.can_read_library_entry` and
  `authz.can_write_library_entry` (the one rule each; a personal entry is also covered by restrictive
  policies on `documents`, `document_versions` and `storage.objects`), the second-factor rule
  (`private.require_mfa_on`), nothing granted to `anon`, column grants (`created_by`, `private_to`,
  `tags_text` are kept by the database, `kind` and the organization never change).
- Existing functions are patched where they stand (same method as earlier migrations):
  `privileged.add_document_version` and `delete_document_version` accept a library file, and
  `private.audit_row_change` leaves the personal rows out.
- **History** (`audit_log`): creating, changing and deleting a *shared* entry is recorded. A personal
  entry, the `documents` row of any library file, and the versions of a personal file are never recorded
  (the decision is taken from the row itself, so it also holds when an account is deleted).

## Not built

- A change history tab on an entry (the `audit_log` rows exist for shared entries).
- Categories as an organization list: tags are free. Turn them into a list (Paramètres → Listes) if the
  team wants a fixed vocabulary.
- Sharing an entry with chosen colleagues or partners (an entry is the team's or its author's).

## Files

`src/library/` (`LibraryList`, `LibraryDialog`, `LibraryCreateDialog`, `TagsInput`, `library.tsx`),
`LibraryIcon` in `src/icons/`, the `library_entries` entries of `src/providers/dataProvider.ts` and
`src/providers/authProvider.ts`, `libraryEntryId` in `src/documents/upload.ts`, texts under
`app.library.*` and `resources.library_entries` (French and English).
