# With Supabase Cloud instead of your own Supabase

[Français](supabase-cloud.md) · English

Here the database, Auth and the files are a Supabase Cloud project, in Supabase's **Canada (Central)** region, and only the web container (the platform and the console pages) runs on a server of yours. Compared with [self-hosted.en.md](self-hosted.en.md): quicker to start and Supabase runs the database, but a third party holds the organization's data (in Canada), you depend on a Supabase account and plan, and some settings are in Supabase's dashboard instead of in files.

The platform makes no other call than to its own Supabase project, so the Content-Security-Policy the web container sends names that project's address and nothing else.

## 1. The Supabase project

1. Sign in at [supabase.com/dashboard](https://supabase.com/dashboard) and create a project in the organization.
2. Name it, and make a **database password** (long, random; keep it in the organization's vault: the dashboard cannot show it again).
3. **Region: "Canada (Central)"** (AWS `ca-central-1`, Montréal). Supabase lists it under *Specific regions* of the region picker; check the current list on [Supabase's regions page](https://supabase.com/docs/guides/platform/regions). **The region cannot be changed after the project exists**: a project in the wrong region is replaced by a new project (and the data moved), so check this field before pressing Create.
4. Pick a plan. A free project pauses when idle and has small limits on storage and backups, so use a paid plan for a real organization (it also adds the session settings of step 3). Check each plan's limits on [Supabase's pricing page](https://supabase.com/pricing).

Then, in the project:

- **Project Settings → API Keys**: note the **Project URL** (`https://<ref>.supabase.co`) and the **publishable key** (`sb_publishable_…`). The publishable key is meant to be in the pages. Never use the *secret* key in the web container.
- **Connect**: note the connection strings (step 4).

## 2. The web container

On a small server (1–2 vCPU, 2 GB; the build is the heaviest moment; see [hosts.en.md](hosts.en.md) to create one in Canada) with Docker and Compose 2.24+ ([README.en.md](README.en.md#what-you-need)), and two DNS names pointing to it (the platform's and the console's; there is no API name: the pages talk to Supabase directly):

```sh
sudo install -d -o "$USER" -g "$USER" /opt/carbone && cd /opt/carbone
git clone https://github.com/CorHexia/plateforme-carbone.git && cd plateforme-carbone
cp selfhost/env.web.example selfhost/.env
nano selfhost/.env        # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PLATFORM_DOMAIN, CONSOLE_DOMAIN, ACME_EMAIL
docker compose -f selfhost/docker-compose.web.yml up -d --build --wait
```

The names, the ports (80 and 443 open) and the certificates work as in [self-hosted.en.md](self-hosted.en.md#1-the-server-the-names-the-ports); `WEB_SCHEME=http://` is for a proxy of your own.

## 3. Settings in Supabase's dashboard

These are the settings that a self-hosted install makes in files. Do them before the first sign-in.

**Authentication → URL Configuration**

- Site URL: `https://carbone.example.com`
- Redirect URLs: `https://carbone.example.com/**` and `https://console.example.com/**`

**Authentication → Sign In / Providers**

- Turn **off** "Allow new users to sign up". Accounts come from the platform's admins.
- Keep the Email provider on. Leave "Confirm email" as it is: the platform creates its accounts already confirmed.
- Email OTP expiration: **86400** seconds (24 hours): the e-mails say the link lasts 24 hours.
- Turn **off** anonymous sign-ins and the phone provider.

**Authentication → Multi-Factor**: keep TOTP on (it is, by default). Whether the platform *asks* for the code is the organization's own setting, made at the first run.

**Authentication → Emails → SMTP Settings**: turn on a custom SMTP server and give it the organization's own (host, port 465 or 587, user, password, sender address and name). The built-in sender only reaches the Supabase team's addresses and a handful of mails an hour, so it cannot send invitations to real people. After that, in **Authentication → Rate Limits**, raise "emails sent" if the team is large.

**Authentication → Emails → Templates**: for each template, paste the file as it is and set the subject. The files are in `supabase/templates/` and the subjects in `supabase/templates/subjects.md`:

| Supabase template | File |
|---|---|
| Reset Password (the invitation and "forgot password" use this one) | `recovery.html` |
| Invite user | `invite.html` |
| Confirm sign up | `confirmation.html` |
| Magic Link | `magic_link.html` |
| Change Email Address | `email_change.html` |
| Reauthentication | `reauthentication.html` |

Change the wording only by editing `scripts/email-templates.mjs` and running `node scripts/email-templates.mjs`, then pasting again: never edit the generated files.

**Authentication → Sessions** (Pro plan): time-box user sessions = **144 hours**, inactivity timeout = **48 hours**, the platform's own values (shorter ones there would end sessions earlier; they are changed in the console, Sécurité). Turn on leaked-password protection there too.

## 4. The database

The direct host `db.<ref>.supabase.co` is IPv6-only on a plan without the IPv4 add-on. On an IPv4-only server, use the **Session pooler** string from **Connect** (host like `aws-…pooler.supabase.com`, user `postgres.<ref>`, port 5432). Then, from the platform's folder, on the server or on any computer with `psql` ([README.en.md](README.en.md#what-you-need)):

```sh
cd /opt/carbone/plateforme-carbone
export PGHOST='<host from Connect>' PGPORT=5432 PGUSER='postgres.<ref>' PGDATABASE=postgres PGSSLMODE=require
read -rs PGPASSWORD && export PGPASSWORD       # type the database password; it is not shown or saved
./scripts/db-apply.sh
```

The migrations create the extensions they need (`pg_cron`, `pg_net`, `unaccent`) and the private Storage bucket. If one is refused for a missing extension, enable it under **Database → Extensions** and run the script again; it resumes where it stopped.

## 5. First run

The setup code is in the database:

```sh
psql -c "select code from private.setup;"
```

(or in the dashboard's SQL editor). Then open `https://console.example.com` and follow [../first-run.md](../first-run.md): the console's setup screen, its authenticator, the first platform admin.

## 6. Updates, backups, tests

- **Update**: `git pull --ff-only`, apply the migrations (step 4) **first**, then rebuild the web container: `docker compose -f selfhost/docker-compose.web.yml up -d --build --wait`. (`scripts/update.sh` is for the self-hosted layout; it does not drive Supabase Cloud.)
- **Backups**: Supabase's own backups depend on the plan (daily backups on paid plans, point-in-time recovery as an add-on): see the dashboard's **Database → Backups**. They do **not** include the files in Storage, which are kept apart. Keep your own copy of both, off Supabase: the database with `pg_dump --format=custom` through the session pooler (a `pg_dump` at least as new as the project's PostgreSQL), and the files through Storage's S3-compatible endpoint (**Project Settings → Storage**) with any S3 tool. Test a restore on a throwaway project.
- **The SQL checks**: `./scripts/test-stack.sh` runs them on a throwaway local database, whatever you use in production ([operations.en.md](operations.en.md#running-the-sql-checks)). Never run them on the real project.
- **Outlook sync** (optional): the functions are deployed to the project with the Supabase CLI, as [../outlook-sync.md](../outlook-sync.md) says.
