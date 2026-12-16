# Working on the code

Run the platform on a computer, build it, change the database, and find your way in the code. To install it on a server, read [install/](install/). The vocabulary and the big picture are in [architecture.md](architecture.md).

## Run it

```sh
pnpm install
cp .env.example .env.local   # fill in the Supabase API address and its publishable key
pnpm dev                     # the platform: http://localhost:5180
pnpm console                 # the operator console: http://localhost:5190
```

The app needs a running Supabase to talk to. Stand one up from [install/self-hosted.en.md](install/self-hosted.en.md) (its "on your own computer" section needs no domain or certificate), apply the migrations, and put its API address and publishable key in `.env.local`.

`pnpm build` typechecks (strict) and builds the platform into `dist/`; `pnpm console:build` does the same for the console into `console/dist/`. Both builds fail when `VITE_SUPABASE_URL` is not set, and each writes a `security-headers.caddy` file next to its pages: the Content-Security-Policy and the other security headers, with that build's Supabase address filled in (`vite.config.ts`, from `selfhost/web/headers-*.caddy`). The web container reads it and never serves it. `pnpm typecheck` and `pnpm console:typecheck` check without building.

The first load is the frame of the app (sign-in, layout, data and access rules), not every page: each page's code is a file of its own that loads on first visit (`src/pages.tsx`), and the pages that used to come with the first load are fetched one by one in the background once someone is signed in (the team's for the team, the portal's for partner users; not when the browser asks to save data), so opening them stays instant. English is fetched when it is chosen. The libraries the first screen needs are in one `vendor-….js` file (`vendorChunk` in `vite.config.ts`): its name changes when the libraries do, or when the app starts using a piece of them it did not use before; an update that only touches the app's own code leaves it alone, and a returning browser then fetches that code and keeps the rest. `index.html` also names the Supabase address (a `preconnect` line, filled in from `VITE_SUPABASE_URL`), so the browser opens that connection while the code loads and the app's first request (who is signed in) does not wait for it. When a page's file is gone (a tab left open across an update whose old `assets/` were removed), the page reloads once onto the new version. The web container serves only the newest build, so a tab left open across an update reloads once.

Link previews (WhatsApp, Slack…) come from the `og:` tags in `index.html` and the picture `public/og-image.jpg`; set your own address there. Messaging apps keep a preview for a long time, so after changing the picture, rename it or add `?v=2` to its address.

## Database

Migrations live in `supabase/migrations` and are applied in order by `scripts/db-apply.sh`, which records them in `supabase_migrations.schema_migrations` (the Supabase CLI's table). Use the script, not `supabase db push`: the CLI fails on the migrations whose bodies use `begin atomic`, while `psql` runs them. Tests in `supabase/tests` each run in a transaction and roll back.

```sh
. scripts/db-env.sh      # PG* variables from a self-hosted Supabase folder ($SUPABASE_DIR/.env)
./scripts/db-apply.sh    # the migrations the database has not seen yet
./scripts/db-test.sh     # every SQL test; "all tests passed: N checks in M files"
```

`scripts/test-stack.sh` does all of it on a throwaway stack (up, apply, test, down), and is the way to run the checks without touching a real database: see [install/operations.en.md](install/operations.en.md#running-the-sql-checks). **Run the SQL tests only on a throwaway database**, never on the one that holds the organization's data. A new migration is a new file with a later timestamp; an applied migration is never edited.

The migrations create the private Storage bucket and the extensions the platform uses (`pg_cron`, `pg_net`, `unaccent`, `pgcrypto`), so a new database needs nothing set up by hand. No sample data ships: the first run ([first-run.md](first-run.md)) creates the organization, and everything else is entered in the platform.

Rules for new tables, functions and policies are in [data-and-access.md](data-and-access.md#access) and [security.md](security.md#sign-in-second-factor-and-sessions); `supabase/tests/000_catalog_safety.sql` fails when one is broken.

## Code layout

## Code layout

```
src/
  App.tsx              resources, routes and providers
  pages.tsx            every page, loaded on first visit; the background fetch of the others
  providers/           Supabase data provider, auth provider, access cache
  i18n/                fr.ts (default), en.ts
  theme.ts, styles/    MUI theme built from the active theme, colour tokens (CSS variables); global CSS (icon classes)
  themes/              the six colour themes, the device's choice, the picker (Paramètres > Préférences)
  icons/               two-tone icon family
  layout/              top bar (search, bell), user menu, side menu, the menu's model (navModel); compact/: the phone's bars and "Plus" sheet
  compact/             the phone layout: when it is on (layoutMode, useCompact), bottom sheets, section tiles, swipe
  search/              producer search palette (Ctrl K), recently viewed
  dashboard/           overview page
  producers/ farms/ livestock/ documents/ photos/
  partners/            partner list (cards), profile with logo, creation
  externalParties/     external parties (outside organizations that are not partners): list, page, creation, their types, the project's verifier field
  projects/            project list (partner and producer bubbles), page, creation with its partners (none for a démarche volontaire) and farms, the kind (ProjectKind)
  practices/           practice catalogue (chip, settings editor)
  orgLists/            the organization's lists (partner, client and meeting types, document categories): hook, chips, tile picker, Paramètres → Listes editor
  partnerTypes/        partner-type wrappers over orgLists for the partner screens
  farmPractices/       a farm's practices: summary cards, practice dialog (progress; tabs for years, details, notes, documents), incentives
  program/             a farm's programme tab (dashboard columns, carbon assessments), a producer's projects
  settings/            Paramètres: preferences, account, organization settings (tabs)
  tracking/            the workbook's sheets, organized by farm or as in Excel, and the .xlsx export
  estimates/           estimate page, formulas, shared breakdown with tooltips
  calculator/          quick estimator
  deliverables/        deliverables of a project (docs/deliverables.md)
  exports/             Excel export templates (docs/exports.md)
  library/             the Bibliothèque: team and personal entries (docs/library.md)
  notes/               private notes and their sharing (docs/notes.md)
  outlook/             the Outlook calendar sync's card and landing (docs/outlook-sync.md)
  organization/        the organization's name and logo, read before sign-in
  members/             Utilisateurs: colleagues and partner users, their security
  account/             Mon compte: name, password, authenticator
  portal/              the partner portal
  sharing/             sharing documents with partners
  navigation/          the page trail
  login/               sign-in page
  auth/                sign-in steps, second factor, sessions, password e-mails
  calendar/            team calendar
  notifications/       the bell
  history/             change history wording and timeline
  common/              section cards, in-place editing, the form (refused saves, unsaved typing), number inputs, fields
  quickCreate/         creating a partner, producer, farm or external party from a picker, over the form that needs it (dialog, forms, the pickers' "create" line)
  address/             address fields: countries, provinces and states, Canadian municipalities, postal codes
  domain.ts            codes shared with the database CHECK constraints
```

```
console/               the operator console: its own site (setup, accounts, organization, security, journal, updates, Outlook)
selfhost/              the web container (Caddy), the Docker Compose overlays, the throwaway test stack
scripts/               db-apply, db-test, test-stack, backup, restore, update, e-mail templates, municipalities
supabase/              migrations, SQL tests, e-mail templates, Edge Functions (Outlook sync)
docs/                  these documents; docs/install/ the install guides
```
