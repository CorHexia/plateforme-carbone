# Running it: updates, backups, checks, troubleshooting

[Français](operations.md) · English

For the self-hosted layout of [self-hosted.en.md](self-hosted.en.md): the platform in `/opt/carbone/plateforme-carbone`, Supabase's folder in `/opt/carbone/supabase`. (With Supabase Cloud, see [supabase-cloud.en.md](supabase-cloud.en.md#6-updates-backups-tests).)

## Updates

Updates come from GitHub, when the organization decides: nothing is pushed to the server. The platform follows the `main` branch of its repository; read what changed before updating (`git log --oneline HEAD..origin/main` after a `git fetch`, or the repository's page), and update first on a copy if the organization has one.

```sh
cd /opt/carbone/plateforme-carbone
SUPABASE_DIR=/opt/carbone/supabase ./scripts/update.sh
```

It does, in this order, and stops at the first failure:

1. a **backup** (below), so a bad update can be undone;
2. `git pull --ff-only` (it refuses when the folder holds local changes that would be overwritten);
3. the **migrations** the new version brings, one transaction each (`scripts/db-apply.sh`): the database moves first, so the new pages never find an older database than they expect;
4. the **web container** is rebuilt (the platform and the console are compiled from the new code) and everything that changed restarts, with `docker compose up -d --wait`.

`--no-backup` and `--no-pull` skip steps 1 and 2 (the second for a version copied in by hand). People who have the platform open in a browser get the new version by themselves: the sign-in page reloads at once, and inside the app what happens is chosen in the console, **Mises à jour** (nothing, a banner, or a reload).

An applied migration is never edited: a new version brings new migrations, and `db-apply.sh` skips the ones the database has recorded. A migration is **not** reversed by going back to an older version of the code: to go back, restore the backup taken before the update (below) and check out the older version with `git`.

**Supabase's own images** are updated separately, when Supabase publishes a release the platform has been checked with. In `/opt/carbone/supabase`, run Supabase's `sh update.sh` (it merges the new compose files with your `.env` and keeps the platform's overlay, which is a separate file), back up first, check `docker compose config --quiet`, and run the SQL checks on a throwaway stack of the same version. Keep `selfhost/test-stack/docker-compose.yml` on the same image versions as Supabase's compose.

## Backups

```sh
cd /opt/carbone/plateforme-carbone
SUPABASE_DIR=/opt/carbone/supabase ./scripts/backup.sh /var/backups/carbone
```

One new folder per run, named by date and time, holding:

| File | What |
|---|---|
| `database.dump` | the whole database (`pg_dump`, custom format): the data, the accounts and their authenticators, the list of files, the history |
| `storage-files.tar.gz` | the files of Supabase Storage (documents, pictures), read through the Storage container |
| `env` | Supabase's `.env`: the database password and the keys |

It runs while the platform is in use (the dump is one consistent picture of its start, and the files are copied right after: run it at night). The newest 14 backups are kept (`KEEP=30` for 30). The folder is readable by its owner alone: **a backup holds personal data and the keys**.

Every night, from the administrator's crontab (`crontab -e`):

```
30 2 * * *  cd /opt/carbone/plateforme-carbone && SUPABASE_DIR=/opt/carbone/supabase ./scripts/backup.sh /var/backups/carbone >> /var/log/carbone-backup.log 2>&1
```

(create `/var/log/carbone-backup.log` first, owned by that account). A backup on the server's own disk does not survive losing the server. **Copy the backups off it**, encrypted, to another site or provider that the organization chooses (for example with `rsync` to another machine, or `rclone` to storage of its own), and keep at least one copy in Canada. Providers' snapshots of the whole disk are a good extra, not a replacement: they are not consistent with a running database.

**Restore.** On the same server, to put an installation back to the state of a backup (what happened since is lost):

```sh
SUPABASE_DIR=/opt/carbone/supabase ./scripts/restore.sh /var/backups/carbone/20261213-023000
```

It asks you to type `yes`, stops everything but the database, loads the dump (`pg_restore --clean`) and the files, and starts the platform again. On a **new server**: install as in [self-hosted.en.md](self-hosted.en.md) up to and including `docker compose up -d`, but put the backup's `env` file in place of the freshly generated `.env` first (the keys must be the same, or the accounts' sessions and stored secrets do not match), keep the platform's settings in it, do **not** apply the migrations, then run `restore.sh`. Afterwards, `./scripts/db-apply.sh` applies the migrations the code has gained since the backup.

**Test a restore** once, and then every few months, on a throwaway machine: a backup nobody has restored is only a hope. The scripts were checked this way: an installation emptied of its containers and data, rebuilt, restored; the accounts could sign in, the files opened, all the migrations and the scheduled jobs were back.

## Running the SQL checks

`supabase/tests` holds the platform's automated access checks: more than 300 of them, in about 40 files, that sign in as each role and verify what it may read and write, that the second factor is enforced, that nothing is granted to anonymous visitors, that every table has its access rules, and so on. The organization's IT can run them, to verify the claims made about the platform, on a **throwaway stack that holds nothing real**:

```sh
cd /opt/carbone/plateforme-carbone
./scripts/test-stack.sh
```

Needs Docker with Compose and `psql`, no domain, no Supabase account. In about 20 seconds (more the first time, to download the images) it:

1. starts a database, Auth and Storage in Docker (the same images as Supabase's self-hosted release), bound to `127.0.0.1:55432`, with made-up passwords that mean nothing anywhere else;
2. applies every migration;
3. runs every file of `supabase/tests`, each in a transaction that rolls back, and counts the checks;
4. removes the containers and their data.

It ends with `all tests passed: N checks in M files`, or `FAILED:` with the files that failed (every file runs, even after a failure). It uses its own connection settings whatever `PG*` variables the shell holds, so it cannot reach another database. Other forms:

```sh
./scripts/test-stack.sh --keep      # leave it running afterwards, to look around (psql: ./scripts/test-stack.sh psql)
./scripts/test-stack.sh up | apply | test | down
TEST_DB_PORT=55600 ./scripts/test-stack.sh     # another port, if 55432 is taken
```

Run them after every update on a separate machine or in the organization's CI, **never on the production database**: a few checks create accounts and organizations (inside transactions that roll back), but nothing that works on real data should run next to it.

## Troubleshooting

All of these run in `/opt/carbone/supabase`.

| What you see | What to look at |
|---|---|
| The pages do not open, or the browser warns about the certificate | `docker compose logs web --tail 100`. Caddy could not get a certificate: the three names must resolve to this server (`dig +short`), ports 80 and 443 must reach it (the provider's firewall, then `ufw`), `ACME_EMAIL` must be set. Let's Encrypt limits retries (five failures an hour for a name): fix the cause, wait, then `docker compose restart web`. |
| `docker compose` says `!reset` or `!override` is not known | Compose is older than 2.24: update the Docker packages (`docker compose version`). |
| The sign-in page says the platform is not configured | The first run is not done: [../first-run.md](../first-run.md). If it was done and the page still says so, the migrations are not applied, or the pages were built with the wrong `SUPABASE_PUBLIC_URL` or key: check `docker compose config` and rebuild (`docker compose up -d --build web`). |
| The browser shows "blocked by Content-Security-Policy" | The pages were built with another API address than the one in use. The address in `SUPABASE_PUBLIC_URL` is built into the pages and into the policy: change it, then rebuild the web container. |
| An invitation e-mail does not arrive, or arrives in Supabase's plain English | `docker compose logs auth --tail 100`: a refused SMTP login, a wrong port (465 is TLS from the start, 587 STARTTLS), a sender the server refuses. Plain wording means Auth could not fetch the template from `http://web:8081`: `docker compose ps` shows whether `web` is healthy, and `docker compose restart auth` retries. Auth sends at most one mail a minute to the same address. Meanwhile an admin can give a temporary password. |
| File upload fails with an error | `docker compose logs storage --tail 100`. On a Mac with Docker Desktop, add `docker-compose.macos.yml` ([self-hosted.en.md](self-hosted.en.md#on-your-own-computer)). On a server, look at the disk (`df -h`) and at the files' owner. |
| `502` from the API address | The gateway is not up: `docker compose ps`, then `docker compose logs api-gw rest auth --tail 50`. |
| `Bind for 127.0.0.1:8000 failed: port is already allocated` | Another program holds the port. Change `API_GW_HTTP_PORT` (or `DB_HOST_PORT`) in the `.env`. Two Supabase stacks cannot share one host: Supabase's compose gives its containers fixed names. |
| The disk fills up | `docker system df`, then `docker image prune` for the images an update left behind. Database and files are under `volumes/` of the Supabase folder and in Docker volumes; the backups' folder is a likely culprit (`KEEP`). |
| `db-apply.sh` stops on a migration | Read the message: it names the migration and stops there; the database keeps what earlier ones did (one transaction each) and the failing one did nothing. Do not edit the migration; report it. |
| A person lost their phone, or the console's password | The admin resets the authenticator (Utilisateurs), or an operator does (console, Comptes). If no operator can sign in: the SQL in [../first-run.md](../first-run.md#lost-console-access). |

Logs: `docker compose logs <service> --since 1h`. Services: `web`, `api-gw`, `auth`, `rest`, `storage`, `imgproxy`, `db`. Everything the platform changes is also in the organization's history inside the app, and every console action in the console's **Journal**.

## Security, for the IT team

- **What listens**: only Caddy on 80 and 443. The database (`127.0.0.1:5432`) and Supabase's gateway (`127.0.0.1:8000`) are not reachable from outside; the dashboard is off.
- **What the API shows**: Auth, the REST API of the `public` schema and Storage, and, only with the Outlook sync, the Edge Functions. Everything else answers 404.
- **Secrets**: Supabase's `.env` (mode 600) holds the database password, the JWT keys and the SMTP password. Keep it out of any repository, and in the vault. The publishable key is the only key in the pages, and RLS decides what it allows.
- **Rotate** the database password or the keys with Supabase's own scripts (`utils/db-passwd.sh`, `utils/rotate-new-api-keys.sh`), then rebuild the web container, since the publishable key is built into the pages.
- **Updates** of the operating system (`unattended-upgrades`) and of Docker are the organization's to apply; the images' versions are pinned by Supabase's release.
- **Audit**: the application's history (`audit_log`) and the console's journal are in the database and in every backup.
- **Something to strengthen?** What protects the platform, how to check it, and how to write to us: [../../SECURITY.md](../../SECURITY.md).
