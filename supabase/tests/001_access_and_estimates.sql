-- Access rules and the estimate engine, checked on throwaway fixtures.
-- Everything runs in one transaction that rolls back at the end.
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
        when 'viewer'   then 'a0000000-0000-4000-8000-000000000004'
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'stranger' then 'a0000000-0000-4000-8000-000000000006'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'p3'       then 'c0000000-0000-4000-8000-000000000003'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'f3'       then 'd0000000-0000-4000-8000-000000000003'
    end::uuid
$$;

-- Sets the JWT claims the API would set for this user (auth.uid() reads them).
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

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner, so RLS does not apply) -------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'outsider', 'stranger']) as u (name);

insert into public.organizations (id, name) values
    (test.id('org_a'), 'Test org A'),
    (test.id('org_b'), 'Test org B');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');

insert into public.producers (id, organization_id, kind, first_name, last_name, status)
values (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay', 'active');
insert into public.producers (id, organization_id, kind, legal_name, trade_name, status)
values (test.id('p2'), test.id('org_a'), 'company', 'Ferme laitière Gagnon inc.', 'Ferme Gagnon', 'onboarding');
insert into public.producers (id, organization_id, kind, first_name, last_name)
values (test.id('p3'), test.id('org_b'), 'individual', 'Paul', 'Autre');

insert into public.producer_assignments (producer_id, user_id)
values (test.id('p1'), test.id('advisor'));

insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Tremblay'),
    (test.id('f2'), test.id('p2'), 'Site Gagnon nord'),
    (test.id('f3'), test.id('p3'), 'Ferme Autre');

insert into public.livestock_inventories (farm_id, year, category_code, head_count) values
    (test.id('f1'), 2025, 'dairy_cattle', 100),
    (test.id('f1'), 2025, 'other_cattle', 50),
    (test.id('f1'), 2025, 'poultry', 200),
    (test.id('f2'), 2025, 'sheep', 40);

-- Derived columns and inheritance ---------------------------------------------

do $$
begin
    assert (select display_name from public.producers where id = test.id('p1')) = 'Jeanne Tremblay',
        'individual display name';
    assert (select display_name from public.producers where id = test.id('p2')) = 'Ferme Gagnon',
        'company display name prefers the trade name';
    assert (select organization_id from public.farms where id = test.id('f1')) = test.id('org_a'),
        'a farm inherits its organization';
    assert (select producer_id from public.livestock_inventories where farm_id = test.id('f2')) = test.id('p2'),
        'livestock inherits its producer';
    assert (select count(*) from public.profiles where id = test.id('admin')) = 1,
        'the auth.users trigger creates the profile';

    begin
        insert into public.producers (organization_id, kind, trade_name)
        values (test.id('org_a'), 'company', 'No legal name');
        raise exception 'a company without a legal name was accepted';
    exception when check_violation then null;
    end;

    raise notice 'ok: derived columns, inheritance, required names';
end
$$;

-- Anonymous visitors -------------------------------------------------------------

set local role anon;
do $$
begin
    begin
        perform 1 from public.producers;
        raise exception 'anon read producers';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: anon has no access';
end
$$;
reset role;

-- A signed-in user without membership ---------------------------------------------

do $$ begin perform test.become('stranger'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.producers) = 0, 'no membership, no producers';
    assert jsonb_array_length(public.my_access() -> 'memberships') = 0, 'my_access lists no membership';
    raise notice 'ok: no membership, no data';
end
$$;
reset role;

-- Advisor: assigned producers only; the estimate engine ------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
    v_new_producer uuid;
    v_first public.emission_estimates;
    v_second public.emission_estimates;
begin
    assert (select count(*) from public.producers) = 1, 'advisor sees only the assigned producer';
    assert (select count(*) from public.farms) = 1, 'advisor sees only farms of assigned producers';

    insert into public.livestock_inventories (farm_id, year, category_code, head_count)
    values (test.id('f1'), 2026, 'dairy_cattle', 110);

    begin
        insert into public.farms (producer_id, name) values (test.id('p2'), 'Not assigned');
        raise exception 'advisor added a farm to an unassigned producer';
    exception when insufficient_privilege then null;
    end;

    update public.producers set status = 'paused' where id = test.id('p2');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'advisor cannot update an unassigned producer';

    insert into public.producers (organization_id, kind, first_name, last_name)
    values (test.id('org_a'), 'individual', 'Luc', 'Nouveau')
    returning id into v_new_producer;
    assert exists (
        select 1 from public.producer_assignments
        where producer_id = v_new_producer and user_id = test.id('advisor')
    ), 'an advisor is assigned to the producer they create';
    insert into public.farms (producer_id, name) values (v_new_producer, 'Ferme Nouveau');
    assert (select count(*) from public.producers) = 2, 'advisor now sees the new producer too';

    -- Method 2 (whole farm), all rows on solid storage at 10 °C or less:
    -- CH4 = enteric 100×128 + 50×53 + manure 100×48 + 50×1 + 200×0.02 = 20304
    -- N2O = Σ N×Nex×(EF3 + FracGasMS×EF4)×44/28 ≈ 155.368 (see 003 for the details)
    v_first := public.create_emission_estimate(test.id('f1'), 2025);
    assert v_first.ch4_kg = 20304, format('CH4 should be 20304, got %s', v_first.ch4_kg);
    assert abs(v_first.n2o_kg - 155.368) < 0.01, format('N2O should be about 155.368, got %s', v_first.n2o_kg);
    assert abs(v_first.co2e_kg - (v_first.ch4_kg * 27 + v_first.n2o_kg * 273)) < 0.5,
        format('CO2e (AR6) = CH4×27 + N2O×273, got %s', v_first.co2e_kg);
    assert v_first.warnings @> array['no_factor:enteric:poultry', 'no_frac_gas:poultry:solid_storage'],
        format('poultry has no enteric factor nor a volatilisation fraction on solid storage, got %s', v_first.warnings);
    assert v_first.method_code = 'ipcc2006_tier1_farm', 'new estimates use method 2';
    assert v_first.supersedes_id is null, 'a first estimate supersedes nothing';
    assert v_first.created_by = test.id('advisor'), 'the caller is the author';
    assert v_first.producer_id = test.id('p1'), 'an estimate inherits its producer';

    v_second := public.create_emission_estimate(test.id('f1'), 2025, 'AR5', 'with AR5');
    assert abs(v_second.co2e_kg - (v_second.ch4_kg * 28 + v_second.n2o_kg * 265)) < 0.5,
        format('CO2e (AR5) = CH4×28 + N2O×265, got %s', v_second.co2e_kg);
    assert v_second.supersedes_id = v_first.id, 'the second estimate supersedes the first';

    begin
        update public.emission_estimates set co2e_kg = 0 where id = v_first.id;
        raise exception 'an estimate was edited';
    exception when insufficient_privilege then null;
    end;

    begin
        insert into public.emission_estimates (farm_id, year, method_code, method_version,
                                               factor_set_id, gwp_set_code, inputs, results)
        values (test.id('f1'), 2025, 'made_up', 1,
                (select id from public.emission_factor_sets limit 1), 'AR6', '{}', '{}');
        raise exception 'an estimate was typed in by hand';
    exception when insufficient_privilege then null;
    end;

    begin
        perform public.create_emission_estimate(test.id('f2'), 2025);
        raise exception 'advisor estimated an unassigned farm';
    exception when insufficient_privilege then null;
    end;

    begin
        perform public.create_emission_estimate(test.id('f1'), 2019);
        raise exception 'an estimate without livestock was accepted';
    exception when invalid_parameter_value then null;
    end;

    assert (select count(*) from public.audit_log where producer_id = test.id('p2')) = 0,
        'advisor cannot read the history of unassigned producers';
    assert exists (
        select 1 from public.audit_log
        where producer_id = test.id('p1') and table_name = 'livestock_inventories'
          and action = 'insert' and actor_id = test.id('advisor')
    ), 'the advisor''s change is in the history with its author';

    raise notice 'ok: advisor scope, estimate engine, immutable estimates';
end
$$;
reset role;

-- Viewer: reads everything in the organization, writes nothing ---------------------

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.producers) = 3, 'viewer sees every producer of the organization';

    begin
        insert into public.producers (organization_id, kind, first_name)
        values (test.id('org_a'), 'individual', 'Nope');
        raise exception 'a viewer created a producer';
    exception when insufficient_privilege then null;
    end;

    update public.producers set status = 'paused' where id = test.id('p1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a viewer cannot update';

    begin
        perform public.create_emission_estimate(test.id('f1'), 2025);
        raise exception 'a viewer created an estimate';
    exception when insufficient_privilege then null;
    end;

    assert (public.dashboard_summary() ->> 'producers_total')::int = 3,
        'the dashboard counts what the viewer can see';
    assert (public.dashboard_summary() -> 'estimates' ->> 'farms_estimated')::int = 1,
        'one farm has an estimate';

    raise notice 'ok: viewer is read-only';
end
$$;
reset role;

-- Manager: writes everything, deletes nothing ---------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.producers set status = 'active' where id = test.id('p2');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'a manager updates any producer of the organization';

    delete from public.producers where id = test.id('p2');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a manager cannot delete producers';

    assert exists (
        select 1 from public.audit_log
        where producer_id = test.id('p2') and action = 'update'
          and changed_fields = array['status'] and actor_id = test.id('manager')
    ), 'the status change is in the history with its author';

    raise notice 'ok: manager writes, cannot delete';
end
$$;
reset role;

-- Another organization ----------------------------------------------------------------

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.producers) = 1, 'another organization sees only its own producer';
    assert (select count(*) from public.audit_log where organization_id = test.id('org_a')) = 0,
        'no history from another organization';
    assert (select count(*) from public.profiles where id = test.id('admin')) = 0,
        'no profiles from another organization';
    raise notice 'ok: organizations are isolated';
end
$$;
reset role;

-- Admin ---------------------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.producers) = 3, 'an admin sees the organization''s producers';

    begin
        update public.memberships set role = 'viewer'
        where user_id = test.id('admin') and organization_id = test.id('org_a');
        raise exception 'the last admin demoted themselves';
    exception when check_violation then null;
    end;

    delete from public.farms where id = test.id('f1');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'an admin deletes a farm';
    assert (select count(*) from public.emission_estimates where farm_id = test.id('f1')) = 0,
        'estimates follow their farm when it is deleted';

    assert jsonb_array_length(public.my_access() -> 'memberships') = 1, 'my_access lists the membership';

    raise notice 'ok: admin, last-admin guard, cascade through immutable estimates';
end
$$;
reset role;

rollback;
