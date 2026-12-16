-- Projects without farms or partners, and no project kinds.
--
-- Until now a project was created with at least one farm, kept one, and a
-- project "with partners" (projects.kind = 'partnership') kept at least one
-- partner, while a "démarche volontaire" ('voluntary') had none. A project is
-- now saved with whatever has been entered: its farms and partners come when
-- they are known, and the last of either can leave. There are no kinds any
-- more: a project has partners or it does not.
--
-- What stays: a partner or farm joins a project of its own organization only
-- (private.prepare_project_member, private.prepare_project_farm), the access
-- rules and column grants of every table, and the history of each change.
-- Deleting the project still takes its enrollments and partners with it.

-- 1. The "at least one" rules ----------------------------------------------------------------------

drop trigger projects_need_members on public.projects;
drop trigger project_partners_keep_one on public.project_partners;
drop trigger project_farms_keep_one on public.project_farms;

drop function private.check_project_members();
drop function private.keep_project_members();

-- A partner joins a project of its own organization (as in 20261123230100,
-- without the kind of project of 20261128190000).
create or replace function private.prepare_project_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select p.organization_id into new.organization_id from public.projects p where p.id = new.project_id;
    if new.organization_id is null then
        raise exception 'project % does not exist', new.project_id using errcode = '23503';
    end if;
    if not exists (select 1 from public.partners pa where pa.id = new.partner_id and pa.organization_id = new.organization_id) then
        raise exception 'partner not in this organization' using errcode = '23514';
    end if;
    return new;
end
$$;

-- 2. No kinds ---------------------------------------------------------------------------------------

drop function public.set_project_kind(uuid, text, jsonb);

alter table public.projects drop column kind;

-- 3. Creating a project ------------------------------------------------------------------------------
-- In one call, with its partners and farms when there are some: either list
-- may be empty, null or left out. Runs as the caller: RLS and the column
-- grants decide, as for any insert.
--   p_project:  {organization_id, name, code, status, description, start_date, end_date,
--                reference_year, adoption_incentive, performance_incentive, notes, verifier_id}
--   p_partners: [{partner_id, roles: ['funder', 'processor']}]
--   p_farms:    [{farm_id, enrolled_on}]
create or replace function public.create_project(p_project jsonb, p_partners jsonb default '[]'::jsonb, p_farms jsonb default '[]'::jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
    v_project_id uuid;
begin
    insert into public.projects (
        organization_id, name, code, status, description, start_date, end_date,
        reference_year, adoption_incentive, performance_incentive, notes, verifier_id
    )
    select r.organization_id, r.name, nullif(btrim(r.code), ''), coalesce(r.status, 'planned'),
           nullif(btrim(r.description), ''), r.start_date, r.end_date,
           r.reference_year, r.adoption_incentive, r.performance_incentive, nullif(btrim(r.notes), ''), r.verifier_id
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

revoke execute on function public.create_project(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.create_project(jsonb, jsonb, jsonb) to authenticated;

comment on function public.create_project(jsonb, jsonb, jsonb) is
    'Creates a project with its partners and farms, either list possibly empty. Runs as the caller (RLS and column grants).';
