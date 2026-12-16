-- Deliverables (livrables): the steps a project is followed by.
--
-- A project's work is split into deliverables, grouped under activities when
-- that helps (an activity is only a heading: its name, a description, its
-- place in the list). A deliverable has its planned and actual dates, a
-- status (À venir, En cours, Bloqué, Terminé, Annulé) and how far along it is,
-- in percent. It may concern one of the project's farms, and name the team
-- member responsible for it.
--
-- The percentages of an activity and of the project are not stored: each is
-- the plain average of its deliverables' percentages, cancelled ones left out.
-- "Late" is not stored either: a planned finish that has passed, on a
-- deliverable neither done nor cancelled. docs/deliverables.md spells both out.
--
-- Who does what:
--   - the team (organization.read) reads every deliverable and its history;
--   - admins and managers (deliverables.manage) plan: they add, change,
--     reorder and delete activities and deliverables;
--   - advisors (deliverables.update_progress) move them along: the status,
--     the percentage and the actual dates, nothing else (checked by a trigger,
--     since the table's grants cannot differ by role);
--   - viewers read;
--   - partner users read, in their portal, the deliverables marked visible to
--     partners (shared_with_partners, off by default) of the running projects
--     they take part in (authz.partner_projects), and the activities those sit
--     under. Never the history.
--
-- The database holds the rules:
--   - an activity, a deliverable and its project are of one organization;
--   - a deliverable's activity is one of its project's, and so is its farm (a
--     farm enrolled in the project, withdrawn or not); a farm that leaves the
--     project leaves its deliverables, which stay;
--   - the responsible person is an active member of the team (not a partner
--     user);
--   - 0 to 100 percent; Terminé is 100 %, and fills the actual finish with
--     today when it is empty; En cours fills an empty actual start the same
--     way; reopening a finished deliverable empties its actual finish, which
--     only a finished (or cancelled) deliverable has;
--   - finishes are never before starts, planned or actual;
--   - deleting an activity deletes its deliverables (the app says how many
--     first); deleting a project deletes both. The history keeps every row.

insert into public.role_permissions (role, permission) values
    ('admin', 'deliverables.manage'),
    ('manager', 'deliverables.manage'),
    ('advisor', 'deliverables.update_progress');

-- Activities ------------------------------------------------------------------------------------------

create table public.deliverable_activities (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    project_id uuid not null references public.projects (id) on delete cascade,
    name text not null check (length(btrim(name)) between 1 and 200),
    description text check (description is null or length(description) <= 5000),
    -- Its place among the project's activities (smallest first); the next one when not given.
    position integer not null check (position >= 0),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- What a deliverable's (project_id, activity_id) points to: an activity of its own project.
    unique (project_id, id)
);

create index deliverable_activities_project_idx on public.deliverable_activities (project_id, position);

-- Deliverables ----------------------------------------------------------------------------------------

create table public.deliverables (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    project_id uuid not null references public.projects (id) on delete cascade,
    -- Under one of the project's activities, or none ("Sans activité").
    activity_id uuid,
    -- One of the project's farms, or none: the deliverable concerns the project as a whole.
    farm_id uuid references public.farms (id) on delete set null,
    name text not null check (length(btrim(name)) between 1 and 200),
    description text check (description is null or length(description) <= 5000),
    status text not null default 'upcoming' check (status in ('upcoming', 'in_progress', 'blocked', 'done', 'cancelled')),
    percent_done integer not null default 0 check (percent_done between 0 and 100),
    planned_start date,
    planned_end date,
    actual_start date,
    actual_end date,
    -- The team member who sees it through.
    responsible_id uuid references public.profiles (id) on delete set null,
    -- Shown to the project's partners in their portal.
    shared_with_partners boolean not null default false,
    -- Its place under its activity (smallest first); the next one when not given.
    position integer not null check (position >= 0),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint deliverables_activity_fkey foreign key (project_id, activity_id)
        references public.deliverable_activities (project_id, id) on delete cascade,
    constraint deliverables_project_farm_fkey foreign key (project_id, farm_id)
        references public.project_farms (project_id, farm_id) on delete set null (farm_id),
    constraint deliverables_planned_dates check (planned_end is null or planned_start is null or planned_end >= planned_start),
    constraint deliverables_actual_dates check (actual_end is null or actual_start is null or actual_end >= actual_start),
    constraint deliverables_done_is_whole check (status <> 'done' or percent_done = 100),
    constraint deliverables_actual_end_when_finished check (actual_end is null or status in ('done', 'cancelled'))
);

create index deliverables_project_idx on public.deliverables (project_id, activity_id, position);
create index deliverables_org_planned_end_idx on public.deliverables (organization_id, planned_end);
create index deliverables_activity_idx on public.deliverables (activity_id);
create index deliverables_farm_idx on public.deliverables (farm_id);
create index deliverables_responsible_idx on public.deliverables (responsible_id);

-- Rules ---------------------------------------------------------------------------------------------------

-- An activity: its project's organization, and the next place when none is given.
create function private.prepare_deliverable_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select p.organization_id into new.organization_id from public.projects p where p.id = new.project_id;
    if new.organization_id is null then
        raise exception 'project % does not exist', new.project_id using errcode = '23503';
    end if;
    if tg_op = 'INSERT' and new.position is null then
        select coalesce(max(a.position) + 1, 0) into new.position
        from public.deliverable_activities a where a.project_id = new.project_id;
    end if;
    return new;
end
$$;

-- A deliverable: its project's organization, a responsible person of the team,
-- the next place under its activity, and what a status change implies.
create function private.prepare_deliverable() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select p.organization_id into new.organization_id from public.projects p where p.id = new.project_id;
    if new.organization_id is null then
        raise exception 'project % does not exist', new.project_id using errcode = '23503';
    end if;

    if new.responsible_id is not null
       and (tg_op = 'INSERT' or new.responsible_id is distinct from old.responsible_id)
       and not exists (
           select 1
           from public.memberships m
           join public.role_permissions rp on rp.role = m.role and rp.permission = 'organization.read'
           where m.organization_id = new.organization_id and m.user_id = new.responsible_id and m.status = 'active'
       ) then
        raise exception 'the responsible person is not an active member of the team' using errcode = '23514';
    end if;

    if tg_op = 'INSERT' and new.position is null then
        select coalesce(max(d.position) + 1, 0) into new.position
        from public.deliverables d
        where d.project_id = new.project_id and d.activity_id is not distinct from new.activity_id;
    end if;

    -- Terminé: the whole of it, finished today unless a date was given.
    if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
        new.percent_done := 100;
        new.actual_end := coalesce(new.actual_end, current_date);
    end if;
    -- En cours: started today unless a date was given.
    if new.status = 'in_progress' and new.actual_start is null and (tg_op = 'INSERT' or old.status <> 'in_progress') then
        new.actual_start := current_date;
    end if;
    -- Reopened: no longer finished (a date typed with the change is still refused below).
    if tg_op = 'UPDATE' and old.status in ('done', 'cancelled') and new.status not in ('done', 'cancelled')
       and new.actual_end is not distinct from old.actual_end then
        new.actual_end := null;
    end if;
    return new;
end
$$;

-- An advisor moves a deliverable along: its status, its percentage, its actual
-- dates. The plan (name, description, activity, farm, planned dates, place,
-- responsible person, sharing) is for those who manage deliverables. Changes
-- made by the database itself (a farm leaving the project) go through.
create function private.check_deliverable_change() returns trigger
language plpgsql set search_path = '' as $$
begin
    if pg_trigger_depth() > 1 or auth.uid() is null then
        return new;
    end if;
    if new.organization_id = any (authz.orgs_with('deliverables.manage')) then
        return new;
    end if;
    if (new.name, new.description, new.activity_id, new.farm_id, new.planned_start, new.planned_end, new.position,
        new.responsible_id, new.shared_with_partners)
       is distinct from
       (old.name, old.description, old.activity_id, old.farm_id, old.planned_start, old.planned_end, old.position,
        old.responsible_id, old.shared_with_partners) then
        raise exception 'only the progress of a deliverable may be changed (status, percentage, actual dates)'
            using errcode = '42501';
    end if;
    return new;
end
$$;

revoke execute on function private.prepare_deliverable_activity(), private.prepare_deliverable(), private.check_deliverable_change()
    from public, anon, authenticated;

create trigger deliverable_activities_prepare before insert or update of project_id on public.deliverable_activities
    for each row execute function private.prepare_deliverable_activity();
create trigger deliverable_activities_stamp before insert on public.deliverable_activities
    for each row execute function private.stamp_created_by();
create trigger deliverable_activities_touch before update on public.deliverable_activities
    for each row execute function private.touch_updated_at();
create trigger deliverable_activities_audit after insert or update or delete on public.deliverable_activities
    for each row execute function private.audit_row_change();

-- "check" runs before "prepare" (triggers fire by name): it sees the change as asked.
create trigger deliverables_check before update on public.deliverables
    for each row execute function private.check_deliverable_change();
create trigger deliverables_prepare before insert or update on public.deliverables
    for each row execute function private.prepare_deliverable();
create trigger deliverables_stamp before insert on public.deliverables
    for each row execute function private.stamp_created_by();
create trigger deliverables_touch before update on public.deliverables
    for each row execute function private.touch_updated_at();
create trigger deliverables_audit after insert or update or delete on public.deliverables
    for each row execute function private.audit_row_change();

-- Access ----------------------------------------------------------------------------------------------------

alter table public.deliverable_activities enable row level security;
alter table public.deliverables enable row level security;

create policy deliverable_activities_select on public.deliverable_activities for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));
create policy deliverable_activities_insert on public.deliverable_activities for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[]));
create policy deliverable_activities_update on public.deliverable_activities for update to authenticated
    using (organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[]));
create policy deliverable_activities_delete on public.deliverable_activities for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[]));

create policy deliverables_select on public.deliverables for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));
create policy deliverables_insert on public.deliverables for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[]));
create policy deliverables_update on public.deliverables for update to authenticated
    using (
        organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[])
        or organization_id = any ((select authz.orgs_with('deliverables.update_progress'))::uuid[])
    )
    with check (
        organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[])
        or organization_id = any ((select authz.orgs_with('deliverables.update_progress'))::uuid[])
    );
create policy deliverables_delete on public.deliverables for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[]));

-- Partner users: the shared deliverables of their running projects, and the activities they sit under.
create policy deliverables_select_partner on public.deliverables for select to authenticated
    using (shared_with_partners and project_id = any ((select authz.partner_projects())::uuid[]));
create policy deliverable_activities_select_partner on public.deliverable_activities for select to authenticated
    using (
        project_id = any ((select authz.partner_projects())::uuid[])
        and exists (select 1 from public.deliverables d where d.activity_id = deliverable_activities.id and d.shared_with_partners)
    );

grant select, delete on public.deliverable_activities to authenticated;
grant insert (project_id, name, description, position) on public.deliverable_activities to authenticated;
grant update (name, description, position) on public.deliverable_activities to authenticated;

grant select, delete on public.deliverables to authenticated;
grant insert (
    project_id, activity_id, farm_id, name, description, status, percent_done, planned_start, planned_end,
    actual_start, actual_end, responsible_id, shared_with_partners, position
) on public.deliverables to authenticated;
grant update (
    activity_id, farm_id, name, description, status, percent_done, planned_start, planned_end,
    actual_start, actual_end, responsible_id, shared_with_partners, position
) on public.deliverables to authenticated;

select private.require_mfa_on('public.deliverable_activities');
select private.require_mfa_on('public.deliverables');

-- History ---------------------------------------------------------------------------------------------------
-- These rows have no producer, so until now only admins (audit.read_all) would
-- read them. The whole team reads the history of the deliverables it reads;
-- partner users do not.

create policy audit_log_select_deliverables on public.audit_log for select to authenticated using (
    table_name in ('deliverables', 'deliverable_activities')
    and organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
);
