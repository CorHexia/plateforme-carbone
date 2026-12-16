# Installing Plateforme Carbone on your own servers

[Français](README.md) · English

This guide takes an organization's IT team from an empty server to a running platform, with no service outside the organization's control. Nothing in it needs a Supabase account: the platform runs on Supabase's open-source stack, in Docker, on a server you choose.

| Guide | What it covers |
|---|---|
| **This page** | What you need, what size of server, which guide to follow |
| [self-hosted.en.md](self-hosted.en.md) | The install, step by step, on any Linux server (and on your own computer, to try it) |
| [hosts.en.md](hosts.en.md) | Creating the server in Québec (OVHcloud) or in Montréal (Google Cloud, AWS) |
| [supabase-cloud.en.md](supabase-cloud.en.md) | Instead of your own Supabase: a Supabase Cloud project in the Canada region |
| [operations.en.md](operations.en.md) | Updates, backups and restores, the SQL checks, troubleshooting |
| [../first-run.md](../first-run.md) | First run: the setup code, the first account, the organization, the first admin |

## What you will have

Three addresses, one DNS name each, all served by one web container (Caddy) that gets its own HTTPS certificates:

| Address | What it is |
|---|---|
| `carbone.example.com` | the platform, for the team and the partners |
| `console.example.com` | the operator console, for the people who install and run the platform |
| `api.example.com` | Supabase's API (sign-in, data, files), reached by the two pages above |

Behind them, Supabase's own containers: PostgreSQL, Auth (GoTrue), the REST API (PostgREST), Storage and its image service, and Supabase's gateway (Envoy). Nothing else listens on the internet: the database and the gateway are bound to `127.0.0.1`, and the dashboard (Studio) is off unless you turn it on.

The platform talks only to its own Supabase: its Content-Security-Policy allows no other address, and the pages load no outside script, font or tracker. The only traffic that leaves the server is the e-mail Auth sends through *your* SMTP server and, if you switch it on, the Outlook calendar sync's calls to *your* Microsoft 365 tenant.

## What you need

**A server** (or two: the web container and Supabase can also be apart, see [supabase-cloud.en.md](supabase-cloud.en.md)).

| | Minimum | Recommended |
|---|---|---|
| CPU | 2 cores | 4 cores |
| Memory | 4 GB | 8 GB |
| Disk | 40 GB SSD | 80 GB SSD, more if you keep many documents |
| System | Linux x86-64 or arm64 | Ubuntu Server 24.04 LTS (the guide's commands are for it) |

The minimum and the recommendation are Supabase's own for its self-hosted stack. Measured on this platform's stack at rest: the seven containers use about 0.6 GB of memory and the images take about 5 GB of disk; the database starts at under 100 MB. The first build of the web image (compiling the app) is the heaviest moment; on a 4 GB server, a 2 GB swap file is a cheap precaution.

**Software on the server.** Supabase's `setup.sh` installs the first four on Ubuntu or Debian if they are missing.

| Software | Version | Used for |
|---|---|---|
| Docker Engine | 25 or newer (tested with 29.7) | runs everything |
| Docker Compose plugin | **2.24 or newer** (tested with 5.4); older ones do not read the overlay | |
| git | any | gets the code and its updates from GitHub |
| openssl, jq, curl | any | Supabase's setup script |
| `psql` (package `postgresql-client`) | 14 or newer | applies the migrations, backups' checks |

Node.js and pnpm are **not** needed on the server: the web image compiles the app inside Docker (Node 22 and pnpm 9.14.4, pinned in `selfhost/web/Dockerfile`). They are only for people who change the code ([../development.md](../development.md)).

**A domain name** you control, with three DNS records (A, and AAAA if the server has IPv6) pointing to the server's address, one for each address above. The ports **80 and 443** (TCP) must reach the server from the internet, and 443 in UDP if you want HTTP/3. Caddy gets and renews the certificates from Let's Encrypt by itself; it needs a working e-mail address for that (`ACME_EMAIL`). If the organization terminates TLS in its own proxy or load balancer instead, the web container can speak plain HTTP: see `WEB_SCHEME` in [self-hosted.en.md](self-hosted.en.md#behind-your-own-proxy).

**An SMTP server** that may send mail for a sender address of the organization (host, port, user, password). Auth uses it for the invitations ("choose your password") and "forgot password". Port 465 (TLS from the start) and 587 (STARTTLS) are both fine. Without one, the platform still works: an admin gives each person a temporary password instead of an invitation. The server's own mail (`sendmail`) is not used.

**For the Outlook sync only** (off by default): an application registered in the organization's own Microsoft Entra tenant, and outbound HTTPS from the server to `login.microsoftonline.com` and `graph.microsoft.com`. See [../outlook-sync.md](../outlook-sync.md).

At install and update time Docker downloads Supabase's images from Docker Hub and GitHub's container registry, and the build downloads the app's npm packages (pinned by `pnpm-lock.yaml`). On a server with no internet access, mirror those and point Docker at the mirror. At run time none of that is used.

## Which path

1. **Everything on one server** (most organizations): [hosts.en.md](hosts.en.md) to create the server, then [self-hosted.en.md](self-hosted.en.md).
2. **Your own server already exists** (a VM in the organization's data centre, for instance): go straight to [self-hosted.en.md](self-hosted.en.md).
3. **Supabase Cloud instead of your own Supabase**: [supabase-cloud.en.md](supabase-cloud.en.md). The database and the files are then at Supabase, in Canada; only the web container runs on your server. This is the quickest to start, but it is a third party that holds the data, which the self-hosted path avoids.
4. **Just to try it on a computer**, with no domain: [self-hosted.en.md](self-hosted.en.md#on-your-own-computer).

## Where the data lives, and in which country

Everything the platform stores is in two places: the PostgreSQL database and Supabase Storage's files (documents and pictures). Self-hosted, both are on the server you created, in the region you picked: that is how the client's data stays in Canada. [hosts.en.md](hosts.en.md) shows how to pick the Montréal or Québec region at each provider, and what to check on the provider's own site, since names and offers change.

## Security model, in short

- **One organization.** The database refuses a second one.
- **Access rules are in the database**, not in the app: row-level security on every table and on the files, roles kept in tables (never in the sign-in token), so a change applies on the next request.
- **Second factor.** Every request needs a verified authenticator code (TOTP) when the organization's setting is on, and the database refuses what a password alone reached. It is chosen at the first run and changeable in the console.
- **Sessions** end after 6 days, or 48 hours without activity (changeable in the console), and a signed-out session is refused at once.
- **History.** Every insert, update and delete is written to `audit_log` with its author; the console keeps its own journal.
- **Files** are in a private bucket and opened with links that last a minute to an hour.
- **200+ automated access checks** (`supabase/tests`) that anyone can run on a throwaway stack: [operations.en.md](operations.en.md#running-the-sql-checks).
- **All the code is visible**, and updates come through GitHub, never pushed to you.

The full account is in [../security.md](../security.md) and [../data-and-access.md](../data-and-access.md).
