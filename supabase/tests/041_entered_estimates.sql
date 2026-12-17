-- Estimates typed in (20261216100000): a result the organization already has, saved as it is,
-- next to the calculated ones. Who may type one in (those who write the farm's data, and nobody
-- else), what is kept, what is refused, that it follows the estimates' rules (never changed,
-- never deleted, the new one replaces the previous one of the year, whichever way each was made),
-- and that the calculation still works as before.
-- Throwaway fixtures in one transaction that rolls back at the end. It builds two organizations
-- to prove that one never reaches the other's farms, so it lifts the one-organization rule
-- (20261214100000) for its own transaction.
begin;
set local plateforme.allow_extra_organizations = on;
-- The second-factor rule is checked below: it is on here, whatever the installed setting.
update private.auth_settings set second_factor_required = true;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select md5('entered-estimates-test:' || p_name)::uuid
$$;

-- A password-and-code (aal2) token of a live session, as the second-factor rule requires.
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

-- The same user after the password alone: no code yet.
create function test.become_password_only(p_name text) returns void
language plpgsql security definer as $$
begin
    insert into auth.sessions (id, user_id, created_at) values (test.id(p_name), test.id(p_name), now())
    on conflict (id) do nothing;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal1', 'session_id', test.id(p_name))::text,
        true
    );
end
$$;

-- The error a statement raises ('' when it raises none), run with the caller's rights.
create function test.refusal(p_statement text) returns text
language plpgsql as $$
begin
    execute p_statement;
    return '';
exception when others then
    return sqlstate || ' ' || sqlerrm;
end
$$;

-- Owner rights: what the current user may not see.
create function test.estimates_of(p_farm uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.emission_estimates where farm_id = p_farm
$$;
create function test.audited(p_record uuid, p_action text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log where table_name = 'emission_estimates' and record_id = p_record and action = p_action
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -------------------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'advisor2', 'viewer', 'puser', 'outsider']) as u (name);
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('advisor2'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Lachance'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Sophie', 'Bergeron'),
    (test.id('pb'), test.id('org_b'), 'individual', 'Autre', 'Organisation');
-- The advisor follows the first producer only.
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
-- f1 has animals in 2025 (so it can be calculated); f3 has nothing at all: no animals, no inputs.
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Lachance'),
    (test.id('f3'), test.id('p1'), 'Ferme Lachance, site vide'),
    (test.id('f2'), test.id('p2'), 'Ferme Bergeron'),
    (test.id('fb'), test.id('pb'), 'Ferme d’ailleurs');
insert into public.livestock_inventories (farm_id, year, category_code, head_count) values (test.id('f1'), 2025, 'dairy_cattle', 100);

-- Typing one in ---------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_total public.emission_estimates;
    v_full public.emission_estimates;
begin
    -- The shortest form: a farm with nothing recorded, a year and a total.
    v_total := public.create_entered_estimate(test.id('f3'), 2024, 812.5);
    assert v_total.entry_mode = 'entered', 'it is marked as typed in';
    assert v_total.co2e_kg = 812500, format('812.5 t is kept as 812 500 kg, got %s', v_total.co2e_kg);
    assert v_total.ch4_kg = 0 and v_total.n2o_kg = 0 and v_total.co2_kg = 0, 'a gas that was not given is 0';
    assert v_total.method_code = 'entered' and v_total.method_version = 0, 'no method of the engine';
    assert v_total.factor_set_id is null and v_total.gwp_set_code is null, 'no factor set, no GWP set: nothing was calculated';
    assert v_total.inputs = '{}'::jsonb and v_total.results = '{}'::jsonb, 'no inputs and no lines of calculation';
    assert v_total.origin is null and v_total.notes is null, 'no origin and no note unless given';
    assert v_total.supersedes_id is null, 'a first estimate replaces nothing';
    assert v_total.created_by = test.id('advisor'), 'the caller is its author';
    assert v_total.organization_id = test.id('org_a') and v_total.producer_id = test.id('p1'), 'it takes the farm''s organization and producer';
    assert test.audited(v_total.id, 'insert') = 1, 'it is in the history';

    -- The full form: each gas, where the figure comes from, a note.
    v_full := public.create_entered_estimate(test.id('f3'), 2025, 790, 21000.4567, 610.25, 54000, '  Holos 4  ', '  Rapport du conseiller  ');
    assert v_full.co2e_kg = 790000, 'the total, in kg';
    assert v_full.ch4_kg = 21000.457 and v_full.n2o_kg = 610.25 and v_full.co2_kg = 54000,
        format('each gas is kept, to the gram: %s, %s, %s', v_full.ch4_kg, v_full.n2o_kg, v_full.co2_kg);
    assert v_full.origin = 'Holos 4' and v_full.notes = 'Rapport du conseiller', 'origin and note are trimmed';
    assert v_full.supersedes_id is null, 'another year replaces nothing';

    -- A total of zero is a result too.
    assert (public.create_entered_estimate(test.id('f3'), 2020, 0)).co2e_kg = 0, 'a total of 0 is accepted';

    assert (select count(*) from public.emission_estimates where farm_id = test.id('f3')) = 3, 'the advisor reads what was typed in';
    raise notice 'ok: an estimate is typed in with its total alone, or with each gas, its origin and a note';
end
$$;
reset role;

-- What is refused ---------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, null)', test.id('f1')));
    assert v_refusal like '22023%needs its total%', 'no total: ' || v_refusal;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, -1)', test.id('f1')));
    assert v_refusal like '22023%negative%', 'a negative total: ' || v_refusal;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100, -5)', test.id('f1')));
    assert v_refusal like '22023%negative%', 'a negative gas: ' || v_refusal;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100, null, null, -0.1)', test.id('f1')));
    assert v_refusal like '22023%negative%', 'a negative CO2: ' || v_refusal;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 1989, 100)', test.id('f1')));
    assert v_refusal like '22023%between 1990 and 2100%', 'a year too early: ' || v_refusal;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, null, 100)', test.id('f1')));
    assert v_refusal like '22023%between 1990 and 2100%', 'no year: ' || v_refusal;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100, null, null, null, %L)', test.id('f1'), repeat('x', 201)));
    assert v_refusal like '23514%', 'an origin of more than 200 characters: ' || v_refusal;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('nowhere')));
    assert v_refusal like '42501%', 'a farm that does not exist: ' || v_refusal;
    assert test.estimates_of(test.id('f1')) = 0, 'nothing of all that was kept';

    -- Typing straight into the table stays closed, whatever the mode claimed.
    v_refusal := test.refusal(format(
        'insert into public.emission_estimates (farm_id, year, entry_mode, method_code, method_version, inputs, results, co2e_kg) '
        'values (%L, 2024, ''entered'', ''entered'', 0, ''{}'', ''{}'', 5)', test.id('f1')));
    assert v_refusal like '42501%', 'a direct insert: ' || v_refusal;
    raise notice 'ok: no total, a negative amount, a year out of range, too long an origin, an unknown farm and a direct insert are refused';
end
$$;
reset role;

-- A calculated estimate keeps what says how it was calculated (as the table owner: the app cannot insert at all).
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format(
        'insert into public.emission_estimates (farm_id, year, method_code, method_version, gwp_set_code, inputs, results) '
        'values (%L, 2024, ''ipcc2006_tier1_farm'', 2, ''AR6'', ''{}'', ''{}'')', test.id('f1')));
    assert v_refusal like '23514%emission_estimates_calculated_check%', 'a calculated estimate without its factor set: ' || v_refusal;
    v_refusal := test.refusal(format(
        'insert into public.emission_estimates (farm_id, year, entry_mode, method_code, method_version, inputs, results, co2e_kg) '
        'values (%L, 2024, ''entered'', ''entered'', 0, ''{}'', ''{}'', -5)', test.id('f1')));
    assert v_refusal like '23514%emission_estimates_entered_check%', 'a negative typed-in total, even past the function: ' || v_refusal;
    v_refusal := test.refusal(format(
        'insert into public.emission_estimates (farm_id, year, entry_mode, method_code, method_version, inputs, results) '
        'values (%L, 2024, ''guessed'', ''entered'', 0, ''{}'', ''{}'')', test.id('f1')));
    assert v_refusal like '23514%', 'a mode that does not exist: ' || v_refusal;
    raise notice 'ok: the table itself keeps a calculated estimate''s factor and GWP sets, and refuses negative typed-in amounts';
end
$$;

-- Who may type one in ---------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('f2')));
    assert v_refusal like '42501%', 'an advisor on a producer they do not follow: ' || v_refusal;
    raise notice 'ok: an advisor types in for the producers they follow only';
end
$$;
reset role;

do $$ begin perform test.become('advisor2'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('f3')));
    assert v_refusal like '42501%', 'an advisor who follows no producer: ' || v_refusal;
    assert (select count(*) from public.emission_estimates) = 0, 'and reads none of the estimates';
    raise notice 'ok: an advisor without the producer neither types in nor reads';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    assert (public.create_entered_estimate(test.id('f2'), 2024, 455.2, null, null, null, 'Rapport GES 2024')).producer_id = test.id('p2'),
        'a manager types in for any farm of the organization';
    raise notice 'ok: a manager types in for every farm';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('f1')));
    assert v_refusal like '42501%', 'a viewer: ' || v_refusal;
    assert (select count(*) from public.emission_estimates where entry_mode = 'entered' and created_at >= now()) = 4,
        'a viewer reads the typed-in estimates of the organization';
    raise notice 'ok: a viewer reads them and types none in';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('f1')));
    assert v_refusal like '42501%', 'a partner''s user: ' || v_refusal;
    assert (select count(*) from public.emission_estimates) = 0, 'and reads none';
    raise notice 'ok: a partner''s user neither types in nor reads';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('f1')));
    assert v_refusal like '42501%', 'another organization''s administrator: ' || v_refusal;
    assert (select count(*) from public.emission_estimates where farm_id in (test.id('f1'), test.id('f2'), test.id('f3'))) = 0, 'and reads none of them';
    assert (public.create_entered_estimate(test.id('fb'), 2024, 12)).organization_id = test.id('org_b'), 'they type in for their own farm';
    raise notice 'ok: one organization never types into, nor reads, the other''s estimates';
end
$$;
reset role;

do $$ begin perform test.become_password_only('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('f1')));
    assert v_refusal like '42501 MFA_REQUIRED%', 'a session without the code: ' || v_refusal;
    assert (select count(*) from public.emission_estimates) = 0, 'and it reads no estimate';
    raise notice 'ok: the second-factor rule covers typing an estimate in';
end
$$;
reset role;

do $$
declare
    v_refusal text;
begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    v_refusal := test.refusal(format('select public.create_entered_estimate(%L, 2024, 100)', test.id('f1')));
    assert v_refusal like '42501%', 'anon: ' || v_refusal;
    reset role;
    assert test.estimates_of(test.id('f1')) = 0, 'still nothing on that farm';
    raise notice 'ok: nothing for a visitor who is not signed in';
end
$$;

-- Typed in and calculated, side by side ----------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_entered public.emission_estimates;
    v_calculated public.emission_estimates;
    v_corrected public.emission_estimates;
    v_refusal text;
begin
    v_entered := public.create_entered_estimate(test.id('f1'), 2025, 400);
    -- The calculation still works, and replaces what was typed in for that year.
    v_calculated := public.create_emission_estimate(test.id('f1'), 2025);
    assert v_calculated.entry_mode = 'calculated', 'a calculated estimate is marked as such';
    assert v_calculated.method_code = 'ipcc2006_tier1_farm' and v_calculated.factor_set_id is not null and v_calculated.gwp_set_code = 'AR6',
        'with its method, factor set and GWP set';
    assert v_calculated.ch4_kg > 0 and v_calculated.origin is null, 'and its own result';
    assert v_calculated.supersedes_id = v_entered.id, 'it replaces the typed-in estimate of the year';
    -- And a typed-in one replaces a calculated one.
    v_corrected := public.create_entered_estimate(test.id('f1'), 2025, 410.75, null, null, null, 'Corrigé après audit');
    assert v_corrected.supersedes_id = v_calculated.id, 'a typed-in estimate replaces the calculated one of the year';
    assert (select count(*) from public.emission_estimates where farm_id = test.id('f1')) = 3, 'the three are kept';

    -- A farm with nothing recorded cannot be calculated: it is typed in instead (f3, above).
    v_refusal := test.refusal(format('select public.create_emission_estimate(%L, 2025)', test.id('f3')));
    assert v_refusal like '22023%nothing recorded%', 'calculating a farm with nothing recorded: ' || v_refusal;

    -- Never changed, never deleted, as every estimate.
    v_refusal := test.refusal(format('update public.emission_estimates set co2e_kg = 1 where id = %L', v_corrected.id));
    assert v_refusal like '42501%', 'changing a typed-in estimate: ' || v_refusal;
    v_refusal := test.refusal(format('delete from public.emission_estimates where id = %L', v_corrected.id));
    assert v_refusal like '42501%', 'deleting a typed-in estimate: ' || v_refusal;
    raise notice 'ok: typed in and calculated estimates replace one another for a year, and neither is changed or deleted';
end
$$;
reset role;

-- Even the table's owner changes none (the app has no such right at all).
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('update public.emission_estimates set origin = ''autre'' where farm_id = %L', test.id('f1')));
    assert v_refusal like '42501%cannot be changed or deleted%', 'an update as the owner: ' || v_refusal;
    raise notice 'ok: the rule that estimates never change holds for typed-in ones';
end
$$;

-- The catalogue ------------------------------------------------------------------------------------------------------------

do $$
declare
    v_found text;
begin
    assert (select p.prosecdef from pg_proc p where p.oid = 'privileged.create_entered_estimate(uuid, integer, numeric, numeric, numeric, numeric, text, text)'::regprocedure),
        'the function runs with its owner''s rights, in schema privileged';
    assert not (select p.prosecdef from pg_proc p where p.oid = 'public.create_entered_estimate(uuid, integer, numeric, numeric, numeric, numeric, text, text)'::regprocedure),
        'its door in public runs with the caller''s rights';
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    where p.proname = 'create_entered_estimate' and has_function_privilege('anon', p.oid, 'execute');
    assert v_found is null, 'anon runs none of them: ' || coalesce(v_found, '');
    assert not has_table_privilege('authenticated', 'public.emission_estimates', 'insert')
       and not has_table_privilege('authenticated', 'public.emission_estimates', 'update')
       and not has_table_privilege('authenticated', 'public.emission_estimates', 'delete'),
        'the app still only reads the table';
    assert (select count(*) from public.emission_estimates where entry_mode is null) = 0, 'every estimate has its mode';
    raise notice 'ok: the function is privileged behind a door, closed to anon, and the table stays read-only for the app';
end
$$;

rollback;
