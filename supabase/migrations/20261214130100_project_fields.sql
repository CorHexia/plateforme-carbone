-- Custom project fields ("champs personnalisés"): information the organization
-- keeps about its projects beyond the platform's own fields (a funding file
-- number, a budget, a signing date, a region of the program…). Admins define
-- them in Paramètres; those who manage projects fill them in on each project;
-- the Excel exports offer each one as a column (src/exports).
--
--   * public.project_fields: the definitions. A name, an optional hint shown
--     under the input, a type (text, number, date, or a list of choices), a
--     place in the order, and whether it is still offered. Read by the whole
--     team (organization.read), changed by admins (settings.manage).
--   * public.projects.custom_values: the values, one JSON object per project,
--     keyed by the field's id: {"<field id>": "PAEF-2027-114", "<field id>": 12500}.
--     Written by those who change projects (projects.manage), like any other
--     column of the project, and kept in the project's change history.
--
-- What the database guarantees:
--   * a value belongs to a field of the project's organization, and fits its
--     type: text (2,000 characters at most), a number, a date (YYYY-MM-DD), or
--     one of the list's choices; an emptied value is no value;
--   * a value that is saved unchanged is not checked again: a choice removed
--     from a list, or a field no longer offered, leaves the projects that hold
--     it as they were, while no new value can be given to an archived field;
--   * a field's type never changes (its values would no longer fit it);
--   * a field that holds a value in some project cannot be deleted, only
--     archived (like the organization's lists, 20261126190100): its values
--     stay on the projects and in the exports.
-- Partner users read no project row (20261125190000) and their portal names
-- the columns it gives, so the values stay within the team.
-- Checked by supabase/tests/037_project_fields.sql.

-- 1. The definitions ------------------------------------------------------------------------------

create table public.project_fields (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    name text not null check (length(btrim(name)) between 1 and 80),
    -- Shown under the input on the project's form.
    description text check (description is null or length(description) <= 300),
    field_type text not null check (field_type in ('text', 'number', 'date', 'list')),
    -- The choices of a list, in the order they are offered; none for the other types.
    choices text[] not null default '{}',
    sort_order integer not null default 0,
    -- false: archived. No longer on the project's form; its values stay where they are.
    active boolean not null default true,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint project_fields_choices_check check (
        case when field_type = 'list' then cardinality(choices) between 1 and 100 else cardinality(choices) = 0 end
    )
);

comment on table public.project_fields is
    'Custom project fields, defined by admins: their values are in projects.custom_values, keyed by the field''s id.';
comment on column public.project_fields.active is
    'false: archived, no longer on the project form and no longer given new values; the values already given stay.';

-- One name per field, whatever its case (archived fields included: bring one back rather than make it twice).
create unique index project_fields_org_name_key on public.project_fields (organization_id, lower(name));
create index project_fields_author_idx on public.project_fields (created_by);

-- Names and choices without their outer spaces, an empty hint is none, and a list's choices are distinct.
create function private.prepare_project_field() returns trigger
language plpgsql set search_path = '' as $$
begin
    if tg_op = 'UPDATE' and new.field_type is distinct from old.field_type then
        raise exception 'PROJECT_FIELD_TYPE_FIXED' using errcode = '23514',
            hint = 'A field keeps its type: its values would no longer fit another one. Add a new field instead.';
    end if;
    new.name := btrim(new.name);
    new.description := nullif(btrim(new.description), '');
    new.choices := array(
        select btrim(c.choice) from unnest(coalesce(new.choices, '{}')) with ordinality as c (choice, at)
        where btrim(c.choice) <> '' order by c.at
    );
    if exists (select 1 from unnest(new.choices) as c (choice) where length(c.choice) > 80) then
        raise exception 'PROJECT_FIELD_CHOICE_TOO_LONG' using errcode = '23514', hint = 'A choice holds 80 characters at most.';
    end if;
    if (select count(distinct lower(c.choice)) from unnest(new.choices) as c (choice)) <> cardinality(new.choices) then
        raise exception 'PROJECT_FIELD_CHOICE_TWICE' using errcode = '23514', hint = 'Each choice of a list is given once.';
    end if;
    return new;
end
$$;

-- A field some project holds a value for stays: archive it instead.
create function private.keep_used_project_field() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    -- The organization itself is being deleted: its fields go with it.
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
        return old;
    end if;
    if exists (select 1 from public.projects p where p.organization_id = old.organization_id and p.custom_values ? old.id::text) then
        raise exception 'PROJECT_FIELD_IN_USE' using errcode = '23503',
            hint = 'Archive it instead: its values stay on the projects, and it is no longer offered.';
    end if;
    return old;
end
$$;

create trigger project_fields_prepare before insert or update on public.project_fields
    for each row execute function private.prepare_project_field();
create trigger project_fields_keep_used before delete on public.project_fields
    for each row execute function private.keep_used_project_field();
create trigger project_fields_stamp before insert on public.project_fields
    for each row execute function private.stamp_created_by();
create trigger project_fields_touch before update on public.project_fields
    for each row execute function private.touch_updated_at();
create trigger project_fields_audit after insert or update or delete on public.project_fields
    for each row execute function private.audit_row_change();

alter table public.project_fields enable row level security;

create policy project_fields_select on public.project_fields for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));
create policy project_fields_insert on public.project_fields for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy project_fields_update on public.project_fields for update to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));
create policy project_fields_delete on public.project_fields for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('settings.manage'))::uuid[]));

-- The type is given once, at the start.
grant select, delete on public.project_fields to authenticated;
grant insert (organization_id, name, description, field_type, choices, sort_order, active) on public.project_fields to authenticated;
grant update (name, description, choices, sort_order, active) on public.project_fields to authenticated;

select private.require_mfa_on('public.project_fields');

-- 2. The values -----------------------------------------------------------------------------------

alter table public.projects add column custom_values jsonb not null default '{}'::jsonb
    constraint projects_custom_values_check check (jsonb_typeof(custom_values) = 'object' and octet_length(custom_values::text) <= 65536);

comment on column public.projects.custom_values is
    'The project''s custom fields (public.project_fields), keyed by the field''s id: text, a number, a date (YYYY-MM-DD) or one of a list''s choices.';

-- Each value that is new or changed fits its field; emptied values are dropped and text is trimmed.
create function private.check_project_custom_values() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_before jsonb := case when tg_op = 'UPDATE' then old.custom_values else '{}'::jsonb end;
    v_kept jsonb := '{}'::jsonb;
    v_key text;
    v_value jsonb;
    v_text text;
    v_field public.project_fields;
    v_fits boolean;
begin
    -- Not an object: the column's own rules refuse it (projects_custom_values_check, not null).
    if jsonb_typeof(new.custom_values) is distinct from 'object' then
        return new;
    end if;
    for v_key, v_value in select e.key, e.value from jsonb_each(new.custom_values) as e loop
        if jsonb_typeof(v_value) = 'string' then
            v_value := to_jsonb(btrim(v_value #>> '{}'));
        end if;
        continue when jsonb_typeof(v_value) = 'null' or v_value = '""'::jsonb;

        -- Unchanged: kept as it is, whatever has become of its field since.
        if v_before -> v_key is not distinct from v_value then
            v_kept := v_kept || jsonb_build_object(v_key, v_value);
            continue;
        end if;

        select f.* into v_field from public.project_fields f where f.id::text = v_key and f.organization_id = new.organization_id;
        if not found then
            raise exception 'PROJECT_FIELD_UNKNOWN' using errcode = '23514', detail = v_key,
                hint = 'A value belongs to a custom field of the project''s organization (public.project_fields).';
        end if;
        if not v_field.active then
            raise exception 'PROJECT_FIELD_ARCHIVED' using errcode = '23514', detail = v_field.name,
                hint = 'An archived field keeps its values but takes no new one.';
        end if;

        v_text := case when jsonb_typeof(v_value) = 'string' then v_value #>> '{}' end;
        v_fits := case v_field.field_type
            when 'text' then v_text is not null and length(v_text) <= 2000
            when 'number' then case when jsonb_typeof(v_value) = 'number' then abs((v_value #>> '{}')::numeric) < 1e15 else false end
            when 'date' then v_text ~ '^\d{4}-\d{2}-\d{2}$'
            when 'list' then v_text = any (v_field.choices)
            else false
        end;
        -- A date that reads as one: a real day, between 1900 and 2199.
        if v_fits and v_field.field_type = 'date' then
            begin
                v_fits := v_text::date between date '1900-01-01' and date '2199-12-31';
            exception when others then
                v_fits := false;
            end;
        end if;
        if not coalesce(v_fits, false) then
            raise exception 'PROJECT_FIELD_INVALID' using errcode = '23514', detail = v_field.name,
                hint = 'Text of 2,000 characters at most, a number, a date (YYYY-MM-DD) or one of the list''s choices.';
        end if;
        v_kept := v_kept || jsonb_build_object(v_key, v_value);
    end loop;
    new.custom_values := v_kept;
    return new;
end
$$;

create trigger projects_custom_values before insert or update of custom_values on public.projects
    for each row execute function private.check_project_custom_values();

grant insert (custom_values), update (custom_values) on public.projects to authenticated;

-- 3. Creating a project with its values ----------------------------------------------------------
-- The same as 20261214110000, with custom_values: a project's custom fields are
-- saved in the same call as the rest of it.
--   p_project:  {organization_id, name, code, status, description, start_date, end_date,
--                reference_year, adoption_incentive, performance_incentive, notes, verifier_id, custom_values}
create or replace function public.create_project(p_project jsonb, p_partners jsonb default '[]'::jsonb, p_farms jsonb default '[]'::jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
    v_project_id uuid;
begin
    insert into public.projects (
        organization_id, name, code, status, description, start_date, end_date,
        reference_year, adoption_incentive, performance_incentive, notes, verifier_id, custom_values
    )
    select r.organization_id, r.name, nullif(btrim(r.code), ''), coalesce(r.status, 'planned'),
           nullif(btrim(r.description), ''), r.start_date, r.end_date,
           r.reference_year, r.adoption_incentive, r.performance_incentive, nullif(btrim(r.notes), ''), r.verifier_id,
           coalesce(r.custom_values, '{}'::jsonb)
    from jsonb_populate_record(null::public.projects, p_project) as r
    returning id into v_project_id;

    if jsonb_typeof(p_partners) = 'array' then
        insert into public.project_partners (project_id, partner_id, roles)
        select distinct on (r.partner_id) v_project_id, r.partner_id, coalesce(r.roles, '{}')
        from jsonb_to_recordset(p_partners) as r (partner_id uuid, roles text[]);
    end if;

    if jsonb_typeof(p_farms) = 'array' then
        insert into public.project_farms (project_id, farm_id, enrolled_on)
        select distinct on (r.farm_id) v_project_id, r.farm_id, r.enrolled_on
        from jsonb_to_recordset(p_farms) as r (farm_id uuid, enrolled_on date);
    end if;

    return v_project_id;
end
$$;

comment on function public.create_project(jsonb, jsonb, jsonb) is
    'Creates a project with its partners and farms, either list possibly empty, and its custom fields. Runs as the caller (RLS and column grants).';
