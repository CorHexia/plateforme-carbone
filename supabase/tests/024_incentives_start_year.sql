-- A project's first counted year (20261129001000): the years before it are
-- preparation, so they earn no adoption incentive; a practice's default
-- duration counts from it; the partner portal hands it over.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'manager'  then 'a0000000-0000-4000-8000-000000000002'
        when 'advisor'  then 'a0000000-0000-4000-8000-000000000003'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'partner'  then 'e1000000-0000-4000-8000-000000000001'
        when 'project'  then 'e2000000-0000-4000-8000-000000000001'
        when 'other'    then 'e2000000-0000-4000-8000-000000000002'
    end::uuid
$$;

-- A password-and-code (aal2) token of a live session, as the second-factor rule
-- (20261126120000) requires: the session row is the user's own id.
create function test.become(p_name text) returns void
language plpgsql security definer as $$
begin
    if exists (select 1 from auth.users u where u.id = test.id(p_name)) then
        insert into auth.sessions (id, user_id, created_at) values (test.id(p_name), test.id(p_name), now())
        on conflict (id) do nothing;
    end if;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal2', 'session_id', test.id(p_name))::text,
        true
    );
end
$$;

-- Owner rights: read whoever the current user is.
create function test.practice(p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id('org_a') and code = p_code
$$;

create function test.eligible(p_practice uuid, p_year integer) returns text
language sql stable security definer as $$
    select adoption_eligible from public.farm_practice_years where farm_practice_id = p_practice and year = p_year
$$;

create function test.duration(p_practice uuid) returns integer
language sql stable security definer as $$
    select duration_years from public.farm_practices where id = p_practice
$$;

create function test.total(p_practice uuid) returns numeric
language sql stable security definer as $$
    select estimated_total_t from public.farm_practices where id = p_practice
$$;

-- The farm's practice of that code, whatever its project.
create function test.fp(p_code text) returns uuid
language sql stable security definer as $$
    select fp.id from public.farm_practices fp
    where fp.farm_id = test.id('f1') and fp.practice_id = test.practice(p_code)
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['manager', 'advisor']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor');
insert into public.producers (id, organization_id, kind, first_name, last_name)
values (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name, production_types) values (test.id('f1'), test.id('p1'), 'Ferme Test', array['dairy']);
insert into public.partners (id, organization_id, name) values (test.id('partner'), test.id('org_a'), 'Laiterie du Nord');
-- Signed in October 2026, over in March 2032: 2026 … 2032 are seven calendar years.
insert into public.projects (id, organization_id, name, start_date, end_date, adoption_incentive, performance_incentive)
values (test.id('project'), test.id('org_a'), 'Lait bas carbone', '2026-10-01', '2032-03-31', 1000, 10000),
       (test.id('other'), test.id('org_a'), 'Projet 2030-2034', '2030-01-01', '2034-12-31', 1000, 10000);
insert into public.project_partners (project_id, partner_id) values (test.id('project'), test.id('partner')), (test.id('other'), test.id('partner'));
insert into public.project_farms (project_id, farm_id) values (test.id('project'), test.id('f1')), (test.id('other'), test.id('f1'));

-- Before the year is set: the project counts from the year it starts ---------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_default uuid;
    v_typed uuid;
    v_later uuid;
begin
    -- As the form fills them: planned with the project (2026), to its end (7 years).
    insert into public.farm_practices (farm_id, practice_id, project_id, planned_year, implemented_year, duration_years, estimated_reduction_t)
    values (test.id('f1'), test.practice('A1'), test.id('project'), 2026, 2027, 7, 100)
    returning id into v_default;
    -- A duration someone typed (4 years, not the default 7), for a practice in place since 2025.
    insert into public.farm_practices (farm_id, practice_id, project_id, planned_year, implemented_year, duration_years, estimated_reduction_t)
    values (test.id('f1'), test.practice('A3'), test.id('project'), 2025, 2025, 4, 25)
    returning id into v_typed;
    -- Planned later than the project counts: 2030 → 2032 = 3 years by default.
    insert into public.farm_practices (farm_id, practice_id, project_id, planned_year, duration_years, estimated_reduction_t)
    values (test.id('f1'), test.practice('A6'), test.id('project'), 2030, 3, 10)
    returning id into v_later;

    insert into public.farm_practice_years (farm_practice_id, year, reduction_t, proof_received, advisor_verified)
    values (v_default, 2027, 100, 'yes', 'yes'), (v_default, 2028, 100, 'yes', 'yes'), (v_default, 2029, 100, 'pending', 'pending');
    assert test.eligible(v_default, 2027) = 'yes' and test.eligible(v_default, 2028) = 'yes' and test.eligible(v_default, 2029) = 'pending',
        'without a first counted year, the project counts from the year it starts';

    -- A year before the project starts earns nothing from it.
    insert into public.farm_practice_years (farm_practice_id, year, proof_received, advisor_verified) values (v_typed, 2025, 'yes', 'yes');
    assert test.eligible(v_typed, 2025) = 'na', 'a year before the project starts is NA';
    delete from public.farm_practice_years where farm_practice_id = v_typed;

    begin
        update public.projects set incentives_start_year = 2028 where id = test.id('project');
        if found then raise exception 'an advisor changed the project''s first counted year'; end if;
    exception when insufficient_privilege then null;
    end;
end
$$;
reset role;

-- The year is set: 2026 and 2027 become preparation years ---------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_default uuid := test.fp('A1');
    v_typed uuid := test.fp('A3');
    v_later uuid := test.fp('A6');
begin
    begin
        update public.projects set incentives_start_year = 2025 where id = test.id('project');
        raise exception 'a first counted year before the project starts was accepted';
    exception when check_violation then null;
    end;
    begin
        update public.projects set incentives_start_year = 2033 where id = test.id('project');
        raise exception 'a first counted year after the project ends was accepted';
    exception when check_violation then null;
    end;

    update public.projects set incentives_start_year = 2028 where id = test.id('project');

    assert test.eligible(v_default, 2027) = 'na', '2027 is a preparation year: NA, whatever its proof';
    assert test.eligible(v_default, 2028) = 'yes', '2028, the first counted year, keeps its eligibility';
    assert test.eligible(v_default, 2029) = 'pending', 'the later years are untouched';

    assert test.duration(v_default) = 5, 'a default duration follows: 2028 → 2032 = 5 years (was 7)';
    assert test.total(v_default) = 500, 'so does the estimated total: 100 t × 5 years';
    assert test.duration(v_typed) = 4, 'a typed duration stays';
    assert test.duration(v_later) = 3, 'a practice planned after the first counted year is unchanged';

    -- The project is extended by a year: default durations follow, typed ones stay.
    update public.projects set end_date = '2033-03-31' where id = test.id('project');
    assert test.duration(v_default) = 6 and test.duration(v_later) = 4, 'default durations run to the new end';
    assert test.duration(v_typed) = 4, 'a typed duration still stays';
    update public.projects set end_date = '2032-03-31' where id = test.id('project');
    assert test.duration(v_default) = 5 and test.duration(v_later) = 3, 'and come back with it';

    begin
        update public.projects set start_date = '2029-01-01' where id = test.id('project');
        raise exception 'the project now starts after its first counted year';
    exception when check_violation then null;
    end;

    -- Emptied: back to the year the project starts.
    update public.projects set incentives_start_year = null where id = test.id('project');
    assert test.eligible(v_default, 2027) = 'yes', 'without the year, 2027 counts again';
    assert test.duration(v_default) = 7 and test.total(v_default) = 700, 'and the default duration is the whole project again';
    update public.projects set incentives_start_year = 2028 where id = test.id('project');
    assert test.eligible(v_default, 2027) = 'na' and test.duration(v_default) = 5, 'set again';
    raise notice 'ok: the years before the first counted year are NA, default durations follow';
end
$$;
reset role;

-- Follow-up entered afterwards, and a practice changing project ---------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_default uuid := test.fp('A1');
begin
    update public.farm_practice_years set proof_received = 'yes', advisor_verified = 'yes'
    where farm_practice_id = v_default and year = 2027;
    assert test.eligible(v_default, 2027) = 'na', 'a preparation year stays NA when its follow-up is edited';
    update public.farm_practice_years set proof_received = 'yes', advisor_verified = 'yes'
    where farm_practice_id = v_default and year = 2029;
    assert test.eligible(v_default, 2029) = 'yes', 'a counted year becomes eligible as before';

    -- Filed under a project that starts in 2030: 2028 and 2029 no longer count.
    update public.farm_practices set project_id = test.id('other') where id = v_default;
    assert test.eligible(v_default, 2028) = 'na' and test.eligible(v_default, 2029) = 'na', 'the years follow the practice''s new project';
    update public.farm_practices set project_id = null where id = v_default;
    assert test.eligible(v_default, 2027) = 'yes' and test.eligible(v_default, 2029) = 'yes', 'outside any project, every year in place counts';
    update public.farm_practices set project_id = test.id('project') where id = v_default;
    assert test.eligible(v_default, 2027) = 'na' and test.eligible(v_default, 2028) = 'yes', 'back in its project';
    raise notice 'ok: follow-up and project changes keep the rule';
end
$$;
reset role;

-- The partner portal ---------------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal(test.id('partner'));
    v_project jsonb;
    v_practice jsonb;
begin
    select p into v_project from jsonb_array_elements(v_portal -> 'projects') p where p ->> 'id' = test.id('project')::text;
    assert (v_project ->> 'incentives_start_year')::integer = 2028, 'the portal''s project carries its first counted year';
    select p into v_project from jsonb_array_elements(v_portal -> 'projects') p where p ->> 'id' = test.id('other')::text;
    assert v_project ? 'incentives_start_year' and v_project ->> 'incentives_start_year' is null, 'empty for a project without one';
    select p into v_practice from jsonb_array_elements(v_portal -> 'practices') p where p ->> 'project_id' = test.id('project')::text limit 1;
    assert (v_practice -> 'project' ->> 'incentives_start_year')::integer = 2028, 'and so does each practice''s project';
    raise notice 'ok: the partner portal hands the first counted year over';
end
$$;
reset role;

rollback;
