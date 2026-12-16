-- Livrables (20261214120000, reshaped as a to-do list with steps by 20261214120100):
-- who reads and writes livrables, their steps and their links (admins, managers and
-- advisors write, deleting a livrable is for its author and for admins and managers,
-- viewers read, partner users read the shared ones of their running projects and of
-- their own partner, another organization nothing), the rules the database holds (links
-- of one organization, one of each, a farm brings its producer; a responsible person of
-- the team; a livrable with steps is done when every step is; when and by whom a
-- livrable or a step was done), what deleting does, and the history.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;

-- This check builds two organizations (20261214100000 refuses a second one outside a test).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

-- Rows added through the API get their id from the database (the client may not choose it):
-- test.keep files it under a name, and test.id finds it there.
create table test.kept (name text primary key, id uuid not null);
grant select, insert on test.kept to authenticated;

create function test.keep(p_name text, p_id uuid) returns void
language sql as $$
    insert into test.kept (name, id) values (p_name, p_id)
$$;

create function test.id(p_name text) returns uuid
language sql stable as $$
    select coalesce((select k.id from test.kept k where k.name = p_name), case p_name
        when 'admin'     then 'a0000000-0000-4000-8000-000000000001'
        when 'manager'   then 'a0000000-0000-4000-8000-000000000002'
        when 'advisor'   then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'    then 'a0000000-0000-4000-8000-000000000004'
        when 'puser'     then 'a0000000-0000-4000-8000-000000000005'
        when 'vuser'     then 'a0000000-0000-4000-8000-000000000006'
        when 'outsider'  then 'a0000000-0000-4000-8000-000000000007'
        when 'gone'      then 'a0000000-0000-4000-8000-000000000008'
        when 'org_a'     then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'     then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'        then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'        then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'        then 'd0000000-0000-4000-8000-000000000002'
        when 'P'         then 'e1000000-0000-4000-8000-000000000001'
        when 'V'         then 'e1000000-0000-4000-8000-000000000002'
        when 'Q'         then 'e1000000-0000-4000-8000-000000000003'
        when 'E'         then 'e3000000-0000-4000-8000-000000000001'
        when 'X'         then 'e2000000-0000-4000-8000-000000000001'
        when 'Y'         then 'e2000000-0000-4000-8000-000000000002'
        when 'Z'         then 'e2000000-0000-4000-8000-000000000003'
        when 'B'         then 'e2000000-0000-4000-8000-000000000004'
    end::uuid)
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

-- Owner rights: a row as it stands, whoever may see it.
create function test.deliverable(p_name text) returns public.deliverables
language sql stable security definer as $$
    select * from public.deliverables where id = test.id(p_name)
$$;
create function test.step(p_name text) returns public.deliverable_steps
language sql stable security definer as $$
    select * from public.deliverable_steps where id = test.id(p_name)
$$;
create function test.link_count(p_name text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.deliverable_links where deliverable_id = test.id(p_name)
$$;
create function test.history(p_name text) returns text[]
language sql stable security definer as $$
    select coalesce(array_agg(action order by id), '{}') from public.audit_log where record_id = test.id(p_name)
$$;

-- The livrables this test added (their names start with d).
create function test.ids_all() returns uuid[]
language sql stable as $$
    select coalesce(array_agg(k.id), '{}') from test.kept k where k.name like 'd%'
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures: project X (partner P) enrolls farm f1; project Y has no one; project Z, cancelled,
-- has partner V; project B is another organization's. Partner Q takes part in nothing. One user
-- per role, a partner user each for P and V, an admin of another organization, and 'gone', a
-- disabled member.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'puser', 'vuser', 'outsider', 'gone']) as u (name);
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name) values
    (test.id('P'), test.id('org_a'), 'Fonds P'),
    (test.id('V'), test.id('org_a'), 'Coopérative V'),
    (test.id('Q'), test.id('org_a'), 'Ministère Q');
insert into public.external_parties (id, organization_id, name) values (test.id('E'), test.id('org_a'), 'Laboratoire E');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, status) values (test.id('org_a'), test.id('gone'), 'advisor', 'disabled');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P')),
    (test.id('org_a'), test.id('vuser'), 'partner', test.id('V'));
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Lachance');
insert into public.farms (id, producer_id, name) values (test.id('f1'), test.id('p1'), 'Ferme du Rang'), (test.id('f2'), test.id('p1'), 'Ferme du Lac');
insert into public.projects (id, organization_id, name, status) values
    (test.id('X'), test.id('org_a'), 'Lait bas carbone', 'active'),
    (test.id('Y'), test.id('org_a'), 'Projet sans ferme', 'active'),
    (test.id('Z'), test.id('org_a'), 'Projet annulé', 'cancelled'),
    (test.id('B'), test.id('org_b'), 'Projet de B', 'active');
insert into public.project_partners (project_id, partner_id) values (test.id('X'), test.id('P')), (test.id('Z'), test.id('V'));
insert into public.project_farms (project_id, farm_id) values (test.id('X'), test.id('f1'));

-- A livrable, its links ------------------------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_deliverable public.deliverables;
    v_link public.deliverable_links;
begin
    insert into public.deliverables (organization_id, name, due_date, responsible_id)
    values (test.id('org_a'), 'Rapport annuel', current_date - 3, test.id('advisor'))
    returning * into v_deliverable;
    perform test.keep('dReport', v_deliverable.id);
    assert not v_deliverable.done and v_deliverable.done_at is null and not v_deliverable.shared_with_partners
           and v_deliverable.created_by = test.id('manager'),
        'a livrable starts not done, unshared, with its author';

    -- Any mix of links, several of a kind: two projects, a farm (its producer comes along), a partner, an external party.
    insert into public.deliverable_links (deliverable_id, project_id) values (v_deliverable.id, test.id('X'));
    insert into public.deliverable_links (deliverable_id, project_id) values (v_deliverable.id, test.id('Y'));
    insert into public.deliverable_links (deliverable_id, farm_id) values (v_deliverable.id, test.id('f2')) returning * into v_link;
    assert v_link.producer_id = test.id('p1') and v_link.organization_id = test.id('org_a'),
        'a farm brings its producer; a link takes its livrable''s organization';
    insert into public.deliverable_links (deliverable_id, partner_id) values (v_deliverable.id, test.id('Q'));
    insert into public.deliverable_links (deliverable_id, external_party_id) values (v_deliverable.id, test.id('E'));
    insert into public.deliverable_links (deliverable_id, producer_id) values (v_deliverable.id, test.id('p1'));

    begin
        insert into public.deliverable_links (deliverable_id, project_id) values (v_deliverable.id, test.id('X'));
        raise exception 'the same project was linked twice';
    exception when unique_violation then null;
    end;
    begin
        insert into public.deliverable_links (deliverable_id, project_id, partner_id) values (v_deliverable.id, test.id('Z'), test.id('V'));
        raise exception 'one link pointed to two things';
    exception when check_violation then null;
    end;
    begin
        insert into public.deliverable_links (deliverable_id) values (v_deliverable.id);
        raise exception 'a link pointed to nothing';
    exception when check_violation then null;
    end;

    -- A livrable about nothing at all is fine; without an organization given, it takes the one there is.
    perform set_config('plateforme.test_organization', test.id('org_a')::text, true);
    insert into public.deliverables (name) values ('Idée en vrac') returning * into v_deliverable;
    perform test.keep('dLoose', v_deliverable.id);
    assert v_deliverable.organization_id = test.id('org_a'), 'a livrable without organization takes the one there is';

    -- Shared: one about project X (partner P takes part), one about partner P alone, one about the cancelled project Z.
    insert into public.deliverables (organization_id, name, shared_with_partners) values (test.id('org_a'), 'Plan de la ferme', true)
    returning * into v_deliverable;
    perform test.keep('dSharedX', v_deliverable.id);
    insert into public.deliverable_links (deliverable_id, project_id) values (v_deliverable.id, test.id('X'));
    insert into public.deliverables (organization_id, name, shared_with_partners) values (test.id('org_a'), 'Convention avec P', true)
    returning * into v_deliverable;
    perform test.keep('dSharedP', v_deliverable.id);
    insert into public.deliverable_links (deliverable_id, partner_id) values (v_deliverable.id, test.id('P'));
    insert into public.deliverables (organization_id, name, shared_with_partners) values (test.id('org_a'), 'Bilan final', true)
    returning * into v_deliverable;
    perform test.keep('dSharedZ', v_deliverable.id);
    insert into public.deliverable_links (deliverable_id, project_id) values (v_deliverable.id, test.id('Z'));
    insert into public.deliverables (organization_id, name) values (test.id('org_a'), 'Note interne sur P') returning * into v_deliverable;
    perform test.keep('dPrivateP', v_deliverable.id);
    insert into public.deliverable_links (deliverable_id, partner_id) values (v_deliverable.id, test.id('P'));
end
$$;
reset role;

do $$
begin
    assert test.link_count('dReport') = 6, 'six links, of five kinds';
    raise notice 'ok: a livrable links to any mix of projects, farms (with their producer), producers, partners and external parties, each once';
end
$$;

-- Links stay within the organization; the responsible person is of the team -----------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    begin
        insert into public.deliverable_links (deliverable_id, project_id) values (test.id('dLoose'), test.id('B'));
        raise exception 'a livrable was linked to another organization''s project';
    exception when check_violation then null;
    end;
    begin
        insert into public.deliverables (organization_id, name, responsible_id) values (test.id('org_a'), 'Pour un partenaire', test.id('puser'));
        raise exception 'a partner user was made responsible';
    exception when check_violation then null;
    end;
    begin
        update public.deliverables set responsible_id = test.id('gone') where id = test.id('dLoose');
        raise exception 'a disabled member was made responsible';
    exception when check_violation then null;
    end;
    begin
        insert into public.deliverable_steps (deliverable_id, name, responsible_id) values (test.id('dLoose'), 'Étape', test.id('outsider'));
        raise exception 'another organization''s admin was made responsible for a step';
    exception when check_violation then null;
    end;
    begin
        insert into public.deliverables (organization_id, name) values (test.id('org_b'), 'Chez B');
        raise exception 'a livrable was added to another organization';
    exception when insufficient_privilege then null;
    end;
    begin
        update public.deliverables set organization_id = test.id('org_b') where id = test.id('dLoose');
        raise exception 'a livrable moved to another organization';
    exception when insufficient_privilege then null;
    end;
    begin
        update public.deliverable_steps set deliverable_id = test.id('dLoose') where deliverable_id = test.id('dReport');
        raise exception 'a step moved to another livrable';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: links within the organization, a responsible person of the team, organization and livrable set once';
end
$$;
reset role;

-- Steps and progress --------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_step public.deliverable_steps;
begin
    insert into public.deliverable_steps (deliverable_id, name, weight) values (test.id('dReport'), 'Collecter les données', 3) returning * into v_step;
    perform test.keep('s1', v_step.id);
    assert v_step.position = 0 and v_step.status = 'todo' and v_step.organization_id = test.id('org_a') and v_step.created_by = test.id('advisor'),
        'a step starts to do, first, in its livrable''s organization';
    insert into public.deliverable_steps (deliverable_id, name) values (test.id('dReport'), 'Rédiger') returning * into v_step;
    perform test.keep('s2', v_step.id);
    assert v_step.position = 1 and v_step.weight = 1, 'the next step goes last, weighing 1';
    begin
        insert into public.deliverable_steps (deliverable_id, name, weight) values (test.id('dReport'), 'Trop lourd', 0);
        raise exception 'a step weighed nothing';
    exception when check_violation then null;
    end;
    begin
        insert into public.deliverable_steps (deliverable_id, name, status) values (test.id('dReport'), 'Inconnu', 'cancelled');
        raise exception 'a step took a status that does not exist';
    exception when check_violation then null;
    end;

    update public.deliverable_steps set status = 'done' where id = test.id('s1');
    assert (test.step('s1')).done_by = test.id('advisor') and (test.step('s1')).done_at is not null, 'a done step: when and by whom';
    assert not (test.deliverable('dReport')).done, 'a step left: the livrable is not done';

    -- Ticking a livrable with steps changes nothing: its steps decide.
    update public.deliverables set done = true where id = test.id('dReport');
    assert not (test.deliverable('dReport')).done, 'a livrable with steps is not ticked by hand';

    update public.deliverable_steps set status = 'blocked' where id = test.id('s2');
    update public.deliverable_steps set status = 'done' where id = test.id('s2');
    assert (test.deliverable('dReport')).done and (test.deliverable('dReport')).done_by = test.id('advisor'),
        'every step done: the livrable is done, by whoever finished the last one';

    insert into public.deliverable_steps (deliverable_id, name) values (test.id('dReport'), 'Relire') returning * into v_step;
    perform test.keep('s3', v_step.id);
    assert not (test.deliverable('dReport')).done and (test.deliverable('dReport')).done_at is null, 'a new step to do reopens it';
    delete from public.deliverable_steps where id = test.id('s3');
    assert (test.deliverable('dReport')).done, 'that step gone, it is done again';
    update public.deliverable_steps set status = 'in_progress' where id = test.id('s1');
    assert not (test.deliverable('dReport')).done and (test.step('s1')).done_at is null,
        'a step back in progress reopens the livrable and drops its stamp';

    -- Without steps, by hand.
    update public.deliverables set done = true where id = test.id('dLoose');
    assert (test.deliverable('dLoose')).done and (test.deliverable('dLoose')).done_by = test.id('advisor'), 'ticked by hand: when and by whom';
    update public.deliverables set name = 'Idée retenue' where id = test.id('dLoose');
    assert (test.deliverable('dLoose')).done_by = test.id('advisor'), 'the stamp stays while it stays done';
    update public.deliverables set done = false where id = test.id('dLoose');
    assert (test.deliverable('dLoose')).done_at is null and (test.deliverable('dLoose')).done_by is null, 'unticked: no stamp';
    raise notice 'ok: steps with statuses and weights; a livrable with steps is done when every step is, one without is ticked by hand; both stamped';
end
$$;
reset role;

-- Who writes ---------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_id uuid;
    v_count integer;
begin
    insert into public.deliverables (organization_id, name, shared_with_partners) values (test.id('org_a'), 'Brouillon', true) returning id into v_id;
    insert into public.deliverable_links (deliverable_id, farm_id) values (v_id, test.id('f1'));
    update public.deliverables set name = 'Rapport annuel 2026', due_date = current_date + 10 where id = test.id('dReport');
    get diagnostics v_count = row_count;
    assert v_count = 1, 'an advisor changes anyone''s livrable';
    delete from public.deliverable_links where deliverable_id = test.id('dReport') and external_party_id = test.id('E');
    get diagnostics v_count = row_count;
    assert v_count = 1, 'and its links';
    delete from public.deliverables where id = test.id('dReport');
    get diagnostics v_count = row_count;
    assert v_count = 0, 'an advisor does not delete someone else''s livrable';
    delete from public.deliverables where id = v_id;
    get diagnostics v_count = row_count;
    assert v_count = 1, 'an advisor deletes their own';
    raise notice 'ok: an advisor adds, changes, links and ticks any livrable, and deletes only their own';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_count integer;
begin
    assert (select count(*) from public.deliverables where id = any (test.ids_all())) = 6
           and (select count(*) from public.deliverable_steps where deliverable_id = test.id('dReport')) = 2
           and (select count(*) from public.deliverable_links where deliverable_id = test.id('dReport')) = 5,
        'a viewer reads every livrable, step and link';
    update public.deliverables set name = 'Non' where id = test.id('dLoose');
    get diagnostics v_count = row_count;
    assert v_count = 0, 'a viewer does not change a livrable';
    update public.deliverable_steps set status = 'done' where id = test.id('s1');
    get diagnostics v_count = row_count;
    assert v_count = 0, 'nor a step';
    begin
        insert into public.deliverables (organization_id, name) values (test.id('org_a'), 'Non');
        raise exception 'a viewer added a livrable';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.deliverable_steps (deliverable_id, name) values (test.id('dLoose'), 'Non');
        raise exception 'a viewer added a step';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.deliverable_links (deliverable_id, farm_id) values (test.id('dLoose'), test.id('f1'));
        raise exception 'a viewer linked a livrable';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: a viewer reads, never writes';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert not exists (select 1 from public.deliverables where id = any (test.ids_all()))
           and not exists (select 1 from public.deliverable_steps where deliverable_id = test.id('dReport'))
           and not exists (select 1 from public.deliverable_links where deliverable_id = test.id('dReport')),
        'another organization sees nothing';
    begin
        insert into public.deliverable_steps (deliverable_id, name) values (test.id('dReport'), 'Intrus');
        raise exception 'another organization added a step';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: another organization reads and writes nothing';
end
$$;
reset role;

-- Partner users ------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    insert into public.deliverable_steps (deliverable_id, name) values (test.id('dSharedX'), 'Visite');
    insert into public.deliverable_links (deliverable_id, farm_id) values (test.id('dSharedX'), test.id('f1'));
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_count integer;
begin
    assert (select array_agg(id order by id) from public.deliverables) = (select array_agg(id order by id) from unnest(array[test.id('dSharedX'), test.id('dSharedP')]) as id),
        'a partner user reads the shared livrables of their projects and of their partner, nothing else';
    assert (select count(*) from public.deliverable_steps) = 1 and (select count(*) from public.deliverable_links) = 3,
        'with those livrables'' steps and links only';
    update public.deliverable_steps set status = 'done' where deliverable_id = test.id('dSharedX');
    get diagnostics v_count = row_count;
    assert v_count = 0, 'a partner user changes no step';
    begin
        insert into public.deliverables (organization_id, name) values (test.id('org_a'), 'Partenaire');
        raise exception 'a partner user added a livrable';
    exception when insufficient_privilege then null;
    end;
    assert not exists (select 1 from public.audit_log where table_name like 'deliverable%'), 'a partner user reads no history';
end
$$;
reset role;

do $$ begin perform test.become('vuser'); end $$;
set local role authenticated;
do $$
begin
    assert not exists (select 1 from public.deliverables), 'a cancelled project shows its partners nothing';
    raise notice 'ok: partner users read the shared livrables of their running projects and of their own partner, with steps and links; never write, no history';
end
$$;
reset role;

-- Deleting -----------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    delete from public.projects where id = test.id('Y');
    delete from public.external_parties where id = test.id('E');
end
$$;
reset role;

do $$
begin
    assert (test.deliverable('dReport')).id is not null and test.link_count('dReport') = 4,
        'a deleted project leaves its livrables, without that link';
end
$$;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_count integer;
begin
    delete from public.deliverables where id = test.id('dReport');
    get diagnostics v_count = row_count;
    assert v_count = 1, 'a manager deletes anyone''s livrable';
end
$$;
reset role;

do $$
begin
    assert test.link_count('dReport') = 0 and (test.step('s1')).id is null, 'a deleted livrable takes its steps and links along';
    raise notice 'ok: deleting what a livrable concerns leaves it; deleting a livrable takes its steps and links';
end
$$;

-- History --------------------------------------------------------------------------------------------------------------

do $$
begin
    assert test.history('s1') = array['insert', 'update', 'update', 'delete'], format('a step''s changes are kept: %s', test.history('s1'));
    assert (select changed_fields from public.audit_log where record_id = test.id('dLoose') and action = 'update' order by id limit 1)
           = array['done', 'done_at', 'done_by'],
        'a tick, with its stamp';
    assert (select actor_id from public.audit_log where record_id = test.id('dLoose') and action = 'update' order by id limit 1) = test.id('advisor'),
        'and who made it';
end
$$;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.audit_log where record_id = test.id('s1')) = 4, 'a viewer reads a step''s history';
    assert exists (select 1 from public.audit_log where table_name = 'deliverable_links' and old_data ->> 'deliverable_id' = test.id('dReport')::text),
        'and a link''s, by its livrable';
    assert not exists (select 1 from public.audit_log where table_name = 'projects'), 'not the rest of the organization''s history';
    raise notice 'ok: every change of livrables, steps and links kept, with fields and author; the team reads it, and only that';
end
$$;
reset role;

-- The shape the app relies on ------------------------------------------------------------------------------------------

do $$
declare
    v_table text;
begin
    assert to_regclass('public.deliverable_activities') is null, 'no more activities';
    assert (select count(*) from pg_constraint
            where conrelid = 'public.deliverable_steps'::regclass and contype = 'f' and confrelid = 'public.deliverables'::regclass) = 1
           and (select count(*) from pg_constraint
                where conrelid = 'public.deliverable_links'::regclass and contype = 'f' and confrelid = 'public.deliverables'::regclass) = 1,
        'one link from a step and from a link to its livrable (the API''s embeds stay unambiguous)';
    foreach v_table in array array['projects', 'farms', 'producers', 'partners', 'external_parties'] loop
        assert (select count(*) from pg_constraint
                where conrelid = 'public.deliverable_links'::regclass and contype = 'f' and confrelid = ('public.' || v_table)::regclass) = 1,
            format('one link to %s', v_table);
    end loop;
    assert exists (select 1 from pg_constraint where conname = 'deliverables_responsible_id_fkey')
           and exists (select 1 from pg_constraint where conname = 'deliverable_steps_responsible_id_fkey'),
        'the responsible person''s link, by the name the app''s embeds give';
    assert not has_column_privilege('authenticated', 'public.deliverables', 'organization_id', 'update')
           and not has_column_privilege('authenticated', 'public.deliverables', 'done_at', 'update')
           and not has_column_privilege('authenticated', 'public.deliverable_steps', 'deliverable_id', 'update')
           and not has_column_privilege('authenticated', 'public.deliverable_links', 'project_id', 'update'),
        'organization, stamps and parents are set once; a link is added or removed, never changed';
    assert not has_function_privilege('authenticated', 'private.prepare_deliverable()', 'execute')
           and not has_function_privilege('authenticated', 'private.sync_deliverable_done()', 'execute')
           and not has_function_privilege('anon', 'authz.partner_deliverables()', 'execute'),
        'the rules are the database''s own';
    raise notice 'ok: the links the app embeds, and the columns set by the database';
end
$$;

rollback;
