-- Projects without farms or partners (20261214110000): a project is saved with
-- whatever has been entered, its farms and partners come and go, the last ones
-- too, and nothing waits for the end of the transaction to refuse it. What
-- stays: who may create and change a project, a partner of the organization
-- only, the history, and what the partner portal shows. Throwaway fixtures in
-- one transaction that rolls back at the end.
begin;
-- These checks build their own organization; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a0000000-0000-4000-8000-000000000001'
        when 'manager'  then 'a0000000-0000-4000-8000-000000000002'
        when 'advisor'  then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'   then 'a0000000-0000-4000-8000-000000000004'
        when 'puser'    then 'a0000000-0000-4000-8000-000000000005'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'P'        then 'e1000000-0000-4000-8000-000000000001'
        when 'Q'        then 'e1000000-0000-4000-8000-000000000002'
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

-- Read with owner rights: the rows as they are, whoever asks.
create function test.farm_rows(p_project uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.project_farms where project_id = p_project
$$;

create function test.partner_rows(p_project uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.project_partners where project_id = p_project
$$;

create function test.audited(p_table text, p_project uuid, p_action text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log
    where table_name = p_table and action = p_action
      and coalesce(new_data, old_data) ->> 'project_id' = p_project::text
$$;

create function test.practice(p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id('org_a') and code = p_code
$$;

create function test.practice_project(p_farm_practice uuid) returns uuid
language sql stable security definer as $$
    select project_id from public.farm_practices where id = p_farm_practice
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'puser']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.partners (id, organization_id, name, partner_types) values
    (test.id('P'), test.id('org_a'), 'Laiterie du Nord', array['funder', 'processor']),
    (test.id('Q'), test.id('org_a'), 'Fonds Vert', array['funder']);
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Tremblay'),
    (test.id('f2'), test.id('p2'), 'Ferme Roy');

-- Saved with whatever has been entered --------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_bare uuid;
    v_nulls uuid;
    v_empties uuid;
    v_inserted uuid;
    v_partners_only uuid;
    v_farms_only uuid;
begin
    -- The name alone: the lists may be left out.
    v_bare := public.create_project(jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Projet à bâtir'));
    assert (select status from public.projects where id = v_bare) = 'planned', 'a bare project is created, planned';
    assert test.partner_rows(v_bare) = 0 and test.farm_rows(v_bare) = 0, 'with no partner and no farm';

    v_nulls := public.create_project(jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Listes nulles'), null, null);
    v_empties := public.create_project(jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Listes vides'), '[]'::jsonb, '[]'::jsonb);
    assert test.partner_rows(v_nulls) + test.farm_rows(v_nulls) + test.partner_rows(v_empties) + test.farm_rows(v_empties) = 0,
        'null or empty lists are no list';

    v_partners_only := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Partenaires d''abord'),
        jsonb_build_array(jsonb_build_object('partner_id', test.id('P'), 'roles', jsonb_build_array('funder'))));
    assert test.partner_rows(v_partners_only) = 1 and test.farm_rows(v_partners_only) = 0, 'partners without farms';

    v_farms_only := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Fermes d''abord'),
        '[]'::jsonb,
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'), 'enrolled_on', '2027-01-15')));
    assert test.partner_rows(v_farms_only) = 0 and test.farm_rows(v_farms_only) = 1, 'farms without partners';

    -- Straight into the table, as the API would.
    insert into public.projects (organization_id, name) values (test.id('org_a'), 'Inséré seul') returning id into v_inserted;

    -- Nothing is left to refuse them when the transaction ends.
    set constraints all immediate;
    set constraints all deferred;
    assert (select count(*) from public.projects) = 6, 'all six are kept';

    perform set_config('test.bare', v_bare::text, true);
    perform set_config('test.partners_only', v_partners_only::text, true);
    perform set_config('test.farms_only', v_farms_only::text, true);
    raise notice 'ok: a project is saved without farms, without partners, or without either';
end
$$;
reset role;

-- Farms and partners come and go, the last ones too -------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_project uuid := current_setting('test.bare')::uuid;
    v_practice uuid;
    v_rows integer;
begin
    insert into public.project_farms (project_id, farm_id) values (v_project, test.id('f2'));
    insert into public.project_partners (project_id, partner_id, roles) values (v_project, test.id('Q'), array['funder']);
    assert test.farm_rows(v_project) = 1 and test.partner_rows(v_project) = 1, 'a bare project takes a farm and a partner on later';
    assert (select producer_id from public.project_farms where project_id = v_project) = test.id('p2'), 'the enrollment takes the farm''s producer';

    -- A practice under the project: when its farm leaves, the practice stays, without project.
    insert into public.farm_practices (farm_id, practice_id, project_id, estimated_reduction_t)
    values (test.id('f2'), test.practice('A1'), v_project, 12) returning id into v_practice;

    delete from public.project_farms where project_id = v_project;
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'the last farm leaves';
    delete from public.project_partners where project_id = v_project;
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'the last partner leaves';
    set constraints all immediate;
    set constraints all deferred;
    assert exists (select 1 from public.projects where id = v_project), 'the project goes on without them';
    assert test.practice_project(v_practice) is null, 'the farm''s practice stays, without project';

    assert test.audited('project_farms', v_project, 'insert') = 1 and test.audited('project_farms', v_project, 'delete') = 1,
        'the farm joining and leaving is in the history';
    assert test.audited('project_partners', v_project, 'insert') = 1 and test.audited('project_partners', v_project, 'delete') = 1,
        'and the partner too';

    -- Only a partner of the organization joins (the same organization's rule, 20261123230100).
    begin
        insert into public.project_partners (project_id, partner_id) values (v_project, gen_random_uuid());
        raise exception 'an unknown partner joined a project';
    exception when check_violation then null;
    end;

    -- Back again, and the project deleted with them.
    insert into public.project_farms (project_id, farm_id) values (v_project, test.id('f2'));
    insert into public.project_partners (project_id, partner_id) values (v_project, test.id('Q'));
    delete from public.projects where name = 'Inséré seul';
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'a project without anything is deleted';

    raise notice 'ok: farms and partners join and leave a project, the last ones too, with their history';
end
$$;
reset role;

-- The partner portal ----------------------------------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
    v_partners_only uuid := current_setting('test.partners_only')::uuid;
    v_project jsonb;
begin
    -- P takes part in one project, which has no farm yet.
    assert jsonb_array_length(v_portal -> 'projects') = 1, 'the portal shows the partner''s project only';
    v_project := v_portal -> 'projects' -> 0;
    assert v_project ->> 'id' = v_partners_only::text, 'the project without farms';
    assert v_project -> 'farms' = '[]'::jsonb, 'its farms are an empty list, not nothing';
    assert v_portal -> 'farms' = '[]'::jsonb and v_portal -> 'practices' = '[]'::jsonb, 'no farm and no practice to show';
    raise notice 'ok: a partner''s portal shows its project without farms, and no project without partners';
end
$$;
reset role;

-- Who may -----------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_project uuid := current_setting('test.farms_only')::uuid;
    v_bare uuid := current_setting('test.bare')::uuid;
    v_rows integer;
begin
    assert exists (select 1 from public.projects where id = current_setting('test.partners_only')::uuid), 'an advisor reads a project without farms';
    begin
        perform public.create_project(jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Projet de conseiller'));
        raise exception 'an advisor created a project';
    exception when insufficient_privilege then null;
    end;
    delete from public.project_farms where project_id = v_project;
    get diagnostics v_rows = row_count;
    assert v_rows = 0 and test.farm_rows(v_project) = 1, 'an advisor withdraws no farm';
    delete from public.project_partners where project_id = v_bare;
    get diagnostics v_rows = row_count;
    assert v_rows = 0 and test.partner_rows(v_bare) = 1, 'nor removes a partner';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_project uuid := current_setting('test.farms_only')::uuid;
    v_rows integer;
begin
    begin
        perform public.create_project(jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Projet de lecteur'));
        raise exception 'a viewer created a project';
    exception when insufficient_privilege then null;
    end;
    delete from public.project_farms where project_id = v_project;
    get diagnostics v_rows = row_count;
    assert v_rows = 0 and test.farm_rows(v_project) = 1, 'a viewer withdraws no farm';
    raise notice 'ok: only those who manage projects create them and change their farms and partners';
end
$$;
reset role;

rollback;
