-- No project kinds any more (20261214110000; they came with 20261128190000):
-- no projects.kind column, no public.set_project_kind, a kind sent to
-- create_project is ignored, and a project's partners join and leave like any
-- list, the last one too. Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a0000000-0000-4000-8000-000000000001'
        when 'manager'  then 'a0000000-0000-4000-8000-000000000002'
        when 'advisor'  then 'a0000000-0000-4000-8000-000000000003'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'partner1' then 'e1000000-0000-4000-8000-000000000001'
        when 'partner2' then 'e1000000-0000-4000-8000-000000000002'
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

-- The history, read with owner rights (organization-level history is for admins only).
create function test.audited(p_table text, p_record uuid, p_action text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log where table_name = p_table and record_id = p_record and action = p_action
$$;

create function test.partners_left(p_project uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log
    where table_name = 'project_partners' and action = 'delete' and old_data ->> 'project_id' = p_project::text
$$;

create function test.partner_rows(p_project uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.project_partners where project_id = p_project
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor');

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Tremblay'),
    (test.id('f2'), test.id('p2'), 'Ferme Roy');
insert into public.partners (id, organization_id, name, partner_types) values
    (test.id('partner1'), test.id('org_a'), 'Laiterie du Nord', array['funder', 'processor']),
    (test.id('partner2'), test.id('org_a'), 'Vérif Carbone', array['research']);

-- No kinds any more ------------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_was_voluntary uuid;
    v_was_partnership uuid;
begin
    assert not exists (
        select 1 from pg_attribute where attrelid = 'public.projects'::regclass and attname = 'kind' and not attisdropped
    ), 'projects have no kind column';
    assert to_regprocedure('public.set_project_kind(uuid, text, jsonb)') is null, 'set_project_kind is gone';

    -- A kind still sent (a page open on an older build) is ignored: what is entered is saved.
    v_was_voluntary := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Démarche de la ferme Tremblay', 'kind', 'voluntary'),
        jsonb_build_array(jsonb_build_object('partner_id', test.id('partner1'), 'roles', jsonb_build_array('funder'))),
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'))));
    assert test.partner_rows(v_was_voluntary) = 1, '"voluntary" no longer turns a partner away';

    v_was_partnership := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Lait carboneutre', 'kind', 'partnership'),
        '[]'::jsonb,
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f2'))));
    assert test.partner_rows(v_was_partnership) = 0, '"partnership" no longer asks for a partner';

    perform public.create_project(jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Autre genre', 'kind', 'solo'));
    assert exists (select 1 from public.projects where name = 'Autre genre'), 'an unknown kind is ignored too';

    perform set_config('test.project', v_was_partnership::text, true);
    raise notice 'ok: projects have no kind any more, and a kind sent is ignored';
end
$$;
reset role;

-- Partners come and go, with no switch ------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_project uuid := current_setting('test.project')::uuid;
    v_portal integer := jsonb_array_length(public.partner_portal(test.id('partner2')) -> 'projects');
begin
    insert into public.project_partners (project_id, partner_id, roles) values (v_project, test.id('partner2'), array['research']);
    assert test.partner_rows(v_project) = 1, 'a project without partners takes one on';
    assert jsonb_array_length(public.partner_portal(test.id('partner2')) -> 'projects') = v_portal + 1, 'the partner''s portal shows it';

    delete from public.project_partners where project_id = v_project;
    assert test.partner_rows(v_project) = 0, 'and lets its last one go';
    assert (select count(*) from public.project_farms where project_id = v_project) = 1, 'its farm stays';
    assert jsonb_array_length(public.partner_portal(test.id('partner2')) -> 'projects') = v_portal, 'the partner''s portal no longer shows it';
    assert test.partners_left(v_project) = 1, 'the partner leaving is in the history';
    assert test.audited('projects', v_project, 'update') = 0, 'the project itself did not change';

    raise notice 'ok: partners join and leave a project as they come, the last one too';
end
$$;
reset role;

-- Who may change a project's partners -------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_project uuid := current_setting('test.project')::uuid;
    v_rows integer;
begin
    begin
        insert into public.project_partners (project_id, partner_id) values (v_project, test.id('partner1'));
        raise exception 'an advisor added a partner to a project';
    exception when insufficient_privilege then null;
    end;
    delete from public.project_partners where partner_id = test.id('partner1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an advisor removes no partner';
    raise notice 'ok: only those who manage projects change their partners';
end
$$;
reset role;

rollback;
