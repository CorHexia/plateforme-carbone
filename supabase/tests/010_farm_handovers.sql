-- A farm handed over to another producer: who may do it, what moves with the
-- farm and what stays, who sees what afterwards, correcting and undoing a
-- handover. Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'     then 'a0000000-0000-4000-8000-000000000001'
        when 'manager'   then 'a0000000-0000-4000-8000-000000000002'
        when 'adv_a'     then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'    then 'a0000000-0000-4000-8000-000000000004'
        when 'outsider'  then 'a0000000-0000-4000-8000-000000000005'
        when 'adv_b'     then 'a0000000-0000-4000-8000-000000000006'
        when 'puser'     then 'a0000000-0000-4000-8000-000000000007'
        when 'adv_ab'    then 'a0000000-0000-4000-8000-000000000008'
        when 'org_a'     then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'     then 'b0000000-0000-4000-8000-000000000002'
        when 'pa'        then 'c0000000-0000-4000-8000-000000000001'
        when 'pb'        then 'c0000000-0000-4000-8000-000000000002'
        when 'pc'        then 'c0000000-0000-4000-8000-000000000003'
        when 'po'        then 'c0000000-0000-4000-8000-000000000009'
        when 'F'         then 'd0000000-0000-4000-8000-000000000001'
        when 'G'         then 'd0000000-0000-4000-8000-000000000002'
        when 'P'         then 'e1000000-0000-4000-8000-000000000001'
        when 'Q'         then 'e1000000-0000-4000-8000-000000000002'
        when 'X'         then 'e2000000-0000-4000-8000-000000000001'
        when 'Y'         then 'e2000000-0000-4000-8000-000000000002'
        when 'fp'        then 'e3000000-0000-4000-8000-000000000001'
        when 'dFarm'     then 'e4000000-0000-4000-8000-000000000001'
        when 'dPractice' then 'e4000000-0000-4000-8000-000000000002'
        when 'dOwn'      then 'e4000000-0000-4000-8000-000000000003'
        when 'evPast'    then 'e5000000-0000-4000-8000-000000000001'
        when 'evNext'    then 'e5000000-0000-4000-8000-000000000002'
        when 'evG'       then 'e5000000-0000-4000-8000-000000000003'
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

create function test.file(p_producer text, p_document text, p_name text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/producers/' || test.id(p_producer)::text || '/' || test.id(p_document)::text || '/' || p_name
$$;

create function test.practice(p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id('org_a') and code = p_code
$$;

-- What the history holds, read with owner rights.
-- (The test organization's only: an installed database has its own handovers on record.)
create function test.history(p_table text, p_action text) returns uuid[]
language sql stable security definer as $$
    select coalesce(array_agg(producer_id order by producer_id), '{}')
    from public.audit_log where table_name = p_table and action = p_action and organization_id = test.id('org_a')
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------
-- Producer A (Daniel Test) runs two farms: F, enrolled in project X (partner P),
-- and G, enrolled in project Y (partner Q). F has a herd, inputs, an estimate,
-- a reference assessment, a practice under X with two years and a note, a
-- photo and a proof; A also has a document of their own. adv_a follows A,
-- adv_b follows B (Léa Fortin), adv_ab follows both; puser represents P.

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'adv_a', 'adv_b', 'adv_ab', 'viewer', 'outsider', 'puser']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name) values
    (test.id('P'), test.id('org_a'), 'Laiterie P'),
    (test.id('Q'), test.id('org_a'), 'Fonds Q');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('adv_a'), 'advisor'),
    (test.id('org_a'), test.id('adv_b'), 'advisor'),
    (test.id('org_a'), test.id('adv_ab'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));

insert into public.producers (id, organization_id, kind, first_name, last_name, legal_name) values
    (test.id('pa'), test.id('org_a'), 'individual', 'Daniel', 'Test', null),
    (test.id('pb'), test.id('org_a'), 'individual', 'Léa', 'Fortin', null),
    (test.id('pc'), test.id('org_a'), 'company', null, null, 'Ferme Côté SENC'),
    (test.id('po'), test.id('org_b'), 'individual', 'Autre', 'Organisation', null);
insert into public.producer_assignments (producer_id, user_id) values
    (test.id('pa'), test.id('adv_a')),
    (test.id('pb'), test.id('adv_b')),
    (test.id('pa'), test.id('adv_ab')),
    (test.id('pb'), test.id('adv_ab'));

insert into public.farms (id, producer_id, name, average_temperature_c, wet_climate) values
    (test.id('F'), test.id('pa'), 'Ferme Test', 6.6, true),
    (test.id('G'), test.id('pa'), 'Ferme Test, site 2', 6.6, true);

insert into public.projects (id, organization_id, name, start_date, end_date) values
    (test.id('X'), test.id('org_a'), 'Lait carboneutre', '2027-01-01', '2031-12-31'),
    (test.id('Y'), test.id('org_a'), 'Effluents', '2027-01-01', '2029-12-31');
insert into public.project_partners (project_id, partner_id) values (test.id('X'), test.id('P')), (test.id('Y'), test.id('Q'));
insert into public.project_farms (project_id, farm_id, enrolled_on) values
    (test.id('X'), test.id('F'), '2026-01-10'),
    (test.id('Y'), test.id('G'), '2026-01-10');

insert into public.livestock_inventories (farm_id, year, category_code, head_count, manure_system) values
    (test.id('F'), 2025, 'dairy_cattle', 80, 'pasture'),
    (test.id('G'), 2025, 'other_cattle', 10, 'pasture');
insert into public.farm_inputs (farm_id, year, diesel_l) values (test.id('F'), 2025, 1000);
insert into public.farm_carbon_assessments (farm_id, kind, year, total_t_co2e) values (test.id('F'), 'reference', 2026, 1791);
insert into public.farm_practices (id, farm_id, practice_id, project_id, planned_year, implemented_year, duration_years, estimated_reduction_t)
values (test.id('fp'), test.id('F'), test.practice('A1'), test.id('X'), 2027, 2027, 5, 50);
insert into public.farm_practice_years (farm_practice_id, year, reduction_t, proof_received, advisor_verified) values
    (test.id('fp'), 2027, 50, 'yes', 'yes'),
    (test.id('fp'), 2028, 48, 'yes', 'pending');
insert into public.farm_practice_notes (farm_practice_id, body) values (test.id('fp'), 'Ration revue avec la nutritionniste.');

insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.file('pa', 'dFarm', 'etable.jpg'), '{"size": 1000, "mimetype": "image/jpeg"}'),
    ('private', test.file('pa', 'dPractice', 'preuve.pdf'), '{"size": 1000, "mimetype": "application/pdf"}'),
    ('private', test.file('pa', 'dOwn', 'contrat.pdf'), '{"size": 1000, "mimetype": "application/pdf"}');
insert into public.documents (id, producer_id, farm_id, farm_practice_id, title, file_path, file_name) values
    (test.id('dFarm'), test.id('pa'), test.id('F'), null, 'L''étable', test.file('pa', 'dFarm', 'etable.jpg'), 'etable.jpg'),
    (test.id('dPractice'), test.id('pa'), null, test.id('fp'), 'Preuve A1', test.file('pa', 'dPractice', 'preuve.pdf'), 'preuve.pdf'),
    (test.id('dOwn'), test.id('pa'), null, null, 'Contrat', test.file('pa', 'dOwn', 'contrat.pdf'), 'contrat.pdf');
-- The proof is shared with partner P (project X).
insert into public.document_shares (document_id, partner_id) values (test.id('dPractice'), test.id('P'));

insert into public.calendar_events (id, organization_id, title, starts_at, ends_at, producer_id, farm_id) values
    (test.id('evPast'), test.id('org_a'), 'Visite', '2026-02-10 10:00-05', '2026-02-10 11:00-05', test.id('pa'), test.id('F')),
    (test.id('evNext'), test.id('org_a'), 'Collecte des données', now() + interval '7 days', now() + interval '7 days 1 hour',
     test.id('pa'), test.id('F')),
    (test.id('evG'), test.id('org_a'), 'Visite du site 2', now() + interval '3 days', now() + interval '3 days 1 hour',
     test.id('pa'), test.id('G'));

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$ begin perform public.create_emission_estimate(test.id('F'), 2025); end $$;
reset role;

-- Who may hand a farm over -------------------------------------------------------------------

do $$ begin perform test.become('adv_a'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.transfer_farm(test.id('F'), test.id('pb'), '2026-03-01');
        raise exception 'an advisor who does not follow the new producer handed the farm over';
    exception when insufficient_privilege then null;
    end;
    begin
        update public.farms set producer_id = test.id('pb') where id = test.id('F');
        raise exception 'a farm''s producer was changed directly';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: an advisor of one side only cannot hand a farm over';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.transfer_farm(test.id('F'), test.id('pb'), '2026-03-01');
        raise exception 'a viewer handed a farm over';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: viewers cannot hand a farm over';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.transfer_farm(test.id('F'), test.id('pb'), '2026-03-01');
        raise exception 'a partner user handed a farm over';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: partner users cannot hand a farm over';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.transfer_farm(test.id('F'), test.id('po'), '2026-03-01');
        raise exception 'another organization took the farm';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: another organization cannot touch the farm';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.transfer_farm(test.id('F'), test.id('pa'), '2026-03-01');
        raise exception 'a farm was handed over to its own producer';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.transfer_farm(test.id('F'), test.id('po'), '2026-03-01');
        raise exception 'a farm was handed over to another organization''s producer';
    exception when check_violation then null;
    end;
    begin
        perform public.transfer_farm(test.id('F'), test.id('pb'), current_date + 3);
        raise exception 'a handover was dated in the future';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.transfer_farm(test.id('F'), test.id('pb'), null);
        raise exception 'a handover without a date was accepted';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.transfer_farm(test.id('F'), test.id('pb'), '2026-03-01', 'gift');
        raise exception 'an unknown reason was accepted';
    exception when check_violation then null;
    end;
    begin
        perform public.transfer_farm(gen_random_uuid(), test.id('pb'), '2026-03-01');
        raise exception 'a farm that does not exist was handed over';
    exception when insufficient_privilege then null;
    end;
    assert (select producer_id from public.farms where id = test.id('F')) = test.id('pa'), 'refused handovers change nothing';
    assert not exists (select 1 from public.farm_transfers), 'and record nothing';
    raise notice 'ok: a handover needs another producer of the organization, a past date and a known reason';
end
$$;
reset role;

-- The handover ------------------------------------------------------------------------------------

do $$ begin perform test.become('adv_ab'); end $$;
set local role authenticated;
do $$
declare
    v_id uuid;
    v_transfer public.farm_transfers;
begin
    v_id := public.transfer_farm(test.id('F'), test.id('pb'), '2026-03-01', 'succession', '  Relève familiale  ');
    select * into v_transfer from public.farm_transfers where id = v_id;
    perform set_config('test.t1', v_transfer.id::text, true);

    assert v_transfer.seq = 1, 'the farm''s first handover';
    assert v_transfer.from_producer_id = test.id('pa') and v_transfer.to_producer_id = test.id('pb'), 'from A to B';
    assert v_transfer.farm_name = 'Ferme Test' and v_transfer.from_name = 'Daniel Test' and v_transfer.to_name = 'Léa Fortin',
        'with the names of the time';
    assert v_transfer.transferred_on = '2026-03-01' and v_transfer.reason = 'succession' and v_transfer.notes = 'Relève familiale',
        'its date, reason and notes';
    assert v_transfer.created_by = test.id('adv_ab'), 'and who recorded it';
    assert (select producer_id from public.farms where id = test.id('F')) = test.id('pb'), 'the farm is the new producer''s';
    raise notice 'ok: whoever follows both producers hands the farm over';
end
$$;
reset role;

-- What moved and what stayed (read with owner rights).
do $$
declare
    v_left text;
begin
    select string_agg(t, ', ') into v_left from (
        select 'livestock_inventories' as t from public.livestock_inventories where farm_id = test.id('F') and producer_id <> test.id('pb')
        union all select 'farm_inputs' from public.farm_inputs where farm_id = test.id('F') and producer_id <> test.id('pb')
        union all select 'emission_estimates' from public.emission_estimates where farm_id = test.id('F') and producer_id <> test.id('pb')
        union all select 'farm_carbon_assessments' from public.farm_carbon_assessments where farm_id = test.id('F') and producer_id <> test.id('pb')
        union all select 'farm_practices' from public.farm_practices where farm_id = test.id('F') and producer_id <> test.id('pb')
        union all select 'farm_practice_years' from public.farm_practice_years where farm_id = test.id('F') and producer_id <> test.id('pb')
        union all select 'farm_practice_notes' from public.farm_practice_notes where farm_id = test.id('F') and producer_id <> test.id('pb')
        union all select 'documents' from public.documents where id in (test.id('dFarm'), test.id('dPractice')) and producer_id <> test.id('pb')
        union all select 'document_versions' from public.document_versions
            where document_id in (test.id('dFarm'), test.id('dPractice')) and producer_id <> test.id('pb')
        union all select 'project_farms' from public.project_farms where farm_id = test.id('F') and producer_id <> test.id('pb')
    ) as s;
    assert v_left is null, format('rows left with the former producer: %s', v_left);

    assert (select count(*) from public.livestock_inventories where farm_id = test.id('F')) = 1
       and (select count(*) from public.farm_inputs where farm_id = test.id('F')) = 1
       and (select count(*) from public.emission_estimates where farm_id = test.id('F')) = 1
       and (select count(*) from public.farm_carbon_assessments where farm_id = test.id('F')) = 1
       and (select count(*) from public.farm_practice_years where farm_id = test.id('F')) = 2
       and (select count(*) from public.farm_practice_notes where farm_id = test.id('F')) = 1
       and (select count(*) from public.document_versions where document_id in (test.id('dFarm'), test.id('dPractice'))) = 2,
        'everything filed under the farm is still there';
    assert (select farm_id from public.documents where id = test.id('dPractice')) = test.id('F'), 'the proof stays with its practice';
    assert (select adoption_eligible from public.farm_practice_years where farm_practice_id = test.id('fp') and year = 2027) = 'yes',
        'the follow-up is unchanged';

    assert (select project_id from public.farm_practices where id = test.id('fp')) = test.id('X'), 'the practice stays under its project';
    assert (select row(status, enrolled_on)::text from public.project_farms where farm_id = test.id('F'))
        = row('enrolled', date '2026-01-10')::text, 'the farm keeps its enrollment, date included';

    assert (select producer_id from public.documents where id = test.id('dOwn')) = test.id('pa'), 'the producer''s own document stays';
    assert (select producer_id from public.farms where id = test.id('G')) = test.id('pa'), 'their other farm stays';
    assert (select producer_id from public.livestock_inventories where farm_id = test.id('G')) = test.id('pa'), 'with its data';
    assert (select producer_id from public.project_farms where farm_id = test.id('G')) = test.id('pa'), 'and its enrollment';

    assert (select producer_id from public.calendar_events where id = test.id('evPast')) = test.id('pa'),
        'a meeting before the handover stays with the producer who was met';
    assert (select producer_id from public.calendar_events where id = test.id('evNext')) = test.id('pb'),
        'the coming one goes to the new producer';
    assert (select producer_id from public.calendar_events where id = test.id('evG')) = test.id('pa'), 'another farm''s meeting stays';

    assert test.history('farm_transfers', 'insert') = array[test.id('pa'), test.id('pb')], 'the handover is in both producers'' history';
    assert not exists (select 1 from public.audit_log where action = 'update' and changed_fields <@ array['producer_id']),
        'the rows that followed the farm are not recorded one by one';

    begin
        update public.emission_estimates set notes = 'changé' where farm_id = test.id('F');
        raise exception 'an estimate was changed';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: the farm moved with everything filed under it, the rest stayed';
end
$$;

-- Who sees what afterwards -------------------------------------------------------------------------

do $$ begin perform test.become('adv_a'); end $$;
set local role authenticated;
do $$
begin
    assert (select array_agg(id) from public.farms) = array[test.id('G')], 'the former producer''s advisor no longer sees the farm';
    assert (select count(*) from public.farm_practices) = 0, 'nor its practices';
    assert (select array_agg(id) from public.documents) = array[test.id('dOwn')], 'nor its documents, only the producer''s own';
    assert (select array_agg(farm_id) from public.project_farms) = array[test.id('G')], 'their producer''s remaining enrollment';
    assert not authz.can_access_producer_object(test.file('pa', 'dFarm', 'etable.jpg'), false),
        'nor the farm''s files, though they sit in the former producer''s folder';
    assert authz.can_access_producer_object(test.file('pa', 'dOwn', 'contrat.pdf'), false), 'the producer''s own files stay theirs';
    assert (select count(*) from public.farm_transfers) = 1, 'they see the handover';
    assert (select farm_name || ' → ' || to_name from public.farm_transfers) = 'Ferme Test → Léa Fortin', 'with the names';
    assert (select count(*) from public.audit_log where table_name = 'farm_transfers') = 1, 'in the former producer''s history';
    raise notice 'ok: the former producer''s side keeps the handover, not the farm';
end
$$;
reset role;

do $$ begin perform test.become('adv_b'); end $$;
set local role authenticated;
do $$
begin
    assert (select array_agg(id) from public.farms) = array[test.id('F')], 'the new producer''s advisor sees the farm';
    assert (select count(*) from public.farm_practice_years) = 2 and (select count(*) from public.farm_practice_notes) = 1,
        'its practices'' follow-up and notes';
    assert (select count(*) from public.documents) = 2 and (select count(*) from public.document_versions) = 2, 'its documents and versions';
    assert (select count(*) from public.emission_estimates) = 1 and (select count(*) from public.farm_carbon_assessments) = 1,
        'its estimate and assessment';
    assert (select array_agg(project_id) from public.project_farms) = array[test.id('X')], 'its enrollment';
    assert authz.can_access_producer_object(test.file('pa', 'dFarm', 'etable.jpg'), false), 'and its files, where they were uploaded';
    assert authz.can_access_producer_object(test.file('pa', 'dFarm', 'v-1/etable-2.jpg'), true), 'may add a version';
    assert not authz.can_access_producer_object(test.file('pa', 'dOwn', 'contrat.pdf'), false), 'not the former producer''s own files';
    assert authz.can_access_producer_object(test.id('org_a') || '/producers/' || test.id('pb') || '/' || gen_random_uuid() || '/x.pdf', true),
        'a new document''s file goes by its folder';
    assert not authz.can_access_producer_object(test.id('org_a') || '/producers/' || test.id('pa') || '/' || gen_random_uuid() || '/x.pdf', true),
        'not into the former producer''s folder';
    assert (select count(*) from public.audit_log where table_name = 'farm_transfers') = 1, 'the handover is in their history';
    raise notice 'ok: the new producer''s side has the farm and all of its data';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert (select array_agg((farm ->> 'id')::uuid) from jsonb_array_elements(v_portal -> 'farms') as farm) = array[test.id('F')],
        'a partner user still sees the project''s farm';
    assert (select array_agg((producer ->> 'id')::uuid) from jsonb_array_elements(v_portal -> 'producers') as producer) = array[test.id('pb')],
        'through its new producer';
    assert jsonb_array_length(v_portal -> 'practices' -> 0 -> 'years') = 2, 'with the practice''s years';
    assert (select array_agg((document ->> 'id')::uuid) from jsonb_array_elements(v_portal -> 'documents') as document) = array[test.id('dPractice')],
        'and the proof shared with them, which moved with the farm';
    assert (select producer_id from public.document_shares where document_id = test.id('dPractice')) is null,
        'the share itself stays the team''s';
    assert (select count(*) from public.farm_transfers) = 0, 'the handover is the team''s history';
    assert authz.can_read_project_object(test.file('pa', 'dPractice', 'preuve.pdf')), 'the proof filed before the handover';
    assert not authz.can_read_project_object(test.file('pa', 'dFarm', 'etable.jpg')), 'not a document that was not shared';
    raise notice 'ok: the project''s partners follow the farm';
end
$$;
reset role;

do $$
begin
    assert (select producer_id from public.document_shares where document_id = test.id('dPractice')) = test.id('pb'),
        'the share follows its document to the new producer';
end
$$;
reset role;

-- Correcting a handover ----------------------------------------------------------------------------

do $$ begin perform test.become('adv_ab'); end $$;
set local role authenticated;
do $$
declare
    v_t1 uuid := current_setting('test.t1')::uuid;
    v_rows integer;
begin
    update public.farm_transfers set notes = 'Léa reprend la ferme de son père.' where id = v_t1;
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'its notes can be corrected';
    begin
        update public.farm_transfers set transferred_on = current_date + 10 where id = v_t1;
        raise exception 'a handover was moved into the future';
    exception when invalid_parameter_value then null;
    end;
    begin
        update public.farm_transfers set to_producer_id = test.id('pa') where id = v_t1;
        raise exception 'a handover''s producers were changed';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: a handover''s date, reason and notes can be corrected';
end
$$;
reset role;

do $$
begin
    assert test.history('farm_transfers', 'update') = array[test.id('pa'), test.id('pb')], 'the correction is in both histories';
end
$$;

do $$ begin perform test.become('adv_a'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.farm_transfers set notes = 'x';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'one side alone cannot correct it';
    raise notice 'ok: correcting a handover takes both sides';
end
$$;
reset role;

-- A second handover, then undoing the latest ------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_t1 uuid := current_setting('test.t1')::uuid;
    v_t2 uuid;
begin
    begin
        perform public.transfer_farm(test.id('F'), test.id('pc'), '2026-02-01');
        raise exception 'a handover was dated before the previous one';
    exception when invalid_parameter_value then null;
    end;

    v_t2 := public.transfer_farm(test.id('F'), test.id('pc'), '2026-06-01', 'sale');
    perform set_config('test.t2', v_t2::text, true);
    assert (select seq from public.farm_transfers where id = v_t2) = 2, 'the farm''s second handover';
    assert (select from_name from public.farm_transfers where id = v_t2) = 'Léa Fortin', 'from the previous one''s producer';

    begin
        update public.farm_transfers set transferred_on = '2026-07-01' where id = v_t1;
        raise exception 'a handover was moved after the next one';
    exception when invalid_parameter_value then null;
    end;
    update public.farm_transfers set transferred_on = '2026-02-15' where id = v_t1;

    begin
        perform public.undo_farm_transfer(v_t1);
        raise exception 'a handover other than the latest was undone';
    exception when invalid_parameter_value then null;
    end;
    raise notice 'ok: handovers follow one another';
end
$$;
reset role;

do $$ begin perform test.become('adv_ab'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.undo_farm_transfer(current_setting('test.t2')::uuid);
        raise exception 'a handover was undone by someone who does not follow the current producer';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: undoing takes both sides too';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    perform public.undo_farm_transfer(current_setting('test.t2')::uuid);
    assert (select producer_id from public.farms where id = test.id('F')) = test.id('pb'), 'the farm is back with the producer before';
    assert not exists (select 1 from public.farm_practice_years where farm_id = test.id('F') and producer_id <> test.id('pb'))
       and not exists (select 1 from public.documents where farm_id = test.id('F') and producer_id <> test.id('pb'))
       and not exists (select 1 from public.project_farms where farm_id = test.id('F') and producer_id <> test.id('pb')),
        'with its data';
    assert (select producer_id from public.calendar_events where id = test.id('evNext')) = test.id('pb'), 'and its coming meeting';
    assert (select array_agg(seq) from public.farm_transfers where farm_id = test.id('F')) = array[1], 'only the first handover remains';
    raise notice 'ok: the latest handover can be undone';
end
$$;
reset role;

do $$
begin
    assert test.history('farm_transfers', 'delete') = array[test.id('pb'), test.id('pc')], 'the undoing is in both histories';
end
$$;

-- Once a producer is gone ---------------------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_t3 uuid;
begin
    v_t3 := public.transfer_farm(test.id('F'), test.id('pc'), '2026-06-01', 'sale');
    delete from public.producers where id = test.id('pb');
    assert (select from_producer_id from public.farm_transfers where id = v_t3) is null, 'the handover loses the deleted producer';
    assert (select from_name from public.farm_transfers where id = v_t3) = 'Léa Fortin', 'but keeps their name';
    begin
        perform public.undo_farm_transfer(v_t3);
        raise exception 'a farm was handed back to a deleted producer';
    exception when invalid_parameter_value then null;
    end;

    delete from public.farms where id = test.id('F');
    assert not exists (select 1 from public.farm_transfers), 'a deleted farm takes its handovers along';
    raise notice 'ok: handovers outlive a deleted producer, not a deleted farm';
end
$$;
reset role;

do $$
begin
    assert not exists (select 1 from public.audit_log where table_name = 'farm_transfers' and action = 'update'
                       and changed_fields <@ array['from_producer_id', 'to_producer_id']),
        'losing a deleted producer is not a correction';
end
$$;

rollback;
