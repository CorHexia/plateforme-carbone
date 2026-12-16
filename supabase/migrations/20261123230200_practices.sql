-- Reduction practices (pratiques de réduction): each organization's own
-- catalogue of what a farm can do to lower its emissions. A new organization
-- starts with the default catalogue of common dairy-farm practices
-- (A1 … V6). Its admins rename and describe them, change their colours, add
-- their own and archive the ones they no longer offer. A practice already
-- planned on a farm cannot be deleted, only archived (active = false):
-- archived practices stay on the farms that have them but are no longer
-- offered for new ones.

insert into public.role_permissions (role, permission) values ('admin', 'settings.manage');

create table public.practices (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    code text not null check (length(btrim(code)) between 1 and 20),
    name text not null check (length(btrim(name)) between 1 and 200),
    description text check (description is null or length(description) <= 5000),
    color text not null default '#2f6b3a' check (color ~ '^#[0-9a-fA-F]{6}$'),
    sort_order integer not null default 0,
    active boolean not null default true,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (organization_id, code)
);

create index practices_org_order_idx on public.practices (organization_id, sort_order, code);

create trigger practices_touch before update on public.practices
    for each row execute function private.touch_updated_at();
create trigger practices_stamp before insert on public.practices
    for each row execute function private.stamp_created_by();
create trigger practices_audit after insert or update or delete on public.practices
    for each row execute function private.audit_row_change();

-- The default catalogue: common dairy-farm practices. Colours are
-- deep tones that keep white text readable on them.
create function private.default_practices()
returns table (code text, name text, description text, color text, sort_order integer)
language sql immutable set search_path = '' as $$
    values
        ('A1', 'Optimiser la ration',
         'Ajuster la ration (qualité des fourrages, concentrés, équilibre énergie et protéines) pour mieux nourrir le troupeau : la digestion produit moins de méthane par litre de lait.',
         '#2f6b3a', 10),
        ('A2', 'Ajouter des lipides dans la ration (+A1)',
         'Ajouter des matières grasses (graines oléagineuses, huiles) à une ration déjà optimisée (A1) : les lipides freinent la fermentation qui produit le méthane dans le rumen.',
         '#8a5a0b', 20),
        ('A3', 'Améliorer la santé et le bien-être des animaux',
         'Prévenir les maladies (mammites, boiteries) et réduire le stress : des vaches en santé produisent plus longtemps, donc moins d’émissions par litre de lait.',
         '#a63d62', 30),
        ('A4', 'Viser un âge au premier vêlage de 24 mois ou moins',
         'Faire vêler les génisses plus jeunes : moins d’animaux non productifs à nourrir et à loger, donc moins d’émissions pour le même troupeau laitier.',
         '#2c5f96', 40),
        ('A6', 'Augmenter le taux de reproduction',
         'Mieux détecter les chaleurs et réussir les saillies : moins de jours ouverts et moins d’animaux de remplacement pour la même production.',
         '#5845b3', 50),
        ('A7', 'Augmenter le nombre de traites',
         'Passer à trois traites par jour (ou au robot) : chaque vache produit plus de lait, ce qui répartit ses émissions sur plus de litres.',
         '#22706a', 60),
        ('A8', 'Ajouter le Bovaer (3-NOP) à la ration',
         'Additif alimentaire (3-nitrooxypropanol) qui bloque une enzyme de la production de méthane dans le rumen ; servi chaque jour avec la ration.',
         '#3f6183', 70),
        ('V6', 'Vider fréquemment la fosse',
         'Vider la fosse à lisier plus souvent, surtout avant les chaleurs : moins de lisier stocké au chaud, donc moins de méthane dégagé.',
         '#9a4f1c', 80)
$$;

-- Every new organization gets the default catalogue.
create function private.seed_default_practices() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    insert into public.practices (organization_id, code, name, description, color, sort_order)
    select new.id, d.code, d.name, d.description, d.color, d.sort_order
    from private.default_practices() as d
    on conflict (organization_id, code) do nothing;
    return null;
end
$$;

create trigger organizations_default_practices after insert on public.organizations
    for each row execute function private.seed_default_practices();

-- ... and so does every organization that already exists.
insert into public.practices (organization_id, code, name, description, color, sort_order)
select o.id, d.code, d.name, d.description, d.color, d.sort_order
from public.organizations o
cross join private.default_practices() as d
on conflict (organization_id, code) do nothing;

-- Puts back the default practices whose code is missing (deleted ones). A
-- default practice that was renamed or recoloured keeps its changes.
-- Returns how many were added.
create function public.restore_default_practices(p_organization_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
    v_added integer;
begin
    if not p_organization_id = any (authz.orgs_with('settings.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    insert into public.practices (organization_id, code, name, description, color, sort_order)
    select p_organization_id, d.code, d.name, d.description, d.color, d.sort_order
    from private.default_practices() as d
    on conflict (organization_id, code) do nothing;
    get diagnostics v_added = row_count;
    return v_added;
end
$$;

-- Access ------------------------------------------------------------------------------
-- Everyone in the organization reads the catalogue (to pick a practice on a
-- farm); admins change it.

alter table public.practices enable row level security;

create policy practices_select on public.practices for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy practices_insert on public.practices for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy practices_update on public.practices for update to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy practices_delete on public.practices for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));

grant select, delete on public.practices to authenticated;
grant insert (organization_id, code, name, description, color, sort_order, active) on public.practices to authenticated;
grant update (code, name, description, color, sort_order, active) on public.practices to authenticated;
grant execute on function public.restore_default_practices(uuid) to authenticated;
