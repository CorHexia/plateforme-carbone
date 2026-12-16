-- Producers, the farms they operate, and their livestock.
--
-- A producer is the client record: an individual farming in their own name or
-- a company (incorporated farm, partnership, cooperative). Farms are the
-- physical operations a producer runs. Emission estimates are per farm and per
-- year, so a company with three sites has three farms.
--
-- Status follows the program lifecycle: prospect → onboarding → active, then
-- paused or former for producers who stop.

create table public.producers (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    kind text not null check (kind in ('individual', 'company')),
    status text not null default 'prospect'
        check (status in ('prospect', 'onboarding', 'active', 'paused', 'former')),
    reference text check (reference is null or length(reference) <= 50),
    first_name text check (first_name is null or length(first_name) <= 100),
    last_name text check (last_name is null or length(last_name) <= 100),
    legal_name text check (legal_name is null or length(legal_name) <= 200),
    trade_name text check (trade_name is null or length(trade_name) <= 200),
    business_number text check (business_number is null or length(business_number) <= 50),
    contact_name text check (contact_name is null or length(contact_name) <= 200),
    display_name text generated always as (
        case
            when kind = 'individual'
                then nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '')
            else coalesce(nullif(btrim(trade_name), ''), nullif(btrim(legal_name), ''))
        end
    ) stored,
    email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    phone text check (phone is null or length(phone) <= 40),
    address_line1 text check (address_line1 is null or length(address_line1) <= 200),
    address_line2 text check (address_line2 is null or length(address_line2) <= 200),
    city text check (city is null or length(city) <= 100),
    region text check (region is null or length(region) <= 100),
    postal_code text check (postal_code is null or length(postal_code) <= 20),
    country_code text not null default 'CA' check (country_code ~ '^[A-Z]{2}$'),
    joined_on date,
    notes text check (notes is null or length(notes) <= 5000),
    details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint producers_named check (
        case kind
            when 'individual' then btrim(coalesce(first_name, '') || coalesce(last_name, '')) <> ''
            else btrim(coalesce(legal_name, '')) <> ''
        end
    )
);

create unique index producers_reference_key on public.producers (organization_id, reference)
    where reference is not null;
create index producers_org_status_idx on public.producers (organization_id, status);
create index producers_org_name_idx on public.producers (organization_id, display_name);

create trigger producers_touch before update on public.producers
    for each row execute function private.touch_updated_at();
create trigger producers_stamp before insert on public.producers
    for each row execute function private.stamp_created_by();

-- Children take their organization (and producer) from their parent row, so a
-- client can never file a record under another organization.
create function private.inherit_from_producer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select p.organization_id into new.organization_id
    from public.producers p where p.id = new.producer_id;
    if new.organization_id is null then
        raise exception 'producer % does not exist', new.producer_id using errcode = '23503';
    end if;
    return new;
end
$$;

-- Advisors see only the producers assigned to them --------------------------------

create table public.producer_assignments (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    producer_id uuid not null references public.producers (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    unique (producer_id, user_id)
);

create index producer_assignments_user_idx on public.producer_assignments (user_id);

create trigger producer_assignments_inherit before insert or update of producer_id on public.producer_assignments
    for each row execute function private.inherit_from_producer();
create trigger producer_assignments_stamp before insert on public.producer_assignments
    for each row execute function private.stamp_created_by();

create function private.check_assignee_is_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if not exists (
        select 1 from public.memberships m
        where m.organization_id = new.organization_id and m.user_id = new.user_id and m.status = 'active'
    ) then
        raise exception 'the assigned user is not an active member of this organization' using errcode = '23514';
    end if;
    return new;
end
$$;

-- Runs after the inherit trigger (triggers fire in name order).
create trigger producer_assignments_member before insert or update on public.producer_assignments
    for each row execute function private.check_assignee_is_member();

create function authz.assigned_producers(p_permission text) returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(a.producer_id), '{}')
    from public.producer_assignments a
    join public.memberships m
        on m.organization_id = a.organization_id and m.user_id = a.user_id and m.status = 'active'
    join public.role_permissions rp on rp.role = m.role and rp.permission = p_permission
    where a.user_id = auth.uid()
$$;

grant execute on function authz.assigned_producers(text) to authenticated;

-- An advisor who creates a producer is assigned to it.
create function private.assign_creating_advisor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if auth.uid() is not null
       and new.organization_id = any (authz.orgs_with('producers.write_assigned'))
       and not new.organization_id = any (authz.orgs_with('producers.write_all')) then
        insert into public.producer_assignments (producer_id, user_id, created_by)
        values (new.id, auth.uid(), auth.uid())
        on conflict (producer_id, user_id) do nothing;
    end if;
    return null;
end
$$;

create trigger producers_assign_creator after insert on public.producers
    for each row execute function private.assign_creating_advisor();

-- Farms -------------------------------------------------------------------------

create table public.farms (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    name text not null check (length(btrim(name)) between 1 and 200),
    production_types text[] not null default '{}' check (production_types <@ array[
        'dairy', 'beef', 'swine', 'poultry', 'sheep_goats', 'crops', 'horticulture', 'mixed', 'other'
    ]::text[]),
    total_area_ha numeric(12, 2) check (total_area_ha >= 0),
    address_line1 text check (address_line1 is null or length(address_line1) <= 200),
    city text check (city is null or length(city) <= 100),
    region text check (region is null or length(region) <= 100),
    postal_code text check (postal_code is null or length(postal_code) <= 20),
    country_code text not null default 'CA' check (country_code ~ '^[A-Z]{2}$'),
    latitude numeric(9, 6) check (latitude between -90 and 90),
    longitude numeric(9, 6) check (longitude between -180 and 180),
    notes text check (notes is null or length(notes) <= 5000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index farms_producer_idx on public.farms (producer_id);
create index farms_org_idx on public.farms (organization_id);

create trigger farms_inherit before insert or update of producer_id on public.farms
    for each row execute function private.inherit_from_producer();
create trigger farms_stamp before insert on public.farms
    for each row execute function private.stamp_created_by();
create trigger farms_touch before update on public.farms
    for each row execute function private.touch_updated_at();

create function private.inherit_from_farm() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select f.organization_id, f.producer_id into new.organization_id, new.producer_id
    from public.farms f where f.id = new.farm_id;
    if new.producer_id is null then
        raise exception 'farm % does not exist', new.farm_id using errcode = '23503';
    end if;
    return new;
end
$$;

-- Livestock ---------------------------------------------------------------------
-- Categories follow the IPCC livestock categories; labels live in the app's
-- translation files.

create table public.livestock_categories (
    code text primary key check (code ~ '^[a-z_]+$'),
    sort_order integer not null unique
);

insert into public.livestock_categories (code, sort_order) values
    ('dairy_cattle', 10),
    ('other_cattle', 20),
    ('buffalo', 30),
    ('sheep', 40),
    ('goats', 50),
    ('swine', 60),
    ('horses', 70),
    ('mules_asses', 80),
    ('camels', 90),
    ('deer', 100),
    ('alpacas', 110),
    ('poultry', 120);

-- head_count is the average annual population (IPCC "AAP"), so it can be fractional.
create table public.livestock_inventories (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid not null references public.farms (id) on delete cascade,
    year integer not null check (year between 1990 and 2100),
    category_code text not null references public.livestock_categories (code),
    head_count numeric(12, 2) not null check (head_count >= 0),
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (farm_id, year, category_code)
);

create index livestock_inventories_producer_idx on public.livestock_inventories (producer_id);

create trigger livestock_inventories_inherit before insert or update of farm_id on public.livestock_inventories
    for each row execute function private.inherit_from_farm();
create trigger livestock_inventories_stamp before insert on public.livestock_inventories
    for each row execute function private.stamp_created_by();
create trigger livestock_inventories_touch before update on public.livestock_inventories
    for each row execute function private.touch_updated_at();

-- Access ------------------------------------------------------------------------
-- Reading a producer's data: read_all for the organization, or an assignment.
-- Writing it: write_all for the organization, or an assignment with write_assigned.

alter table public.producers enable row level security;
alter table public.producer_assignments enable row level security;
alter table public.farms enable row level security;
alter table public.livestock_categories enable row level security;
alter table public.livestock_inventories enable row level security;

-- created_by: a creator sees the row in the INSERT … RETURNING that creates it,
-- before the assignment trigger has run.
create policy producers_select on public.producers for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
    or (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('producers.create'))::uuid[]))
);
create policy producers_insert on public.producers for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.create'))::uuid[])
);
create policy producers_update on public.producers for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy producers_delete on public.producers for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.delete'))::uuid[])
);

create policy producer_assignments_select on public.producer_assignments for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or user_id = (select auth.uid())
);
create policy producer_assignments_insert on public.producer_assignments for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('members.manage'))::uuid[])
);
create policy producer_assignments_delete on public.producer_assignments for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('members.manage'))::uuid[])
);

create policy farms_select on public.farms for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy farms_insert on public.farms for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farms_update on public.farms for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farms_delete on public.farms for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

create policy livestock_categories_select on public.livestock_categories for select to authenticated
    using (true);

create policy livestock_inventories_select on public.livestock_inventories for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy livestock_inventories_insert on public.livestock_inventories for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy livestock_inventories_update on public.livestock_inventories for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy livestock_inventories_delete on public.livestock_inventories for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

-- Column grants: ids, organization, authorship and timestamps are never
-- client-writable; the triggers above fill them.
grant select, delete on public.producers to authenticated;
grant insert (
    organization_id, kind, status, reference, first_name, last_name, legal_name, trade_name,
    business_number, contact_name, email, phone, address_line1, address_line2, city, region,
    postal_code, country_code, joined_on, notes, details
) on public.producers to authenticated;
grant update (
    kind, status, reference, first_name, last_name, legal_name, trade_name,
    business_number, contact_name, email, phone, address_line1, address_line2, city, region,
    postal_code, country_code, joined_on, notes, details
) on public.producers to authenticated;

grant select, delete on public.producer_assignments to authenticated;
grant insert (producer_id, user_id) on public.producer_assignments to authenticated;

grant select, delete on public.farms to authenticated;
grant insert (
    producer_id, name, production_types, total_area_ha, address_line1, city, region,
    postal_code, country_code, latitude, longitude, notes
) on public.farms to authenticated;
grant update (
    name, production_types, total_area_ha, address_line1, city, region,
    postal_code, country_code, latitude, longitude, notes
) on public.farms to authenticated;

grant select on public.livestock_categories to authenticated;

grant select, delete on public.livestock_inventories to authenticated;
grant insert (farm_id, year, category_code, head_count, notes) on public.livestock_inventories to authenticated;
grant update (year, category_code, head_count, notes) on public.livestock_inventories to authenticated;
