# Outlook calendar sync: design

Status: **stages 1 and 2 built** (stage 1: linking, platform → Outlook, unlinking, the console's switch; stage 2: edits and deletions made in Outlook come back, sections 5.1–5.5), tested locally against a fake Microsoft; not yet tried on a real Microsoft 365 tenant. Stage 3 (sections 5.6–5.7: meetings created in Outlook, recurring series) is design only. Section 9 holds the choices made. Sections 12 and 13 list what changed while building, and how to deploy.

## 1. In one paragraph

Each team member can link their own Outlook calendar, if an admin has switched the feature on. The platform then puts that person's meetings into their Outlook calendar. When the person moves, renames or edits one of those meetings in Outlook, the change comes back to the platform. The platform's rules decide whether the change is allowed, as if the person had made it on the platform. All of the syncing runs on the server, in Supabase Edge Functions that call Microsoft Graph. The browser never talks to Microsoft, except to open Microsoft's own sign-in page once, when the person gives consent. Microsoft tokens are encrypted on the server, and no browser can read them. Switched off, which is the default, the platform makes no call to Microsoft at all.

## 2. What this changes for the client's IT

| Promise made to IT | With the Outlook sync |
|---|---|
| The browser talks only to its own Supabase | **Kept**, with one exception. To link a calendar, the browser goes to `login.microsoftonline.com` (a full-page visit, not a script loaded into the platform) and comes back. Nothing from Microsoft is ever loaded into the platform's pages. |
| No external service at runtime | **Changes when the feature is on.** The *server* (Edge Functions) calls `login.microsoftonline.com` and `graph.microsoft.com`. That is the client's own Microsoft 365 tenant, not a third party. It needs outbound HTTPS from the functions container. Nothing comes *in* from Microsoft unless section 6, option B, is chosen. Switched off: no call at all. |
| Client data stays in the platform's database | **Changes when the feature is on.** The details of a meeting go into the mailboxes of the people taking part: title, times, location, description, and the producer's and farm's names. Section 4.2 lists exactly what is sent. A "few details" mode sends only the title, the times and a link back. |
| Access rules in the database (RLS) | **Kept.** A change coming from Outlook goes through the same rules as the same person on the platform. A viewer's edit in Outlook is refused and undone. |
| Change history (`audit_log`) | **Kept.** Changes from Outlook are written to the history under the person's name, marked as coming from Outlook. |
| Second factor | **Kept.** Linking a calendar needs a session at the level the platform requires (aal2 when the second factor is on). |
| 200+ automated access checks | **More of them.** A new SQL test, `040_outlook_sync.sql`, checks that the tokens can't be read, that the sync functions are refused to signed-in users, that inbound changes obey each person's rights, and that nothing syncs while the feature is off. |
| No new dependency | **Kept.** The functions use only `fetch` and WebCrypto, both built into the Deno runtime. There is no Microsoft SDK and no `npm:` or `jsr:` import. A self-hosted runtime would otherwise download those packages at startup. |
| (new) Server pieces | The Edge Functions runtime must run (the `functions` service in the self-hosted Docker setup; built in on Supabase Cloud). The database needs the `pg_cron` and `pg_net` extensions, which come with Supabase on both. |

### What the client's IT does once

1. **Register an app** in Entra ID: single tenant (only their own accounts can link), Web platform.
   - Redirect URI: the platform's own address, exactly `APP_URL` followed by `/` (for example `https://carbone.example.com/`). It must be HTTPS, and only the users' browsers need to reach it, not Microsoft.
   - Delegated permissions: `Calendars.ReadWrite` and `offline_access`. Nothing else: the linked account's address is read from the calendar's own `owner` field, so `User.Read` is not needed.
   - Grant admin consent for the tenant if their policy stops users from consenting themselves (common).
   - A client secret (24 months at most, renewal to plan) or a certificate (their choice; a certificate is the stronger option).
2. **Set the function secrets**: `OUTLOOK_TENANT_ID`, `OUTLOOK_CLIENT_ID`, `OUTLOOK_CLIENT_SECRET`, plus `OUTLOOK_TOKEN_KEY` (32 random bytes that encrypt the tokens: `openssl rand -base64 32`) and `APP_URL` (the platform's address, where the browser returns after linking). Section 12 shows where they go.
3. **Switch the feature on** in the console.

## 3. Who links what

**Each person links their own calendar** (recommended). The permissions are *delegated*: the platform acts only in the mailbox of the person who linked, and only on calendars.

The other option, one shared calendar, is not recommended:
- it would need an *application* permission, which by default opens every mailbox in the tenant unless IT also limits it with an access policy;
- people would still have to add that calendar to their own Outlook by hand.

Who can link:
- admins, managers, advisors and viewers;
- not partner users, who have no calendar on the platform (only their portal).

A viewer's link works one way: their meetings go to Outlook, but their edits in Outlook are undone (section 5.3).

## 4. Platform → Outlook

### 4.1 Which meetings

A person's Outlook gets the meetings **where they take part** (`calendar_event_members`). It also gets the meetings they created that have no participants. The rest of the team's calendar is not copied.

- **Window**: from 30 days ago to 12 months ahead. The window moves forward each night. Older meetings are left alone.
- **Types**: every type is sent by default. Each person can untick types in their link settings, for example "Collecte de données".
- **Cancelled** (`status = cancelled`): removed from Outlook.
- **Out of office** (`out_of_office`): shown in Outlook as "Absent" (`showAs: oof`). Every other type shows as "Occupé".
- **No invitations**: the copy in Outlook has **no attendees**, so Outlook sends no e-mails. Each participant who linked gets a separate copy in their own calendar, and the platform keeps those copies the same.

### 4.2 What is sent

| Outlook | From the platform |
|---|---|
| Subject | title |
| Start / end, all day | `starts_at`, `ends_at`, `all_day` (section 7) |
| Location | location |
| Body (plain text) | description, then one line each for type, producer, farm and status, then a link: `<APP_URL>/calendar?event=<id>` |
| Category | "Plateforme Carbone" (no colour; adding a colour would need another permission) |
| Hidden property | the platform event's id, so the platform recognizes its own copies even after an unlink and a relink |

In "few details" mode, the body holds only the link. The setting applies to the whole organization and is set in the console.

### 4.3 When

A platform change puts a job in a queue (`private.outlook_outbox`), and `pg_net` wakes the sync function at once. A copy usually appears in Outlook within seconds. A `pg_cron` tick every 5 minutes retries whatever failed, waiting longer after each failure.

What puts a job in the queue:
- a meeting is created, edited or deleted;
- a participant is added (their copy is created) or removed (their copy is deleted);
- a meeting changes type or status (it may enter or leave a person's filter).

## 5. Outlook → platform

### 5.1 How changes are found

Every 5 minutes, `pg_cron` runs the sync. For each link, the sync asks Graph what changed in the calendar since the last run (a *delta query* over the window). Graph returns only what changed, so a quiet calendar costs one small request. The window of a delta query is fixed, so each night the sync starts a fresh round over the moved window.

Real-time notifications from Microsoft are possible instead (section 6), but they need an address that Microsoft can reach from outside.

### 5.2 What comes back

For a meeting the platform sent (recognized by its hidden property), these fields come back:
- subject;
- start, end and all day;
- location;
- the description, meaning the body text above the line of platform details. The rest of the body is generated and ignored.

Type, status, producer, farm and participants are changed on the platform only.

Changes the platform made itself are skipped: each copy keeps the version (`changeKey`) Outlook gave it, so an echo is not applied twice. A change applied from one person's Outlook goes out to the other participants' copies, but not back to that person's.

### 5.3 Rights

The change is applied in one database transaction that runs *as that person*: their id is set as the current user, so `authz.can_edit_event` and the history apply unchanged.

- **Allowed**: the edit is saved, and the history records it under the person's name, with the origin "Outlook".
- **Refused** (a viewer, or someone who is neither a participant nor the creator without `calendar.manage`): the Outlook copy goes back to the platform's version, and the person gets a notification ("Votre modification dans Outlook n'a pas été appliquée : …").

### 5.4 Conflicts

Edits on both sides between two syncs are merged field by field. For each copy, the platform keeps a snapshot of the last version both sides agreed on.
- A field changed on one side only: that side's value is kept.
- A field changed on both sides: **the platform wins**, because it is the shared record. The Outlook value lost in the merge is written to the history, so nothing disappears without a trace.

**Example.** Monday, the meeting is at 10:00 at the farm. Before the next sync, Julie moves it to 11:00 in Outlook, and Marc changes the location to "Bureau" on the platform. Both changes are kept: 11:00 at the Bureau. If both had changed the time, Marc's (the platform's) would win, and Julie's 11:00 would appear in the history.

### 5.5 Deletions

- **Deleted on the platform**: all copies are deleted in Outlook.
- **Deleted in Outlook** (recommended): the platform meeting **is not deleted**. The person's copy is marked "removed by the person" and not created again. If they want it back, a button appears in their link settings. Reason: one click in Outlook, sometimes made only to tidy a calendar, should not erase a team record linked to producers, farms and other people. Deleting stays a platform action.
- Other choice: an Outlook deletion deletes the platform meeting when the person has the right to. See section 9, question 3.

### 5.6 Meetings created in Outlook

Not imported by default. Option (recommended): a meeting the person files under the **"Plateforme Carbone"** category in Outlook is imported:
- type "Autre", the person as participant and creator;
- only if they have `calendar.write`;
- never if Outlook marks it private (`sensitivity` private or confidential). The privacy flag wins over the category.

Producer and farm are then added on the platform. Without the category, nothing personal from Outlook enters the platform, not even "busy" blocks.

### 5.7 Recurring meetings

The platform has no recurring meetings, so nothing recurring goes to Outlook. A recurring Outlook series filed under the category comes in **one occurrence at a time**, within the window: each occurrence becomes one platform meeting. Editing one of them on the platform changes only that occurrence in Outlook. Deleting the series in Outlook removes the person's copies of its occurrences (section 5.5).

## 6. Change notifications or polling

| | A. Polling with `pg_cron` (recommended) | B. Microsoft change notifications |
|---|---|---|
| Delay Outlook → platform | up to 5 minutes | a few seconds |
| Delay platform → Outlook | seconds (queue + `pg_net`) | the same |
| Inbound access from the Internet | **none** | Microsoft must reach `https://<supabase>/functions/v1/outlook-notify` |
| Upkeep | none | each subscription expires after 7 days at most and is renewed by the sync; the inbound endpoint has to be secured and kept up |
| Fits a self-hosted install behind the client's firewall | yes | only if IT opens that one address to Microsoft |

Recommendation: **A**. Option B can be added later without touching the rest, as a faster trigger for the same delta query. Polling would stay as the safety net.

## 7. Time zone

The platform stores instants (`timestamptz`, UTC). The organization's time zone is a setting, **America/Toronto** by default. Graph is given its Windows name, **"Eastern Standard Time"**, which is the form Graph's docs show. The mapping lives in one place in the code.

- **Timed meetings**: sent with that time zone and read back with `Prefer: outlook.timezone="Eastern Standard Time"`. Changes to and from daylight saving time are handled on both sides.
- **All-day meetings**: Outlook keeps them as dates without a time. They are written as midnight in the organization's time zone, and the end date is exclusive (a one-day meeting on Dec. 15 ends Dec. 16, as the platform already stores it).
- **One gap found in the current code**: `EventDialog.tsx` stores an all-day meeting as midnight in the *browser's* time zone. A person working from another time zone would shift the dates. *As built:* the function rounds the stored time to the nearest midnight in the organization's time zone, so Outlook gets the right date for anyone within 12 hours of it (tested with a meeting entered from Vancouver). `EventDialog.tsx` is unchanged. Changing it would also mean changing how the calendar *shows* all-day meetings, which is outside this work.

## 8. Linking, status and unlinking

### 8.1 Linking

On the platform, under Paramètres → Mon compte → "Calendrier Outlook" → "Connecter Outlook":

1. The browser asks the function `outlook-connect` (`start`). With the person's own token, the database checks the session (aal2 if required), that the feature is on and that the person may link. It keeps a single-use `state` (its SHA-256) and the PKCE verifier for 10 minutes. The function returns Microsoft's sign-in address.
2. The browser goes to Microsoft, where the person signs in and consents.
3. Microsoft sends the browser back to the platform itself (`APP_URL/?code=…&state=outlook.…`). Before anything else reads the address, `src/outlook/landing.ts` takes the code and the state out of it and opens Paramètres → Mon compte.
4. The page hands them to `outlook-connect` (`finish`), again with the person's token. The database spends the `state`, which must be this person's and fresh. The function exchanges the code for tokens (secret + verifier), reads the calendar's owner address, seals the tokens and stores them.
5. The first sync runs at once: storing the link queues the person's meetings and wakes the worker.

The code alone is worth nothing: exchanging it needs the client secret and the verifier, which only the server holds.

### 8.2 Status shown to the person

- "Connecté à jean@ferme.ca", with the last sync time.
- The types sent.
- Meetings removed from Outlook, with a button to put them back.
- When something is wrong: "À reconnecter". Microsoft refused the token (password changed, consent withdrawn, 90 days without use, account disabled). The person gets a notification and the sync stops until they link again.

### 8.3 Unlinking

- **The person unlinks**. They choose between two options:
  - "Retirer les rendez-vous de la plateforme de mon Outlook" (recommended default): every copy carrying the hidden property is deleted;
  - "Les laisser dans Outlook": the copies stay and are no longer updated.

  The tokens are then deleted. Withdrawing consent at Microsoft's end (myapps.microsoft.com) is up to the person or IT. The design asks for no extra permission to do it.
- **Membership ends** (deactivated or removed): the link and its tokens are deleted automatically. Their copies are removed while the token still works.
- **An admin switches the feature off**: syncing stops at once, and every link's tokens are deleted. Copies stay in Outlook, because there is no longer a token to remove them. The console warns about this and offers "remove the copies first" (it runs every person's unlink).

### 8.4 In the console

- A switch: "Synchronisation Outlook" (off by default). It can't be switched on while the function secrets are missing: the console shows which secrets are missing.
- The window, "few details" mode, and the organization's time zone.
- The list of linked people: status, last sync, last error. Never the tokens.

## 9. Questions for you

Each question has a recommended answer. Your OK on the list settles them all.

1. **Own calendar per person**, no shared calendar. *Recommended.*
2. **Meetings sent**: those where the person takes part (or that they created with no participants); all types by default with per-person opt-out; cancelled ones removed; no Outlook invitations. *Recommended.* Should the "few details" mode be the **default** (only the title, the times and a link go to Microsoft)? *My suggestion: full details by default, since it is the client's own tenant, with the mode available to IT.*
3. **Deletion in Outlook** only removes the person's copy, and never deletes the platform meeting. *Recommended.* Other choice: it deletes the meeting when the person may.
4. **Edits on both sides**: field-by-field merge; on a clash the platform wins and the Outlook value goes to the history; refused edits are undone in Outlook with a notification. *Recommended.*
5. **Meetings created in Outlook**: only those filed under the "Plateforme Carbone" category, never private ones; recurring ones come in one occurrence at a time. *Recommended.* Other choices: none at all (sync of platform meetings only), or "busy" blocks.
6. **Polling every 5 minutes** (with instant push from the platform); Microsoft notifications later, if IT opens an inbound address. *Recommended.*
7. **Time zone**: an organization setting, America/Toronto by default, and the all-day fix in `EventDialog.tsx`. *Recommended.*
8. **Unlinking**: default "remove the copies from my Outlook". *Recommended.*
9. **The switch** in the console (the admin tool for settings), and each person's link in the platform's Paramètres. *Recommended.*
10. **Testing against real Microsoft 365**: section 11. **I need a tenant from you**:
    - a Microsoft 365 developer sandbox (Microsoft 365 Developer Program; it is no longer free for everyone, and usually comes with a Visual Studio subscription);
    - or a test tenant or two test accounts from the client's IT;
    - or a trial Microsoft 365 Business tenant.

    Whichever it is, I need an app registered as in section 2 (I can write the steps) and its three values given to me as local function secrets, never in the repo.
11. **Build in three stages**, each one usable and reviewed before the next. *Recommended.*
    1. Linking, platform → Outlook, unlinking, the console switch.
    2. Edits from Outlook (merge, rights, undo).
    3. Import through the category, including recurring meetings.

## 10. How it is built (for review)

All in migration slot `20261214160000`–.

**Tables.** `public.outlook_links` has `organization_id`, RLS, `private.require_mfa_on` and the `audit_log` trigger (on its status, address and types, not on each sync's time). The `private` ones are closed to every API role: only the functions' service key reaches them.
- `public.outlook_links`: one per person. Holds the status, linked address, types sent, last sync, last error. A person reads and updates their own row (types only). Admins read every row, through the console.
- `private.outlook_settings`: the switch, window, details mode, time zone.
- `private.outlook_tokens`: the encrypted tokens (AES-GCM, key in `OUTLOOK_TOKEN_KEY`). No grant to `authenticated` at all. A database dump alone does not reveal the tokens without the function secret.
- `private.outlook_copies`: one row per meeting × link. Holds the Outlook id, `changeKey`, the last agreed snapshot, and whether it was removed by the person.
- `private.outlook_outbox`: the queue.
- `private.outlook_auth_states`: the `state` and PKCE values, kept for 10 minutes.

**Functions.**
- Edge Functions in `supabase/functions/` (as built):
  - `outlook-connect`: `start`, `finish` and the console's `config` (which secrets are missing), always with the caller's own token;
  - `outlook-sync`: the worker, called by `pg_net` and `pg_cron` with a token only the database holds (`private.outlook_settings.worker_token`), compared in constant time;
  - `_shared/outlook.ts`: sealing (AES-GCM), Microsoft sign-in, Graph, and turning a meeting into an Outlook event.
- Unlinking needs no function: it is a database call (`outlook_disconnect`), and the worker removes the copies.
- The functions reach the database through PostgREST. With the person's token they call the privileged functions behind their doors (`outlook_begin_link`, `outlook_finish_link`, `is_operator`). With the service key they call `public.outlook_worker_*`. Those run with the caller's rights and are granted to `service_role` alone (a SECURITY DEFINER function would have to check the second factor, which a worker has none of).
- Inbound changes go through `public.outlook_worker_apply(...)` (as built, section 13). It sets the person as the current user for the transaction, so `authz.can_edit_event` decides exactly as on the platform, and writes the history row marked as from Outlook.

**Browser.** No new address. The calls go to `<supabase>/functions/v1/…`, the same server as now.

## 11. How it is tested

- **SQL test `040_outlook_sync.sql`** on a throwaway local database (port 55480), checking that:
  - tokens and copies can't be read by any signed-in role;
  - `privileged.outlook_*` is refused to `authenticated`;
  - inbound changes follow each role's rights (viewer refused, participant allowed, `calendar.manage` allowed);
  - the history shows the person and the origin;
  - the queue fills on the right changes (participant added or removed, type filtered, cancelled);
  - nothing is queued while the feature is off;
  - `000_catalog_safety.sql` still passes.
- **Function tests (Deno)** for the merge, the time zone and all-day mapping (including daylight-saving changes), and the echo detection. *Stage 1:* the time zones and all-day dates are checked in the full local run below instead.
- **Full local run against a fake Graph.** A small fake Microsoft (token and calendar endpoints) runs in Docker (ports 55800–55899) next to a local Supabase stack. It covers the whole flow: link, push, edit on each side, conflict, deletion, unlink, expired token.
- **Then a real tenant** (question 10). The same scenarios are run by hand with two accounts in Outlook on the web, plus a daylight-saving date (the March or November change) and a recurring series.

## 12. Stage 1 as built

### What changed from the design

- **Microsoft sends people back to the platform, not to a function.** The redirect URI is `APP_URL/`. Every call to a function then carries the person's own session, and no function has to accept calls from someone who is not signed in.
- **No Vault.** The token that proves a wake-up comes from the database is in `private.outlook_settings`, which no API role can read. The functions record their own address there on each call.
- **The worker answers once its run is over** (45 seconds at most; pg_net waits up to 60). An early answer let the run be cut off.
- **All-day dates** are rounded in the function, and `EventDialog.tsx` is unchanged (section 7).
- **A deleted copy that Outlook no longer has** was made again on the next change in stage 1. Since stage 2 it is withdrawn instead (section 13).

### Files

- `supabase/migrations/20261214160000_outlook_sync.sql`, `supabase/tests/040_outlook_sync.sql` (25 checks).
- `supabase/functions/_shared/outlook.ts`, `supabase/functions/outlook-connect/index.ts`, `supabase/functions/outlook-sync/index.ts`.
- `src/outlook/landing.ts` (loaded first by `src/App.tsx`) and `src/outlook/OutlookCard.tsx` (Paramètres → Mon compte, team members only, shown only while the sync is on).
- `console/src/outlook/OutlookPage.tsx` (console → Outlook).
- The notification `outlook_reconnect` ("Outlook : reconnectez votre calendrier…").

### Deploying

The secrets are set once, wherever the functions run.

**Supabase Cloud**

```sh
supabase secrets set OUTLOOK_TENANT_ID=… OUTLOOK_CLIENT_ID=… OUTLOOK_CLIENT_SECRET=… \
    OUTLOOK_TOKEN_KEY="$(openssl rand -base64 32)" APP_URL=https://carbone.example.com
supabase functions deploy outlook-connect
supabase functions deploy outlook-sync --no-verify-jwt
```

`outlook-sync` checks its own token, so the gateway's JWT check is turned off for it. `outlook-connect` keeps the check.

**Self-hosted (Docker)**

- Add `selfhost/docker-compose.outlook.yml` after `docker-compose.carbone.yml` in `COMPOSE_FILE` (see `docs/install/`). It turns Supabase's `functions` service back on, mounts `supabase/functions/_shared`, `outlook-connect` and `outlook-sync` read-only, and passes the `OUTLOOK_*` values and `APP_URL` from Supabase's `.env`. The Caddy API block forwards `/functions/v1/*`.
- Supabase's router checks JWTs for every function when `FUNCTIONS_VERIFY_JWT=true`. The database then sends the legacy anon key with each wake-up, so the check passes. With only the new keys (`sb_publishable_…`), set it to `false`: both functions check callers themselves.

**Keep `OUTLOOK_TOKEN_KEY`.** A new key makes every stored token unreadable, and everyone has to link again.

### How it was tested

- `040_outlook_sync.sql`, plus the whole suite (41 files) and `000_catalog_safety.sql`, on a throwaway PostgreSQL 18.
- A full local Supabase stack (Docker, ports 558xx) with the real gateway, PostgREST, Auth, pg_net, pg_cron and Edge Runtime serving these functions, against a fake Microsoft (token endpoint with PKCE and refresh, calendar endpoints). 28 checks:
  - off by default;
  - start and finish, and a forged state refused;
  - sealed tokens;
  - the first copy (10:00–11:30 Eastern in winter), an edit across the switch to daylight saving time (11:00);
  - an all-day meeting entered from Vancouver;
  - a type kept out, then let back in;
  - deletion;
  - the worker refusing a wrong token;
  - a refused token ("reconnect" plus a notification), then relinking;
  - unlinking with removal;
  - a viewer linking.
- The same stack in Chrome, 12 checks:
  - the card before and after linking, the code taken out of the address;
  - a type kept out from the card, and its copy leaving Outlook;
  - a phone width with no sideways scroll;
  - the unlink dialog;
  - the console page (server state, links, switching off, journal).

  This run found a bug the SQL tests could not: through the API, a `delete` without `where` is refused. It is fixed.
- Not yet: a real tenant (section 9, question 10).

## 13. Stage 2 as built

Edits and deletions made in Outlook come back to the platform (sections 5.1–5.5).

### How it works

- **Reading.** Every five minutes, each active link that holds copies has its calendar read: Graph's `calendarView/delta` on the window, from where the last reading stopped (its `deltaLink`, kept in `private.outlook_delta`), 100 events per page. A copy is looked at only when its `changeKey` differs from the one kept with it, so our own changes never come back as edits. Each night the reading starts again on the window moved to today; a reading Microsoft no longer knows (410) starts again at once.
- **Merging.** For a changed copy, the function reads it (times in the organization's zone, body as text) and merges four fields against the values both sides last agreed on (`private.outlook_copies.snapshot`): the title, the times (all day and its days, or the start and end, as one field), and with full details the location and the description (the body above the platform's footer). Changed in Outlook only: taken. Changed on both sides, differently: the platform keeps its value. Something the platform cannot hold (an empty title, an end before the start) is not taken, and the copy is put back.
- **Applying.** `public.outlook_worker_apply` does the rest in one transaction, as the person:
  - allowed: the meeting is updated, the other participants' copies follow;
  - refused (`authz.can_edit_event` says no): nothing changes, the copy is put back, the person is told (notification `outlook_refused`);
  - an Outlook value lost to a platform change: the person is told (`outlook_conflict`), and the copy shows the platform's value again;
  - the meeting changed on the platform while the function merged: merged again (up to three times).
- **Read before write.** Before sending a change to a copy, the function checks its `changeKey`. An edit made in Outlook meanwhile is merged first, so it is never overwritten unseen.
- **Deleted in Outlook.** The copy is *withdrawn*: the meeting stays on the platform and is not sent to that calendar again. Paramètres → Mon compte says how many, with "Remettre dans Outlook" (`outlook_restore_withdrawn`, second factor required). A withdrawn copy whose meeting no longer goes to that calendar is simply forgotten.

### What changed from the design

- **The history.** The calendar had no history trigger, so platform edits of meetings are not recorded. Changes from Outlook are: `outlook_worker_apply` writes an `audit_log` row (`table_name` `calendar_events`, `new_data.origin` `outlook`, the person as actor) for an edit applied, refused (`new_data.outlook_refused`) or lost (`new_data.outlook_lost`). No screen shows calendar history yet. The rows carry no producer, so they stay out of the producers' history pages.
- **Copies are recognized by their Outlook id**, kept with each copy, not by the hidden property (which `calendarView/delta` does not return).
- **Copies made by stage 1** have no agreed values. When the platform has not changed since the copy was sent, the platform's version is taken as agreed. Otherwise, an Outlook edit made before stage 2 was installed cannot be told apart from a clash, and the platform's version stays.
- After an edit is applied, the person's own copy may be sent once more (when Outlook does not show the merged result). This is harmless: it changes nothing visible.

### Files

- `supabase/migrations/20261214161000_outlook_sync_inbound.sql` (new: `private.outlook_delta`; the copies' `snapshot` and `withdrawn_at`; `outlook_worker_copies`, `_withdrawn`, `_polled`, `_apply`; `outlook_restore_withdrawn`; the plan, claim, `done`, clock and `outlook_my_link` replaced; notifications `outlook_refused`, `outlook_conflict`).
- `supabase/functions/_shared/outlook.ts` (reading Outlook's times back, the merge), `supabase/functions/outlook-sync/index.ts` (reading, read before write, withdrawn copies).
- `src/outlook/OutlookCard.tsx` (withdrawn copies, "Remettre dans Outlook"), `src/notifications/NotificationsBell.tsx` and `src/i18n/` (the two notifications).
- `supabase/tests/040_outlook_sync.sql` (30 checks now).

### Deploying

Apply the new migration, then deploy both functions again (same commands as section 12). Nothing else: no new secret, no new permission in Entra ID (reading the calendar is part of `Calendars.ReadWrite`).

### How it was tested

- `040_outlook_sync.sql` and the whole suite (42 files, 365 checks), with `000_catalog_safety.sql`, on a throwaway PostgreSQL 18.
- The merge and time conversions, by script (Node): Toronto times on both sides of the daylight-saving change, the section 5.4 example, a clash, all-day moves, a meeting turned all day, an emptied title, an end before the start, stage-1 copies, "few details".
- The full local stack against the fake Microsoft (now with `calendarView/delta`, paging and edits "in Outlook"):
  - stage 1's 28 checks again, all passing with the stage-2 worker;
  - 17 stage-2 checks: an edit applied as the person (11:00 Eastern = 16:00 UTC) and reaching the other copies; no echo; a viewer's edit undone and told; a clash (the platform's "Salle B" kept, "Bureau" in the history, the person told); both sides kept when they change different fields; a deletion withdrawn, not brought back by later changes, then put back; a stale reading (410) started again; paging followed.
- In Chrome: the withdrawn line and its button (desktop and phone, no sideways scroll), putting back, both notifications in the bell, a notification opening its meeting.

### To confirm on a real tenant

- Graph honours both preferences in one `Prefer` header (`outlook.timezone`, `outlook.body-content-type="text"`).
- A description written in Outlook's editor (HTML) reads back as the same text (line ends and blank lines are ignored in the comparison).
- After the platform changes a copy, the `changeKey` Graph's reading reports equals the one the change returned. If it does not, the copy is read once more and found unchanged.
