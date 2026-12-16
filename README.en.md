<p align="center">
  <img src="docs/images/banner-en.webp" alt="Plateforme Carbone: every farm's carbon footprint, its reduction practices, projects and partners, in one place." width="100%">
</p>

<p align="center"><a href="README.md">Français</a> · <b>English</b></p>

## Organize, track, report

Plateforme Carbone supports agricultural organizations (co-operatives, producer groups, advisory services) in running their decarbonization programs.

A program means dozens of farms, projects, partners, deadlines and proof to keep. Plateforme Carbone puts all of it in one place and shows, at any moment, where each thing stands: what is done, what is moving, what is waiting, what is late. Each person sees exactly what they are allowed to see, and every change keeps its author.

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🗂️ Organize</h3>
      Producers, farms, projects, partners and documents: each has its own record, linked to the others, and is found in seconds.
    </td>
    <td width="33%" valign="top">
      <h3>🧭 Track</h3>
      Where every farm and every project stands, at a glance: carbon assessments recorded year after year, practices adopted and their proof, deliverables, deadlines, delays.
    </td>
    <td width="33%" valign="top">
      <h3>🤝 Report</h3>
      A portal for each partner, the history of every change, and Excel exports: what a funder or a verifier asks for.
    </td>
  </tr>
</table>

> **A tracking tool, not a calculator.** Carbon assessments are done with your advisors and your own tools; the platform records their results, year after year, and ties them to the farms, practices and projects they belong to. Its job: nothing gets lost, and the whole team knows where things stand.

## A look inside

<p align="center">
  <img src="docs/images/overview-en.webp" alt="Overview: the program's projects, deliverables and carbon footprint" width="100%">
  <br><sub><b>Overview</b>: the program at a glance</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/deliverables-en.webp" alt="Deliverables list"><br><sub><b>Deliverables</b>: steps, progress, due dates and delays</sub></td>
    <td width="50%"><img src="docs/images/tracking-en.webp" alt="Program tracking"><br><sub><b>Program tracking</b>: each farm's assessments, plans and practices</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/farm-night-en.webp" alt="A farm's record, dark theme"><br><sub><b>A farm's record</b>: here in the Night theme, one of six</sub></td>
    <td width="50%"><img src="docs/images/calendar-en.webp" alt="Team calendar"><br><sub>The team's <b>calendar</b>, with optional Outlook sync</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/phone-en.webp" alt="The platform on a phone" width="100%">
  <br><sub><b>On a phone</b>: a layout of its own, with no sideways scrolling</sub>
</p>

## What's inside

- **Producers and farms**: contacts, productions, livestock by year, inputs, moving a farm to another producer with its history.
- **Program tracking**: for each farm, the reference assessment then the follow-up assessments, the practices adopted, their proof, the observed reductions and the incentives; and what is still to be received or verified.
- **Projects**: partners, external parties (verifiers, laboratories…), enrolled farms, and a **partner portal** where each partner sees only their projects and the documents shared with them.
- **Deliverables**: weighted steps, progress as a percentage, delays and blockers.
- **Documents and photos**: versions, categories, links to a farm, a project or a partner.
- The team's **calendar**, with two-way Outlook sync if the organization turns it on.
- **Private notes**, a **Library** of references and links, **Excel exports** from saved templates.
- **Indicative estimate**: on a farm's record, an order of magnitude of its emissions from livestock and inputs (IPCC 2006, Tier 1). A reference point that does not replace a carbon assessment.
- **Full history**, quick search (Ctrl K), six themes including a dark one, French and English.
- **Operator console**: a separate site for the first-run setup, accounts, security and updates.

## Trust, in short

- 🔒 **Access rules live in the database** (row-level security on every table and every file), not only in the app.
- 🔑 **Two-factor authentication** (authenticator app) enforced by the database, set by the organization.
- 🏠 **No outside services**: the pages talk only to their own Supabase, with no script, font or tracker from anywhere else.
- 🕓 **Everything is recorded**: every addition, change and deletion, with its author.
- ✅ **More than 350 automated access checks** that anyone can run.
- 👀 **All the code is here**, and updates come through GitHub when the organization decides.

The details: [docs/security.md](docs/security.md), [docs/data-and-access.md](docs/data-and-access.md), and [SECURITY.md](SECURITY.md): how it is protected and checked, and how to write to us if you think something deserves to be strengthened.

## Install

Two recommended setups. Both keep the data in Canada.

| | ☁️ Supabase Cloud | 🖥️ Self-hosted Supabase |
|---|---|---|
| **The data** | at Supabase, region **Canada (Central)**, in Montréal | on **your** server, wherever you put it |
| **What you need** | a Supabase project (a paid plan is advised) and a small server for the site | one Linux server: 2 cores, 4 GB of memory, 40 GB of disk |
| **Best for** | starting fast, without running a database | keeping everything in house |
| **Full guide** | [supabase-cloud.en.md](docs/install/supabase-cloud.en.md) | [self-hosted.en.md](docs/install/self-hosted.en.md) |

Either way you also need a domain name and, ideally, an SMTP server for invitation e-mails. The examples below use `carbone.example.com` (the platform), `console.example.com` (the console) and `api.example.com` (the API).

### ☁️ Option 1: Supabase Cloud, in Canada

1. **Create the project** at [supabase.com/dashboard](https://supabase.com/dashboard). Under **Region**, pick **Canada (Central)**: the region cannot be changed later. Note the *Project URL* and the *publishable key* (Project Settings → API Keys).
2. **Set up sign-in** in the dashboard: sign-ups off, the platform's and console's addresses, the authenticator app (TOTP) on, your SMTP server and the e-mail templates from `supabase/templates/`. The exact list: [step 3 of the guide](docs/install/supabase-cloud.en.md#3-settings-in-supabases-dashboard).
3. **Create the database**, from any computer with `git` and `psql`, using the *Session pooler* string from **Connect**:

   ```sh
   git clone https://github.com/CorHexia/plateforme-carbone.git && cd plateforme-carbone
   export PGHOST='<pooler host>' PGPORT=5432 PGUSER='postgres.<ref>' PGDATABASE=postgres PGSSLMODE=require
   read -rs PGPASSWORD && export PGPASSWORD     # the database password, not shown
   ./scripts/db-apply.sh
   ```

4. **Put the site online** on a small server with Docker (see [Hosting the site](#hosting-the-site)):

   ```sh
   git clone https://github.com/CorHexia/plateforme-carbone.git && cd plateforme-carbone
   cp selfhost/env.web.example selfhost/.env
   nano selfhost/.env        # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PLATFORM_DOMAIN, CONSOLE_DOMAIN, ACME_EMAIL
   docker compose -f selfhost/docker-compose.web.yml up -d --build --wait
   ```

5. **First run**: read the setup code (`psql -c "select code from private.setup;"`), open `https://console.example.com` and follow along (step 6 below).

### 🖥️ Option 2: self-hosted Supabase, in Docker

1. **The server**: Ubuntu Server 24.04 in Canada ([where to create it](#where-to-host-it-in-canada)), three DNS names pointing to it (`carbone.`, `console.`, `api.`), and ports 80 and 443 open.
2. **The code and Supabase**:

   ```sh
   sudo apt-get update && sudo apt-get install -y git curl postgresql-client
   sudo install -d -o "$USER" -g "$USER" /opt/carbone && cd /opt/carbone
   git clone https://github.com/CorHexia/plateforme-carbone.git
   curl -fsSL https://raw.githubusercontent.com/supabase/supabase/self-hosted/v0.8.6/docker/setup.sh -o supabase-setup.sh
   sh supabase-setup.sh --ref self-hosted/v0.8.6 --project-dir supabase
   ```

   Supabase's script installs Docker if needed, generates the passwords and keys, then asks four questions (your three addresses). **Keep a copy of `supabase/.env` somewhere safe.**
3. **The settings**: in `supabase/.env`, the values from [step 3 of the guide](docs/install/self-hosted.en.md#3-settings) (sign-ups off, the console's address, the exposed schema, your SMTP server), then the platform's settings (the three names and an e-mail address for the certificates):

   ```sh
   cd /opt/carbone/supabase
   sed -i '/^COMPOSE_FILE=/d' .env
   cat ../plateforme-carbone/selfhost/env.example >> .env
   nano .env                 # step 3 of the guide, then PLATFORM_DOMAIN, CONSOLE_DOMAIN, API_DOMAIN, ACME_EMAIL
   ```

4. **Start** (Supabase, then the site with its HTTPS certificates):

   ```sh
   docker compose up -d --build --wait
   ```

5. **The database**:

   ```sh
   cd /opt/carbone/plateforme-carbone
   export SUPABASE_DIR=/opt/carbone/supabase
   . scripts/db-env.sh && ./scripts/db-apply.sh
   ```

6. **First run**:

   ```sh
   psql -c "select code from private.setup;"
   ```

   Open `https://console.example.com` and enter that code. The console guides you: your operator account, the organization's name and logo, two-factor authentication, then the platform's first administrator, who then signs in at `https://carbone.example.com`. The details: [docs/first-run.md](docs/first-run.md).

To try it on your own computer first: [on your own computer](docs/install/self-hosted.en.md#on-your-own-computer).

### Another database?

The platform is built for PostgreSQL with Supabase: the access rules, the history and two-factor authentication live in the database. Would you rather use a **stand-alone PostgreSQL** (without Supabase), **another SQL database** (SQL Server, MySQL…) or **MongoDB**? Write to us at **[contact@corhexia.com](mailto:contact@corhexia.com)** and we will propose the right architecture.

## Hosting the site

The "site" is two sets of pages: **the platform** (for the team and partners) and **the console** (for operators). These pages hold no data: they talk to Supabase.

| Way | When to pick it | How |
|---|---|---|
| ⭐ **The provided web container** (recommended) | almost always | One container (Caddy) builds both sites, gets and renews the HTTPS certificates (Let's Encrypt) and sends the security headers. Installed by option 1 or 2 above. |
| **Behind your proxy** | your organization already handles certificates (load balancer, proxy) | The same container, in plain HTTP: `WEB_SCHEME=http://` and `WEB_HTTP_PORT=8080` in the `.env`. [Details](docs/install/self-hosted.en.md#behind-your-own-proxy) |
| **Your own web server** | nginx, Apache, IIS or any static file hosting | Build the pages (below) and serve them as static files. Addresses go after a `#`, so no rewrite rules are needed. |

For your own web server, with Node 22 and pnpm:

```sh
pnpm install --frozen-lockfile
export VITE_SUPABASE_URL=https://api.example.com VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
export VITE_PLATFORM_URL=https://carbone.example.com/ VITE_CONSOLE_URL=https://console.example.com/
pnpm build              # dist/          → carbone.example.com
pnpm console:build      # console/dist/  → console.example.com
```

These four settings can also go in a `.env.local` file, copied from [.env.example](.env.example). Each folder holds a `security-headers.caddy` file: carry its headers (Content-Security-Policy, HSTS, X-Frame-Options…) over to your server's configuration, over HTTPS.

### Where to host it, in Canada

| Provider | Where | Guide |
|---|---|---|
| OVHcloud | a VPS in Beauharnois, Québec | [hosts.en.md](docs/install/hosts.en.md#ovhcloud-a-vps-in-québec-beauharnois) |
| Google Cloud | Compute Engine in Montréal (`northamerica-northeast1`) | [hosts.en.md](docs/install/hosts.en.md#google-cloud-compute-engine-in-montréal) |
| AWS | EC2 or Lightsail, region Canada (Central), in Montréal | [hosts.en.md](docs/install/hosts.en.md#aws-ec2-or-lightsail-in-canada-central) |

Any Linux server with Docker works too, including in your own server room.

## Update and check

```sh
cd /opt/carbone/plateforme-carbone
SUPABASE_DIR=/opt/carbone/supabase ./scripts/update.sh    # backup, git pull, migrations, new site
./scripts/test-stack.sh                                   # every access check, on a throwaway database
```

With Supabase Cloud: `git pull`, then `./scripts/db-apply.sh`, then rebuild the web container. Backups, restores and troubleshooting: [Running it](docs/install/operations.en.md).

## Documentation

| Document | Topic |
|---|---|
| [docs/install/](docs/install/README.en.md) | install, update, back up, check (French and English) |
| [docs/first-run.md](docs/first-run.md) | first-run setup, console, lost access |
| [docs/architecture.md](docs/architecture.md) | the vocabulary, the records, the indicative estimate in detail |
| [docs/data-and-access.md](docs/data-and-access.md) · [docs/security.md](docs/security.md) | tables, roles and access; sign-in, sessions, console |
| [docs/program.md](docs/program.md) | projects, practices, incentives, indicative estimate |
| [docs/development.md](docs/development.md) · [docs/interface.md](docs/interface.md) | working on the code; interface conventions |
| [Deliverables](docs/deliverables.md) · [Exports](docs/exports.md) · [Library](docs/library.md) · [Notes](docs/notes.md) · [Outlook](docs/outlook-sync.md) | the modules |

## License: Apache 2.0, commercial use included

Plateforme Carbone is released under the [Apache License 2.0](LICENSE). In plain words:

**✅ You may**

- use it in a company, a co-operative or a public body, **including for commercial purposes**;
- change it and adapt it to your program;
- install, host or maintain it for clients, and **charge for those services**;
- redistribute it, changed or not, for free or for a fee;
- keep your changes private: nothing obliges you to publish them.

Each contributor also grants you a license to their patents that cover their contribution.

**📋 As long as you**

- include a copy of the license ([LICENSE](LICENSE)) with what you redistribute;
- keep the copyright notices and the [NOTICE](NOTICE) file;
- clearly mark the files you changed.

**🚫 The license does not give**

- the right to use the CorHexia or Plateforme Carbone names and logos to present your own product;
- any warranty: the software is provided "as is".

This is a summary, not legal advice: only the text of [LICENSE](LICENSE) is binding. The third-party data and methods included (the municipalities list, the IPCC method…) are listed in [NOTICE](NOTICE).

## Contact

A question, an installation to plan, hosting or an adaptation: **[contact@corhexia.com](mailto:contact@corhexia.com)**.
For anything about security, see [SECURITY.md](SECURITY.md).

<p align="center"><sub>Copyright 2026 CorHexia · Apache License 2.0</sub></p>
