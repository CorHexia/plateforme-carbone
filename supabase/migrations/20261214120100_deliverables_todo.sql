-- Livrables become a to-do list with steps (asked on 2026-12-13).
--
-- A livrable is a thing to deliver: a name, notes, a due date, a responsible
-- person. It holds a checklist of steps (public.deliverable_steps), each with
-- its status (À faire, En cours, Bloqué, Fait), its weight, and optionally its
-- own due date and responsible person. A livrable's progress is the weight of
-- its done steps over the weight of all its steps; it is done when every step
-- is (the database keeps deliverables.done in step). A livrable without steps
-- is ticked by hand.
--
-- A livrable may concern any number of projects, farms, producers, partners
-- and external parties, in any mix, or nothing at all
-- (public.deliverable_links, one row per link). It shows on each of their
-- pages. A farm brings its producer: a producer's page shows the livrables
-- about their farms too.
--
-- Who does what:
--   - the team (organization.read) reads every livrable, its steps, its links
--     and their history;
--   - admins, managers and advisors (deliverables.write) add, change and tick
--     livrables and their steps, and link them; deleting a livrable is for
--     whoever added it and for admins and managers (deliverables.manage);
--   - partner users read the livrables marked visible to partners
--     (shared_with_partners) that are linked to a running project they take
--     part in or to their own partner, with their steps (authz.partner_deliverables).
--
-- What goes, from 20261214120000: the activities, the five statuses of a
-- livrable, its percentage typed by hand, the planned and actual dates, the
-- order by hand of livrables, the one project and one farm columns.
--
-- The livrables there were are carried over: each activity becomes a livrable
-- whose steps are its livrables (cancelled ones left out; due date and
-- responsible person kept on each step; the livrable is due when its last step
-- is, linked to the project and to the steps' farms). A livrable without
-- activity stays one, without steps, done when it was done or cancelled, linked
-- to its project and its farm. The history keeps every old row as it was.

-- Out first: what reads the columns about to go ---------------------------------------------------------------

drop trigger deliverables_check on public.deliverables;
drop trigger deliverables_prepare on public.deliverables;
drop trigger deliverables_audit on public.deliverables;
drop trigger deliverables_touch on public.deliverables;
drop function private.check_deliverable_change();
drop function private.prepare_deliverable();

drop policy deliverables_insert on public.deliverables;
drop policy deliverables_update on public.deliverables;
drop policy deliverables_delete on public.deliverables;
drop policy deliverables_select_partner on public.deliverables;
drop policy audit_log_select_deliverables on public.audit_log;

alter table public.deliverables
    drop constraint deliverables_activity_fkey,
    drop constraint deliverables_project_farm_fkey,
    drop constraint deliverables_planned_dates,
    drop constraint deliverables_actual_dates,
    drop constraint deliverables_done_is_whole,
    drop constraint deliverables_actual_end_when_finished;

alter table public.deliverables rename column planned_end to due_date;
alter table public.deliverables
    add column done boolean not null default false,
    add column done_at timestamptz,
    add column done_by uuid references public.profiles (id) on delete set null;

-- Steps ---------------------------------------------------------------------------------------------------------

create table public.deliverable_steps (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    deliverable_id uuid not null references public.deliverables (id) on delete cascade,
    name text not null check (length(btrim(name)) between 1 and 200),
    status text not null default 'todo' check (status in ('todo', 'in_progress', 'blocked', 'done')),
    -- How much it counts in the livrable's progress, against the other steps.
    weight integer not null default 1 check (weight between 1 and 100),
    due_date date,
    responsible_id uuid references public.profiles (id) on delete set null,
    -- Its place in the checklist (smallest first); the next one when not given.
    position integer not null check (position >= 0),
    done_at timestamptz,
    done_by uuid references public.profiles (id) on delete set null,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint deliverable_steps_done_stamp check (status = 'done' or (done_at is null and done_by is null))
);

create index deliverable_steps_deliverable_idx on public.deliverable_steps (deliverable_id, position);
create index deliverable_steps_responsible_idx on public.deliverable_steps (responsible_id) where responsible_id is not null;

-- Links ---------------------------------------------------------------------------------------------------------

-- One row per thing a livrable concerns: exactly one of project, farm (with its
-- producer filled in by the database), producer, partner, external party.
create table public.deliverable_links (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    deliverable_id uuid not null references public.deliverables (id) on delete cascade,
    project_id uuid references public.projects (id) on delete cascade,
    farm_id uuid references public.farms (id) on delete cascade,
    producer_id uuid references public.producers (id) on delete cascade,
    partner_id uuid references public.partners (id) on delete cascade,
    external_party_id uuid references public.external_parties (id) on delete cascade,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    constraint deliverable_links_one_kind check (
        num_nonnulls(project_id, farm_id, partner_id, external_party_id) + (case when farm_id is null and producer_id is not null then 1 else 0 end) = 1
    ),
    constraint deliverable_links_farm_producer check (farm_id is null or producer_id is not null)
);

create unique index deliverable_links_project_key on public.deliverable_links (deliverable_id, project_id) where project_id is not null;
create unique index deliverable_links_farm_key on public.deliverable_links (deliverable_id, farm_id) where farm_id is not null;
create unique index deliverable_links_producer_key on public.deliverable_links (deliverable_id, producer_id) where producer_id is not null and farm_id is null;
create unique index deliverable_links_partner_key on public.deliverable_links (deliverable_id, partner_id) where partner_id is not null;
create unique index deliverable_links_external_party_key on public.deliverable_links (deliverable_id, external_party_id) where external_party_id is not null;
create index deliverable_links_deliverable_idx on public.deliverable_links (deliverable_id);
create index deliverable_links_project_idx on public.deliverable_links (project_id) where project_id is not null;
create index deliverable_links_farm_idx on public.deliverable_links (farm_id) where farm_id is not null;
create index deliverable_links_producer_idx on public.deliverable_links (producer_id) where producer_id is not null;
create index deliverable_links_partner_idx on public.deliverable_links (partner_id) where partner_id is not null;
create index deliverable_links_external_party_idx on public.deliverable_links (external_party_id) where external_party_id is not null;

-- The livrables there were, carried over -------------------------------------------------------------------------

create temporary table deliverable_activity_map as
select a.*, gen_random_uuid() as new_id
from public.deliverable_activities a
where exists (select 1 from public.deliverables d where d.activity_id = a.id and d.status <> 'cancelled');

-- Each activity with livrables left becomes a livrable (the old columns still there take their defaults).
insert into public.deliverables (
    id, organization_id, project_id, name, description, due_date, responsible_id, shared_with_partners, position, created_by, created_at
)
select
    m.new_id, m.organization_id, m.project_id, m.name, m.description,
    (select max(d.due_date) from public.deliverables d where d.activity_id = m.id and d.status <> 'cancelled'),
    (select mode() within group (order by d.responsible_id) from public.deliverables d
     where d.activity_id = m.id and d.status <> 'cancelled' and d.responsible_id is not null),
    coalesce((select bool_or(d.shared_with_partners) from public.deliverables d where d.activity_id = m.id and d.status <> 'cancelled'), false),
    0, m.created_by, m.created_at
from deliverable_activity_map m;

-- Its livrables become its steps, in their order.
insert into public.deliverable_steps (
    organization_id, deliverable_id, name, status, due_date, responsible_id, position, done_at, created_by, created_at, updated_at
)
select
    d.organization_id, m.new_id, d.name,
    case d.status when 'upcoming' then 'todo' else d.status end,
    d.due_date, d.responsible_id,
    (row_number() over (partition by m.new_id order by d.position, d.created_at) - 1)::integer,
    case when d.status = 'done' then coalesce(d.actual_end::timestamptz, d.updated_at) end,
    d.created_by, d.created_at, d.updated_at
from public.deliverables d
join deliverable_activity_map m on m.id = d.activity_id
where d.status <> 'cancelled';

-- Links: each livrable's project and farm; a former activity's, its project and its steps' farms.
insert into public.deliverable_links (organization_id, deliverable_id, project_id)
select d.organization_id, d.id, d.project_id from public.deliverables d where d.activity_id is null;
insert into public.deliverable_links (organization_id, deliverable_id, farm_id, producer_id)
select d.organization_id, d.id, d.farm_id, f.producer_id
from public.deliverables d join public.farms f on f.id = d.farm_id
where d.activity_id is null;
insert into public.deliverable_links (organization_id, deliverable_id, farm_id, producer_id)
select distinct d.organization_id, m.new_id, d.farm_id, f.producer_id
from public.deliverables d
join deliverable_activity_map m on m.id = d.activity_id
join public.farms f on f.id = d.farm_id
where d.status <> 'cancelled';

-- Done: a livrable without steps when it was done or cancelled; a former activity when all its steps are.
update public.deliverables d set
    done = d.status in ('done', 'cancelled'),
    done_at = case when d.status in ('done', 'cancelled') then coalesce(d.actual_end::timestamptz, d.updated_at) end
where d.activity_id is null and d.id not in (select m.new_id from deliverable_activity_map m);
update public.deliverables d set
    done = true,
    done_at = (select max(s.done_at) from public.deliverable_steps s where s.deliverable_id = d.id)
where d.id in (select m.new_id from deliverable_activity_map m)
  and not exists (select 1 from public.deliverable_steps s where s.deliverable_id = d.id and s.status <> 'done');

-- The livrables that became steps (and the cancelled ones under an activity) go.
delete from public.deliverables d where d.activity_id is not null;

drop table deliverable_activity_map;
drop table public.deliverable_activities;
drop function private.prepare_deliverable_activity();

drop index public.deliverables_project_idx;
drop index public.deliverables_org_planned_end_idx;
drop index public.deliverables_activity_idx;
drop index public.deliverables_farm_idx;

alter table public.deliverables
    drop column activity_id,
    drop column project_id,
    drop column farm_id,
    drop column status,
    drop column percent_done,
    drop column planned_start,
    drop column actual_start,
    drop column actual_end,
    drop column position,
    add constraint deliverables_done_stamp check (done or (done_at is null and done_by is null));

comment on column public.deliverables.due_date is 'When it is due. Not done and before today: late.';
comment on column public.deliverables.done is 'Done. With steps: kept by the database (every step done). Without: ticked by hand.';

create index deliverables_org_due_idx on public.deliverables (organization_id, done, due_date);

-- Who writes ---------------------------------------------------------------------------------------------------

delete from public.role_permissions where permission = 'deliverables.update_progress';
insert into public.role_permissions (role, permission) values
    ('admin', 'deliverables.write'),
    ('manager', 'deliverables.write'),
    ('advisor', 'deliverables.write');
-- deliverables.manage (admin, manager) stays: deleting anyone's livrable.

-- Rules ---------------------------------------------------------------------------------------------------------

-- A responsible person is an active member of the team (not a partner user).
create function private.check_deliverable_responsible(p_organization_id uuid, p_user_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
    if p_user_id is not null and not exists (
        select 1
        from public.memberships m
        join public.role_permissions rp on rp.role = m.role and rp.permission = 'organization.read'
        where m.organization_id = p_organization_id and m.user_id = p_user_id and m.status = 'active'
    ) then
        raise exception 'the responsible person is not an active member of the team' using errcode = '23514';
    end if;
end
$$;

-- A livrable: its organization (given, else the one), a responsible person of
-- the team, done kept in step with its steps when it has some, and the stamp of
-- when and by whom it was done.
create function private.prepare_deliverable() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_all_done boolean;
begin
    if tg_op = 'UPDATE' then
        new.organization_id := old.organization_id;
    else
        new.organization_id := coalesce(new.organization_id, private.the_organization());
    end if;

    if tg_op = 'INSERT' or new.responsible_id is distinct from old.responsible_id then
        perform private.check_deliverable_responsible(new.organization_id, new.responsible_id);
    end if;

    if tg_op = 'UPDATE' then
        select bool_and(s.status = 'done') into v_all_done from public.deliverable_steps s where s.deliverable_id = new.id;
        if v_all_done is not null then
            new.done := v_all_done;
        end if;
    end if;

    if new.done and (tg_op = 'INSERT' or not old.done) then
        new.done_at := now();
        new.done_by := auth.uid();
    elsif new.done then
        new.done_at := old.done_at;
        new.done_by := old.done_by;
    else
        new.done_at := null;
        new.done_by := null;
    end if;
    return new;
end
$$;

-- A step: its livrable's organization, the next place, a responsible person of
-- the team, and the stamp of when and by whom it was done.
create function private.prepare_deliverable_step() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if tg_op = 'UPDATE' then
        new.organization_id := old.organization_id;
        new.deliverable_id := old.deliverable_id;
    else
        select d.organization_id into new.organization_id from public.deliverables d where d.id = new.deliverable_id;
        if new.organization_id is null then
            raise exception 'livrable % does not exist', new.deliverable_id using errcode = '23503';
        end if;
        if new.position is null then
            select coalesce(max(s.position) + 1, 0) into new.position from public.deliverable_steps s where s.deliverable_id = new.deliverable_id;
        end if;
    end if;

    if tg_op = 'INSERT' or new.responsible_id is distinct from old.responsible_id then
        perform private.check_deliverable_responsible(new.organization_id, new.responsible_id);
    end if;

    if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
        new.done_at := now();
        new.done_by := auth.uid();
    elsif new.status = 'done' then
        new.done_at := old.done_at;
        new.done_by := old.done_by;
    else
        new.done_at := null;
        new.done_by := null;
    end if;
    return new;
end
$$;

-- After a step is added, changes status or goes: the livrable is done when
-- every step left is (with no step left, it stays as it was).
create function private.sync_deliverable_done() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_id uuid := coalesce(new.deliverable_id, old.deliverable_id);
    v_all_done boolean;
begin
    select bool_and(s.status = 'done') into v_all_done from public.deliverable_steps s where s.deliverable_id = v_id;
    if v_all_done is not null then
        update public.deliverables d set done = v_all_done where d.id = v_id and d.done is distinct from v_all_done;
    end if;
    return null;
end
$$;

-- A link: its livrable's organization, the farm's producer, and what it points to in the same organization.
create function private.prepare_deliverable_link() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_target_org uuid;
begin
    select d.organization_id into new.organization_id from public.deliverables d where d.id = new.deliverable_id;
    if new.organization_id is null then
        raise exception 'livrable % does not exist', new.deliverable_id using errcode = '23503';
    end if;
    if new.farm_id is not null then
        select f.producer_id into new.producer_id from public.farms f where f.id = new.farm_id;
    end if;
    select coalesce(
        (select p.organization_id from public.projects p where p.id = new.project_id),
        (select f.organization_id from public.farms f where f.id = new.farm_id),
        (select p.organization_id from public.producers p where p.id = new.producer_id),
        (select p.organization_id from public.partners p where p.id = new.partner_id),
        (select e.organization_id from public.external_parties e where e.id = new.external_party_id)
    ) into v_target_org;
    if v_target_org is distinct from new.organization_id then
        raise exception 'a livrable and what it concerns are of one organization' using errcode = '23514';
    end if;
    return new;
end
$$;

revoke execute on function private.check_deliverable_responsible(uuid, uuid), private.prepare_deliverable(), private.prepare_deliverable_step(),
    private.sync_deliverable_done(), private.prepare_deliverable_link()
    from public, anon, authenticated;

create trigger deliverables_prepare before insert or update on public.deliverables
    for each row execute function private.prepare_deliverable();
create trigger deliverables_touch before update on public.deliverables
    for each row execute function private.touch_updated_at();
create trigger deliverables_audit after insert or update or delete on public.deliverables
    for each row execute function private.audit_row_change();

create trigger deliverable_steps_prepare before insert or update on public.deliverable_steps
    for each row execute function private.prepare_deliverable_step();
create trigger deliverable_steps_stamp before insert on public.deliverable_steps
    for each row execute function private.stamp_created_by();
create trigger deliverable_steps_touch before update on public.deliverable_steps
    for each row execute function private.touch_updated_at();
create trigger deliverable_steps_audit after insert or update or delete on public.deliverable_steps
    for each row execute function private.audit_row_change();
create trigger deliverable_steps_sync after insert or delete or update of status on public.deliverable_steps
    for each row execute function private.sync_deliverable_done();

create trigger deliverable_links_prepare before insert or update on public.deliverable_links
    for each row execute function private.prepare_deliverable_link();
create trigger deliverable_links_stamp before insert on public.deliverable_links
    for each row execute function private.stamp_created_by();
create trigger deliverable_links_audit after insert or update or delete on public.deliverable_links
    for each row execute function private.audit_row_change();

-- Partner users -------------------------------------------------------------------------------------------------

-- The livrables a partner user reads: shared with partners, and linked to a
-- running project they take part in or to their own partner. Definer rights:
-- the policies of the livrables, their steps and their links all ask it, so
-- none of them reads another through its own policy.
create function authz.partner_deliverables() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct l.deliverable_id), '{}')
    from public.deliverable_links l
    join public.deliverables d on d.id = l.deliverable_id
    where d.shared_with_partners
      and (
          l.project_id = any (authz.partner_projects())
          or l.partner_id in (
              select m.partner_id
              from public.memberships m
              join public.role_permissions rp on rp.role = m.role and rp.permission = 'projects.read_partner'
              where m.user_id = auth.uid() and m.status = 'active' and m.partner_id is not null
          )
      )
$$;

revoke execute on function authz.partner_deliverables() from public, anon;
grant execute on function authz.partner_deliverables() to authenticated;

-- Access ----------------------------------------------------------------------------------------------------------

create policy deliverables_insert on public.deliverables for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]));
create policy deliverables_update on public.deliverables for update to authenticated
    using (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]));
create policy deliverables_delete on public.deliverables for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('deliverables.manage'))::uuid[])
    or (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]))
);
create policy deliverables_select_partner on public.deliverables for select to authenticated
    using (id = any ((select authz.partner_deliverables())::uuid[]));

alter table public.deliverable_steps enable row level security;
alter table public.deliverable_links enable row level security;

create policy deliverable_steps_select on public.deliverable_steps for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    or deliverable_id = any ((select authz.partner_deliverables())::uuid[])
);
create policy deliverable_steps_insert on public.deliverable_steps for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]));
create policy deliverable_steps_update on public.deliverable_steps for update to authenticated
    using (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]));
create policy deliverable_steps_delete on public.deliverable_steps for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]));

create policy deliverable_links_select on public.deliverable_links for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    or deliverable_id = any ((select authz.partner_deliverables())::uuid[])
);
create policy deliverable_links_insert on public.deliverable_links for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]));
create policy deliverable_links_delete on public.deliverable_links for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('deliverables.write'))::uuid[]));

revoke insert, update on public.deliverables from authenticated;
grant insert (organization_id, name, description, due_date, done, responsible_id, shared_with_partners) on public.deliverables to authenticated;
grant update (name, description, due_date, done, responsible_id, shared_with_partners) on public.deliverables to authenticated;

grant select, delete on public.deliverable_steps to authenticated;
grant insert (deliverable_id, name, status, weight, due_date, responsible_id, position) on public.deliverable_steps to authenticated;
grant update (name, status, weight, due_date, responsible_id, position) on public.deliverable_steps to authenticated;

grant select, delete on public.deliverable_links to authenticated;
grant insert (deliverable_id, project_id, farm_id, producer_id, partner_id, external_party_id) on public.deliverable_links to authenticated;

select private.require_mfa_on('public.deliverable_steps');
select private.require_mfa_on('public.deliverable_links');

-- History ---------------------------------------------------------------------------------------------------------
-- The whole team reads the history of livrables, their steps and their links;
-- partner users do not.

create policy audit_log_select_deliverables on public.audit_log for select to authenticated using (
    table_name in ('deliverables', 'deliverable_steps', 'deliverable_links')
    and organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
);
