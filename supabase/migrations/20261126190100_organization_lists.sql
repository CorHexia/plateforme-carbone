-- Three more of the organization's own lists, like its partner types
-- (20261126170000): client types (farms.client_type), meeting types
-- (calendar_events.event_type) and document categories (documents.category).
-- Each organization starts with the values the app had built in, which keep
-- their codes; its admins rename and describe them, give them an emoji and a
-- colour, add their own, reorder them and archive what they no longer use.
--
-- Some values are the app's own (system): the program's document categories
-- (GHG report: attaching one marks the report delivered; proof of adoption:
-- filed under its year; decarbonization plan: the farm's plan), "other" (the
-- category a document gets by default) and the meeting type "out of office"
-- (its participants are the people away). They keep their name and stay
-- offered: only their description, emoji, colour and place change.
--
-- The columns keep holding codes; the fixed lists of their check constraints
-- give way to the organization's list (a trigger checks each code). A value in
-- use cannot be deleted, only archived. A value an admin adds gets a
-- "custom-…" code from the database; codes never change. Everyone of the
-- organization reads the lists, partner users included (their portal shows
-- the meetings they are invited to and the documents shared with them).

create table public.client_types (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    code text not null check (code ~ '^[a-z0-9_-]{1,40}$'),
    name text not null check (length(btrim(name)) between 1 and 80),
    description text check (description is null or length(description) <= 1000),
    emoji text not null default '🏷️' check (length(btrim(emoji)) between 1 and 16),
    color text not null default '#3f6183' check (color ~ '^#[0-9a-fA-F]{6}$'),
    sort_order integer not null default 0,
    active boolean not null default true,
    system boolean not null default false,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (organization_id, code)
);

create table public.event_types (like public.client_types including defaults including constraints);
alter table public.event_types add primary key (id),
    add foreign key (organization_id) references public.organizations (id) on delete cascade,
    add foreign key (created_by) references auth.users (id) on delete set null,
    add unique (organization_id, code);

create table public.document_categories (like public.client_types including defaults including constraints);
alter table public.document_categories add primary key (id),
    add foreign key (organization_id) references public.organizations (id) on delete cascade,
    add foreign key (created_by) references auth.users (id) on delete set null,
    add unique (organization_id, code);

-- Shared rules ---------------------------------------------------------------------------

-- A value an admin adds gets its code here: "custom-" and a piece of its id.
create function private.option_code() returns trigger
language plpgsql set search_path = '' as $$
begin
    if new.code is null or btrim(new.code) = '' then
        new.code := 'custom-' || left(replace(new.id::text, '-', ''), 12);
    end if;
    new.name := btrim(new.name);
    return new;
end
$$;

-- The app relies on a system value: it keeps its name and stays offered.
create function private.keep_system_option() returns trigger
language plpgsql set search_path = '' as $$
begin
    if old.system and (new.name is distinct from old.name or not new.active) then
        raise exception 'system option: %', old.code using errcode = '23514',
            hint = 'The app relies on it: only its description, emoji, colour and place change.';
    end if;
    new.name := btrim(new.name);
    return new;
end
$$;

-- A value in use stays (archive it instead), and so does a system one.
-- Arguments: the table that uses the list, and its column.
create function private.keep_used_option() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_used boolean;
begin
    -- The organization itself is being deleted: its lists go with it.
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
        return old;
    end if;
    if old.system then
        raise exception 'system option: %', old.code using errcode = '23514',
            hint = 'The app relies on it: it cannot be deleted.';
    end if;
    execute format('select exists (select 1 from public.%I where organization_id = $1 and %I = $2)', tg_argv[0], tg_argv[1])
        into v_used using old.organization_id, old.code;
    if v_used then
        raise exception 'option in use: %', old.code using errcode = '23503',
            hint = 'Archive it instead: it stays where it is, but is no longer offered.';
    end if;
    return old;
end
$$;

-- A row that uses a list holds a code of its organization's list (archived ones
-- included: archiving keeps a value where it is). Arguments: the list, the column.
create function private.check_option_code() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_code text := to_jsonb(new) ->> tg_argv[1];
    v_known boolean;
begin
    if v_code is null then
        return new;
    end if;
    execute format('select exists (select 1 from public.%I where organization_id = $1 and code = $2)', tg_argv[0])
        into v_known using new.organization_id, v_code;
    if not v_known then
        raise exception 'unknown % code: %', tg_argv[0], v_code using errcode = '23514';
    end if;
    return new;
end
$$;

-- The default lists: the values the app had built in, in the same order, with
-- the emojis and colours it showed.
create function private.default_options(p_list text)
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
         'La catégorie d’un document quand aucune autre n’est choisie.', '📁', '#5b6b7f', 110, true)
    ) as d (list, code, name, description, emoji, color, sort_order, system)
    where d.list = p_list
$$;

-- The three tables: the same triggers, rights and second factor ----------------------------

do $$
declare
    v_list text;
begin
    foreach v_list in array array['client_types', 'event_types', 'document_categories'] loop
        execute format('create index %I on public.%I (organization_id, sort_order, name)', v_list || '_org_order_idx', v_list);
        -- Two values of the same name would be two lines no one can tell apart.
        execute format('create unique index %I on public.%I (organization_id, lower(btrim(name)))', v_list || '_org_name_key', v_list);

        execute format('create trigger %I before update on public.%I for each row execute function private.touch_updated_at()', v_list || '_touch', v_list);
        execute format('create trigger %I before insert on public.%I for each row execute function private.stamp_created_by()', v_list || '_stamp', v_list);
        execute format('create trigger %I before insert on public.%I for each row execute function private.option_code()', v_list || '_code', v_list);
        execute format('create trigger %I before update on public.%I for each row execute function private.keep_system_option()', v_list || '_keep_system', v_list);
        execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row_change()', v_list || '_audit', v_list);

        -- Everyone in the organization reads the list; admins change it.
        execute format('alter table public.%I enable row level security', v_list);
        execute format('create policy %I on public.%I for select to authenticated using (organization_id = any ((select authz.member_orgs())::uuid[]))', v_list || '_select', v_list);
        execute format('create policy %I on public.%I for insert to authenticated with check (organization_id = any ((select authz.orgs_with(''settings.manage''))::uuid[]))', v_list || '_insert', v_list);
        execute format('create policy %I on public.%I for update to authenticated using (organization_id = any ((select authz.orgs_with(''settings.manage''))::uuid[])) with check (organization_id = any ((select authz.orgs_with(''settings.manage''))::uuid[]))', v_list || '_update', v_list);
        execute format('create policy %I on public.%I for delete to authenticated using (organization_id = any ((select authz.orgs_with(''settings.manage''))::uuid[]))', v_list || '_delete', v_list);

        execute format('grant select, delete on public.%I to authenticated', v_list);
        execute format('grant insert (organization_id, name, description, emoji, color, sort_order, active) on public.%I to authenticated', v_list);
        execute format('grant update (name, description, emoji, color, sort_order, active) on public.%I to authenticated', v_list);
        perform private.require_mfa_on(format('public.%I', v_list)::regclass);

        -- Every organization that already exists gets the defaults.
        execute format(
            'insert into public.%I (organization_id, code, name, description, emoji, color, sort_order, system) '
            'select o.id, d.code, d.name, d.description, d.emoji, d.color, d.sort_order, d.system '
            'from public.organizations o cross join private.default_options(%L) as d on conflict do nothing',
            v_list, v_list
        );
    end loop;
end
$$;

-- What uses each list.
create trigger client_types_keep_used before delete on public.client_types
    for each row execute function private.keep_used_option('farms', 'client_type');
create trigger event_types_keep_used before delete on public.event_types
    for each row execute function private.keep_used_option('calendar_events', 'event_type');
create trigger document_categories_keep_used before delete on public.document_categories
    for each row execute function private.keep_used_option('documents', 'category');

-- ... and every new organization gets the defaults too.
create function private.seed_default_options() returns trigger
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
    return null;
end
$$;

create trigger organizations_default_options after insert on public.organizations
    for each row execute function private.seed_default_options();

-- Codes come from the organization's lists now ----------------------------------------------

alter table public.farms drop constraint farms_client_type_check;
alter table public.calendar_events drop constraint calendar_events_event_type_check;
alter table public.documents drop constraint documents_category_check;

-- Named to run after farms_inherit and documents_prepare, which fill in the organization.
create trigger farms_valid_client_type before insert or update of client_type, organization_id on public.farms
    for each row execute function private.check_option_code('client_types', 'client_type');
create trigger calendar_events_valid_type before insert or update of event_type, organization_id on public.calendar_events
    for each row execute function private.check_option_code('event_types', 'event_type');
create trigger documents_valid_category before insert or update of category, organization_id on public.documents
    for each row execute function private.check_option_code('document_categories', 'category');

-- Puts back the default values whose code is missing (deleted ones) in one of
-- the lists. A default that was renamed or recoloured keeps its changes; one
-- whose name an added value has taken stays out. Returns how many were added.
create function privileged.restore_default_options(p_organization_id uuid, p_list text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
    v_added integer;
begin
    perform private.require_mfa();
    if not p_organization_id = any (authz.orgs_with('settings.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    if p_list is null or p_list not in ('client_types', 'event_types', 'document_categories') then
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

revoke execute on function privileged.restore_default_options(uuid, text) from public, anon;
grant execute on function privileged.restore_default_options(uuid, text) to authenticated;

-- Its door in the API's schema (see 20261126150000).
create function public.restore_default_options(p_organization_id uuid, p_list text) returns integer
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.restore_default_options(p_organization_id, p_list);
end;

revoke execute on function public.restore_default_options(uuid, text) from public, anon;
grant execute on function public.restore_default_options(uuid, text) to authenticated;
