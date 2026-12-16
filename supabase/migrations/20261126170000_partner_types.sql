-- Partner types (types de partenaire): each organization's own list of what a
-- partner does, like its catalogue of reduction practices. A new organization
-- starts with the eight types the app had built in (funder, auditor, advisory,
-- cooperative, processor, government, research, other). Its admins rename and
-- describe them, give them an emoji and a colour, add their own, and archive
-- the ones they no longer use.
--
-- partners.partner_types and project_partners.roles keep holding codes; the
-- fixed lists in their check constraints give way to the organization's
-- catalogue (a trigger checks each code). A type's code never changes: the
-- built-in ones keep theirs, a type an admin adds gets one from the database.
-- A type that a partner or a project role uses cannot be deleted, only
-- archived (active = false): it stays where it is, but is no longer offered.
-- Everyone of the organization reads the list, partner users included (the
-- portal names the roles of a project's partners).

create table public.partner_types (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    code text not null check (code ~ '^[a-z0-9_-]{1,40}$'),
    name text not null check (length(btrim(name)) between 1 and 80),
    description text check (description is null or length(description) <= 1000),
    emoji text not null default '🏷️' check (length(btrim(emoji)) between 1 and 16),
    color text not null default '#3f6183' check (color ~ '^#[0-9a-fA-F]{6}$'),
    sort_order integer not null default 0,
    active boolean not null default true,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (organization_id, code)
);

-- Two types of the same name would be two lines no one can tell apart.
create unique index partner_types_org_name_key on public.partner_types (organization_id, lower(btrim(name)));
create index partner_types_org_order_idx on public.partner_types (organization_id, sort_order, name);

create trigger partner_types_touch before update on public.partner_types
    for each row execute function private.touch_updated_at();
create trigger partner_types_stamp before insert on public.partner_types
    for each row execute function private.stamp_created_by();
create trigger partner_types_audit after insert or update or delete on public.partner_types
    for each row execute function private.audit_row_change();

-- A type an admin adds gets its code here: "custom-" and a piece of its id.
create function private.partner_type_code() returns trigger
language plpgsql set search_path = '' as $$
begin
    if new.code is null or btrim(new.code) = '' then
        new.code := 'custom-' || left(replace(new.id::text, '-', ''), 12);
    end if;
    new.name := btrim(new.name);
    return new;
end
$$;

create trigger partner_types_code before insert on public.partner_types
    for each row execute function private.partner_type_code();

-- The default list: the types the app had built in, in the same order, with
-- the emojis it showed. Colours are deep tones that keep white text readable.
create function private.default_partner_types()
returns table (code text, name text, description text, emoji text, color text, sort_order integer)
language sql immutable set search_path = '' as $$
    values
        ('funder', 'Bailleur de fonds',
         'Finance le projet ou les incitatifs versés aux fermes.', '💰', '#2f6b3a', 10),
        ('auditor', 'Audit et vérification',
         'Vérifie les résultats et les preuves : audit, vérification, certification.', '🔎', '#2c5f96', 20),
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

-- Every new organization gets the default list ...
create function private.seed_default_partner_types() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    insert into public.partner_types (organization_id, code, name, description, emoji, color, sort_order)
    select new.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order
    from private.default_partner_types() as d
    on conflict do nothing;
    return null;
end
$$;

create trigger organizations_default_partner_types after insert on public.organizations
    for each row execute function private.seed_default_partner_types();

-- ... and so does every organization that already exists.
insert into public.partner_types (organization_id, code, name, description, emoji, color, sort_order)
select o.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order
from public.organizations o
cross join private.default_partner_types() as d
on conflict do nothing;

-- Codes come from the organization's list now ---------------------------------------------

alter table public.partners drop constraint partners_partner_types_check;
alter table public.project_partners drop constraint project_partners_roles_check;

-- Every code a partner or a project role holds is one of its organization's
-- types (archived ones included: archiving keeps a type where it is).
create function private.check_partner_type_codes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_codes text[];
    v_unknown text;
begin
    if tg_table_name = 'partners' then
        v_codes := new.partner_types;
    else
        v_codes := new.roles;
    end if;
    select string_agg(distinct c.code, ', ') into v_unknown
    from unnest(v_codes) as c (code)
    where not exists (
        select 1 from public.partner_types t where t.organization_id = new.organization_id and t.code = c.code
    );
    if v_unknown is not null then
        raise exception 'unknown partner type: %', v_unknown using errcode = '23514';
    end if;
    return new;
end
$$;

-- After project_partners_prepare, which fills in the organization (triggers run in name order).
create trigger partners_types_known before insert or update of partner_types, organization_id on public.partners
    for each row execute function private.check_partner_type_codes();
create trigger project_partners_roles_known before insert or update of roles, organization_id, project_id on public.project_partners
    for each row execute function private.check_partner_type_codes();

-- A type in use stays: archive it instead.
create function private.keep_used_partner_type() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if exists (select 1 from public.partners p where p.organization_id = old.organization_id and old.code = any (p.partner_types))
       or exists (select 1 from public.project_partners pp where pp.organization_id = old.organization_id and old.code = any (pp.roles)) then
        raise exception 'partner type in use: %', old.code using errcode = '23503',
            hint = 'Archive it instead: it stays on the partners and projects that have it.';
    end if;
    return old;
end
$$;

create trigger partner_types_keep_used before delete on public.partner_types
    for each row execute function private.keep_used_partner_type();

-- Puts back the default types whose code is missing (deleted ones). A default
-- type that was renamed or recoloured keeps its changes; one whose name an
-- added type has taken stays out. Returns how many were added.
create function privileged.restore_default_partner_types(p_organization_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
    v_added integer;
begin
    perform private.require_mfa();
    if not p_organization_id = any (authz.orgs_with('settings.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    insert into public.partner_types (organization_id, code, name, description, emoji, color, sort_order)
    select p_organization_id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order
    from private.default_partner_types() as d
    on conflict do nothing;
    get diagnostics v_added = row_count;
    return v_added;
end
$$;

revoke execute on function privileged.restore_default_partner_types(uuid) from public, anon;
grant execute on function privileged.restore_default_partner_types(uuid) to authenticated;

-- Its door in the API's schema (see 20261126150000).
create function public.restore_default_partner_types(p_organization_id uuid) returns integer
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.restore_default_partner_types(p_organization_id);
end;

revoke execute on function public.restore_default_partner_types(uuid) from public, anon;
grant execute on function public.restore_default_partner_types(uuid) to authenticated;

-- Access ------------------------------------------------------------------------------
-- Everyone in the organization reads the list (to pick a type, to name a role);
-- admins change it.

alter table public.partner_types enable row level security;

create policy partner_types_select on public.partner_types for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy partner_types_insert on public.partner_types for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy partner_types_update on public.partner_types for update to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy partner_types_delete on public.partner_types for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));

grant select, delete on public.partner_types to authenticated;
grant insert (organization_id, name, description, emoji, color, sort_order, active) on public.partner_types to authenticated;
grant update (name, description, emoji, color, sort_order, active) on public.partner_types to authenticated;

select private.require_mfa_on('public.partner_types');
