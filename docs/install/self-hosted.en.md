# Install on a Linux server, step by step

[Français](self-hosted.md) · English

Read [README.en.md](README.en.md) first (what you need). The commands are for Ubuntu Server 24.04 LTS; Debian 12 is the same. `example.com` stands for the organization's domain: replace it everywhere. Where a command says `$USER`, it is the account you sign in with over SSH (not root).

The result of these steps was checked end to end on a throwaway stack: every migration applied, the SQL checks passed, the first run done in a browser (setup code, console account, authenticator, first admin, platform sign-in, invitation e-mail, a PDF uploaded and previewed), a backup restored on an emptied installation. HTTPS with a public certificate could not be tried that way (Let's Encrypt needs a real domain); everything else around it was.

## 1. The server, the names, the ports

1. Create the server ([hosts.en.md](hosts.en.md)) and note its public IP address.
2. At the domain's DNS, make three records pointing to that address (type A, plus AAAA if the server has an IPv6 address):

   ```
   carbone.example.com   A   203.0.113.10
   console.example.com   A   203.0.113.10
   api.example.com       A   203.0.113.10
   ```

   Wait until they answer (`dig +short carbone.example.com`) **before** starting the platform: Caddy asks Let's Encrypt for the certificates at its first start, and a name that does not resolve yet makes it retry slowly.
3. Let ports 22 (SSH), 80 and 443 (TCP), and 443 (UDP, optional, HTTP/3) in from the internet, and nothing else. On the server, if you use `ufw`:

   ```sh
   sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw enable
   ```

   Docker publishes container ports around `ufw`, so the platform's own files bind everything but 80 and 443 to `127.0.0.1`: the cloud provider's firewall (security group) is the one to rely on, with `ufw` as a second line.

## 2. Tools, Docker, and Supabase's project folder

All of the platform lives under one folder, `/opt/carbone`:

```sh
sudo apt-get update && sudo apt-get install -y git curl postgresql-client
sudo install -d -o "$USER" -g "$USER" /opt/carbone
cd /opt/carbone
git clone https://github.com/CorHexia/plateforme-carbone.git
```

Supabase publishes a script that installs Docker and sets up its self-hosted folder, with fresh passwords and keys. Use the version the platform was checked with (`self-hosted/v0.8.6`):

```sh
curl -fsSL https://raw.githubusercontent.com/supabase/supabase/self-hosted/v0.8.6/docker/setup.sh -o supabase-setup.sh
less supabase-setup.sh          # read it before running it
sh supabase-setup.sh --ref self-hosted/v0.8.6 --project-dir supabase
```

It installs Docker Engine and the Compose plugin if they are missing (add `--skip-deps` if you have installed them yourself), copies Supabase's `docker/` folder to `/opt/carbone/supabase`, makes the secrets and keys, and asks four questions. Answer:

| Question | Answer |
|---|---|
| `SUPABASE_PUBLIC_URL` | `https://api.example.com` |
| `API_EXTERNAL_URL` | `https://api.example.com/auth/v1` |
| `SITE_URL` | `https://carbone.example.com` |
| `PROXY_DOMAIN` | `api.example.com` (not used by the platform) |

If it added you to the `docker` group, sign out and back in. Then:

```sh
cd /opt/carbone/supabase
rm -f .env.old docker-compose.yml.old    # leftovers of the setup; .env.old holds secrets
chmod 600 .env
docker compose version                   # 2.24 or newer
```

`/opt/carbone/supabase/.env` now holds the database password, the secret keys and the publishable key (`SUPABASE_PUBLISHABLE_KEY`, `sb_publishable_…`, the one meant to be in the pages). **Copy `.env` somewhere safe now** (a password manager or the organization's vault): without it, a backup cannot be restored on a new server.

## 3. Settings

### Supabase's `.env`

Open `/opt/carbone/supabase/.env` and set these (the lines exist already; change them, do not add a second copy):

```sh
# Who can sign up: nobody. Accounts are made by the platform's admins.
DISABLE_SIGNUP=true
ENABLE_EMAIL_AUTOCONFIRM=false
ENABLE_PHONE_SIGNUP=false
ENABLE_ANONYMOUS_USERS=false

# Where Auth sends people back to: the platform (SITE_URL above) and the console.
ADDITIONAL_REDIRECT_URLS=https://console.example.com/**

# The API shows the `public` schema only. The `privileged` schema must stay out.
PGRST_DB_SCHEMAS=public

# Mail, through the organization's own SMTP server (port 465: TLS from the start; 587: STARTTLS).
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=carbone@example.com
SMTP_PASS=the-smtp-password
SMTP_ADMIN_EMAIL=carbone@example.com
SMTP_SENDER_NAME=Plateforme Carbone
```

Leave `ENABLE_EMAIL_SIGNUP=true`: it keeps the e-mail-and-password sign-in on (sign-ups are refused by `DISABLE_SIGNUP`). The authenticator (TOTP) is on by default. Without an SMTP server, leave the `SMTP_*` lines as they are: invitations will fail, and admins will give temporary passwords instead.

### The platform's settings

Supabase's compose reads a list of files from `COMPOSE_FILE`. The platform adds two: the web container and what Auth needs (e-mail templates, second factor). Replace Supabase's `COMPOSE_FILE` line and append the platform's settings:

```sh
cd /opt/carbone/supabase
sed -i '/^COMPOSE_FILE=/d' .env
cat /opt/carbone/plateforme-carbone/selfhost/env.example >> .env
nano .env
```

At the end of the file, set `PLATFORM_DOMAIN`, `CONSOLE_DOMAIN`, `API_DOMAIN` (the three names) and `ACME_EMAIL` (a real address of the organization). Leave `WEB_SCHEME` empty. Every line of `selfhost/env.example` says what it does. Check that Compose reads everything without a complaint:

```sh
docker compose config --quiet && echo ok
```

What the overlay does (`selfhost/docker-compose.carbone.yml`, commented line by line): adds the web container; leaves out Realtime, Edge Functions, the pooler and the dashboard; keeps the database (127.0.0.1:5432) and Supabase's gateway (127.0.0.1:8000) off the network; turns the authenticator on in Auth; gives Auth the e-mail templates (the web container serves them to Auth on Docker's own network) and their subjects; sets the e-mail link's life to 24 hours.

## 4. Start

```sh
cd /opt/carbone/supabase
docker compose up -d --build --wait
docker compose ps
```

The first start downloads about 5 GB of images, builds the web image (a few minutes: it compiles the platform and the console) and starts seven containers. Every one should be `healthy`. Caddy gets the three certificates at that point:

```sh
docker compose logs web | grep -i "certificate obtained"
curl -sI https://carbone.example.com | head -5
```

If a certificate is not obtained, see [Troubleshooting](operations.en.md#troubleshooting).

## 5. The database

The platform's tables, rules and functions come from the migrations in `supabase/migrations`. Apply them from the platform's folder, with the connection read from Supabase's `.env`:

```sh
cd /opt/carbone/plateforme-carbone
export SUPABASE_DIR=/opt/carbone/supabase
. scripts/db-env.sh
./scripts/db-apply.sh
```

About 60 migrations apply in a few seconds; the script says `migrations up to date` at the end, and runs again without harm (it skips what the database has seen, recorded in `supabase_migrations.schema_migrations`). It uses `psql`, one migration per transaction. Do **not** use `supabase db push`: the Supabase CLI fails on the migrations whose body is `begin atomic … end`, which `psql` runs without trouble.

The migrations also create the private Storage bucket, the extensions the platform uses (`pg_cron`, `pg_net`, `unaccent`, `pgcrypto`, all in Supabase's image) and these scheduled jobs, which need nothing from you: the expiry of temporary passwords, the trimming of the sync's log, and, only when the Outlook sync is on, its two wake-ups.

## 6. First run

Read the one-time setup code from the database:

```sh
. scripts/db-env.sh      # if this is a new shell
psql -c "select code from private.setup;"
```

Open `https://console.example.com`. With nothing set up, the console shows the setup screen: the code, the first console account (e-mail, name, password of 12 characters or more), the organization's name and country, a logo (optional) and the second-factor switch (on by default, recommended). Then the console asks to set up its own authenticator, and then to add the **first platform admin**, who receives an invitation e-mail, or a temporary password to pass on. That admin then signs in at `https://carbone.example.com`. Details, the rules, and what to do with a lost code or a lost console password: [../first-run.md](../first-run.md).

Until the setup is done, the platform's sign-in page says it is not set up yet and shows a button to open the console.

## 7. Check it

- `https://carbone.example.com` shows the sign-in page, with the organization's name and logo after the setup.
- An invitation e-mail arrives, in French or English by the person's language, with the platform's look.
- Only the expected ports listen: `sudo ss -ltnp | grep -v 127.0.0.1` shows Caddy on 80 and 443, SSH on 22, and nothing else.
- The security headers are there: `curl -sI https://carbone.example.com | grep -i -E "content-security-policy|strict-transport|x-frame"`. The policy names only `'self'` and `https://api.example.com`.
- The API answers only what the app uses: `curl -s https://api.example.com/` says `Not found`; `…/auth/v1/health` answers 401 without the key.
- Sign-up is closed: `curl -s -X POST https://api.example.com/auth/v1/signup -H "apikey: <the publishable key>" -H 'content-type: application/json' -d '{"email":"a@b.co","password":"x12345678901"}'` is refused.
- A first backup works: [operations.en.md](operations.en.md#backups).

## Options

### The dashboard (Studio)

Off by default, as the platform never needs it. To look at the database in Supabase's dashboard, start it for a while and reach it through an SSH tunnel (it is bound to `127.0.0.1` and is not served by the web container):

```sh
cd /opt/carbone/supabase && docker compose --profile admin up -d studio meta
# on your computer:
ssh -L 8000:127.0.0.1:8000 you@api.example.com      # then open http://localhost:8000
```

It asks for `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD` of the `.env`. Stop it afterwards: `docker compose --profile admin stop studio meta`. Port 8000 is Supabase's `API_GW_HTTP_PORT`; if another program on the server holds it, change that line of the `.env`.

### The Outlook calendar sync

Off by default; with it off the platform makes no call to Microsoft. To offer it: register an application in the organization's Microsoft Entra tenant ([../outlook-sync.md](../outlook-sync.md) lists what it needs), then add the five `OUTLOOK_…` values (commented at the end of `env.example`) to the `.env`, add `/opt/carbone/plateforme-carbone/selfhost/docker-compose.outlook.yml` to `COMPOSE_FILE` after the platform's file, and run `docker compose up -d`. That starts Supabase's Edge Functions service with the platform's two functions. Keep `OUTLOOK_TOKEN_KEY` safe: a new one unlinks everyone.

### Behind your own proxy

If the organization's proxy or load balancer holds the certificates, make the web container speak plain HTTP: in the `.env` set `WEB_SCHEME=http://`, and `WEB_HTTP_PORT=8080` (and leave 443 unused); your proxy forwards the three names to that port, keeping the `Host` header. Set `ADDITIONAL_REDIRECT_URLS`, `SITE_URL` and the others to the `https://` addresses as before: the pages are built with those. Behind a proxy the security headers still come from the web container.

### A different Supabase version

The platform is checked with the version above. To move to a newer one, use Supabase's own `update.sh` in `/opt/carbone/supabase` (it merges the new compose files and keeps your `.env`; it does not back up data: run the platform's `scripts/backup.sh` first), then check `docker compose config --quiet`, and run the SQL checks ([operations.en.md](operations.en.md#running-the-sql-checks)) on a throwaway stack of the same version before the production one.

## On your own computer

To try the platform, with no domain and no certificate, on a Mac or Linux with Docker. Names ending in `.localhost` already point to your own computer in Chrome and Firefox. Follow steps 2 to 6, with these differences:

- Skip step 1. Answer Supabase's setup with `http://api.localhost:8080`, `http://api.localhost:8080/auth/v1` and `http://carbone.localhost:8080`; run it with `--skip-deps` if Docker is already there.
- In `.env`: `ADDITIONAL_REDIRECT_URLS=http://console.localhost:8080/**`, and at the end, from `env.example`, `PLATFORM_DOMAIN=carbone.localhost`, `CONSOLE_DOMAIN=console.localhost`, `API_DOMAIN=api.localhost`, `ACME_EMAIL=test@example.com`, `WEB_SCHEME=http://`, `WEB_HTTP_PORT=8080`.
- On a **Mac with Docker Desktop**, add `/opt/carbone/plateforme-carbone/selfhost/docker-compose.macos.yml` (use your folders) at the end of `COMPOSE_FILE`: without it, file uploads fail (Docker Desktop's shared folders keep no extended attributes, which Storage needs).
- There is no mail server: in the console, give the first admin a temporary password.
- Open `http://console.localhost:8080` for the first run, then `http://carbone.localhost:8080`.

Put the folders anywhere you like instead of `/opt/carbone` (for example `~/carbone`) and use the same paths in `CARBONE_DIR` and `COMPOSE_FILE`.
