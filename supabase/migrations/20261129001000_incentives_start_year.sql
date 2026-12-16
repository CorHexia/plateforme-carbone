-- A project's first counted year.
--
-- A project often starts before its incentives do: the papers are signed the
-- first year, the plans are made the next, and only then do the practices, their
-- follow-up and the incentives start (a project from October 2026 to March 2032
-- that counts from 2028). projects.incentives_start_year is that first counted
-- year. Empty, the project counts from the year it starts, as before.
--
-- 1. The column, kept inside the project's dates.
-- 2. Adoption eligibility: a year before the first counted year is "NA",
--    whatever its proof and verification; changing the project's first counted
--    year recomputes the years of its practices.
-- 3. A practice's duration is the number of years counted in the project: one
--    still at its default (to the end of the project) follows the project when
--    its counted years change; a duration someone typed stays.
-- 4. The partner portal hands the year over with each project.

-- 1. The column -----------------------------------------------------------------------------------

alter table public.projects
    add column incentives_start_year integer
        constraint projects_incentives_start_year_check check (
            incentives_start_year is null or (
                incentives_start_year between 1990 and 2100
                and (start_date is null or incentives_start_year >= extract(year from start_date))
                and (end_date is null or incentives_start_year <= extract(year from end_date))
            )
        );

comment on column public.projects.incentives_start_year is
    'First year counted for the follow-up, the incentives and the totals; null = the year the project starts.';

grant insert (incentives_start_year), update (incentives_start_year) on public.projects to authenticated;

-- The first year a project counts: the one set on it, else the year it starts.
create function private.project_first_year(p_incentives_start_year integer, p_start_date date) returns integer
language sql immutable set search_path = '' as $$
    select coalesce(p_incentives_start_year, extract(year from p_start_date)::integer)
$$;

-- 2. Adoption eligibility -------------------------------------------------------------------------

create or replace function private.derive_adoption_eligibility() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_implemented_year integer;
    v_status text;
    v_first_year integer;
begin
    select fp.implemented_year, fp.status, private.project_first_year(p.incentives_start_year, p.start_date)
    into v_implemented_year, v_status, v_first_year
    from public.farm_practices fp
    left join public.projects p on p.id = fp.project_id
    where fp.id = new.farm_practice_id;

    new.adoption_eligible := case
        -- Before the project counts (preparation years): the incentive does not apply.
        when v_first_year is not null and new.year < v_first_year then 'na'
        -- Not in place that year (or not yet at all): the incentive does not apply.
        when v_implemented_year is not null and new.year < v_implemented_year then 'na'
        when v_implemented_year is null and v_status not in ('implemented', 'verified') then 'na'
        when new.proof_received = 'yes' and new.advisor_verified = 'yes' then 'yes'
        when new.proof_received = 'no' or new.advisor_verified = 'no' then 'no'
        else 'pending'
    end;
    return new;
end
$$;

-- 3. Durations follow the project's counted years --------------------------------------------------

-- A practice's default duration: from the year it is planned (not before the
-- project counts) to the project's last year. Null when it cannot be told.
create function private.default_practice_duration(p_first_year integer, p_last_year integer, p_planned_year integer) returns integer
language sql immutable set search_path = '' as $$
    select case
        when p_last_year is null or p_planned_year is null then null
        when p_last_year - greatest(p_planned_year, coalesce(p_first_year, p_planned_year)) + 1 between 1 and 50
            then p_last_year - greatest(p_planned_year, coalesce(p_first_year, p_planned_year)) + 1
    end
$$;

create function private.follow_project_years() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_old_first integer := private.project_first_year(old.incentives_start_year, old.start_date);
    v_new_first integer := private.project_first_year(new.incentives_start_year, new.start_date);
    v_old_last integer := extract(year from old.end_date)::integer;
    v_new_last integer := extract(year from new.end_date)::integer;
begin
    -- Durations nobody typed (still the old default) take the new default.
    update public.farm_practices fp
    set duration_years = private.default_practice_duration(v_new_first, v_new_last, fp.planned_year)
    where fp.project_id = new.id
      and fp.duration_years is not distinct from private.default_practice_duration(v_old_first, v_old_last, fp.planned_year)
      and fp.duration_years is distinct from private.default_practice_duration(v_new_first, v_new_last, fp.planned_year)
      and private.default_practice_duration(v_new_first, v_new_last, fp.planned_year) is not null;

    -- The years' eligibility depends on the first counted year.
    if v_old_first is distinct from v_new_first then
        update public.farm_practice_years y set year = y.year
        from public.farm_practices fp
        where fp.id = y.farm_practice_id and fp.project_id = new.id;
    end if;
    return null;
end
$$;

create trigger projects_follow_years after update of incentives_start_year, start_date, end_date on public.projects
    for each row
    when (old.incentives_start_year is distinct from new.incentives_start_year
          or old.start_date is distinct from new.start_date
          or old.end_date is distinct from new.end_date)
    execute function private.follow_project_years();

-- A practice moved to another project (or out of one): its years follow that project's counted years.
create function private.refresh_practice_years_on_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    update public.farm_practice_years set year = year where farm_practice_id = new.id;
    return null;
end
$$;

create trigger farm_practices_refresh_years_on_project after update of project_id on public.farm_practices
    for each row
    when (old.project_id is distinct from new.project_id)
    execute function private.refresh_practice_years_on_project();

-- 4. The partner portal ----------------------------------------------------------------------------
-- privileged.partner_portal lists each project's columns one by one: the year
-- joins them, in the projects and in each practice's project. The function is
-- patched where it stands, so whatever else it holds is kept.
do $$
declare
    v_oid oid := 'privileged.partner_portal(uuid)'::regprocedure;
    v_definition text := pg_get_functiondef(v_oid);
    v_patched text;
begin
    v_patched := replace(
        v_definition,
        $a$'reference_year', p.reference_year,$a$,
        $a$'reference_year', p.reference_year, 'incentives_start_year', p.incentives_start_year,$a$
    );
    if v_patched = v_definition then
        raise exception 'partner_portal: the projects list was not found';
    end if;
    v_definition := v_patched;
    v_patched := replace(
        v_definition,
        $a$'start_date', p.start_date, 'end_date', p.end_date),$a$,
        $a$'start_date', p.start_date, 'end_date', p.end_date, 'incentives_start_year', p.incentives_start_year),$a$
    );
    if v_patched = v_definition then
        raise exception 'partner_portal: the practice''s project was not found';
    end if;
    execute v_patched;
end
$$;
