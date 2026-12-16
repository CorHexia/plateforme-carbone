-- Saved Excel exports ("modèles d'export"): what someone chose to put in a
-- file from the projects' data (one row per project, farm, practice or
-- livrable; which columns, in which order, under which headings; which
-- filters), kept so that the same file can be made again later.
--
-- A template holds the choice, never data. The file is built in the browser
-- from what the person may read: each table's own rules (RLS) decide, so an
-- advisor's file only holds the producers assigned to them. The columns are
-- named by the keys of the app's catalogue (src/exports); the database keeps
-- the definition as JSON and only checks its shape and size.
--
-- Who sees and changes what:
--   * a personal template is seen, changed and deleted by its author only;
--   * a shared template is seen by the whole team (organization.read: admins,
--     managers, advisors, viewers; partner users read no program table and
--     have no export);
--   * sharing a template, changing a shared one or deleting it takes
--     exports.share (admins, managers). Anyone on the team copies a shared
--     template into a personal one (a new row).
-- Names are unique among the team's shared templates, and among each
-- person's own. Checked by supabase/tests/037_export_templates.sql.

-- 1. Who may share --------------------------------------------------------------------------------

insert into public.role_permissions (role, permission) values
    ('admin', 'exports.share'),
    ('manager', 'exports.share')
on conflict do nothing;

-- 2. The table ------------------------------------------------------------------------------------

create table public.export_templates (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    name text not null check (length(btrim(name)) between 1 and 120),
    description text check (description is null or length(description) <= 1000),
    shared boolean not null default false,
    -- { "version": 1, "level": "practice", "columns": [{ "key": "farm.name", "label": "Ferme" }, …], "filters": {…} }
    definition jsonb not null,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- A key that is missing reads as null, and a check that gives null passes: hence the coalesce and the case.
    constraint export_templates_definition_check check (
        jsonb_typeof(definition) = 'object'
        and coalesce(jsonb_typeof(definition -> 'level') = 'string' and length(definition ->> 'level') between 1 and 40, false)
        and case when jsonb_typeof(definition -> 'columns') = 'array'
                 then jsonb_array_length(definition -> 'columns') between 1 and 500
                 else false end
        and octet_length(definition::text) <= 65536
    )
);

comment on table public.export_templates is
    'Saved Excel exports: the row level, columns and filters someone chose (src/exports). No data: the file is read with the exporter''s own rights.';
comment on column public.export_templates.shared is
    'false: seen by its author only. true: seen by the team; shared, changed and deleted by exports.share (admins, managers).';
comment on column public.export_templates.definition is
    'The choice, as the app writes it: version, level, columns (catalogue keys and headings), filters. Keys the app no longer knows are skipped when exporting.';

create unique index export_templates_shared_name_key on public.export_templates (organization_id, lower(name)) where shared;
create unique index export_templates_own_name_key on public.export_templates (organization_id, created_by, lower(name)) where not shared;
create index export_templates_author_idx on public.export_templates (created_by);

-- A name is kept without its outer spaces (so " Bilan " and "Bilan" are the same name), an empty description is none.
create function private.prepare_export_template() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.name := btrim(new.name);
    new.description := nullif(btrim(new.description), '');
    return new;
end
$$;

create trigger export_templates_prepare before insert or update of name, description on public.export_templates
    for each row execute function private.prepare_export_template();
create trigger export_templates_stamp before insert on public.export_templates
    for each row execute function private.stamp_created_by();
create trigger export_templates_touch before update on public.export_templates
    for each row execute function private.touch_updated_at();
create trigger export_templates_audit after insert or update or delete on public.export_templates
    for each row execute function private.audit_row_change();

-- 3. Access ---------------------------------------------------------------------------------------

alter table public.export_templates enable row level security;

create policy export_templates_select on public.export_templates for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    and (shared or created_by = (select auth.uid()))
);
-- One's own, personal; shared from the start only by those who may share.
create policy export_templates_insert on public.export_templates for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    and created_by = (select auth.uid())
    and (not shared or organization_id = any ((select authz.orgs_with('exports.share'))::uuid[]))
);
-- A personal template: its author. A shared one: those who may share (they also make it personal
-- again, as their own only). Sharing one's own personal template takes the right to share.
create policy export_templates_update on public.export_templates for update to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    and (
        (not shared and created_by = (select auth.uid()))
        or (shared and organization_id = any ((select authz.orgs_with('exports.share'))::uuid[]))
    )
) with check (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    and (
        (not shared and created_by = (select auth.uid()))
        or (shared and organization_id = any ((select authz.orgs_with('exports.share'))::uuid[]))
    )
);
create policy export_templates_delete on public.export_templates for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    and (
        (not shared and created_by = (select auth.uid()))
        or (shared and organization_id = any ((select authz.orgs_with('exports.share'))::uuid[]))
    )
);

-- The author and the dates are the database's: the API writes the choice only.
grant select, delete on public.export_templates to authenticated;
grant insert (organization_id, name, description, shared, definition) on public.export_templates to authenticated;
grant update (name, description, shared, definition) on public.export_templates to authenticated;

select private.require_mfa_on('public.export_templates');
