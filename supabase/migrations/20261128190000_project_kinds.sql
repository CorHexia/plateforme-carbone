-- Two kinds of project.
--
-- Until now every project had partners (a processor, a funder, an auditor…)
-- and the database refused one without. A farm can also come on its own: a
-- "démarche volontaire", where an independent farm asks for the
-- decarbonation service itself, with no partner. projects.kind says which:
--   partnership  run with partners: it keeps at least one, as before;
--   voluntary    a démarche volontaire: it has no partner.
-- Every existing project has partners and stays a partnership.
--
-- A project changes kind through public.set_project_kind, which moves its
-- partners in the same transaction: one that becomes voluntary loses its
-- partners (their portal no longer shows it); one that takes partners on gets
-- at least one. Both rules are checked when the transaction ends, so the order
-- of the statements inside it does not matter.

alter table public.projects
    add column kind text not null default 'partnership' check (kind in ('partnership', 'voluntary'));

comment on column public.projects.kind is
    'partnership: run with partners (at least one). voluntary: a démarche volontaire, an independent farm asking for the service itself, without partner.';

grant insert (kind) on public.projects to authenticated;
grant update (kind) on public.projects to authenticated;

-- When the transaction ends: a project with partners has one at least, a
-- voluntary one none, and both have a farm. Checked when a project is created
-- and when its kind changes; the kind is read as it is then.
create or replace function private.check_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_kind text;
begin
    select p.kind into v_kind from public.projects p where p.id = new.id;
    if not found then
        return null;  -- created and deleted in the same transaction
    end if;
    if v_kind = 'partnership' and not exists (select 1 from public.project_partners where project_id = new.id) then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if v_kind = 'voluntary' and exists (select 1 from public.project_partners where project_id = new.id) then
        raise exception 'a voluntary project has no partners' using errcode = '23514';
    end if;
    if not exists (select 1 from public.project_farms where project_id = new.id) then
        raise exception 'a project needs at least one farm' using errcode = '23514';
    end if;
    return null;
end
$$;

drop trigger projects_need_members on public.projects;
create constraint trigger projects_need_members after insert or update of kind on public.projects
    deferrable initially deferred
    for each row execute function private.check_project_members();

-- A partner joins a project of its own organization, and never a voluntary
-- one. (project_producers, the other table this served, is gone since
-- 20261125100000.)
create or replace function private.prepare_project_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_kind text;
begin
    select p.organization_id, p.kind into new.organization_id, v_kind from public.projects p where p.id = new.project_id;
    if new.organization_id is null then
        raise exception 'project % does not exist', new.project_id using errcode = '23503';
    end if;
    if v_kind = 'voluntary' then
        raise exception 'a voluntary project has no partners' using errcode = '23514';
    end if;
    if not exists (select 1 from public.partners pa where pa.id = new.partner_id and pa.organization_id = new.organization_id) then
        raise exception 'partner not in this organization' using errcode = '23514';
    end if;
    return new;
end
$$;

-- Later on: the last farm, or the last partner of a project with partners,
-- cannot be removed. Cascades (the project, a producer or a farm being
-- deleted) run inside a foreign-key trigger and are let through.
create or replace function private.keep_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if pg_trigger_depth() > 1 then
        return old;
    end if;
    if tg_table_name = 'project_partners' then
        if not exists (select 1 from public.project_partners where project_id = old.project_id and id <> old.id)
           and exists (select 1 from public.projects where id = old.project_id and kind = 'partnership') then
            raise exception 'a project needs at least one partner' using errcode = '23514';
        end if;
    elsif not exists (select 1 from public.project_farms where project_id = old.project_id and id <> old.id) then
        raise exception 'a project needs at least one farm' using errcode = '23514';
    end if;
    return old;
end
$$;

-- Creating a project with its partners and farms, in one call; a voluntary
-- project comes without partners. Runs as the caller: RLS and the column
-- grants decide, as for any insert.
--   p_project:  {organization_id, name, code, kind, status, description, start_date,
--                end_date, reference_year, adoption_incentive, performance_incentive, notes}
--   p_partners: [{partner_id, roles: ['funder', 'processor']}], empty for a voluntary project
--   p_farms:    [{farm_id, enrolled_on}]
create or replace function public.create_project(p_project jsonb, p_partners jsonb, p_farms jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
    v_project_id uuid;
    v_kind text := coalesce(nullif(btrim(p_project ->> 'kind'), ''), 'partnership');
    v_partners integer := case when jsonb_typeof(p_partners) = 'array' then jsonb_array_length(p_partners) else 0 end;
begin
    if v_kind = 'voluntary' and v_partners > 0 then
        raise exception 'a voluntary project has no partners' using errcode = '23514';
    end if;
    if v_kind <> 'voluntary' and v_partners = 0 then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if jsonb_typeof(p_farms) is distinct from 'array' or jsonb_array_length(p_farms) = 0 then
        raise exception 'a project needs at least one farm' using errcode = '23514';
    end if;

    insert into public.projects (
        organization_id, name, code, kind, status, description, start_date, end_date,
        reference_year, adoption_incentive, performance_incentive, notes
    )
    select r.organization_id, r.name, nullif(btrim(r.code), ''), v_kind, coalesce(r.status, 'planned'),
           nullif(btrim(r.description), ''), r.start_date, r.end_date,
           r.reference_year, r.adoption_incentive, r.performance_incentive, nullif(btrim(r.notes), '')
    from jsonb_populate_record(null::public.projects, p_project) as r
    returning id into v_project_id;

    if v_partners > 0 then
        insert into public.project_partners (project_id, partner_id, roles)
        select distinct on (r.partner_id) v_project_id, r.partner_id, coalesce(r.roles, '{}')
        from jsonb_to_recordset(p_partners) as r (partner_id uuid, roles text[]);
    end if;

    insert into public.project_farms (project_id, farm_id, enrolled_on)
    select distinct on (r.farm_id) v_project_id, r.farm_id, r.enrolled_on
    from jsonb_to_recordset(p_farms) as r (farm_id uuid, enrolled_on date);

    return v_project_id;
end
$$;

-- Changing a project's kind, with its partners in the same transaction:
--   voluntary:   its partners leave the project;
--   partnership: p_partners join it ([{partner_id, roles}]), at least one.
-- Runs as the caller: it takes projects.manage, like any change to a project
-- and its partners, and the history records each of them.
create function public.set_project_kind(p_project_id uuid, p_kind text, p_partners jsonb default '[]'::jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
    update public.projects set kind = p_kind where id = p_project_id;
    if not found then
        raise exception 'project % not found, or not yours to change', p_project_id using errcode = '42501';
    end if;
    if p_kind = 'voluntary' then
        delete from public.project_partners where project_id = p_project_id;
    elsif jsonb_typeof(p_partners) = 'array' and jsonb_array_length(p_partners) > 0 then
        insert into public.project_partners (project_id, partner_id, roles)
        select distinct on (r.partner_id) p_project_id, r.partner_id, coalesce(r.roles, '{}')
        from jsonb_to_recordset(p_partners) as r (partner_id uuid, roles text[])
        on conflict (project_id, partner_id) do nothing;
    end if;
end
$$;

revoke execute on function public.set_project_kind(uuid, text, jsonb) from public, anon;
grant execute on function public.set_project_kind(uuid, text, jsonb) to authenticated;
