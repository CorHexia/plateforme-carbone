-- Emission intensity (20261128230000): a practice's estimated reduction of the
-- intensity, per kg of corrected milk and per kg of meat, and an assessment's
-- intensity per kg of meat beside the one per kg of milk. The team writes them
-- (the columns are granted), they are never negative, and the partner portal
-- hands them out. Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'manager' then 'a0000000-0000-4000-8000-000000000002'
        when 'adv'     then 'a0000000-0000-4000-8000-000000000003'
        when 'puser'   then 'a0000000-0000-4000-8000-000000000007'
        when 'org_a'   then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'      then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'      then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'      then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'      then 'd0000000-0000-4000-8000-000000000002'
        when 'P'       then 'e1000000-0000-4000-8000-000000000001'
        when 'X'       then 'e2000000-0000-4000-8000-000000000001'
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

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------------
-- Ferme Test (p1, dairy, followed by the advisor) and Ferme Roy (p2, beef),
-- both in project X with the dairy processor P, whose user is puser.

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['manager', 'adv', 'puser']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('adv'), 'advisor');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('adv'));
insert into public.farms (id, producer_id, name, production_types) values
    (test.id('f1'), test.id('p1'), 'Ferme Test', array['dairy']),
    (test.id('f2'), test.id('p2'), 'Ferme Roy', array['beef']);

insert into public.projects (id, organization_id, name, code, start_date, end_date) values
    (test.id('X'), test.id('org_a'), 'Projet X', 'PX', '2027-01-01', '2031-12-31');
insert into public.project_partners (project_id, partner_id, roles) values (test.id('X'), test.id('P'), array['processor']);
insert into public.project_farms (project_id, farm_id) values (test.id('X'), test.id('f1')), (test.id('X'), test.id('f2'));

-- The team writes them -----------------------------------------------------------------------------

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_id uuid;
begin
    -- A practice saving 50 t a year on Ferme Test: 1.17 → 1.137 kg CO2e/kg corrected milk.
    insert into public.farm_practices (farm_id, practice_id, project_id, estimated_reduction_t, estimated_reduction_pct,
                                       estimated_reduction_kg_per_kg_milk, duration_years)
    values (test.id('f1'), test.practice('A1'), test.id('X'), 50, 2.8, 0.033, 5)
    returning id into v_id;
    assert (select estimated_reduction_kg_per_kg_milk from public.farm_practices where id = v_id) = 0.033, 'saved as typed';

    update public.farm_practices set estimated_reduction_kg_per_kg_milk = 0.0326, estimated_reduction_kg_per_kg_meat = 0
    where id = v_id;
    assert (select estimated_reduction_kg_per_kg_milk from public.farm_practices where id = v_id) = 0.0326, 'changed';

    begin
        update public.farm_practices set estimated_reduction_kg_per_kg_milk = -0.01 where id = v_id;
        raise exception 'a negative reduction of the intensity was accepted';
    exception when check_violation then null;
    end;

    insert into public.farm_carbon_assessments (farm_id, kind, year, total_t_co2e, intensity_kg_per_kg_milk)
    values (test.id('f1'), 'reference', 2026, 1791, 1.17)
    returning id into v_id;
    update public.farm_carbon_assessments set intensity_kg_per_kg_meat = 0 where id = v_id;
    begin
        update public.farm_carbon_assessments set intensity_kg_per_kg_meat = -1 where id = v_id;
        raise exception 'a negative intensity was accepted';
    exception when check_violation then null;
    end;

    raise notice 'ok: the team writes the intensities, never negative';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    -- Ferme Roy raises beef: per kg of meat.
    insert into public.farm_carbon_assessments (farm_id, kind, year, total_t_co2e, intensity_kg_per_kg_meat)
    values (test.id('f2'), 'reference', 2026, 900, 18.5);
    insert into public.farm_practices (farm_id, practice_id, project_id, estimated_reduction_t, estimated_reduction_kg_per_kg_meat, duration_years)
    values (test.id('f2'), test.practice('A3'), test.id('X'), 25, 0.51, 4);
end
$$;
reset role;

-- The partner portal hands them out --------------------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
    v_milk jsonb;
    v_meat jsonb;
    v_assessment jsonb;
begin
    select item into v_milk from jsonb_array_elements(v_portal -> 'practices') as item where item ->> 'farm_id' = test.id('f1')::text;
    select item into v_meat from jsonb_array_elements(v_portal -> 'practices') as item where item ->> 'farm_id' = test.id('f2')::text;
    assert (v_milk ->> 'estimated_reduction_kg_per_kg_milk')::numeric = 0.0326, 'the practice''s reduction per kg of milk';
    assert (v_milk ->> 'estimated_reduction_kg_per_kg_meat')::numeric = 0, 'and per kg of meat';
    assert v_milk -> 'farm' -> 'production_types' = '["dairy"]'::jsonb, 'with what its farm produces';
    assert (v_meat ->> 'estimated_reduction_kg_per_kg_meat')::numeric = 0.51 and v_meat -> 'estimated_reduction_kg_per_kg_milk' = 'null'::jsonb,
        'a beef farm''s practice, per kg of meat only';

    select item into v_assessment from jsonb_array_elements(v_portal -> 'assessments') as item where item ->> 'farm_id' = test.id('f2')::text;
    assert (v_assessment ->> 'intensity_kg_per_kg_meat')::numeric = 18.5, 'the assessment''s intensity per kg of meat';
    select item into v_assessment from jsonb_array_elements(v_portal -> 'assessments') as item where item ->> 'farm_id' = test.id('f1')::text;
    assert (v_assessment ->> 'intensity_kg_per_kg_milk')::numeric = 1.17, 'and per kg of milk, as before';

    raise notice 'ok: the partner portal shows the intensities';
end
$$;
reset role;

rollback;
