-- Third-party verification of a practice's year (20261128221500): whether an
-- outside body verified the adoption and gave a proof. Written like the other
-- answers, kept in the history, and never part of the adoption eligibility.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'advisor'  then 'a0000000-0000-4000-8000-000000000003'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'partner'  then 'e1000000-0000-4000-8000-000000000001'
        when 'project'  then 'e2000000-0000-4000-8000-000000000001'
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

-- Owner rights: the practice catalogue and the history are read whoever the current user is.
create function test.practice(p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id('org_a') and code = p_code
$$;

create function test.audited_change(p_record uuid, p_column text) returns text
language sql stable security definer as $$
    select new_data ->> p_column from public.audit_log
    where table_name = 'farm_practice_years' and record_id = p_record and action = 'update'
    order by id desc limit 1
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (test.id('advisor'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'advisor@example.com', now(), '{}', '{}', now(), now());

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.memberships (organization_id, user_id, role) values (test.id('org_a'), test.id('advisor'), 'advisor');
insert into public.producers (id, organization_id, kind, first_name, last_name)
values (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name, production_types) values (test.id('f1'), test.id('p1'), 'Ferme Test', array['dairy']);
insert into public.partners (id, organization_id, name) values (test.id('partner'), test.id('org_a'), 'Vérif Carbone');
insert into public.projects (id, organization_id, name, start_date, end_date, adoption_incentive, performance_incentive)
values (test.id('project'), test.id('org_a'), 'Projet 2027-2031', '2027-01-01', '2031-12-31', 1000, 10000);
insert into public.project_partners (project_id, partner_id) values (test.id('project'), test.id('partner'));
insert into public.project_farms (project_id, farm_id) values (test.id('project'), test.id('f1'));

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_practice uuid;
    v_year public.farm_practice_years;
begin
    insert into public.farm_practices (farm_id, practice_id, project_id, implemented_year, duration_years, estimated_reduction_t)
    values (test.id('f1'), test.practice('A1'), test.id('project'), 2027, 5, 50)
    returning id into v_practice;

    -- Recorded with the year, as the follow-up dialog sends them.
    insert into public.farm_practice_years (farm_practice_id, year, reduction_t, proof_received, advisor_verified,
                                            third_party_verified, third_party_proof)
    values (v_practice, 2027, 50, 'pending', 'pending', 'yes', 'yes')
    returning * into v_year;
    assert v_year.third_party_verified = 'yes' and v_year.third_party_proof = 'yes', 'both answers are saved';
    assert v_year.adoption_eligible = 'pending',
        'a third party''s verification and proof do not make the year eligible: only the proof received and the advisor do';

    -- Changed alone, like any other answer.
    update public.farm_practice_years set third_party_verified = 'no', third_party_proof = 'pending' where id = v_year.id
    returning * into v_year;
    assert v_year.third_party_verified = 'no' and v_year.third_party_proof = 'pending', 'both answers can be changed';
    assert v_year.adoption_eligible = 'pending', 'a refusal by the third party does not make the year ineligible either';
    assert test.audited_change(v_year.id, 'third_party_verified') = 'no', 'the change is in the history';

    update public.farm_practice_years set proof_received = 'yes', advisor_verified = 'yes', third_party_verified = null, third_party_proof = null
    where id = v_year.id returning * into v_year;
    assert v_year.adoption_eligible = 'yes', 'the year is eligible without any third party';

    begin
        update public.farm_practice_years set third_party_proof = 'maybe' where id = v_year.id;
        raise exception 'an unknown answer was accepted';
    exception when check_violation then null;
    end;
    raise notice 'ok: third-party verification and proof are information only';
end
$$;
reset role;

rollback;
