-- A partner sees what is running (migration 20261130140100).
--
-- Pinned here:
--   * a farm that withdrew from a project leaves the partner's portal with its
--     producer, its practices in that project, its assessments (those recorded
--     afterwards too), its shared documents and their files; the team still
--     sees all of it, and the team's preview shows what the partner sees;
--   * a farm that withdrew from one project stays through another it is still
--     in: only the practices of the project it left go;
--   * a cancelled project leaves the portal with its own documents, and its
--     other partners' logos are no longer the partner's to read; a partner whose
--     only project is cancelled has an empty portal;
--   * a completed project and a completed enrollment stay;
--   * enrolled again, the farm comes back.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'  then 'a2800000-0000-4000-8000-000000000001'
        when 'puser'  then 'a2800000-0000-4000-8000-000000000002'
        when 'quser'  then 'a2800000-0000-4000-8000-000000000003'
        when 'org_a'  then 'b2800000-0000-4000-8000-000000000001'
        when 'p1'     then 'c2800000-0000-4000-8000-000000000001'
        when 'p2'     then 'c2800000-0000-4000-8000-000000000002'
        when 'p3'     then 'c2800000-0000-4000-8000-000000000003'
        when 'f1'     then 'd2800000-0000-4000-8000-000000000001'
        when 'f2'     then 'd2800000-0000-4000-8000-000000000002'
        when 'f3'     then 'd2800000-0000-4000-8000-000000000003'
        when 'P'      then 'e1280000-0000-4000-8000-000000000001'
        when 'Q'      then 'e1280000-0000-4000-8000-000000000002'
        when 'X'      then 'e2280000-0000-4000-8000-000000000001'
        when 'Y'      then 'e2280000-0000-4000-8000-000000000002'
        when 'Z'      then 'e2280000-0000-4000-8000-000000000003'
        when 'fpX1'   then 'e3280000-0000-4000-8000-000000000001'
        when 'fpX2'   then 'e3280000-0000-4000-8000-000000000002'
        when 'fpY1'   then 'e3280000-0000-4000-8000-000000000003'
        when 'fpZ3'   then 'e3280000-0000-4000-8000-000000000004'
        when 'd1'     then 'e4280000-0000-4000-8000-000000000001'
        when 'd2'     then 'e4280000-0000-4000-8000-000000000002'
        when 'dX'     then 'e4280000-0000-4000-8000-000000000003'
    end::uuid
$$;

create function test.become(p_name text) returns void
language plpgsql security definer as $$
begin
    insert into auth.sessions (id, user_id, created_at) values (test.id(p_name), test.id(p_name), now())
    on conflict (id) do nothing;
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

-- Where each test file is kept.
create function test.file(p_name text) returns text
language sql immutable as $$
    select test.id('org_a')::text || case p_name
        when 'd1'    then '/producers/' || test.id('p1') || '/' || test.id('d1') || '/preuve.pdf'
        when 'd2'    then '/producers/' || test.id('p2') || '/' || test.id('d2') || '/preuve.pdf'
        when 'dX'    then '/documents/' || test.id('dX') || '/plan.pdf'
        when 'av2'   then '/producers/' || test.id('p2') || '/avatar/photo.jpg'
        when 'logoP' then '/partners/' || test.id('P') || '/logo/p.png'
        when 'logoQ' then '/partners/' || test.id('Q') || '/logo/q.png'
    end
$$;

-- The ids of a list in the portal, sorted.
create function test.ids(p_portal jsonb, p_list text) returns uuid[]
language sql immutable as $$
    select coalesce(array_agg((item ->> 'id')::uuid order by item ->> 'id'), '{}')
    from jsonb_array_elements(p_portal -> p_list) as item
$$;

create function test.sorted(variadic p_names text[]) returns uuid[]
language sql immutable as $$
    select coalesce(array_agg(test.id(name) order by test.id(name)::text), '{}') from unnest(p_names) as name
$$;

-- The test files the caller can open (the storage rules decide), by their short names.
create function test.opens() returns text
language sql stable as $$
    select coalesce(string_agg(f.name, ' ' order by f.name), '')
    from unnest(array['av2', 'd1', 'd2', 'dX', 'logoP', 'logoQ']) as f (name)
    where exists (select 1 from storage.objects o where o.bucket_id = 'private' and o.name = test.file(f.name))
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------
-- Project X: partners P and Q, farms f1 (producer p1) and f2 (producer p2).
-- Project Y: partner P, farm f1 again. Project Z: partner P, farm f3 (producer p3).

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['admin', 'puser', 'quser']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.partners (id, organization_id, name) values
    (test.id('P'), test.id('org_a'), 'Laiterie P'), (test.id('Q'), test.id('org_a'), 'Fonds Q');
insert into public.memberships (organization_id, user_id, role) values (test.id('org_a'), test.id('admin'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P')),
    (test.id('org_a'), test.id('quser'), 'partner', test.id('Q'));

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Un'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Deux'),
    (test.id('p3'), test.id('org_a'), 'individual', 'Anne', 'Trois');
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Un'), (test.id('f2'), test.id('p2'), 'Ferme Deux'), (test.id('f3'), test.id('p3'), 'Ferme Trois');

insert into public.projects (id, organization_id, name, code, start_date, end_date) values
    (test.id('X'), test.id('org_a'), 'Projet X', 'PX', '2027-01-01', '2031-12-31'),
    (test.id('Y'), test.id('org_a'), 'Projet Y', 'PY', '2027-01-01', '2031-12-31'),
    (test.id('Z'), test.id('org_a'), 'Projet Z', 'PZ', '2022-01-01', '2025-12-31');
insert into public.project_partners (project_id, partner_id, roles) values
    (test.id('X'), test.id('P'), '{}'), (test.id('X'), test.id('Q'), '{}'),
    (test.id('Y'), test.id('P'), '{}'), (test.id('Z'), test.id('P'), '{}');
insert into public.project_farms (project_id, farm_id) values
    (test.id('X'), test.id('f1')), (test.id('X'), test.id('f2')),
    (test.id('Y'), test.id('f1')), (test.id('Z'), test.id('f3'));
-- A project that ran its course, and the farm that completed it.
update public.projects set status = 'completed' where id = test.id('Z');
update public.project_farms set status = 'completed' where project_id = test.id('Z');

insert into public.farm_practices (id, farm_id, practice_id, project_id, estimated_reduction_t, duration_years) values
    (test.id('fpX1'), test.id('f1'), test.practice('A1'), test.id('X'), 50, 5),
    (test.id('fpX2'), test.id('f2'), test.practice('A1'), test.id('X'), 25, 5),
    (test.id('fpY1'), test.id('f1'), test.practice('A3'), test.id('Y'), 10, 5),
    (test.id('fpZ3'), test.id('f3'), test.practice('A1'), test.id('Z'), 5, 4);
insert into public.farm_carbon_assessments (farm_id, kind, year, total_t_co2e) values
    (test.id('f1'), 'reference', 2026, 1000), (test.id('f2'), 'reference', 2026, 2000), (test.id('f3'), 'reference', 2021, 3000);

insert into storage.objects (bucket_id, name, metadata)
select 'private', test.file(f.name), '{"size": 10, "mimetype": "application/pdf"}'
from unnest(array['av2', 'd1', 'd2', 'dX', 'logoP', 'logoQ']) as f (name);
insert into public.documents (id, producer_id, farm_id, title, category, file_path, file_name) values
    (test.id('d1'), test.id('p1'), test.id('f1'), 'Preuve Un', 'proof', test.file('d1'), 'preuve.pdf'),
    (test.id('d2'), test.id('p2'), test.id('f2'), 'Preuve Deux', 'proof', test.file('d2'), 'preuve.pdf');
insert into public.documents (id, project_id, title, category, file_path, file_name) values
    (test.id('dX'), test.id('X'), 'Plan du projet X', 'report', test.file('dX'), 'plan.pdf');
insert into public.document_shares (document_id, partner_id) values
    (test.id('d1'), test.id('P')), (test.id('d2'), test.id('P')), (test.id('dX'), test.id('P'));
update public.producers set avatar_path = test.file('av2') where id = test.id('p2');
update public.partners set logo_path = test.file('logoP') where id = test.id('P');
update public.partners set logo_path = test.file('logoQ') where id = test.id('Q');

-- Everything running: the starting point --------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert test.ids(v_portal, 'projects') = test.sorted('X', 'Y', 'Z'), 'the three projects';
    assert test.ids(v_portal, 'farms') = test.sorted('f1', 'f2', 'f3'), 'their farms';
    assert test.ids(v_portal, 'producers') = test.sorted('p1', 'p2', 'p3'), 'their producers';
    assert test.ids(v_portal, 'practices') = test.sorted('fpX1', 'fpX2', 'fpY1', 'fpZ3'), 'the practices followed in them';
    assert jsonb_array_length(v_portal -> 'assessments') = 3, 'the farms'' assessments';
    assert test.ids(v_portal, 'documents') = test.sorted('d1', 'd2', 'dX'), 'the shared documents';
    assert test.opens() = 'av2 d1 d2 dX logoP logoQ', 'and the files: ' || test.opens();
    raise notice 'ok: with everything running, the partner has its three projects, their farms, practices, assessments and files';
end
$$;
reset role;

-- A farm withdraws from the project ---------------------------------------------------------------

update public.project_farms set status = 'withdrawn' where project_id = test.id('X') and farm_id = test.id('f2');
-- Its next assessment is recorded after it left.
insert into public.farm_carbon_assessments (farm_id, kind, year, total_t_co2e) values (test.id('f2'), 'follow_up', 2029, 1800);

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
    v_project jsonb;
begin
    assert test.ids(v_portal, 'projects') = test.sorted('X', 'Y', 'Z'), 'the project itself stays';
    assert test.ids(v_portal, 'farms') = test.sorted('f1', 'f3'), 'the farm that withdrew is gone';
    assert test.ids(v_portal, 'producers') = test.sorted('p1', 'p3'), 'and its producer';
    assert test.ids(v_portal, 'practices') = test.sorted('fpX1', 'fpY1', 'fpZ3'), 'and its practice in the project';
    assert not exists (select 1 from jsonb_array_elements(v_portal -> 'assessments') a where a ->> 'farm_id' = test.id('f2')::text),
        'and its assessments, the one recorded afterwards included';
    assert test.ids(v_portal, 'documents') = test.sorted('d1', 'dX'), 'and the documents shared about it';
    select item into v_project from jsonb_array_elements(v_portal -> 'projects') item where item ->> 'id' = test.id('X')::text;
    assert (select array_agg(f ->> 'farm_id') from jsonb_array_elements(v_project -> 'farms') f) = array[test.id('f1')::text],
        'the project lists the farm that is still in it';
    assert v_portal::text !~ ('Ferme Deux|Deux|' || test.id('f2') || '|' || test.id('p2')), 'nothing names the farm or its producer any more';

    assert test.opens() = 'd1 dX logoP logoQ', 'its files and its producer''s picture are closed: ' || test.opens();
    assert not test.id('f2') = any (authz.partner_farms()) and not test.id('p2') = any (authz.partner_producers())
       and not test.id('d2') = any (authz.partner_documents()), 'the rules behind the files agree';
    raise notice 'ok: a farm that withdrew leaves the portal with its producer, practices, assessments, documents and files';
end
$$;
reset role;

-- The team keeps everything, and its preview shows what the partner sees.
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_preview jsonb := public.partner_portal(test.id('P'));
begin
    assert (select count(*) from public.project_farms where project_id = test.id('X')) = 2, 'the team still has both enrollments';
    assert (select count(*) from public.farm_carbon_assessments where farm_id = test.id('f2')) = 2, 'and the farm''s assessments';
    assert (select count(*) from public.documents where id = test.id('d2')) = 1 and test.opens() = 'av2 d1 d2 dX logoP logoQ',
        'and its documents and files';
    assert (v_preview ->> 'preview')::boolean and test.ids(v_preview, 'farms') = test.sorted('f1', 'f3')
       and test.ids(v_preview, 'documents') = test.sorted('d1', 'dX'), 'the preview is the partner''s own view';
    raise notice 'ok: the team still sees the withdrawn farm, and previews the portal as the partner has it';
end
$$;
reset role;

-- Withdrawn from one project, still in another ---------------------------------------------------

update public.project_farms set status = 'withdrawn' where project_id = test.id('X') and farm_id = test.id('f1');

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
    v_project jsonb;
begin
    assert test.ids(v_portal, 'farms') = test.sorted('f1', 'f3'), 'the farm stays, through project Y';
    assert test.ids(v_portal, 'practices') = test.sorted('fpY1', 'fpZ3'), 'with the practices of the project it is still in, not the other''s';
    assert test.ids(v_portal, 'documents') = test.sorted('d1', 'dX'), 'and its documents';
    select item into v_project from jsonb_array_elements(v_portal -> 'projects') item where item ->> 'id' = test.id('X')::text;
    assert jsonb_array_length(v_project -> 'farms') = 0, 'project X lists no farm any more';
    raise notice 'ok: a farm that left one project stays through another, with that one''s practices only';
end
$$;
reset role;

-- A cancelled project ----------------------------------------------------------------------------

update public.projects set status = 'cancelled' where id = test.id('X');

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert test.ids(v_portal, 'projects') = test.sorted('Y', 'Z'), 'the cancelled project is gone; the completed one stays';
    assert test.ids(v_portal, 'farms') = test.sorted('f1', 'f3'), 'with the farm of the completed enrollment';
    assert test.ids(v_portal, 'practices') = test.sorted('fpY1', 'fpZ3'), 'and its practice';
    assert test.ids(v_portal, 'documents') = test.sorted('d1'), 'the cancelled project''s own document is gone';
    assert test.opens() = 'd1 logoP', 'with its file, and the logo of the partner met only there: ' || test.opens();
    assert not test.id('X') = any (authz.partner_projects()) and not test.id('Q') = any (authz.partner_partners()), 'the rules behind the files agree';
    raise notice 'ok: a cancelled project leaves the portal with its documents and its other partners; a completed one stays';
end
$$;
reset role;

-- The partner whose only project it was.
do $$ begin perform test.become('quser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert jsonb_array_length(v_portal -> 'projects') = 0 and jsonb_array_length(v_portal -> 'farms') = 0
       and jsonb_array_length(v_portal -> 'producers') = 0 and jsonb_array_length(v_portal -> 'practices') = 0
       and jsonb_array_length(v_portal -> 'assessments') = 0 and jsonb_array_length(v_portal -> 'documents') = 0,
        'an empty portal: ' || v_portal::text;
    assert v_portal -> 'partner' ->> 'name' = 'Fonds Q' and test.opens() = 'logoQ', 'still its own, with its own logo';
    raise notice 'ok: a partner whose only project is cancelled has an empty portal';
end
$$;
reset role;

-- Running again ------------------------------------------------------------------------------------

update public.projects set status = 'active' where id = test.id('X');
update public.project_farms set status = 'enrolled' where project_id = test.id('X');

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert test.ids(v_portal, 'projects') = test.sorted('X', 'Y', 'Z') and test.ids(v_portal, 'farms') = test.sorted('f1', 'f2', 'f3')
       and test.ids(v_portal, 'practices') = test.sorted('fpX1', 'fpX2', 'fpY1', 'fpZ3')
       and test.ids(v_portal, 'documents') = test.sorted('d1', 'd2', 'dX'), 'everything is back';
    assert jsonb_array_length(v_portal -> 'assessments') = 4, 'with the assessment recorded in between';
    assert test.opens() = 'av2 d1 d2 dX logoP logoQ', 'and the files: ' || test.opens();
    raise notice 'ok: enrolled again and the project resumed, the farm and its history come back';
end
$$;
reset role;

rollback;
