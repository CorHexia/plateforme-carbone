-- Partner users: they read none of the program's tables (their portal comes
-- from public.partner_portal(), test 011) and change nothing. The team keeps
-- its view. Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a0000000-0000-4000-8000-000000000001'
        when 'viewer'   then 'a0000000-0000-4000-8000-000000000004'
        when 'puser'    then 'a0000000-0000-4000-8000-000000000007'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'p3'       then 'c0000000-0000-4000-8000-000000000003'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f1b'      then 'd0000000-0000-4000-8000-000000000011'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'f3'       then 'd0000000-0000-4000-8000-000000000003'
        when 'P'        then 'e1000000-0000-4000-8000-000000000001'
        when 'Q'        then 'e1000000-0000-4000-8000-000000000002'
        when 'R'        then 'e1000000-0000-4000-8000-000000000003'
        when 'B'        then 'e1000000-0000-4000-8000-000000000009'
        when 'X'        then 'e2000000-0000-4000-8000-000000000001'
        when 'Y'        then 'e2000000-0000-4000-8000-000000000002'
        when 'fpX'      then 'e3000000-0000-4000-8000-000000000001'
        when 'fpFree'   then 'e3000000-0000-4000-8000-000000000002'
        when 'fpY'      then 'e3000000-0000-4000-8000-000000000003'
        when 'dX'       then 'e4000000-0000-4000-8000-000000000001'
        when 'dFree'    then 'e4000000-0000-4000-8000-000000000002'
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

create function test.practice(p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id('org_a') and code = p_code
$$;

create function test.file(p_producer text, p_document text, p_name text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/producers/' || test.id(p_producer)::text || '/' || test.id(p_document)::text || '/' || p_name
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------
-- Project X: partners P and Q, farm f1 (p1's first farm; f1b, its second, is not
-- enrolled). Project Y: partners Q and R, farm f2 (p2). p3 takes part in
-- nothing. The partner user represents P.

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'viewer', 'puser']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');

insert into public.partners (id, organization_id, name) values
    (test.id('P'), test.id('org_a'), 'Laiterie P'),
    (test.id('Q'), test.id('org_a'), 'Vérificateur Q'),
    (test.id('R'), test.id('org_a'), 'Fonds R'),
    (test.id('B'), test.id('org_b'), 'Partenaire B');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));

insert into public.producers (id, organization_id, kind, first_name, last_name, avatar_path) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test', null),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy', null),
    (test.id('p3'), test.id('org_a'), 'individual', 'Ana', 'Côté', null);
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Test'),
    (test.id('f1b'), test.id('p1'), 'Ferme Test, site 2'),
    (test.id('f2'), test.id('p2'), 'Ferme Roy'),
    (test.id('f3'), test.id('p3'), 'Ferme Côté');

insert into public.projects (id, organization_id, name) values
    (test.id('X'), test.id('org_a'), 'Projet X'),
    (test.id('Y'), test.id('org_a'), 'Projet Y');
insert into public.project_partners (project_id, partner_id) values
    (test.id('X'), test.id('P')), (test.id('X'), test.id('Q')),
    (test.id('Y'), test.id('Q')), (test.id('Y'), test.id('R'));
insert into public.project_farms (project_id, farm_id) values
    (test.id('X'), test.id('f1')), (test.id('Y'), test.id('f2'));

insert into public.farm_practices (id, farm_id, practice_id, project_id, estimated_reduction_t, duration_years) values
    (test.id('fpX'), test.id('f1'), test.practice('A1'), test.id('X'), 50, 5),
    (test.id('fpFree'), test.id('f1'), test.practice('V6'), null, 10, 2),
    (test.id('fpY'), test.id('f2'), test.practice('A3'), test.id('Y'), 25, 4);
insert into public.farm_practice_years (farm_practice_id, year, reduction_t, advisor_verified) values
    (test.id('fpX'), 2027, 50, 'yes'), (test.id('fpFree'), 2027, 10, 'yes'), (test.id('fpY'), 2027, 25, 'yes');
insert into public.farm_practice_notes (farm_practice_id, body) values (test.id('fpX'), 'Note interne');
insert into public.farm_carbon_assessments (farm_id, kind, year, total_t_co2e) values
    (test.id('f1'), 'reference', 2026, 1791), (test.id('f2'), 'reference', 2026, 900);
insert into public.livestock_inventories (farm_id, year, category_code, head_count) values (test.id('f1'), 2026, 'dairy_cattle', 80);
insert into public.calendar_events (organization_id, title, starts_at, ends_at)
values (test.id('org_a'), 'Visite', now(), now() + interval '1 hour');

insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.file('p1', 'dX', 'preuve.pdf'), '{"size": 1000, "mimetype": "application/pdf"}'),
    ('private', test.file('p1', 'dFree', 'analyse.pdf'), '{"size": 1000, "mimetype": "application/pdf"}'),
    ('private', test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/avatar/p.jpg', '{"size": 10, "mimetype": "image/jpeg"}'),
    ('private', test.id('org_a')::text || '/producers/' || test.id('p2')::text || '/avatar/p.jpg', '{"size": 10, "mimetype": "image/jpeg"}');
insert into public.documents (id, producer_id, farm_practice_id, title, file_path, file_name) values
    (test.id('dX'), test.id('p1'), test.id('fpX'), 'Preuve A1', test.file('p1', 'dX', 'preuve.pdf'), 'preuve.pdf'),
    (test.id('dFree'), test.id('p1'), null, 'Analyse de sol', test.file('p1', 'dFree', 'analyse.pdf'), 'analyse.pdf');

-- What a partner user reads directly: nothing of the program ----------------------------
-- Their portal comes from public.partner_portal() (test 011); the tables
-- themselves, with the team's notes and the producers' details, stay closed.

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.projects) = 0, 'no project row';
    assert (select count(*) from public.project_partners) = 0, 'no project partner';
    assert (select count(*) from public.partners) = 0, 'no partner row, not even their own (it carries the team''s notes)';
    assert (select count(*) from public.project_farms) = 0, 'no enrollment';
    assert (select count(*) from public.producers) = 0, 'no producer row (address, phone, e-mail, notes)';
    assert (select count(*) from public.farms) = 0, 'no farm row';
    assert (select count(*) from public.farm_practices) = 0, 'no practice row';
    assert (select count(*) from public.farm_practice_years) = 0, 'no follow-up row (it carries notes)';
    assert (select count(*) from public.farm_carbon_assessments) = 0, 'no assessment row';
    assert (select count(*) from public.documents) = 0, 'no document row';
    assert (select count(*) from public.document_versions) = 0, 'no version row';
    assert (select count(*) from public.practices) = 0, 'no catalogue row';

    assert (select count(*) from public.farm_practice_notes) = 0, 'no internal notes';
    assert (select count(*) from public.livestock_inventories) = 0, 'no livestock';
    assert (select count(*) from public.calendar_events) = 0, 'no calendar table (their invitations come with the portal)';
    assert (select count(*) from public.audit_log) = 0, 'no history';
    assert (select count(*) from public.producer_assignments) = 0, 'no assignments';
    assert (select array_agg(user_id) from public.memberships) = array[test.id('puser')], 'only their own membership';
    assert (select array_agg(id) from public.profiles) = array[test.id('puser')], 'only their own profile';

    assert (public.dashboard_summary() ->> 'producers_total')::int = 0, 'the team''s overview counts nothing for them';
    assert (select count(*) from public.search_producers('')) = 0, 'the producer search finds nothing';
    assert (public.my_access() -> 'memberships' -> 0 ->> 'partner_id')::uuid = test.id('P'), 'the app learns the partner';
    assert public.my_access() -> 'memberships' -> 0 ->> 'partner_name' = 'Laiterie P', 'and its name';

    assert not authz.can_read_project_object(test.file('p1', 'dX', 'preuve.pdf')), 'no file that was not shared with them';
    assert not authz.can_read_project_object(test.file('p1', 'dFree', 'analyse.pdf')), 'nor another document of the producer';
    assert authz.can_read_project_object(test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/avatar/p.jpg'),
        'the enrolled producer''s picture';
    assert not authz.can_read_project_object(test.id('org_a')::text || '/producers/' || test.id('p2')::text || '/avatar/p.jpg'),
        'not another producer''s picture';
    assert not authz.can_access_producer_object(test.file('p1', 'dFree', 'analyse.pdf'), false), 'the team''s file rule still says no';
    assert authz.can_access_partner_object(test.id('org_a')::text || '/partners/' || test.id('Q')::text || '/logo/q.png', false),
        'a co-partner''s logo';
    assert not authz.can_access_partner_object(test.id('org_a')::text || '/partners/' || test.id('R')::text || '/logo/r.png', false),
        'not the logo of a partner outside their projects';

    raise notice 'ok: a partner user reads none of the program''s tables, only their portal';
end
$$;
reset role;

-- ... and changes nothing ---------------------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.producers set notes = 'x' where id = test.id('p1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a partner user cannot edit a producer';
    update public.farm_practices set status = 'verified' where id = test.id('fpX');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor a practice';
    update public.projects set name = 'x' where id = test.id('X');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor the project';
    begin
        insert into public.farm_practice_years (farm_practice_id, year) values (test.id('fpX'), 2028);
        raise exception 'a partner user recorded a follow-up';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.farm_practice_notes (farm_practice_id, body) values (test.id('fpX'), 'x');
        raise exception 'a partner user wrote a note';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.create_project(
            jsonb_build_object('organization_id', test.id('org_a'), 'name', 'x'),
            jsonb_build_array(jsonb_build_object('partner_id', test.id('P'))),
            jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'))));
        raise exception 'a partner user created a project';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.calendar_events (organization_id, title, starts_at, ends_at)
        values (test.id('org_a'), 'x', now(), now());
        raise exception 'a partner user created an event';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: partner users change nothing';
end
$$;
reset role;

-- The team keeps its view -----------------------------------------------------------------------

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.projects) = 2, 'a viewer sees every project';
    assert (select count(*) from public.partners) = 3, 'every partner of the organization';
    assert (select count(*) from public.producers) = 3, 'every producer';
    assert (select count(*) from public.calendar_events) = 1, 'the calendar';
    assert (select count(*) from public.memberships) = 3, 'the team, partner users included';
    assert (select count(*) from public.profiles) = 3, 'and their names';
    assert (select count(*) from public.farm_practice_notes) = 1, 'the notes';
    assert not authz.can_read_project_object(test.file('p1', 'dX', 'preuve.pdf')), 'the partner rule does not apply to them';
    raise notice 'ok: the team keeps its view of the organization';
end
$$;
reset role;

-- Managing partner users -----------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
begin
    begin
        perform public.add_member(test.id('org_a'), 'sans@example.com', 'Sans partenaire', 'partner', 'temporary-pass');
        raise exception 'a partner user without a partner was added';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.add_member(test.id('org_a'), 'mix@example.com', 'Mélange', 'viewer', 'temporary-pass', test.id('P'));
        raise exception 'a viewer was tied to a partner';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.add_member(test.id('org_a'), 'ailleurs@example.com', 'Ailleurs', 'partner', 'temporary-pass', test.id('B'));
        raise exception 'a partner of another organization was accepted';
    exception when check_violation then null;
    end;

    v_result := public.add_member(test.id('org_a'), 'Verif@Example.com', 'Vérificatrice', 'partner', 'temporary-pass', test.id('Q'));
    assert (v_result ->> 'created')::boolean, 'the partner user''s account is created';
    assert (select partner_id from public.memberships where user_id = (v_result ->> 'user_id')::uuid) = test.id('Q'),
        'tied to their partner';

    begin
        update public.memberships set role = 'viewer' where user_id = (v_result ->> 'user_id')::uuid;
        raise exception 'a membership kept its partner without the partner role';
    exception when check_violation then null;
    end;
    update public.memberships set role = 'viewer', partner_id = null where user_id = (v_result ->> 'user_id')::uuid;

    begin
        delete from public.partners where id = test.id('P');
        raise exception 'a partner with users was deleted';
    exception when foreign_key_violation then null;
    end;
    raise notice 'ok: admins add partner users, each tied to one partner';
end
$$;
reset role;

-- A disabled partner user reads nothing ------------------------------------------------------------

update public.memberships set status = 'disabled' where user_id = test.id('puser');
do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.partner_portal();
        raise exception 'a disabled partner user opened their portal';
    exception when insufficient_privilege then null;
    end;
    assert not authz.can_read_project_object(test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/avatar/p.jpg'),
        'nor a picture';
    raise notice 'ok: disabling a partner user ends their access';
end
$$;
reset role;

rollback;
