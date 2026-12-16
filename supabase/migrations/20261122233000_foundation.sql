-- Foundation: organizations, people and roles.
--
-- A user belongs to organizations through public.memberships, with one role
-- per organization: admin, manager, advisor or viewer. What each role may do
-- lives in public.role_permissions and is read by the authz.* helpers that the
-- RLS policies call. Roles are never taken from the JWT, so changing someone's
-- role or disabling them applies on their next request, without a new login.

create schema if not exists private;  -- trigger functions, never exposed by the Data API
create schema if not exists authz;    -- helpers called from RLS policies
revoke all on schema private from public;
revoke all on schema authz from public;
grant usage on schema authz to authenticated;

-- Nothing a migration creates is reachable through the API until a migration
-- grants it. (The project was created with "grant API access to new tables
-- automatically", which hands anon and authenticated full access by default.)
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema authz revoke execute on functions from public;
alter default privileges for role postgres in schema private revoke execute on functions from public;

-- Shared trigger functions --------------------------------------------------

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end
$$;

-- The API caller is always recorded as the author: a client cannot claim
-- someone else's id. Seeds and psql sessions (no JWT) keep what they pass.
create function private.stamp_created_by() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.created_by := coalesce(auth.uid(), new.created_by);
    return new;
end
$$;

-- Organizations ---------------------------------------------------------------

create table public.organizations (
    id uuid primary key default gen_random_uuid(),
    name text not null check (length(btrim(name)) between 1 and 200),
    country_code text not null default 'CA' check (country_code ~ '^[A-Z]{2}$'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create trigger organizations_touch before update on public.organizations
    for each row execute function private.touch_updated_at();

-- Profiles: one per auth user, kept in sync by a trigger on auth.users --------

create table public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    email text not null,
    full_name text check (full_name is null or length(full_name) <= 200),
    locale text not null default 'fr' check (locale in ('fr', 'en')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create trigger profiles_touch before update on public.profiles
    for each row execute function private.touch_updated_at();

create function private.sync_profile_from_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    insert into public.profiles (id, email, full_name)
    values (new.id, coalesce(new.email, ''), nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''))
    on conflict (id) do update set email = excluded.email;
    return new;
end
$$;

create trigger on_auth_user_saved
    after insert or update of email on auth.users
    for each row execute function private.sync_profile_from_auth_user();

grant usage on schema private to supabase_auth_admin;
grant execute on function private.sync_profile_from_auth_user() to supabase_auth_admin;

insert into public.profiles (id, email, full_name)
select id, coalesce(email, ''), nullif(btrim(raw_user_meta_data ->> 'full_name'), '')
from auth.users
on conflict (id) do nothing;

-- Memberships and roles ---------------------------------------------------------

create table public.memberships (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    role text not null check (role in ('admin', 'manager', 'advisor', 'viewer')),
    status text not null default 'active' check (status in ('active', 'disabled')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (organization_id, user_id)
);

create index memberships_active_user_idx on public.memberships (user_id) where status = 'active';

create trigger memberships_touch before update on public.memberships
    for each row execute function private.touch_updated_at();

-- An organization always keeps one active admin. Cascades (an organization or
-- a user being deleted) run inside a foreign-key trigger and are let through.
create function private.keep_one_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_removes_admin boolean;
begin
    if pg_trigger_depth() > 1 or old.role <> 'admin' or old.status <> 'active' then
        if tg_op = 'DELETE' then return old; end if;
        return new;
    end if;

    if tg_op = 'DELETE' then
        v_removes_admin := true;
    else
        v_removes_admin := new.role <> 'admin' or new.status <> 'active';
    end if;

    if v_removes_admin and not exists (
        select 1 from public.memberships m
        where m.organization_id = old.organization_id
          and m.id <> old.id and m.role = 'admin' and m.status = 'active'
    ) then
        raise exception 'an organization needs at least one active admin' using errcode = '23514';
    end if;

    if tg_op = 'DELETE' then return old; end if;
    return new;
end
$$;

create trigger memberships_keep_one_admin before update or delete on public.memberships
    for each row execute function private.keep_one_admin();

create table public.role_permissions (
    role text not null check (role in ('admin', 'manager', 'advisor', 'viewer')),
    permission text not null,
    primary key (role, permission)
);

-- producers.read_all / write_all: every producer of the organization.
-- producers.read_assigned / write_assigned: only the producers assigned to the user.
-- Writing a producer's data covers its farms, livestock and estimates.
insert into public.role_permissions (role, permission) values
    ('admin',   'producers.read_all'),
    ('admin',   'producers.write_all'),
    ('admin',   'producers.create'),
    ('admin',   'producers.delete'),
    ('admin',   'members.manage'),
    ('admin',   'audit.read_all'),
    ('manager', 'producers.read_all'),
    ('manager', 'producers.write_all'),
    ('manager', 'producers.create'),
    ('advisor', 'producers.read_assigned'),
    ('advisor', 'producers.write_assigned'),
    ('advisor', 'producers.create'),
    ('viewer',  'producers.read_all');

-- authz helpers -----------------------------------------------------------------
-- They return arrays so that a policy calls them once per statement:
--   organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
-- The (select …) wrapper makes Postgres evaluate the call once, not per row;
-- the ::uuid[] cast keeps it an array (without it, "any ((select …))" parses
-- as a subquery and fails with "operator does not exist: uuid = uuid[]").

create function authz.orgs_with(p_permission text) returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(m.organization_id), '{}')
    from public.memberships m
    join public.role_permissions rp on rp.role = m.role and rp.permission = p_permission
    where m.user_id = auth.uid() and m.status = 'active'
$$;

create function authz.member_orgs() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(m.organization_id), '{}')
    from public.memberships m
    where m.user_id = auth.uid() and m.status = 'active'
$$;

-- Everyone who shares an active organization with the caller (names in lists).
create function authz.colleague_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct other.user_id), '{}')
    from public.memberships mine
    join public.memberships other on other.organization_id = mine.organization_id
    where mine.user_id = auth.uid() and mine.status = 'active'
$$;

grant execute on function authz.orgs_with(text), authz.member_orgs(), authz.colleague_ids() to authenticated;

-- Access ------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.role_permissions enable row level security;

create policy organizations_select on public.organizations for select to authenticated
    using (id = any ((select authz.member_orgs())::uuid[]));
create policy organizations_update on public.organizations for update to authenticated
    using (id = any ((select authz.orgs_with('members.manage'))::uuid[]))
    with check (id = any ((select authz.orgs_with('members.manage'))::uuid[]));

create policy profiles_select on public.profiles for select to authenticated
    using (id = (select auth.uid()) or id = any ((select authz.colleague_ids())::uuid[]));
create policy profiles_update on public.profiles for update to authenticated
    using (id = (select auth.uid()))
    with check (id = (select auth.uid()));

create policy memberships_select on public.memberships for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy memberships_insert on public.memberships for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('members.manage'))::uuid[]));
create policy memberships_update on public.memberships for update to authenticated
    using (organization_id = any ((select authz.orgs_with('members.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('members.manage'))::uuid[]));
create policy memberships_delete on public.memberships for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('members.manage'))::uuid[]));

create policy role_permissions_select on public.role_permissions for select to authenticated
    using (true);

grant select on public.organizations to authenticated;
grant update (name, country_code) on public.organizations to authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, locale) on public.profiles to authenticated;
grant select, delete on public.memberships to authenticated;
grant insert (organization_id, user_id, role, status) on public.memberships to authenticated;
grant update (role, status) on public.memberships to authenticated;
grant select on public.role_permissions to authenticated;
