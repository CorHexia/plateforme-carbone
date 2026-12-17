# Plateforme Carbone: how it fits together

Plateforme Carbone is the internal tool of a farm decarbonization service, for its farm advisors. It keeps each producer's file (their farms, animals, yearly inputs and documents) and turns one farm's year into a greenhouse-gas estimate (CH₄, N₂O, CO₂, then one CO₂e total) using the IPCC 2006 Tier 1 method.

In short:

- A producer runs one or more farms. Everything belongs to one organization (the advisory team).
- Each farm is recorded year by year: its animals, and what was spread on the fields or burned in machines.
- The engine turns a farm's year into kilograms of three gases, then one CO₂e number. Estimates are never edited; a new one replaces the old.
- The program's own follow-up sits beside it: each farm's carbon assessments (from the GHG reports) and its reduction practices, tracked year by year.
- Projects bring farms together over a few years, with an adoption and a performance incentive, with partners (funders, buyers, coops…) or without. A project is saved with whatever is known: its farms and partners can come later. It may name a third-party verifier, an independent body that verifies the project without taking part in it: one of the organization's external parties (the outside organizations that are not partners). A producer takes part through their farms.
- A farm can be handed over to another producer (sale, next generation, incorporation…): it leaves with all its data and keeps its projects, and the handover stays on record.
- People see only what their role allows, and every change is kept in the history. Partner users have a portal of their own: their projects, the farms enrolled in them, and only the documents and meetings the team shares with them.

## 1. The big picture

```mermaid
flowchart TD
    ORG["Organization<br/>the advisory team"]
    TEAM["Team member<br/>4 roles, admin to viewer"]
    PRO["Producer<br/>a person or a company"]
    CAL["Calendar event<br/>meetings and farm visits"]
    FARM["Farm<br/>one site, with its climate"]
    DOC["Document<br/>contracts, analyses, photos"]
    LIV["Livestock<br/>head count, manure system"]
    INP["Yearly inputs<br/>nitrogen, lime, urea, fuel"]
    EST["Emission estimate<br/>CH₄ · N₂O · CO₂ → CO₂e"]
    VER["Versions<br/>every file ever uploaded"]
    PART["Partner<br/>funds, audits, advises"]
    PROJ["Project<br/>years, incentives"]
    CAT["Practice catalogue<br/>A1 … V6, per organization"]
    FPR["Farm practice<br/>progress, years, notes"]
    ASS["Carbon assessment<br/>reference, then yearly"]

    ORG -->|owns| TEAM
    ORG -->|owns| PRO
    ORG -->|owns| CAL
    TEAM -.->|assigned to| PRO
    CAL -.->|about a producer or farm| PRO
    PRO -->|"runs 1 → many"| FARM
    PRO -->|"has 1 → many"| DOC
    DOC -.->|may concern one farm| FARM
    DOC -->|"keeps 1 → many"| VER
    FARM -->|"per year × animal"| LIV
    FARM -->|one per year| INP
    FARM -->|per year| EST
    ORG -->|owns| PART
    ORG -->|owns| PROJ
    ORG -->|owns| CAT
    PROJ -->|"≥ 1"| PART
    PROJ -->|"≥ 1 enrolled"| FARM
    FARM -.->|"handed over, with its data"| PRO
    FARM -->|"adopts"| FPR
    CAT -.->|which practice| FPR
    FPR -.->|under a project| PROJ
    DOC -.->|may concern one practice| FPR
    FARM -->|"reference + per year"| ASS

    classDef org fill:#e3f3e6,stroke:#2f8f4e,color:#1d5530
    classDef pro fill:#e6effa,stroke:#336eac,color:#1d4775
    classDef farm fill:#f8eadf,stroke:#b8652a,color:#76390f
    classDef doc fill:#eeebfb,stroke:#6a55c8,color:#43338c
    classDef est fill:#fbe8df,stroke:#c25c36,color:#7f2d12
    classDef cal fill:#e0f3f2,stroke:#2f8f83,color:#0b5a59
    classDef team fill:#e7eef6,stroke:#3f6183,color:#2d4660
    class ORG org
    class PRO pro
    class FARM,LIV,INP farm
    class DOC,VER doc
    class EST est
    class CAL cal
    class TEAM team
    classDef proj fill:#f7e6ec,stroke:#a63d62,color:#6b1f3a
    classDef part fill:#e0f0f5,stroke:#1c7c99,color:#0f4a5c
    classDef prac fill:#eef3e0,stroke:#5f7a1d,color:#3b4d10
    class PROJ proj
    class PART part
    class CAT,FPR,ASS prac
```

Solid arrows: one record holds others. Dashed arrows: an optional link between two records. Livestock, inputs and estimates are kept per farm and per year, so 2024 and 2025 sit side by side. Not drawn: the **history** (`audit_log`), which logs every create, change and delete of these records.

## 2. What each record holds

The app is in French by default; the name it uses is given next to each record.

### Producer (`producers`, *Producteur*)

The client file: one person farming in their own name, or one company (incorporated farm, partnership, co-op).

| Group | Field | Column | Notes |
|---|---|---|---|
| Identity | Kind | `kind` | individual or company |
| | First and last name | `first_name`, `last_name` | for an individual |
| | Legal and trade name | `legal_name`, `trade_name` | for a company |
| | Business number | `business_number` | for a company |
| | Display name | `display_name` | built from the names above |
| | Profile picture | `avatar_path` | shrunk to 512 px |
| Program | Status | `status` | prospect → onboarding → active → paused → former |
| | Reference | `reference` | a unique code, e.g. DEMO-01 |
| | Member since | `joined_on` | date |
| Contact and address | Email, phone | `email`, `phone` | |
| | Street address | `address_line1`, `address_line2` | |
| | City, region, postal code | `city`, `region`, `postal_code` | |
| | Country | `country_code` | Canada by default, United States, France |
| Contact people | Name, role, share held, email, phone, primary or not, notes | `producer_contacts` | as many as needed: the owners of a partnership with their shares, the successor, the manager, the accountant, the agronomist; one primary at most |
| Follow-up | Followed by | `producer_assignments` | the advisors assigned to them |
| | Notes | `notes` | up to 5,000 characters |
| | Extra fields | `details` | room for fields added later; not shown in the app yet |
| | Who and when | `created_by`, `created_at`, `updated_at` | filled in automatically |

### Farm (`farms`, *Ferme*)

One physical operation. A company with three sites has three farms, and estimates are made farm by farm.

| Group | Field | Column | Notes |
|---|---|---|---|
| General | Name | `name` | required |
| | Production types | `production_types` | any of: dairy, beef, swine, poultry, sheep & goats, field crops, horticulture, mixed, other |
| | Total area | `total_area_ha` | hectares |
| Location | Address | `address_line1`, `city`, `region`, `postal_code`, `country_code` | |
| | GPS position | `latitude`, `longitude` | |
| Climate (read by the engine) | Average temperature | `average_temperature_c` | °C a year; picks the manure methane factor |
| | Humid climate | `wet_climate` | yes by default; counts nitrogen washed out by rain |
| Other | Producer | `producer_id` | who runs it; changed only by a handover (below) |
| | Notes | `notes` | |

### Partner (`partners`, *Partenaire*)

An organization that works with the producers in the projects: it co-funds the incentives, advises, buys.

Only partners take part in projects (`project_partners`) and can be given access to the platform (portal users, shared documents). Every other outside organization is an external party (below), in its own table.

| Group | Field | Column | Notes |
|---|---|---|---|
| Identity | Name, legal name | `name`, `legal_name` | |
| | Types | `partner_types` | any of the organization's partner types: funder, advisory, cooperative, processor / buyer, public body, research, other |
| | Status, reference, business number | `status`, `reference`, `business_number` | active or inactive |
| | Logo | `logo_path` | shown whole on white |
| Contact person | Name, title, email, phone | `contact_name`, `contact_title`, `contact_email`, `contact_phone` | |
| Contact details | Website, email, phone, address | `website`, `email`, `phone`, `address_line1` … | |
| About | Description, notes | `description`, `notes` | |

### External party (`external_parties`, *Intervenant externe*)

An outside organization that is not a partner: an auditor, a laboratory, a consultant, a supplier, a public body. Same kind of profile as a partner, its own list, page and inputs (Intervenants externes): a partner and an external party are never picked in the same field. It joins no project as a partner, has no portal users and is shared no document: those all point to `partners`. Managed by admins and managers (`external_parties.manage`), read by the team.

| Group | Field | Column | Notes |
|---|---|---|---|
| Identity | Name, legal name | `name`, `legal_name` | |
| | Types | `party_types` | one or more of the organization's external party types (`external_party_types`, Paramètres → Listes): audit and verification, testing laboratory, consultant or expert, supplier, public body, other |
| | Status, reference, business number | `status`, `reference`, `business_number` | active or inactive |
| | Logo | `logo_path` | under `<organization>/external_parties/<id>/logo/` |
| Contact person | Name, title, email, phone | `contact_name`, `contact_title`, `contact_email`, `contact_phone` | |
| Contact details | Website, email, phone, address | `website`, `email`, `phone`, `address_line1` … | |
| About | Description, notes | `description`, `notes` | |

"Audit et vérification" (code `verifier`) is the app's own type: it keeps its name and stays offered. A project picks its third-party verifier among the external parties that have it (`projects.verifier_id`); one that verifies projects keeps that type and cannot be deleted until the projects name another one, or none. Documents can be filed under any external party (`documents.external_party_id`).

### Project (`projects`, *Projet*)

Farms together over a few years, with partners or without. A project is saved with whatever has been entered (`public.create_project` takes its partners and farms in the same call, either list possibly empty): farms and partners join when they are known, and the last of either can leave (since 20261214110000; there are no project kinds any more). A partner's portal shows the projects it takes part in; a project without farms has no follow-up yet.

| Field | Column | Notes |
|---|---|---|
| Name, code, status | `name`, `code`, `status` | planned, active, completed, cancelled |
| Period | `start_date`, `end_date` | the follow-up years come from it |
| First incentive year | `incentives_start_year` | optional: the first year counted for the follow-up, the incentives, the durations and the totals; the years before it are preparation (signing, planning). Empty = the year the project starts. Kept within the project's dates |
| Reference year | `reference_year` | of the farms' reference carbon assessment |
| Adoption incentive | `adoption_incentive` | per year in which at least one practice of the farm is eligible |
| Performance incentive | `performance_incentive` | at the end, × observed ÷ estimated reduction, never above this amount; for each farm it counts once someone confirmed its amount (below) |
| Third-party verifier | `verifier_id` | optional: an external party of the same organization whose types include `verifier` |
| Partners | `project_partners` | each with its roles in the project (`roles`: one or more partner types, or none); none or several |
| Farms | `project_farms` | none or several; enrolled, withdrawn or completed, since a date; each farm's producer comes with it; the farm's performance incentive is confirmed there |

What sets each incentive off. The adoption incentive: an advisor verifying a year's proof (the year becomes eligible and counts from then on). The performance incentive: a person. Its amount is calculated from the follow-up at any time (the project's incentive × observed ÷ estimated reduction of the farm's practices, at most the whole incentive) and shown as "à confirmer"; at the end of the project, whoever manages projects opens the farm's calculation and confirms the amount, as calculated or changed. Only a confirmed amount counts in the incentives the project, the overview, the program follow-up and the partner portal show.

| Field | Column (`project_farms`) | Notes |
|---|---|---|
| Confirmed amount | `performance_amount` | empty = not confirmed; between 0 and the project's performance incentive; emptying it withdraws the confirmation |
| Note | `performance_note` | optional, the team's own (the partner portal does not receive it) |
| Who, when | `performance_confirmed_by`, `performance_confirmed_at` | written by the database, never by the app |
| The calculation kept | `performance_calculated`, `performance_full`, `performance_estimated_t`, `performance_observed_t` | what the formula gave at that moment and its three terms; follow-up entered afterwards changes the calculation shown, not the confirmed amount, and a newly confirmed amount takes a new picture |

### Farm handover (`farm_transfers`, *Transfert de ferme*)

A farm handed over to another producer: a sale, the next generation taking over (relève), an incorporation or other reorganization, a lease, or a correction when the farm was filed under the wrong producer. `public.transfer_farm` records it, then moves the farm. Everything filed under the farm goes with it (livestock, inputs, estimates, carbon assessments, practices with their years and notes, documents with their versions, project enrollments), so its projects keep it and their figures stay whole. Meetings at the farm from the handover date go to the new producer; earlier ones stay with the producer who was met. What is the producer's own stays: their other farms, their documents without a farm, their contacts. Files stay where they were uploaded; access to a document's files follows the document.

| Field | Column | Notes |
|---|---|---|
| Farm, order | `farm_id`, `seq` | the farm's 1st, 2nd… handover |
| From, to | `from_producer_id`, `to_producer_id` | each starts from the producer the previous one handed the farm to |
| Names of the time | `farm_name`, `from_name`, `to_name` | so the history reads the same once a producer is gone or out of sight |
| Date | `transferred_on` | not in the future; handovers follow one another in time |
| Reason, notes | `reason`, `notes` | sale, succession, incorporation, lease, correction, other |

Whoever may change both producers' data hands a farm over; the date, reason and notes can be corrected, and the latest handover undone (`public.undo_farm_transfer`), which takes the farm and its data back. A handover is in both producers' history; the rows that followed the farm are not recorded one by one. Advisors of the new producer see the farm from then on; those who follow only the former producer keep the handover, not the farm. Partner users do not see handovers: their portal names the farm's producer of the day.

### Reduction practice (`practices`, *Pratique de réduction*)

The organization's catalogue: code (A1), name, description and colour, in an order. Starts with a default catalogue (A1 … V6); archived practices stay on the farms that use them.

### Farm practice (`farm_practices`, *Pratique de la ferme*)

A practice planned or adopted on a farm: the columns of the program's sheet.

| Field | Column | Notes |
|---|---|---|
| Practice, project | `practice_id`, `project_id` | the project must be one the farm is enrolled in |
| Progress | `status` | planned → in progress → implemented → verified, or abandoned |
| Years | `planned_year`, `implemented_year`, `duration_years` | |
| Fields, area | `fields`, `area_ha` | |
| Estimated reduction | `estimated_reduction_t`, `estimated_reduction_pct` | t CO₂e a year, and % |
| Estimated total | `estimated_total_t` | yearly × duration, computed |
| Follow-up, cost, subsidy | `follow_up`, `cost_level`, `subsidy` | yes / no / pending; low, medium, high |
| Performance incentive | `performance_eligible` | yes / no / pending; an answer kept with the practice, never part of the amount (the workbook's formula takes the farm's totals as they are) |
| Year by year | `farm_practice_years` | observed reduction (t, %), proof received, advisor verification, adoption-incentive eligibility (yes / no / pending / NA) |
| Notes, documents | `farm_practice_notes`, `documents.farm_practice_id` | a thread of notes; documents with their versions |

### Farm programme and carbon assessments (*Programme*, *Bilans carbone*)

On the farm: coop, client type (the organization's list: member, client, prospect by default), expert advisors (agronomy, crops, dairy), decarbonization plan and reduction practices (yes / no / pending). The assessments (`farm_carbon_assessments`): the reference, then one per year, each with its collection year, t CO₂e, kg CO₂e per kg of milk and GHG report status.

### Livestock (`livestock_inventories`, *Cheptel*)

One row per farm, year and animal category.

| Field | Column | Notes |
|---|---|---|
| Year | `year` | e.g. 2025 |
| Animal category | `category_code` | dairy cows, other cattle, buffalo, sheep, goats, market swine, breeding swine, horses, mules & asses, camels, deer, alpacas, meat poultry, laying hens |
| Head count | `head_count` | the average present over the year, so 12.5 is fine |
| Manure system | `manure_system` | pasture, daily spread, solid storage, dry lot, slurry with or without a crust, anaerobic lagoon, pit storage, anaerobic digester, deep bedding (mixed or not), composting (static pile or windrow), poultry with or without litter |
| Notes | `notes` | |

### Yearly inputs (`farm_inputs`, *Intrants*)

One row per farm and year.

| Field | Column | Unit |
|---|---|---|
| Synthetic nitrogen | `synthetic_n_kg` | kg of N |
| Organic nitrogen | `organic_n_kg` | kg of N |
| Urea | `urea_t` | tonnes |
| Limestone | `limestone_t` | tonnes |
| Dolomite | `dolomite_t` | tonnes |
| Diesel | `diesel_l` | litres |
| Gasoline | `gasoline_l` | litres |
| Propane | `propane_l` | litres |
| Notes | `notes` | |

### Document (`documents` and `document_versions`, *Document*)

A file about a producer (optionally one of their farms or practices), a project (a third-party verification report, an agreement), a partner, an external party (the auditor's report, a laboratory's analysis), several of these, or the organization alone. A practice brings its farm and a farm its producer; every link is in the document's organization, and links can be changed afterwards. A file is never overwritten: a new upload becomes a new version.

| Field | Column | Notes |
|---|---|---|
| Title | `title` | required |
| Description | `description` | |
| Category | `category` | contract, invoice, certificate, lab analysis, fertilization plan, report, photo, other |
| Document date | `document_date` | when it was issued or taken, not the upload date |
| Year covered | `year` | the follow-up year a proof or GHG report is for; empty: the year of its date |
| Producer | `producer_id` | optional; a farm or practice brings it |
| Farm | `farm_id` | optional |
| Project | `project_id` | optional; emptied if the project is deleted (the document stays) |
| Partner | `partner_id` | optional, what the document is about (not a share); emptied if the partner is deleted |
| External party | `external_party_id` | optional, what the document is about; it opens no right and the external party sees nothing; emptied if the external party is deleted |
| File | `file_name`, `file_kind`, `size_bytes` | type is image, PDF, spreadsheet or other |
| Photo extras | `thumbnail_path`, `image_width`, `image_height` | thumbnail and pixel size |
| Current version | `version_number` | 1, 2, 3… |
| All versions | `document_versions` | every uploaded file, each with a note; the current one cannot be deleted |

Files sit in the private Storage bucket under `<organization>/producers/<producer>/<document>/` for a producer's document, `<organization>/documents/<document>/` for any other. Once the document exists, access to its files follows the document, wherever they were uploaded. The browser only gets links that expire within the hour. Accepted: PDF, Office, CSV, text and images, up to 20 MB. Photos are compressed in the browser first (1920 px, about 0.5 MB).

### Documents shared with a partner (`document_shares`, *Partage*)

A document reaches a partner only through a share. On the document's page, a switch per partner of its project and of the projects its farm takes part in, plus "Partager avec tous" and "Retirer à tous"; from the partner's Portail tab, several documents at once (its projects' own documents first, then those of their farms and producers). The organization's default (Paramètres, `organizations.document_sharing`, admins) decides what happens to a new document: shared with no one until someone does (`none`, the default), or at once with every partner of its running projects (`all`; a cancelled project or a withdrawn farm does not count). Whoever uploads sees the choice and can keep one document for the team (`documents.share_on_upload`); under `none`, those who manage partners can share it right away. Existing documents keep their shares when the default changes. The database accepts a share only for a partner of the document's project or of a project the document's farm is enrolled in (a producer's own document: a project of one of their farms), and only from those who manage partners (admins, managers); one rule, `private.document_share_partners`, serves the switches, the default and the upload. A document with neither a project nor a producer has no one to share with. Sharing tells the partner's users (one notification for documents shared together). If the farm later leaves the partner's projects, or the partner leaves the document's project, the document leaves its portal; the share stays on record and comes back into effect if they come back. A change of a document's project, producer or farm withdraws the shares its new links no longer allow. Shares are in the producer's history; those of a document without a producer, in the organization's.

| Field | Column | Notes |
|---|---|---|
| Document, partner | `document_id`, `partner_id` | once per pair |
| Producer | `producer_id` | the document's (none for a project's document without one), kept in step when it changes, a farm handed over included |
| Shared by, on | `created_by`, `created_at` | |

### Partner portal (`public.partner_portal`, *Portail partenaire*)

A partner user (role `partner`, tied to one partner) signs in to a portal of their own and reads no table of the program directly. One database call returns their portal, column by column:

- their projects (description, period, incentives, their own roles; not the team's notes) and the other partners of those projects (name, logo, roles);
- the farms enrolled in those projects (name, town, region, productions, area), not the producers' other farms, and each farm's producer by name and picture only;
- the practices filed under those projects with their yearly follow-up, and the farms' carbon assessments (no notes, no cost, subsidy or fields);
- the documents shared with their partner, with their files;
- the meetings they are invited to, with who takes part.

Admins and managers can open any partner's portal as its users see it (Partenaire → Portail → Voir son portail), from the same call. Their Portail tab also lists the partner's users (invite, suspend, new password) and the documents shared with it.

### Emission estimate (`emission_estimates`, *Estimation*)

The result for one farm and one year, made one of two ways: **typed in** (a result the organization already has, saved as it is) or **calculated** by the engine. Nobody edits one: a new estimate for the same year replaces the previous one, whichever way each was made.

| Field | Column | Notes |
|---|---|---|
| Farm and year | `farm_id`, `year` | |
| How it was made | `entry_mode` | `entered` (typed in) or `calculated` |
| Where it comes from | `origin` | typed in only: the tool, advisor or report, in the person's words |
| Method | `method_code`, `method_version` | calculated: whole farm, IPCC 2006 Tier 1, version 2; typed in: `entered`, 0 |
| Factor book | `factor_set_id` | calculated only: which set of factors was used |
| Warming factors | `gwp_set_code` | calculated only: AR6 (default) or AR5 |
| What went in | `inputs` | calculated only: a copy of the climate, livestock and inputs it read |
| Every line | `results` | calculated only: each formula with its numbers, shown on hover (ƒx) |
| Totals | `ch4_kg`, `n2o_kg`, `co2_kg`, `co2e_kg` | kg of each gas, and kg of CO₂e; typed in, the total is given (in tonnes on screen) and a gas is 0 unless the person gave it |
| Warnings | `warnings` | e.g. no IPCC digestion factor for poultry |
| Replaces | `supersedes_id` | the previous estimate for that farm and year |
| Notes, who and when | `notes`, `created_by`, `created_at` | |

### Around the producers

| Record | Main fields |
|---|---|
| Calendar event (`calendar_events`) | title; type (producer or client meeting, farm visit, data input, review, training, internal, out of office, other); status (scheduled, confirmed, done, cancelled); start, end, all day; optional producer and farm; place; description; participants (`calendar_event_members`) |
| Team member (`profiles` + `memberships`) | name, email, language (French or English), role (admin, manager, advisor, viewer), status (active or disabled), temporary password until the first sign-in |
| History (`audit_log`) | which record, action (created, changed, deleted), fields changed, full row before and after, who and when |

### For developers: the tables and their keys

```mermaid
erDiagram
    organizations ||--o{ memberships : "has members"
    profiles ||--o{ memberships : "belongs through"
    organizations ||--o{ producers : owns
    producers ||--o{ producer_contacts : "reached through"
    producers ||--o{ producer_assignments : "followed by"
    profiles ||--o{ producer_assignments : follows
    producers ||--o{ farms : runs
    producers |o--o{ documents : "may concern"
    farms |o--o{ documents : "may concern"
    projects |o--o{ documents : "may concern"
    partners |o--o{ documents : "may be about"
    documents ||--|{ document_versions : keeps
    farms ||--o{ livestock_inventories : "per year and category"
    livestock_categories ||--o{ livestock_inventories : "category of"
    farms ||--o{ farm_inputs : "per year"
    farms ||--o{ emission_estimates : "per year"
    emission_factor_sets ||--o{ emission_estimates : "factors from"
    gwp_sets ||--o{ emission_estimates : "CO2e with"
    organizations ||--o{ calendar_events : "shared calendar"
    calendar_events ||--o{ calendar_event_members : participants
    producers |o--o{ calendar_events : about
    farms |o--o{ calendar_events : about
    profiles ||--o{ notifications : receives
    organizations ||--o{ partners : owns
    organizations ||--o{ projects : owns
    projects ||--o{ project_partners : "none or several"
    partners ||--o{ project_partners : "takes part"
    projects ||--o{ project_farms : "none or several"
    farms ||--o{ project_farms : enrolled
    farms ||--o{ farm_transfers : "handed over"
    producers |o--o{ farm_transfers : "from, to"
    organizations ||--o{ practices : "catalogue"
    farms ||--o{ farm_practices : adopts
    practices ||--o{ farm_practices : "which practice"
    project_farms |o--o{ farm_practices : "under the project"
    farm_practices ||--o{ farm_practice_years : "year by year"
    farm_practices ||--o{ farm_practice_notes : notes
    farm_practices |o--o{ documents : "documents of"
    farms ||--o{ farm_carbon_assessments : "reference, then yearly"
    partners |o--o{ memberships : "partner users"
    documents ||--o{ document_shares : "shared as"
    partners ||--o{ document_shares : "sees"
```

Every child table also carries `organization_id` (and `producer_id` below the producer), copied from its parent by a trigger, so a record can never be filed under another organization. Below a farm, the producer is part of the key to the farm (`(farm_id, producer_id)`, ON UPDATE CASCADE): when the farm changes hands, every row filed under it follows in the same statement, and none can name another producer than its farm's.

## 3. How an estimate is made

On a farm's Estimations tab, "Nouvelle estimation" offers two ways.

**Typed in** (the way the dialog opens): the person has the result already, from another tool, an advisor or a report. They give the year and the total in tonnes of CO₂e; each gas, where the figure comes from and a note are optional. `public.create_entered_estimate` saves it as it is; nothing is calculated. It needs nothing else recorded on the farm, and several years can be typed one after the other.

**Calculated**: the person picks a year that has livestock or inputs and presses Calculate. The database copies that year's records, runs them through the engine and stores the result. A year that has nothing yet is no dead end: its livestock and inputs are added from the same dialog, in their own dialogs opened over it, and the year is then ready to calculate.

The rest of this section is about the calculation.

```mermaid
flowchart LR
    subgraph YEAR["A farm's year"]
        direction TB
        CLI["Climate<br/>mean annual °C"]
        LIV["Livestock<br/>heads + manure system"]
        INP["Yearly inputs<br/>N, lime, urea, fuel"]
    end
    FB[("Factor book<br/>IPCC tables, versioned")]
    GWP[("Warming factors<br/>AR6: CH₄ × 27, N₂O × 273")]
    ENG["Engine<br/>IPCC 2006 Tier 1, 16 formulas<br/>runs inside the database"]
    RES["Result<br/>kg of CH₄, N₂O, CO₂ per line<br/>→ one CO₂e total"]
    EST["Saved estimate<br/>one farm, one year, never edited"]
    PREV["Previous estimate<br/>same farm and year"]

    YEAR -->|snapshot| ENG
    FB -->|factors| ENG
    ENG -->|line by line| RES
    GWP -->|"× warming factor"| RES
    RES -->|save| EST
    EST -.->|replaces| PREV

    classDef farm fill:#f8eadf,stroke:#b8652a,color:#76390f
    classDef est fill:#fbe8df,stroke:#c25c36,color:#7f2d12
    classDef org fill:#e3f3e6,stroke:#2f8f4e,color:#1d5530
    classDef ref fill:#eff1f2,stroke:#868d96,color:#3f464d
    class CLI,LIV,INP farm
    class RES,EST est
    class ENG org
    class FB,GWP,PREV ref
```

- **One engine.** Calculate on a farm saves an estimate (`public.create_emission_estimate`); a typed-in estimate does not go through it (`public.create_entered_estimate`, migration `20261216100000_entered_estimates`). `public.preview_emission_estimate` runs the same engine (`private.compute_farm_emissions`) without saving anything; no screen calls it any more (the quick calculator was removed). A farm is humid climate unless its `farms.wet_climate` says otherwise (true by default; the app no longer offers the switch).
- **Factors are data, not code.** They live in a versioned factor book (`emission_factor_sets.factors`), and each estimate records which book and which warming factors it used.
- **Every line shows its working.** Each line keeps its numbers, so the app shows the formula with the farm's own values (ƒx).
- **Gaps become warnings.** When IPCC has no factor (poultry digestion, for example), the line is skipped and the estimate says so.

## 4. The formulas

Every formula has the same shape: **amount × factor = kg of gas**. For example, 10 dairy cows × 128 kg of methane per cow per year = 1,280 kg CH₄. All factors are IPCC 2006 Tier 1 defaults (North American values where IPCC gives one).

### Methane (CH₄), from the animals

| Line | Formula | In words | Values |
|---|---|---|---|
| Digestion (enteric fermentation, eq. 10.19–10.20) | `CH₄ = N × EF` | animals × kg of methane per animal per year | dairy cow 128, other cattle 53, horse 18, sheep 8, goat 5, pig 1.5; poultry has no factor, so the estimate shows a warning |
| Manure (eq. 10.22) | `CH₄ = N × EF(T)` | the factor rises with the farm's average temperature | dairy cow 48 kg at 10 °C or colder, 78 at 20 °C, 112 at 28 °C or warmer; below 10 °C, or with no temperature entered, the 10 °C value applies |

### Nitrous oxide (N₂O), from nitrogen

**Step 1: nitrogen an animal leaves** (eq. 10.30)

```text
Nex = N rate × mass ÷ 1000 × 365
dairy cow: 0.44 × 604 ÷ 1000 × 365 = 97 kg N a year (other cattle: 44 kg N)
```

**Step 2: where that nitrogen turns into N₂O:** `N₂O = kg N × share × 44/28`

| Nitrogen from | Direct | Escapes as ammonia, then lands | Washes out (humid climate only) |
|---|---|---|---|
| Manure in storage | 0–7 %, by manure system | 7–55 % × 1 % | not counted |
| Dung and urine on pasture | 2 % (cattle, pigs, poultry), 1 % (sheep and others) | 20 % × 1 % | 30 % × 0.75 % |
| Synthetic fertiliser | 1 % | 10 % × 1 % | 30 % × 0.75 % |
| Organic fertiliser | 1 % | 20 % × 1 % | 30 % × 0.75 % |

Read "20 % × 1 %" as: 20 % of the nitrogen escapes as ammonia, and 1 % of that becomes N₂O where it lands.

### Carbon dioxide (CO₂), from lime, urea and fuel

| Line | Formula | Example |
|---|---|---|
| Lime (eq. 11.12) | `CO₂ = (limestone t × 0.12 + dolomite t × 0.13) × 44/12` | 10 t of limestone → 4,400 kg |
| Urea (eq. 11.13) | `CO₂ = urea t × 0.20 × 44/12` | 2 t of urea → 1,467 kg |
| Fuel (IPCC vol. 2) | `CO₂ = litres × EF` | diesel 2.676, gasoline 2.272, propane 1.522 kg per litre |

### Adding them up

```text
CO₂e = CH₄ × 27 + N₂O × 273 + CO₂
```

Over 100 years, 1 kg of methane warms the planet as much as 27 kg of CO₂, and 1 kg of N₂O as much as 273 kg (IPCC AR6, the default). An estimate can use the older AR5 values instead (28 and 265), and it records which set it used.

**Why 44/28 and 44/12?** The factors count only the nitrogen (N) or carbon (C) atoms. A molecule of N₂O weighs 44 for 28 of nitrogen, and a molecule of CO₂ weighs 44 for 12 of carbon, so these ratios convert one into the other.

## 5. Worked example: 93 t CO₂e

The test `supabase/tests/003_farm_engine_versions_calendar.sql` runs this farm through the engine and fails if the result drifts from this hand calculation.

The farm: 20 °C average, humid · 10 dairy cows on slurry with a crust · 10 other cattle on pasture · 1,000 kg N of synthetic fertiliser · 2 t of urea · 10 t of limestone · 1,000 L of diesel.

| Line | Calculation | kg |
|---|---|---:|
| **Methane (CH₄)** | | |
| Digestion, dairy cows | 10 × 128 | 1,280 |
| Digestion, other cattle | 10 × 53 | 530 |
| Manure, dairy cows at 20 °C | 10 × 78 | 780 |
| Manure, other cattle at 20 °C | 10 × 2 | 20 |
| **CH₄ total** | | **2,610** |
| **Nitrous oxide (N₂O)** | | |
| Nitrogen left by the dairy cows | 10 × 0.44 × 604 ÷ 1000 × 365 | *970.0 kg N* |
| · in storage, direct | 970.0 × 0.005 × 44/28 | 7.62 |
| · escapes as ammonia | 970.0 × 0.40 × 0.01 × 44/28 | 6.10 |
| Nitrogen left on pasture by the other cattle | 10 × 0.31 × 389 ÷ 1000 × 365 | *440.2 kg N* |
| · direct | 440.2 × 0.02 × 44/28 | 13.83 |
| · escapes as ammonia | 440.2 × 0.20 × 0.01 × 44/28 | 1.38 |
| · washes out | 440.2 × 0.30 × 0.0075 × 44/28 | 1.56 |
| Fertiliser nitrogen | | *1,000 kg N* |
| · direct | 1,000 × 0.01 × 44/28 | 15.71 |
| · escapes as ammonia | 1,000 × 0.10 × 0.01 × 44/28 | 1.57 |
| · washes out | 1,000 × 0.30 × 0.0075 × 44/28 | 3.54 |
| **N₂O total** | | **51.31** |
| **Carbon dioxide (CO₂)** | | |
| Limestone | 10 t × 0.12 × 44/12 × 1000 | 4,400 |
| Urea | 2 t × 0.20 × 44/12 × 1000 | 1,466.7 |
| Diesel | 1,000 L × 2.676 | 2,676 |
| **CO₂ total** | | **8,542.7** |

```text
CO₂e = 2,610 × 27 + 51.31 × 273 + 8,542.7 ≈ 93,021 kg ≈ 93.0 t
```

| Gas | t CO₂e | Share |
|---|---:|---:|
| CH₄ | 70.5 | 76 % |
| N₂O | 14.0 | 15 % |
| CO₂ | 8.5 | 9 % |

Methane is three quarters of this farm's total. The cattle's digestion alone (1,810 kg of CH₄, so 48.9 t CO₂e) is more than half.

## 6. Who sees what

The database checks roles on every request (row-level security), so a role change applies at the next click. The screens only hide what a role cannot use.

| | Admin | Manager | Advisor | Viewer | Partner |
|---|---|---|---|---|---|
| Producers | all, read and write | all, read and write | only those assigned to them, and those they create | all, read only | the name and picture of their projects' producers; no file, contact or address |
| Farms, livestock, inputs, documents, estimates | write | write | write, for their producers | read only | in their portal: the enrolled farms (name, place, productions), their practices under those projects with the yearly follow-up, their carbon assessments, and the documents shared with their partner; never the team's notes |
| Documents of a project, a partner or the organization (no producer) | write | write | read | read | no |
| Share documents with a partner | yes | yes | no | no | no |
| See a partner's portal as it sees it | yes | yes | no | no | their own |
| Hand a farm over | yes | yes | when they follow both producers | no | no |
| Partners and projects | manage | manage | read | read | their projects and their co-partners' names and logos |
| Practice catalogue | edit | read | read | read | the practices of their projects |
| Delete a producer | yes | no | no | no | no |
| Add users, change roles | yes | no | no | no | no |
| Calendar | sees all, edits any event | sees all, edits any event | sees all, edits the events they created or take part in | sees all, read only | the meetings they are invited to, read only |
| History | everything, team changes included | producers' history | their producers' history | producers' history | none |

A partner sees what is running. A farm that withdrew from a project leaves that partner's portal with its producer, its practices in the project, its assessments and its shared files; a cancelled project leaves it altogether. A completed project stays, and a farm that left one project stays through another it is still in. The team keeps everything.

## 7. How it runs

```mermaid
flowchart LR
    APP["Web app<br/>react-admin, French and English<br/>static files, no server code"]
    subgraph SB["Supabase"]
        direction TB
        AUTH["Auth<br/>sign-in, passwords, authenticator codes, sessions"]
        DB[("Database<br/>records, an access rule on every row,<br/>the engine, the history")]
        ST[("Storage<br/>one private bucket for documents and photos")]
    end
    APP -->|sign in| AUTH
    APP <-->|read and write| DB
    APP <-->|signed links| ST
```

There is no server of our own, so the database's rules are what keeps the data safe:

- **A password is not enough.** Everyone, partner users included, signs in with a password and then the six-digit code of an authenticator app on their phone. The database refuses anything else, and refuses a session that was signed out or is more than 6 days old (the app also signs out after 48 hours without activity). An admin resets the authenticator of someone who lost their phone. Someone whose last access is disabled or removed can no longer sign in at all; turning their access back on lets them in again.
- **The code can be switched off.** A switch in the database (`private.auth_settings.second_factor_required`) turns it off: the e-mail and password are then enough to sign in to the platform. Everything else stays: sessions still end on sign-out and after 6 days, and the roles are unchanged. The operators' console still asks for the code. Turning the switch back on asks everyone for the code again at once, with no new version of the app.

- **Every row knows its organization.** A farm, an animal row or a document takes its organization and producer from its parent.
- **Estimates are added, never changed.** One is typed in or calculated, through its own function; the app can neither insert into the table nor edit or delete a row. A new estimate replaces the year's previous one and keeps it.
- **Files are never overwritten.** A new upload becomes a new version, and the database checks that the file really sits in that document's folder.
- **A file goes after its record, never before.** Nobody can delete a file that a document or one of its versions still points at; the record is deleted first, which the history shows, then its files. When a producer or a partner is deleted, those who manage the organization's producers (partners) can still remove the files left in their folder.
- **People are invited by e-mail.** An admin adds a colleague or a partner's user, and the person receives a link to choose their own password; the same e-mail serves for a forgotten password. The link leads to the platform's own page and is only used up when the person presses its button, so a mail filter that opens links does not spend it. A temporary password remains for someone whose mail does not arrive.
- **A temporary password opens one screen.** The password an admin gives a new colleague has at least 14 characters. Until the person has chosen their own, the database serves the account nothing but what the "choose your password" screen needs; and if nobody replaces it within three days, an hourly job in the database empties it and an admin gives a new one.
- **Every change is logged** in the history, with the old and new values and who made the change.
- **Operator accounts belong to no organization.** The account that runs the platform can never be added to an organization, and an organization's admin can reset neither its password nor its authenticator.
- **Operators help from their own site.** The people who run the platform use a separate console (`console/`): they create organizations with their first admin and, for any account, reset a lost phone's authenticator, send a password e-mail or give a temporary password. Users no longer change their authenticator themselves. Being an operator is a row in the database, checked on every request after the authenticator code, and every operator action is kept in a journal.
- **Actions that need more rights go through a door.** A few actions need rights the person does not have themselves: adding a user, resetting a password or an authenticator, handing a farm over, the partner portal. Their code sits in a part of the database the API does not publish (`privileged`). The app calls a function of the same name in `public`, which can only pass the request on, and each action first checks the authenticator code and the person's role.

## Where things live in the code

| What | Where |
|---|---|
| Tables, access rules, triggers | [supabase/migrations](../supabase/migrations) |
| The engine and the factor book | [20261123200100_emissions_v2.sql](../supabase/migrations/20261123200100_emissions_v2.sql) (`private.compute_farm_emissions`) |
| Formulas as the app shows them (ƒx) | [src/estimates/formulas.ts](../src/estimates/formulas.ts) |
| Codes: categories, manure systems, statuses | [src/domain.ts](../src/domain.ts) |
| Hand-checked engine test | [003_farm_engine_versions_calendar.sql](../supabase/tests/003_farm_engine_versions_calendar.sql) |
| The phone layout (bottom bar, sheets, sections as tiles, lists as lines) | [src/compact](../src/compact), [src/layout/compact](../src/layout/compact) |
| Sign-in, authenticator codes, forgot password, session timers | [src/auth](../src/auth), [src/login/LoginPage.tsx](../src/login/LoginPage.tsx), [20261126120000_second_factor.sql](../supabase/migrations/20261126120000_second_factor.sql), [20261128210000_second_factor_switch.sql](../supabase/migrations/20261128210000_second_factor_switch.sql) (the switch that turns the code off) |
| Operator console (organizations, account help, journal) | [console](../console), [20261126180000_operator_console.sql](../supabase/migrations/20261126180000_operator_console.sql) |
| Pages left open on an older version: nothing, a banner, or a forced reload, chosen in the console | [newBuild.tsx](../src/common/newBuild.tsx), [ReleasePage.tsx](../console/src/release/ReleasePage.tsx), [20261209120000_app_release.sql](../supabase/migrations/20261209120000_app_release.sql) |
| Running, deploying, access rules in detail | [README.md](../README.md) |
