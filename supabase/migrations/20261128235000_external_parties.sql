-- External parties (intervenants externes).
--
-- A partner takes part in projects (it funds the incentives, buys the
-- production, advises) and may be given access to the platform: portal users,
-- shared documents. Every other outside organization the team deals with is an
-- external party: an auditor, a laboratory, a consultant, a public body. It has
-- the same kind of profile (name, logo, contact person, address) but is never
-- a partner: its own table, its own list and page, its own inputs. Project
-- partners, portal users and document shares all point to public.partners, so
-- an external party can be given none of them, even by mistake.
--
-- What an external party does is one or several types of its organization's
-- own list, public.external_party_types (Paramètres → Listes), like the
-- partner types. One type is the app's own (system): verifier, "Audit et
-- vérification". A project may name its third-party verifier, one at most
-- (projects.verifier_id, empty by default; a démarche volontaire can have one
-- too), among the external parties of that type.
--
-- A document can be about an external party (documents.external_party_id: a
-- verification report filed under the auditor, a laboratory's analysis), next
-- to its other links. The link only says what the document is about and opens
-- no right: a document without a producer is read and written as before.
--
-- The database holds the rules:
--   - an external party's types are types of its organization's list;
--   - a project's verifier is an external party of the project's organization
--     whose types include verifier;
--   - an external party that verifies projects keeps the verifier type and
--     cannot be deleted: the projects name another one, or none, first;
--   - the verifier type keeps its name and stays offered.
--
-- Until now an auditor was a partner with the partner type "Audit et
-- vérification" (code auditor). The partners that are auditors in all but name
-- (that type only, in no project, without portal users, nothing shared with
-- them) become external parties of type verifier, under the same id. The
-- partner type then leaves the list of every organization where nothing uses
-- it, and new organizations no longer get it.

insert into public.role_permissions (role, permission) values
    ('admin', 'external_parties.manage'),
    ('manager', 'external_parties.manage');

-- 1. The types: one more of the organization's lists (20261126190100) ------------------------------

create table public.external_party_types (like public.client_types including defaults including constraints);
alter table public.external_party_types add primary key (id),
    add foreign key (organization_id) references public.organizations (id) on delete cascade,
    add foreign key (created_by) references auth.users (id) on delete set null,
    add unique (organization_id, code);

create index external_party_types_org_order_idx on public.external_party_types (organization_id, sort_order, name);
-- Two types of the same name would be two lines no one can tell apart.
create unique index external_party_types_org_name_key on public.external_party_types (organization_id, lower(btrim(name)));

create trigger external_party_types_touch before update on public.external_party_types
    for each row execute function private.touch_updated_at();
create trigger external_party_types_stamp before insert on public.external_party_types
    for each row execute function private.stamp_created_by();
create trigger external_party_types_code before insert on public.external_party_types
    for each row execute function private.option_code();
create trigger external_party_types_keep_system before update on public.external_party_types
    for each row execute function private.keep_system_option();
create trigger external_party_types_audit after insert or update or delete on public.external_party_types
    for each row execute function private.audit_row_change();

-- The team reads the list; admins change it. Partner users never see an external party.
alter table public.external_party_types enable row level security;

create policy external_party_types_select on public.external_party_types for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));
create policy external_party_types_insert on public.external_party_types for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy external_party_types_update on public.external_party_types for update to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy external_party_types_delete on public.external_party_types for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));

grant select, delete on public.external_party_types to authenticated;
grant insert (organization_id, name, description, emoji, color, sort_order, active) on public.external_party_types to authenticated;
grant update (name, description, emoji, color, sort_order, active) on public.external_party_types to authenticated;

select private.require_mfa_on('public.external_party_types');

-- The default lists, with the external party types. The other lists are as in
-- 20261126190100; verifier is the app's own: a project's verifier is picked
-- among the external parties that have it.
create or replace function private.default_options(p_list text)
returns table (code text, name text, description text, emoji text, color text, sort_order integer, system boolean)
language sql immutable set search_path = '' as $$
    select d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system
    from (values
        ('client_types', 'member', 'Membre', null, '🤝', '#2f6b3a', 10, false),
        ('client_types', 'client', 'Client', null, '💼', '#2c5f96', 20, false),
        ('client_types', 'prospect', 'Prospect', null, '🌱', '#8a5a0b', 30, false),

        ('event_types', 'producer_meeting', 'Rencontre producteur', null, '🧑‍🌾', '#2f8f4e', 10, false),
        ('event_types', 'client_meeting', 'Rencontre client', null, '🤝', '#336eac', 20, false),
        ('event_types', 'farm_visit', 'Visite / tournée de ferme', null, '🚜', '#b8652a', 30, false),
        ('event_types', 'data_collection', 'Saisie de données', null, '📋', '#0f8b8d', 40, false),
        ('event_types', 'report_review', 'Mise à jour / revue de dossier', null, '📝', '#6a55c8', 50, false),
        ('event_types', 'training', 'Formation', null, '🎓', '#c98a00', 60, false),
        ('event_types', 'internal', 'Réunion interne', null, '💬', '#5b6b7f', 70, false),
        ('event_types', 'out_of_office', 'Absence (congé)',
         'Une absence de l’équipe : ses participants sont les personnes absentes.', '🌴', '#c2416b', 80, true),
        ('event_types', 'other', 'Autre', null, '📌', '#868d96', 90, false),

        ('document_categories', 'ghg_report', 'Rapport GES',
         'Le rapport GES d’un bilan carbone ; joint à un bilan, il le marque comme livré.', '📊', '#2c5f96', 10, true),
        ('document_categories', 'decarbonization_plan', 'Plan de décarbonation',
         'Le plan de décarbonation de la ferme, joint à sa question dans l’onglet Programme.', '🧭', '#22706a', 20, true),
        ('document_categories', 'proof', 'Preuve d’adoption',
         'La preuve qu’une pratique est en place ; jointe à une année, elle y est classée et marquée reçue.', '✅', '#2f6b3a', 30, true),
        ('document_categories', 'contract', 'Contrat ou entente', null, '🤝', '#8a5a0b', 40, false),
        ('document_categories', 'invoice', 'Facture', null, '🧾', '#9a4f1c', 50, false),
        ('document_categories', 'certificate', 'Certificat ou attestation', null, '🏅', '#a63d62', 60, false),
        ('document_categories', 'lab_analysis', 'Analyse de laboratoire', null, '🧪', '#5845b3', 70, false),
        ('document_categories', 'fertilization_plan', 'Plan de fertilisation (PAEF)', null, '🌱', '#4d6b1d', 80, false),
        ('document_categories', 'report', 'Rapport', null, '📄', '#3f6183', 90, false),
        ('document_categories', 'photo', 'Photo', null, '📷', '#7a3fa0', 100, false),
        ('document_categories', 'other', 'Autre',
         'La catégorie d’un document quand aucune autre n’est choisie.', '📁', '#5b6b7f', 110, true),

        ('external_party_types', 'verifier', 'Audit et vérification',
         'Vérifie les résultats et les preuves d’un projet : audit, vérification, certification. Un projet choisit son vérificateur tiers parmi les intervenants de ce type.',
         '🔎', '#2c5f96', 10, true),
        ('external_party_types', 'laboratory', 'Laboratoire d’analyses',
         'Analyse les sols, les fourrages, les fumiers ou le lait.', '🧪', '#5845b3', 20, false),
        ('external_party_types', 'consultant', 'Consultant ou expert',
         'Agronome, ingénieur ou firme mandatée pour une étude ou un avis.', '🧭', '#22706a', 30, false),
        ('external_party_types', 'supplier', 'Fournisseur',
         'Fournit des équipements, des intrants ou des services aux fermes.', '🚚', '#9a4f1c', 40, false),
        ('external_party_types', 'government', 'Organisme public',
         'Ministère, agence, municipalité ou programme public.', '🏛️', '#3f6183', 50, false),
        ('external_party_types', 'other', 'Autre',
         'Toute autre organisation externe.', '🏷️', '#5b6b7f', 60, false)
    ) as d (list, code, name, description, emoji, color, sort_order, system)
    where d.list = p_list
$$;

-- Every organization that already exists gets the default types ...
insert into public.external_party_types (organization_id, code, name, description, emoji, color, sort_order, system)
select o.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system
from public.organizations o
cross join private.default_options('external_party_types') as d
on conflict do nothing;

-- ... and so does every new one, with its other lists.
create or replace function private.seed_default_options() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    insert into public.client_types (organization_id, code, name, description, emoji, color, sort_order, system)
    select new.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system
    from private.default_options('client_types') as d on conflict do nothing;
    insert into public.event_types (organization_id, code, name, description, emoji, color, sort_order, system)
    select new.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system
    from private.default_options('event_types') as d on conflict do nothing;
    insert into public.document_categories (organization_id, code, name, description, emoji, color, sort_order, system)
    select new.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system
    from private.default_options('document_categories') as d on conflict do nothing;
    insert into public.external_party_types (organization_id, code, name, description, emoji, color, sort_order, system)
    select new.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system
    from private.default_options('external_party_types') as d on conflict do nothing;
    return null;
end
$$;

-- Putting back the deleted defaults: the same function, one more list.
create or replace function privileged.restore_default_options(p_organization_id uuid, p_list text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
    v_added integer;
begin
    perform private.require_mfa();
    if not p_organization_id = any (authz.orgs_with('settings.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    if p_list is null or p_list not in ('client_types', 'event_types', 'document_categories', 'external_party_types') then
        raise exception 'unknown list: %', p_list using errcode = '22023';
    end if;
    execute format(
        'insert into public.%I (organization_id, code, name, description, emoji, color, sort_order, system) '
        'select $1, d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system '
        'from private.default_options($2) as d on conflict do nothing',
        p_list
    ) using p_organization_id, p_list;
    get diagnostics v_added = row_count;
    return v_added;
end
$$;

-- 2. External parties -----------------------------------------------------------------------------

create table public.external_parties (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    name text not null check (length(btrim(name)) between 1 and 200),
    legal_name text check (legal_name is null or length(legal_name) <= 200),
    -- Codes of the organization's list (public.external_party_types).
    party_types text[] not null default '{}',
    status text not null default 'active' check (status in ('active', 'inactive')),
    reference text check (reference is null or length(reference) <= 50),
    business_number text check (business_number is null or length(business_number) <= 50),
    website text check (website is null or length(website) <= 300),
    email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    phone text check (phone is null or length(phone) <= 40),
    contact_name text check (contact_name is null or length(contact_name) <= 200),
    contact_title text check (contact_title is null or length(contact_title) <= 200),
    contact_email text check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    contact_phone text check (contact_phone is null or length(contact_phone) <= 40),
    address_line1 text check (address_line1 is null or length(address_line1) <= 200),
    address_line2 text check (address_line2 is null or length(address_line2) <= 200),
    city text check (city is null or length(city) <= 100),
    region text check (region is null or length(region) <= 100),
    postal_code text check (postal_code is null or length(postal_code) <= 20),
    country_code text not null default 'CA' check (country_code ~ '^[A-Z]{2}$'),
    description text check (description is null or length(description) <= 5000),
    notes text check (notes is null or length(notes) <= 5000),
    logo_path text,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.external_parties is
    'Outside organizations that are not partners: auditors, laboratories, consultants, public bodies. No project partnership, no portal users, no shared documents.';
comment on column public.external_parties.party_types is
    'What it does: codes of public.external_party_types. Those with verifier can be named as a project''s third-party verifier (projects.verifier_id).';

create unique index external_parties_reference_key on public.external_parties (organization_id, reference)
    where reference is not null;
create index external_parties_org_name_idx on public.external_parties (organization_id, name);

create trigger external_parties_touch before update on public.external_parties
    for each row execute function private.touch_updated_at();
create trigger external_parties_stamp before insert on public.external_parties
    for each row execute function private.stamp_created_by();
create trigger external_parties_audit after insert or update or delete on public.external_parties
    for each row execute function private.audit_row_change();

-- Every type an external party holds is one of its organization's list
-- (archived ones included: archiving keeps a type where it is).
create function private.check_external_party_types() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_unknown text;
begin
    select string_agg(distinct c.code, ', ') into v_unknown
    from unnest(new.party_types) as c (code)
    where not exists (
        select 1 from public.external_party_types t where t.organization_id = new.organization_id and t.code = c.code
    );
    if v_unknown is not null then
        raise exception 'unknown external_party_types code: %', v_unknown using errcode = '23514';
    end if;
    return new;
end
$$;

create trigger external_parties_types_known before insert or update of party_types, organization_id on public.external_parties
    for each row execute function private.check_external_party_types();

-- A type in use stays (archive it instead), and so does the app's own.
create function private.keep_used_external_party_type() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    -- The organization itself is being deleted: its lists go with it.
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
        return old;
    end if;
    if old.system then
        raise exception 'system option: %', old.code using errcode = '23514',
            hint = 'The app relies on it: it cannot be deleted.';
    end if;
    if exists (
        select 1 from public.external_parties e
        where e.organization_id = old.organization_id and old.code = any (e.party_types)
    ) then
        raise exception 'option in use: %', old.code using errcode = '23503',
            hint = 'Archive it instead: it stays where it is, but is no longer offered.';
    end if;
    return old;
end
$$;

create trigger external_party_types_keep_used before delete on public.external_party_types
    for each row execute function private.keep_used_external_party_type();

-- An external party's logo is stored like a partner's, in its own folder:
--   <organization_id>/external_parties/<external_party_id>/logo/<file>
create function private.check_external_party_logo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
begin
    if new.logo_path is null or new.logo_path is not distinct from old.logo_path then
        return new;
    end if;
    v_folder := new.organization_id::text || '/external_parties/' || new.id::text || '/logo/';
    if left(new.logo_path, length(v_folder)) <> v_folder then
        raise exception 'the logo must be stored under %', v_folder using errcode = '23514';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'private' and o.name = new.logo_path) then
        raise exception 'the logo % has not been uploaded', new.logo_path using errcode = '23503';
    end if;
    return new;
end
$$;

create trigger external_parties_logo before update of logo_path on public.external_parties
    for each row execute function private.check_external_party_logo();

-- The team reads them; those who manage them (admins, managers) write.
alter table public.external_parties enable row level security;

create policy external_parties_select on public.external_parties for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));
create policy external_parties_insert on public.external_parties for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('external_parties.manage'))::uuid[]));
create policy external_parties_update on public.external_parties for update to authenticated
    using (organization_id = any ((select authz.orgs_with('external_parties.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('external_parties.manage'))::uuid[]));
create policy external_parties_delete on public.external_parties for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('external_parties.manage'))::uuid[]));

grant select, delete on public.external_parties to authenticated;
grant insert (
    organization_id, name, legal_name, party_types, status, reference, business_number, website, email, phone,
    contact_name, contact_title, contact_email, contact_phone, address_line1, address_line2, city, region,
    postal_code, country_code, description, notes
) on public.external_parties to authenticated;
grant update (
    name, legal_name, party_types, status, reference, business_number, website, email, phone,
    contact_name, contact_title, contact_email, contact_phone, address_line1, address_line2, city, region,
    postal_code, country_code, description, notes, logo_path
) on public.external_parties to authenticated;

select private.require_mfa_on('public.external_parties');

-- Logos in Storage: the team sees them; uploading or deleting one needs external_parties.manage.
-- The app deletes an external party's row first (the database may refuse: it still verifies a
-- project), then its logo. Once the row is gone, only those who manage the external parties of
-- the organization the path names still reach that folder, to clear it (Storage reads a file
-- before deleting it, so they read it too).
create function authz.can_access_external_party_object(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_party_id uuid;
    v_path_organization_id uuid;
    v_organization_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) <> 5 or v_parts[2] <> 'external_parties' or v_parts[4] <> 'logo' then
        return false;
    end if;

    begin
        v_path_organization_id := v_parts[1]::uuid;
        v_party_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;

    select organization_id into v_organization_id from public.external_parties where id = v_party_id;
    if v_organization_id is null then
        return v_path_organization_id = any (authz.orgs_with('external_parties.manage'));
    end if;
    if v_path_organization_id <> v_organization_id then
        return false;
    end if;

    if p_write then
        return v_organization_id = any (authz.orgs_with('external_parties.manage'));
    end if;
    return v_organization_id = any (authz.orgs_with('organization.read'));
end
$$;

revoke execute on function authz.can_access_external_party_object(text, boolean) from public, anon;
grant execute on function authz.can_access_external_party_object(text, boolean) to authenticated;

create policy "External party logos: read" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_access_external_party_object(name, false));
create policy "External party logos: upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'private' and authz.can_access_external_party_object(name, true));
create policy "External party logos: delete" on storage.objects for delete to authenticated
    using (bucket_id = 'private' and authz.can_access_external_party_object(name, true));

-- 3. A project's third-party verifier ---------------------------------------------------------------

alter table public.projects
    add column verifier_id uuid references public.external_parties (id) on delete restrict;

comment on column public.projects.verifier_id is
    'The third-party verifier of the project, if one is named: an external party whose types include verifier.';

create index projects_verifier_idx on public.projects (verifier_id) where verifier_id is not null;

-- projects uses column-level grants: a column the app writes needs both.
grant insert (verifier_id), update (verifier_id) on public.projects to authenticated;

create function private.check_project_verifier() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if new.verifier_id is not null and not exists (
        select 1 from public.external_parties e
        where e.id = new.verifier_id and e.organization_id = new.organization_id and 'verifier' = any (e.party_types)
    ) then
        raise exception 'the project''s verifier must be an external party of its organization whose types include verifier'
            using errcode = '23514';
    end if;
    return new;
end
$$;

create trigger projects_verifier before insert or update of verifier_id, organization_id on public.projects
    for each row execute function private.check_project_verifier();

-- An external party that verifies projects keeps the verifier type.
create function private.keep_verifier_type() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if 'verifier' = any (old.party_types) and not 'verifier' = any (new.party_types)
       and exists (select 1 from public.projects p where p.verifier_id = new.id) then
        raise exception 'still verifies projects' using errcode = '23514',
            hint = 'Name another verifier, or none, on those projects first.';
    end if;
    return new;
end
$$;

create trigger external_parties_keep_verifier before update of party_types on public.external_parties
    for each row execute function private.keep_verifier_type();

-- Creating a project names its verifier too. As in 20261128190000, with
-- verifier_id among the project's columns. Runs as the caller: RLS and the
-- column grants decide, as for any insert.
--   p_project:  {organization_id, name, code, kind, status, description, start_date, end_date,
--                reference_year, adoption_incentive, performance_incentive, notes, verifier_id}
--   p_partners: [{partner_id, roles: ['funder', 'processor']}], empty for a voluntary project
--   p_farms:    [{farm_id, enrolled_on}]
create or replace function public.create_project(p_project jsonb, p_partners jsonb, p_farms jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
    v_project_id uuid;
    v_kind text := coalesce(nullif(btrim(p_project ->> 'kind'), ''), 'partnership');
    v_partners integer := case when jsonb_typeof(p_partners) = 'array' then jsonb_array_length(p_partners) else 0 end;
begin
    if v_kind = 'voluntary' and v_partners > 0 then
        raise exception 'a voluntary project has no partners' using errcode = '23514';
    end if;
    if v_kind <> 'voluntary' and v_partners = 0 then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if jsonb_typeof(p_farms) is distinct from 'array' or jsonb_array_length(p_farms) = 0 then
        raise exception 'a project needs at least one farm' using errcode = '23514';
    end if;

    insert into public.projects (
        organization_id, name, code, kind, status, description, start_date, end_date,
        reference_year, adoption_incentive, performance_incentive, notes, verifier_id
    )
    select r.organization_id, r.name, nullif(btrim(r.code), ''), v_kind, coalesce(r.status, 'planned'),
           nullif(btrim(r.description), ''), r.start_date, r.end_date,
           r.reference_year, r.adoption_incentive, r.performance_incentive, nullif(btrim(r.notes), ''), r.verifier_id
    from jsonb_populate_record(null::public.projects, p_project) as r
    returning id into v_project_id;

    if v_partners > 0 then
        insert into public.project_partners (project_id, partner_id, roles)
        select distinct on (r.partner_id) v_project_id, r.partner_id, coalesce(r.roles, '{}')
        from jsonb_to_recordset(p_partners) as r (partner_id uuid, roles text[]);
    end if;

    insert into public.project_farms (project_id, farm_id, enrolled_on)
    select distinct on (r.farm_id) v_project_id, r.farm_id, r.enrolled_on
    from jsonb_to_recordset(p_farms) as r (farm_id uuid, enrolled_on date);

    return v_project_id;
end
$$;

-- 4. Documents about an external party ----------------------------------------------------------------
-- One more optional link (20261128233000), in the document's organization like
-- the others. Deleting the external party leaves the document to the
-- organization. The link opens no right: without a producer the document is
-- written with producers.write_all, or through its project or partner.

alter table public.documents
    add column external_party_id uuid;
alter table public.documents
    add constraint documents_external_party_id_fkey foreign key (external_party_id)
        references public.external_parties (id) on delete set null;

create index documents_external_party_idx on public.documents (external_party_id) where external_party_id is not null;

comment on column public.documents.external_party_id is
    'The external party the document is about, if any (a verification report filed under the auditor). It only says what the document is about: no right comes with it.';

grant insert (external_party_id), update (external_party_id) on public.documents to authenticated;

-- As in 20261128233000, with the external party among the links checked.
create or replace function private.prepare_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
    v_metadata jsonb;
    v_practice record;
    v_farm_producer_id uuid;
    v_organization_id uuid;
    v_link_organization_id uuid;
begin
    -- The database's own changes to a document (its farm handed over or deleted, a
    -- linked project, partner or external party deleted) are not checked again.
    if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
        return new;
    end if;

    -- A document about a practice belongs to that practice's farm, a farm's to its producer.
    if new.farm_practice_id is not null then
        select fp.farm_id, fp.producer_id into v_practice
        from public.farm_practices fp where fp.id = new.farm_practice_id;
        if not found then
            raise exception 'practice % does not exist', new.farm_practice_id using errcode = '23503';
        end if;
        if new.producer_id is not null and new.producer_id <> v_practice.producer_id then
            raise exception 'this practice does not belong to the producer' using errcode = '23514';
        end if;
        new.farm_id := v_practice.farm_id;
        new.producer_id := v_practice.producer_id;
    end if;

    if new.farm_id is not null then
        select f.producer_id into v_farm_producer_id from public.farms f where f.id = new.farm_id;
        if not found then
            raise exception 'farm % does not exist', new.farm_id using errcode = '23503';
        end if;
        if new.producer_id is null then
            new.producer_id := v_farm_producer_id;
        elsif new.producer_id <> v_farm_producer_id then
            raise exception 'this farm does not belong to the producer' using errcode = '23514';
        end if;
    end if;

    -- One organization: the document's own (given only when it has no link), which never changes.
    if tg_op = 'UPDATE' then
        new.organization_id := old.organization_id;
    end if;
    v_organization_id := new.organization_id;

    if new.producer_id is not null then
        select p.organization_id into v_link_organization_id from public.producers p where p.id = new.producer_id;
        if not found then
            raise exception 'producer % does not exist', new.producer_id using errcode = '23503';
        end if;
        if v_organization_id is not null and v_organization_id <> v_link_organization_id then
            raise exception 'a document and what it is linked to belong to one organization' using errcode = '23514';
        end if;
        v_organization_id := v_link_organization_id;
    end if;
    if new.project_id is not null then
        select p.organization_id into v_link_organization_id from public.projects p where p.id = new.project_id;
        if not found then
            raise exception 'project % does not exist', new.project_id using errcode = '23503';
        end if;
        if v_organization_id is not null and v_organization_id <> v_link_organization_id then
            raise exception 'a document and what it is linked to belong to one organization' using errcode = '23514';
        end if;
        v_organization_id := v_link_organization_id;
    end if;
    if new.partner_id is not null then
        select p.organization_id into v_link_organization_id from public.partners p where p.id = new.partner_id;
        if not found then
            raise exception 'partner % does not exist', new.partner_id using errcode = '23503';
        end if;
        if v_organization_id is not null and v_organization_id <> v_link_organization_id then
            raise exception 'a document and what it is linked to belong to one organization' using errcode = '23514';
        end if;
        v_organization_id := v_link_organization_id;
    end if;
    if new.external_party_id is not null then
        select e.organization_id into v_link_organization_id from public.external_parties e where e.id = new.external_party_id;
        if not found then
            raise exception 'external party % does not exist', new.external_party_id using errcode = '23503';
        end if;
        if v_organization_id is not null and v_organization_id <> v_link_organization_id then
            raise exception 'a document and what it is linked to belong to one organization' using errcode = '23514';
        end if;
        v_organization_id := v_link_organization_id;
    end if;
    if v_organization_id is null then
        raise exception 'a document without a producer, project, partner or external party needs its organization' using errcode = '23502';
    end if;
    new.organization_id := v_organization_id;

    if tg_op = 'INSERT' then
        v_folder := private.document_folder(new.file_path, new.organization_id, new.producer_id, new.id);
        if v_folder is null
           or (new.thumbnail_path is not null and left(new.thumbnail_path, length(v_folder)) <> v_folder) then
            raise exception 'files must be stored under %',
                coalesce(new.organization_id::text || '/producers/' || new.producer_id::text || '/' || new.id::text || '/',
                         new.organization_id::text || '/documents/' || new.id::text || '/')
                using errcode = '23514';
        end if;

        select o.metadata into v_metadata
        from storage.objects o
        where o.bucket_id = 'private' and o.name = new.file_path;
        if not found then
            raise exception 'the file % has not been uploaded', new.file_path using errcode = '23503';
        end if;
        new.size_bytes := (v_metadata ->> 'size')::bigint;
        new.mime_type := coalesce(nullif(v_metadata ->> 'mimetype', ''), new.mime_type);
    elsif new.producer_id is distinct from old.producer_id or new.farm_id is distinct from old.farm_id then
        -- A user moved the document: the partners its new place does not concern lose it
        -- (all of them when it has no producer left, since a share names the producer).
        delete from public.document_shares s
        where s.document_id = new.id
          and (new.producer_id is null or not exists (
              select 1
              from public.project_partners pp
              join public.project_farms pf on pf.project_id = pp.project_id
              where pp.partner_id = s.partner_id
                and pp.organization_id = new.organization_id
                and (pf.farm_id = new.farm_id or (new.farm_id is null and pf.producer_id = new.producer_id))
          ));
    end if;
    return new;
end
$$;

drop trigger documents_prepare on public.documents;
create trigger documents_prepare
    before insert or update of producer_id, farm_id, farm_practice_id, project_id, partner_id, external_party_id
    on public.documents for each row execute function private.prepare_document();

-- 5. The auditors already among the partners --------------------------------------------------------
-- Same id, so what names them keeps doing so; their documents follow. A logo
-- is not carried over (files cannot be moved from here): it is added again on
-- the external party's page.

do $$
declare
    v_ids uuid[];
begin
    select coalesce(array_agg(p.id), '{}') into v_ids
    from public.partners p
    where p.partner_types = array['auditor']::text[]
      and not exists (select 1 from public.project_partners pp where pp.partner_id = p.id)
      and not exists (select 1 from public.memberships m where m.partner_id = p.id)
      and not exists (select 1 from public.document_shares s where s.partner_id = p.id);

    insert into public.external_parties (
        id, organization_id, name, legal_name, party_types, status, reference, business_number, website, email, phone,
        contact_name, contact_title, contact_email, contact_phone, address_line1, address_line2, city, region,
        postal_code, country_code, description, notes, created_by, created_at, updated_at
    )
    select p.id, p.organization_id, p.name, p.legal_name, array['verifier'], p.status, p.reference, p.business_number,
           p.website, p.email, p.phone, p.contact_name, p.contact_title, p.contact_email, p.contact_phone,
           p.address_line1, p.address_line2, p.city, p.region, p.postal_code, p.country_code, p.description, p.notes,
           p.created_by, p.created_at, p.updated_at
    from public.partners p
    where p.id = any (v_ids);

    update public.documents set external_party_id = partner_id, partner_id = null where partner_id = any (v_ids);
    delete from public.partners where id = any (v_ids);
end
$$;

-- The partner type "Audit et vérification" goes where nothing uses it any more
-- (one an organization renamed is its own: it stays) ...
delete from public.partner_types t
where t.code = 'auditor'
  and t.name = 'Audit et vérification'
  and not exists (select 1 from public.partners p where p.organization_id = t.organization_id and 'auditor' = any (p.partner_types))
  and not exists (select 1 from public.project_partners pp where pp.organization_id = t.organization_id and 'auditor' = any (pp.roles));

-- ... and is no longer one of the defaults (a new organization, "restore the defaults").
create or replace function private.default_partner_types()
returns table (code text, name text, description text, emoji text, color text, sort_order integer)
language sql immutable set search_path = '' as $$
    values
        ('funder', 'Bailleur de fonds',
         'Finance le projet ou les incitatifs versés aux fermes.', '💰', '#2f6b3a', 10),
        ('advisory', 'Services-conseils',
         'Accompagne les fermes : agronomie, alimentation du troupeau, bilans carbone.', '🧭', '#22706a', 30),
        ('cooperative', 'Coopérative',
         'Coopérative agricole qui réunit ou sert les producteurs.', '🤝', '#8a5a0b', 40),
        ('processor', 'Transformateur / acheteur',
         'Achète ou transforme la production : lait, grains, viande.', '🏭', '#9a4f1c', 50),
        ('government', 'Organisme public',
         'Ministère, agence ou programme public.', '🏛️', '#3f6183', 60),
        ('research', 'Recherche',
         'Université, centre de recherche ou de transfert technologique.', '🔬', '#5845b3', 70),
        ('other', 'Autre',
         'Tout autre rôle.', '🏷️', '#5b6b7f', 80)
$$;
