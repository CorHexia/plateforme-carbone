-- Partners and projects.
--
-- A partner is an organization that works with the producers in a
-- decarbonization project: it co-funds the incentives, audits or verifies the
-- results, advises, buys the production... Its profile has a logo, contact
-- details, and the projects it takes part in.
--
-- A project brings partners and producers together over a few years, with
-- its incentives: one for adopting practices, paid each year, and one for
-- performance, paid at the end in proportion to the reductions achieved. A
-- project always has at least one partner and one producer: it is created
-- with both (public.create_project), and the last of either cannot be
-- removed. Deleting the project itself, or a producer, still works.
--
-- Every member of the organization sees its partners and projects; admins and
-- managers manage them. Who takes part in a project follows the producers'
-- own rule: an advisor sees the enrollments of the producers assigned to them.

insert into public.role_permissions (role, permission) values
    ('admin', 'partners.manage'),
    ('manager', 'partners.manage'),
    ('admin', 'projects.manage'),
    ('manager', 'projects.manage');

-- Partners ------------------------------------------------------------------------

create table public.partners (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    name text not null check (length(btrim(name)) between 1 and 200),
    legal_name text check (legal_name is null or length(legal_name) <= 200),
    partner_types text[] not null default '{}' check (partner_types <@ array[
        'funder', 'auditor', 'advisory', 'cooperative', 'processor', 'government', 'research', 'other'
    ]::text[]),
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

create unique index partners_reference_key on public.partners (organization_id, reference)
    where reference is not null;
create index partners_org_name_idx on public.partners (organization_id, name);

create trigger partners_touch before update on public.partners
    for each row execute function private.touch_updated_at();
create trigger partners_stamp before insert on public.partners
    for each row execute function private.stamp_created_by();
create trigger partners_audit after insert or update or delete on public.partners
    for each row execute function private.audit_row_change();

-- A partner's logo is stored like a producer's picture:
--   <organization_id>/partners/<partner_id>/logo/<file>
create function private.check_partner_logo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
begin
    if new.logo_path is null or new.logo_path is not distinct from old.logo_path then
        return new;
    end if;
    v_folder := new.organization_id::text || '/partners/' || new.id::text || '/logo/';
    if left(new.logo_path, length(v_folder)) <> v_folder then
        raise exception 'the logo must be stored under %', v_folder using errcode = '23514';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'private' and o.name = new.logo_path) then
        raise exception 'the logo % has not been uploaded', new.logo_path using errcode = '23503';
    end if;
    return new;
end
$$;

create trigger partners_logo before update of logo_path on public.partners
    for each row execute function private.check_partner_logo();

-- Projects ------------------------------------------------------------------------

create table public.projects (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    name text not null check (length(btrim(name)) between 1 and 200),
    code text check (code is null or length(code) <= 50),
    status text not null default 'planned' check (status in ('planned', 'active', 'completed', 'cancelled')),
    description text check (description is null or length(description) <= 5000),
    start_date date,
    end_date date,
    -- The year of the farms' reference carbon assessment (bilan de référence).
    reference_year integer check (reference_year between 1990 and 2100),
    -- Paid each year once at least one planned practice is verified (not per practice).
    adoption_incentive numeric(12, 2) check (adoption_incentive >= 0),
    -- Paid at the end, in proportion to the reductions achieved against the estimate.
    performance_incentive numeric(12, 2) check (performance_incentive >= 0),
    notes text check (notes is null or length(notes) <= 5000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (end_date is null or start_date is null or end_date >= start_date)
);

create unique index projects_code_key on public.projects (organization_id, code) where code is not null;
create index projects_org_idx on public.projects (organization_id, start_date desc);

create trigger projects_touch before update on public.projects
    for each row execute function private.touch_updated_at();
create trigger projects_stamp before insert on public.projects
    for each row execute function private.stamp_created_by();
create trigger projects_audit after insert or update or delete on public.projects
    for each row execute function private.audit_row_change();

-- Who takes part --------------------------------------------------------------------

create table public.project_partners (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    -- A partner who takes part in a project cannot be deleted: remove it from the project first.
    partner_id uuid not null references public.partners (id) on delete restrict,
    -- What the partner does in this project (the same codes as partner_types).
    role text check (role in ('funder', 'auditor', 'advisory', 'cooperative', 'processor', 'government', 'research', 'other')),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    unique (project_id, partner_id)
);

create index project_partners_partner_idx on public.project_partners (partner_id);

create table public.project_producers (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    producer_id uuid not null references public.producers (id) on delete cascade,
    status text not null default 'enrolled' check (status in ('enrolled', 'withdrawn', 'completed')),
    enrolled_on date,
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, producer_id)
);

create index project_producers_producer_idx on public.project_producers (producer_id);

-- Both lists take their organization from the project, and only accept a
-- partner or producer of that organization.
create function private.prepare_project_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select p.organization_id into new.organization_id from public.projects p where p.id = new.project_id;
    if new.organization_id is null then
        raise exception 'project % does not exist', new.project_id using errcode = '23503';
    end if;

    if tg_table_name = 'project_partners' then
        if not exists (select 1 from public.partners pa where pa.id = new.partner_id and pa.organization_id = new.organization_id) then
            raise exception 'partner not in this organization' using errcode = '23514';
        end if;
    elsif not exists (select 1 from public.producers pr where pr.id = new.producer_id and pr.organization_id = new.organization_id) then
        raise exception 'producer not in this organization' using errcode = '23514';
    end if;
    return new;
end
$$;

create trigger project_partners_prepare before insert or update of project_id, partner_id on public.project_partners
    for each row execute function private.prepare_project_member();
create trigger project_producers_prepare before insert or update of project_id, producer_id on public.project_producers
    for each row execute function private.prepare_project_member();

create trigger project_partners_stamp before insert on public.project_partners
    for each row execute function private.stamp_created_by();
create trigger project_producers_stamp before insert on public.project_producers
    for each row execute function private.stamp_created_by();
create trigger project_producers_touch before update on public.project_producers
    for each row execute function private.touch_updated_at();

create trigger project_partners_audit after insert or update or delete on public.project_partners
    for each row execute function private.audit_row_change();
create trigger project_producers_audit after insert or update or delete on public.project_producers
    for each row execute function private.audit_row_change();

-- At least one partner and one producer ---------------------------------------------
-- When a project is created: checked at the end of the transaction, once the
-- lists have been filled (public.create_project does all of it at once).
create function private.check_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if not exists (select 1 from public.projects where id = new.id) then
        return null;  -- created and deleted in the same transaction
    end if;
    if not exists (select 1 from public.project_partners where project_id = new.id) then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if not exists (select 1 from public.project_producers where project_id = new.id) then
        raise exception 'a project needs at least one producer' using errcode = '23514';
    end if;
    return null;
end
$$;

create constraint trigger projects_need_members after insert on public.projects
    deferrable initially deferred
    for each row execute function private.check_project_members();

-- Later on: the last partner or producer cannot be removed. Cascades (the
-- project, or the producer, being deleted) run inside a foreign-key trigger
-- and are let through.
create function private.keep_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if pg_trigger_depth() > 1 then
        return old;
    end if;
    if tg_table_name = 'project_partners' then
        if not exists (select 1 from public.project_partners where project_id = old.project_id and id <> old.id) then
            raise exception 'a project needs at least one partner' using errcode = '23514';
        end if;
    elsif not exists (select 1 from public.project_producers where project_id = old.project_id and id <> old.id) then
        raise exception 'a project needs at least one producer' using errcode = '23514';
    end if;
    return old;
end
$$;

create trigger project_partners_keep_one before delete on public.project_partners
    for each row execute function private.keep_project_members();
create trigger project_producers_keep_one before delete on public.project_producers
    for each row execute function private.keep_project_members();

-- Creating a project with its partners and producers, in one call. Runs as
-- the caller: RLS and the column grants decide, as for any insert.
--   p_project:   {organization_id, name, code, status, description, start_date,
--                 end_date, reference_year, adoption_incentive, performance_incentive, notes}
--   p_partners:  [{partner_id, role}]
--   p_producers: [{producer_id, enrolled_on}]
create function public.create_project(p_project jsonb, p_partners jsonb, p_producers jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
    v_project_id uuid;
begin
    if jsonb_typeof(p_partners) is distinct from 'array' or jsonb_array_length(p_partners) = 0 then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if jsonb_typeof(p_producers) is distinct from 'array' or jsonb_array_length(p_producers) = 0 then
        raise exception 'a project needs at least one producer' using errcode = '23514';
    end if;

    insert into public.projects (
        organization_id, name, code, status, description, start_date, end_date,
        reference_year, adoption_incentive, performance_incentive, notes
    )
    select r.organization_id, r.name, nullif(btrim(r.code), ''), coalesce(r.status, 'planned'),
           nullif(btrim(r.description), ''), r.start_date, r.end_date,
           r.reference_year, r.adoption_incentive, r.performance_incentive, nullif(btrim(r.notes), '')
    from jsonb_populate_record(null::public.projects, p_project) as r
    returning id into v_project_id;

    insert into public.project_partners (project_id, partner_id, role)
    select distinct on (r.partner_id) v_project_id, r.partner_id, r.role
    from jsonb_to_recordset(p_partners) as r (partner_id uuid, role text);

    insert into public.project_producers (project_id, producer_id, enrolled_on)
    select distinct on (r.producer_id) v_project_id, r.producer_id, r.enrolled_on
    from jsonb_to_recordset(p_producers) as r (producer_id uuid, enrolled_on date);

    return v_project_id;
end
$$;

-- Access ------------------------------------------------------------------------------

alter table public.partners enable row level security;
alter table public.projects enable row level security;
alter table public.project_partners enable row level security;
alter table public.project_producers enable row level security;

create policy partners_select on public.partners for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy partners_insert on public.partners for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]));
create policy partners_update on public.partners for update to authenticated
    using (organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]));
create policy partners_delete on public.partners for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]));

create policy projects_select on public.projects for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy projects_insert on public.projects for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy projects_update on public.projects for update to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy projects_delete on public.projects for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));

create policy project_partners_select on public.project_partners for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy project_partners_insert on public.project_partners for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy project_partners_update on public.project_partners for update to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy project_partners_delete on public.project_partners for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));

create policy project_producers_select on public.project_producers for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy project_producers_insert on public.project_producers for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy project_producers_update on public.project_producers for update to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy project_producers_delete on public.project_producers for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));

grant select, delete on public.partners to authenticated;
grant insert (
    organization_id, name, legal_name, partner_types, status, reference, business_number, website, email, phone,
    contact_name, contact_title, contact_email, contact_phone, address_line1, address_line2, city, region,
    postal_code, country_code, description, notes
) on public.partners to authenticated;
grant update (
    name, legal_name, partner_types, status, reference, business_number, website, email, phone,
    contact_name, contact_title, contact_email, contact_phone, address_line1, address_line2, city, region,
    postal_code, country_code, description, notes, logo_path
) on public.partners to authenticated;

grant select, delete on public.projects to authenticated;
grant insert (
    organization_id, name, code, status, description, start_date, end_date, reference_year,
    adoption_incentive, performance_incentive, notes
) on public.projects to authenticated;
grant update (
    name, code, status, description, start_date, end_date, reference_year,
    adoption_incentive, performance_incentive, notes
) on public.projects to authenticated;

grant select, delete on public.project_partners to authenticated;
grant insert (project_id, partner_id, role) on public.project_partners to authenticated;
grant update (role) on public.project_partners to authenticated;

grant select, delete on public.project_producers to authenticated;
grant insert (project_id, producer_id, status, enrolled_on, notes) on public.project_producers to authenticated;
grant update (status, enrolled_on, notes) on public.project_producers to authenticated;

grant execute on function public.create_project(jsonb, jsonb, jsonb) to authenticated;

-- Partner logos in Storage --------------------------------------------------------------
-- Every member may see a logo of their organization's partners; uploading or
-- deleting one needs partners.manage.

create function authz.can_access_partner_object(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_partner_id uuid;
    v_organization_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) <> 5 or v_parts[2] <> 'partners' or v_parts[4] <> 'logo' then
        return false;
    end if;

    begin
        v_partner_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;

    select organization_id into v_organization_id from public.partners where id = v_partner_id;
    if v_organization_id is null or v_parts[1] <> v_organization_id::text then
        return false;
    end if;

    if p_write then
        return v_organization_id = any (authz.orgs_with('partners.manage'));
    end if;
    return v_organization_id = any (authz.member_orgs());
end
$$;

revoke execute on function authz.can_access_partner_object(text, boolean) from public, anon;
grant execute on function authz.can_access_partner_object(text, boolean) to authenticated;

create policy "Partner logos: read" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_access_partner_object(name, false));
create policy "Partner logos: upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'private' and authz.can_access_partner_object(name, true));
create policy "Partner logos: delete" on storage.objects for delete to authenticated
    using (bucket_id = 'private' and authz.can_access_partner_object(name, true));
