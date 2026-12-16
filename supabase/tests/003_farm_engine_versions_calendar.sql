-- The whole-farm engine (hand-computed values), document versions, producer
-- pictures, the calendar and notifications. Rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'   then 'a0000000-0000-4000-8000-000000000001'
        when 'advisor' then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'  then 'a0000000-0000-4000-8000-000000000004'
        when 'org_a'   then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'      then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'      then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'      then 'd0000000-0000-4000-8000-000000000001'
        when 'd1'      then 'e0000000-0000-4000-8000-000000000001'
    end::uuid
$$;

create function test.path(p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/' || test.id('d1')::text || '/' || p_file
$$;

-- A password-and-code (aal2) token of a live session, as the second-factor rule
-- (20261126120000) requires: the session row is the user's own id.
create function test.become(p_user uuid) returns void
language plpgsql security definer as $$
begin
    if exists (select 1 from auth.users u where u.id = p_user) then
        insert into auth.sessions (id, user_id, created_at) values (p_user, p_user, now())
        on conflict (id) do nothing;
    end if;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', p_user, 'role', 'authenticated', 'email', 'tester@example.com',
                          'aal', 'aal2', 'session_id', p_user)::text,
        true
    );
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures ----------------------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'advisor', 'viewer']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer');
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name, average_temperature_c, wet_climate)
values (test.id('f1'), test.id('p1'), 'Ferme Tremblay', 20, true);
insert into public.livestock_inventories (farm_id, year, category_code, head_count, manure_system) values
    (test.id('f1'), 2025, 'dairy_cattle', 10, 'liquid_slurry_crust'),
    (test.id('f1'), 2025, 'other_cattle', 10, 'pasture');
insert into public.farm_inputs (farm_id, year, synthetic_n_kg, urea_t, limestone_t, diesel_l)
values (test.id('f1'), 2025, 1000, 2, 10, 1000);
insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.path('v1/rapport.pdf'), '{"size": 1000, "mimetype": "application/pdf"}'),
    ('private', test.path('v2/rapport.pdf'), '{"size": 2000, "mimetype": "application/pdf"}'),
    ('private', test.path('v3/rapport.pdf'), '{"size": 3000, "mimetype": "application/pdf"}'),
    ('private', test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/avatar/photo.jpg',
     '{"size": 40000, "mimetype": "image/jpeg"}');
delete from public.notifications;

-- The engine, by hand --------------------------------------------------------------------------
-- Farm at 20 °C, humid. 10 dairy cows on crusted slurry, 10 other cattle on pasture,
-- 1000 kg N of fertiliser, 2 t urea, 10 t limestone, 1000 L diesel.
--   CH4: 10×128 + 10×78 (manure, 20 °C) + 10×53 + 10×2 = 2610
--   dairy Nex = 0.44×604/1000×365 = 97.0024; N = 970.024
--     direct 970.024×0.005×44/28 = 7.62162; volatilisation 970.024×0.40×0.01×44/28 = 6.09730
--   other cattle Nex = 0.31×389/1000×365 = 44.01535; N on pasture = 440.1535
--     direct 440.1535×0.02×44/28 = 13.83340; volatilisation ×0.20×0.01 = 1.38334; leaching ×0.30×0.0075 = 1.55626
--   fertiliser: 1000×0.01×44/28 = 15.71429; ×0.10×0.01 = 1.57143; ×0.30×0.0075 = 3.53571
--   N2O = 51.31335
--   CO2: 10×0.12×44/12×1000 = 4400; 2×0.20×44/12×1000 = 1466.667; 1000×2.676 = 2676 → 8542.667

do $$ begin perform test.become(test.id('advisor')); end $$;
set local role authenticated;
do $$
declare
    v_estimate public.emission_estimates;
    v_preview jsonb;
begin
    v_estimate := public.create_emission_estimate(test.id('f1'), 2025);
    assert v_estimate.ch4_kg = 2610, format('CH4 should be 2610, got %s', v_estimate.ch4_kg);
    assert abs(v_estimate.n2o_kg - 51.313) < 0.01, format('N2O should be about 51.313, got %s', v_estimate.n2o_kg);
    assert abs(v_estimate.co2_kg - 8542.667) < 0.01, format('CO2 should be about 8542.667, got %s', v_estimate.co2_kg);
    assert abs(v_estimate.co2e_kg - (2610 * 27 + v_estimate.n2o_kg * 273 + v_estimate.co2_kg)) < 0.5,
        format('CO2e = CH4×27 + N2O×273 + CO2, got %s', v_estimate.co2e_kg);
    assert cardinality(v_estimate.warnings) = 0, format('no warning expected, got %s', v_estimate.warnings);
    assert exists (
        select 1 from jsonb_array_elements(v_estimate.results -> 'lines') as l
        where l.value ->> 'source' = 'manure_ch4' and (l.value -> 'values' ->> 'ef')::numeric = 78
    ), 'the 20 °C dairy manure factor is 78';
    assert exists (
        select 1 from jsonb_array_elements(v_estimate.results -> 'lines') as l
        where l.value ->> 'source' = 'pasture_leaching'
    ), 'leaching is counted in a humid climate';

    v_preview := public.preview_emission_estimate(jsonb_build_object(
        'temperature_c', 5, 'wet_climate', false,
        'livestock', jsonb_build_array(jsonb_build_object('category', 'other_cattle', 'head_count', 10, 'manure_system', 'pasture')),
        'inputs', jsonb_build_object('synthetic_n_kg', 1000)
    ));
    assert not exists (
        select 1 from jsonb_array_elements(v_preview -> 'lines') as l where l.value ->> 'source' like '%leaching'
    ), 'no leaching in a dry climate';
    assert (v_preview -> 'totals' ->> 'CH4')::numeric = 10 * 53 + 10 * 1, 'preview: CH4 at 10 °C or less';
    assert not exists (select 1 from public.emission_estimates where inputs ->> 'temperature_c' = '5'),
        'a preview saves nothing';

    raise notice 'ok: the whole-farm engine matches the hand calculation';
end
$$;
reset role;

-- Document versions --------------------------------------------------------------------------

do $$ begin perform test.become(test.id('advisor')); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
    v_v2 uuid;
begin
    insert into public.documents (id, producer_id, title, file_path, file_name)
    values (test.id('d1'), test.id('p1'), 'Rapport', test.path('v1/rapport.pdf'), 'rapport.pdf');
    assert (select count(*) from public.document_versions where document_id = test.id('d1')) = 1,
        'a new document has its first version';

    v_result := public.add_document_version(test.id('d1'), test.path('v2/rapport.pdf'), null, 'rapport-v2.pdf', null, null, 'Corrigé', true);
    assert (v_result ->> 'version_number')::int = 2, 'the new version is number 2';
    assert jsonb_array_length(v_result -> 'removed_paths') = 0, 'keeping the previous version removes nothing';
    assert (select size_bytes from public.documents where id = test.id('d1')) = 2000, 'the document now shows version 2';

    v_result := public.add_document_version(test.id('d1'), test.path('v3/rapport.pdf'), null, 'rapport-v3.pdf', null, null, null, false);
    assert v_result -> 'removed_paths' ? test.path('v2/rapport.pdf'), 'replacing returns the previous file to delete';
    assert (select array_agg(version_number order by version_number) from public.document_versions where document_id = test.id('d1')) = array[1, 3],
        'versions 1 and 3 remain';

    begin
        perform public.delete_document_version((select id from public.document_versions where document_id = test.id('d1') and version_number = 3));
        raise exception 'the current version was deleted';
    exception when check_violation then null;
    end;
    v_result := public.delete_document_version((select id from public.document_versions where document_id = test.id('d1') and version_number = 1));
    assert v_result ? test.path('v1/rapport.pdf'), 'deleting an old version returns its file';

    begin
        perform public.add_document_version(test.id('d1'), 'elsewhere/x.pdf', null, 'x.pdf', null, null, null, true);
        raise exception 'a version outside the document folder was accepted';
    exception when check_violation then null;
    end;

    begin
        update public.producers set avatar_path = 'somewhere/else.jpg' where id = test.id('p1');
        raise exception 'a picture outside the producer folder was accepted';
    exception when check_violation then null;
    end;
    update public.producers
    set avatar_path = test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/avatar/photo.jpg'
    where id = test.id('p1');

    raise notice 'ok: document versions and producer pictures';
end
$$;
reset role;

do $$ begin perform test.become(test.id('viewer')); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.add_document_version(test.id('d1'), test.path('v2/rapport.pdf'), null, 'x.pdf', null, null, null, true);
        raise exception 'a viewer added a version';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: viewers cannot add versions';
end
$$;
reset role;

-- Calendar and notifications ---------------------------------------------------------------------

do $$ begin perform test.become(test.id('advisor')); end $$;
set local role authenticated;
do $$
declare
    v_event uuid;
begin
    insert into public.calendar_events (organization_id, title, event_type, starts_at, ends_at, farm_id)
    values (test.id('org_a'), 'Visite de la ferme', 'farm_visit', now() + interval '1 day', now() + interval '1 day 2 hours', test.id('f1'))
    returning id into v_event;
    assert (select producer_id from public.calendar_events where id = v_event) = test.id('p1'),
        'an event at a farm is linked to its producer';
    insert into public.calendar_event_members (event_id, user_id) values (v_event, test.id('admin'));
    update public.calendar_events set title = 'Visite de la ferme (confirmée)' where id = v_event;

    assert (select count(*) from public.notifications) = 0, 'the advisor sees none of the admin''s notifications';
    raise notice 'ok: advisors create events and invite colleagues';
end
$$;
reset role;

do $$ begin perform test.become(test.id('viewer')); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.calendar_events) = 1, 'a viewer sees the team calendar';
    update public.calendar_events set title = 'nope';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a viewer cannot change events';
    begin
        insert into public.calendar_events (organization_id, title, starts_at, ends_at)
        values (test.id('org_a'), 'nope', now(), now());
        raise exception 'a viewer created an event';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: viewers only read the calendar';
end
$$;
reset role;

do $$ begin perform test.become(test.id('admin')); end $$;
set local role authenticated;
do $$
begin
    assert exists (select 1 from public.notifications where kind = 'event_invitation' and data ->> 'title' = 'Visite de la ferme'),
        'the invited admin is notified';
    insert into public.producer_assignments (producer_id, user_id) values (test.id('p2'), test.id('advisor'));
    perform public.mark_all_notifications_read();
    assert not exists (select 1 from public.notifications where read_at is null), 'all marked as read';
end
$$;
reset role;

do $$ begin perform test.become(test.id('advisor')); end $$;
set local role authenticated;
do $$
begin
    assert exists (select 1 from public.notifications where kind = 'assigned_producer' and data ->> 'producer_name' = 'Luc Roy'),
        'the advisor is told about the new assignment';
    assert not exists (select 1 from public.notifications where kind = 'document_added' and data ->> 'title' = 'Rapport'),
        'nobody is notified of their own upload';
    raise notice 'ok: notifications reach the right person';
end
$$;
reset role;

rollback;
