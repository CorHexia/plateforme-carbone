-- The performance incentive is confirmed farm by farm (20261130120000): those
-- who manage projects confirm an amount, as calculated or changed; the database
-- records who and when and keeps the calculation of that moment; follow-up
-- entered afterwards leaves a confirmed amount alone; the partner portal hands
-- the confirmation over without the team's note.
-- Throwaway fixtures in one transaction that rolls back at the end.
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
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'partner'  then 'e1000000-0000-4000-8000-000000000001'
        when 'project'  then 'e2000000-0000-4000-8000-000000000001'
        when 'bare'     then 'e2000000-0000-4000-8000-000000000002'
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

-- Owner rights: read whoever the current user is.
create function test.practice(p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id('org_a') and code = p_code
$$;

-- A farm's enrollment in a project.
create function test.enrollment(p_farm text, p_project text default 'project') returns public.project_farms
language sql stable security definer as $$
    select pf from public.project_farms pf where pf.project_id = test.id(p_project) and pf.farm_id = test.id(p_farm)
$$;

-- A farm's practice of that code in the project.
create function test.fp(p_farm text, p_code text) returns uuid
language sql stable security definer as $$
    select fp.id from public.farm_practices fp
    where fp.farm_id = test.id(p_farm) and fp.project_id = test.id('project') and fp.practice_id = test.practice(p_code)
$$;

create function test.calculation(p_farm text, out full_amount numeric, out estimated_t numeric, out observed_t numeric, out amount numeric)
language sql stable security definer as $$
    select * from private.performance_incentive(test.id('project'), test.id(p_farm))
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer');
insert into public.producers (id, organization_id, kind, first_name, last_name)
values (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name, production_types) values
    (test.id('f1'), test.id('p1'), 'Ferme Lachance', array['dairy']),
    (test.id('f2'), test.id('p1'), 'Ferme du Rang', array['dairy']);
insert into public.partners (id, organization_id, name) values (test.id('partner'), test.id('org_a'), 'Laiterie du Nord');
-- Signed in 2026, counted from 2028 to 2032; "bare" has no performance incentive.
insert into public.projects (id, organization_id, name, start_date, end_date, incentives_start_year, adoption_incentive, performance_incentive)
values (test.id('project'), test.id('org_a'), 'Lait bas carbone', '2026-10-01', '2032-03-31', 2028, 1000, 10000),
       (test.id('bare'), test.id('org_a'), 'Sans incitatif de performance', '2027-01-01', '2031-12-31', null, 1000, null);
insert into public.project_partners (project_id, partner_id) values (test.id('project'), test.id('partner')), (test.id('bare'), test.id('partner'));
insert into public.project_farms (project_id, farm_id) values
    (test.id('project'), test.id('f1')), (test.id('project'), test.id('f2')), (test.id('bare'), test.id('f1'));

-- The workbook's example, on the project's own years: 250 t + 100 t estimated,
-- 225 t + 100 t observed. A tonne typed in 2027, a preparation year, does not count.
do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_first uuid;
    v_second uuid;
    v_weak uuid;
begin
    insert into public.farm_practices (farm_id, practice_id, project_id, planned_year, implemented_year, duration_years, estimated_reduction_t)
    values (test.id('f1'), test.practice('A1'), test.id('project'), 2028, 2028, 5, 50)
    returning id into v_first;
    insert into public.farm_practices (farm_id, practice_id, project_id, planned_year, implemented_year, duration_years, estimated_reduction_t)
    values (test.id('f1'), test.practice('A3'), test.id('project'), 2028, 2028, 5, 20)
    returning id into v_second;
    insert into public.farm_practice_years (farm_practice_id, year, reduction_t)
    values (v_first, 2027, 999), (v_first, 2028, 50), (v_first, 2029, 50), (v_first, 2030, 50), (v_first, 2031, 50), (v_first, 2032, 25),
           (v_second, 2028, 20), (v_second, 2029, 20), (v_second, 2030, 20), (v_second, 2031, 20), (v_second, 2032, 20);
    -- The other farm did worse than before: a negative reduction.
    insert into public.farm_practices (farm_id, practice_id, project_id, planned_year, implemented_year, duration_years, estimated_reduction_t)
    values (test.id('f2'), test.practice('A1'), test.id('project'), 2028, 2028, 5, 10)
    returning id into v_weak;
    insert into public.farm_practice_years (farm_practice_id, year, reduction_t) values (v_weak, 2028, -5);
end
$$;
reset role;

-- The calculation ------------------------------------------------------------------------------------

do $$
declare
    v record;
begin
    select * into v from test.calculation('f1');
    assert v.full_amount = 10000 and v.estimated_t = 350 and v.observed_t = 325,
        format('the terms: 10 000 $, 350 t estimated, 325 t observed over the counted years (got %s, %s, %s)', v.full_amount, v.estimated_t, v.observed_t);
    assert v.amount = 9285.71, format('10 000 $ × 325 ÷ 350 = 9 285,71 $, rounded to 9 286 $ (got %s)', v.amount);
    select * into v from test.calculation('f2');
    assert v.estimated_t = 50 and v.observed_t = -5 and v.amount = 0, 'a negative reduction earns nothing, never less';
    raise notice 'ok: the calculation is the workbook''s, over the counted years';
end
$$;

-- Who confirms -----------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    update public.project_farms set performance_amount = 9286 where id = (test.enrollment('f1')).id;
    if found then raise exception 'an advisor confirmed a performance incentive'; end if;
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    update public.project_farms set performance_amount = 9286 where id = (test.enrollment('f1')).id;
    if found then raise exception 'a viewer confirmed a performance incentive'; end if;
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_row public.project_farms;
begin
    update public.project_farms set performance_amount = 9286, performance_note = '  Arrondi au dollar  '
    where id = (test.enrollment('f1')).id;
    v_row := test.enrollment('f1');
    assert v_row.performance_amount = 9286 and v_row.performance_note = 'Arrondi au dollar', 'the amount and its note are kept';
    assert v_row.performance_confirmed_by = test.id('manager') and v_row.performance_confirmed_at is not null, 'the database records who and when';
    assert v_row.performance_calculated = 9285.71 and v_row.performance_full = 10000
        and v_row.performance_estimated_t = 350 and v_row.performance_observed_t = 325,
        'with the calculation of that moment';

    -- Who, when and the calculation are not the API's to write.
    begin
        update public.project_farms set performance_confirmed_by = test.id('advisor') where id = v_row.id;
        raise exception 'the confirmation''s author was changed through the API';
    exception when insufficient_privilege then null;
    end;
    begin
        update public.project_farms set performance_calculated = 1 where id = v_row.id;
        raise exception 'the kept calculation was changed through the API';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.project_farms (project_id, farm_id, performance_amount) values (test.id('bare'), test.id('f2'), 100);
        raise exception 'a farm was enrolled with a confirmed amount';
    exception when insufficient_privilege then null;
    end;

    -- Never above the project's incentive, never negative.
    begin
        update public.project_farms set performance_amount = 10000.01 where id = v_row.id;
        raise exception 'an amount above the project''s performance incentive was accepted';
    exception when check_violation then
        assert sqlerrm like '%above the project''s incentive%', sqlerrm;
    end;
    begin
        update public.project_farms set performance_amount = -1 where id = v_row.id;
        raise exception 'a negative amount was accepted';
    exception when check_violation then null;
    end;
    -- A project without a performance incentive has nothing to confirm.
    begin
        update public.project_farms set performance_amount = 0 where id = (test.enrollment('f1', 'bare')).id;
        raise exception 'an amount was confirmed in a project without a performance incentive';
    exception when check_violation then
        assert sqlerrm like '%no performance incentive%', sqlerrm;
    end;
    assert (test.enrollment('f1')).performance_amount = 9286, 'a refused change leaves the confirmation as it was';
    raise notice 'ok: managers confirm, within the project''s incentive; who, when and the calculation are the database''s';
end
$$;
reset role;

-- Follow-up entered afterwards -------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_row public.project_farms;
begin
    -- The last year is corrected: 350 t observed now, the whole objective.
    update public.farm_practice_years set reduction_t = 50 where farm_practice_id = test.fp('f1', 'A1') and year = 2032;
    assert (select amount from test.calculation('f1')) = 10000, 'the calculation follows the follow-up';
    v_row := test.enrollment('f1');
    assert v_row.performance_amount = 9286 and v_row.performance_calculated = 9285.71 and v_row.performance_observed_t = 325,
        'a confirmed amount, and the calculation kept with it, do not';
    raise notice 'ok: follow-up entered after the confirmation leaves it alone';
end
$$;
reset role;

-- Corrected, changed, withdrawn ------------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_row public.project_farms;
begin
    -- The note alone: the confirmation stands as the manager made it.
    update public.project_farms set performance_note = 'Arrondi au dollar près' where id = (test.enrollment('f1')).id;
    v_row := test.enrollment('f1');
    assert v_row.performance_note = 'Arrondi au dollar près' and v_row.performance_confirmed_by = test.id('manager')
        and v_row.performance_calculated = 9285.71, 'a corrected note keeps who confirmed and the calculation';

    -- Another amount: a new confirmation, with today's calculation.
    update public.project_farms set performance_amount = 10000 where id = v_row.id;
    v_row := test.enrollment('f1');
    assert v_row.performance_amount = 10000 and v_row.performance_confirmed_by = test.id('admin'), 'a changed amount is a new confirmation, by who changed it';
    assert v_row.performance_calculated = 10000 and v_row.performance_observed_t = 350, 'with the calculation as it stands now';
    assert v_row.performance_note = 'Arrondi au dollar près', 'the note stays unless it is changed too';
end
$$;
reset role;

-- More than the objective: the calculation stops at the whole incentive.
do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    update public.farm_practice_years set reduction_t = 100 where farm_practice_id = test.fp('f1', 'A1') and year = 2032;
    assert (select observed_t from test.calculation('f1')) = 400 and (select amount from test.calculation('f1')) = 10000,
        '400 t observed for 350 t estimated: 10 000 $, not more';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_row public.project_farms;
begin
    update public.project_farms set performance_amount = 8000, performance_note = null where id = (test.enrollment('f1')).id;
    v_row := test.enrollment('f1');
    assert v_row.performance_amount = 8000 and v_row.performance_calculated = 10000 and v_row.performance_observed_t = 400 and v_row.performance_note is null,
        'an amount below the calculation is kept beside it';

    -- Withdrawn: nothing is left of it.
    update public.project_farms set performance_amount = null where id = v_row.id;
    v_row := test.enrollment('f1');
    assert v_row.performance_amount is null and v_row.performance_confirmed_at is null and v_row.performance_confirmed_by is null
        and v_row.performance_calculated is null and v_row.performance_full is null
        and v_row.performance_estimated_t is null and v_row.performance_observed_t is null,
        'a withdrawn confirmation leaves nothing behind';
    -- A note without an amount is not kept.
    update public.project_farms set performance_note = 'À revoir' where id = v_row.id;
    assert (test.enrollment('f1')).performance_note is null, 'a note needs a confirmed amount';

    -- Nothing earned is a decision too.
    update public.project_farms set performance_amount = 0 where id = (test.enrollment('f2')).id;
    v_row := test.enrollment('f2');
    assert v_row.performance_amount = 0 and v_row.performance_calculated = 0 and v_row.performance_confirmed_by = test.id('admin'),
        'an amount of 0 $ can be confirmed';

    -- The enrollment's other changes leave the confirmation alone.
    update public.project_farms set status = 'completed', notes = 'Projet terminé' where id = v_row.id;
    v_row := test.enrollment('f2');
    assert v_row.status = 'completed' and v_row.performance_amount = 0 and v_row.performance_confirmed_by = test.id('admin'),
        'the enrollment''s status changes without touching the confirmation';
    raise notice 'ok: a note is corrected, an amount changed (a new confirmation) or withdrawn';
end
$$;
reset role;

-- The history and the partner portal -------------------------------------------------------------------

do $$
declare
    v_count integer;
begin
    select count(*) into v_count
    from public.audit_log a
    where a.table_name = 'project_farms' and a.record_id = (test.enrollment('f1')).id
      and a.action = 'update' and 'performance_amount' = any (a.changed_fields);
    -- Confirmed, changed twice, withdrawn.
    assert v_count = 4, format('each confirmation, change and withdrawal is in the history (%s)', v_count);
    assert exists (
        select 1 from public.audit_log a
        where a.table_name = 'project_farms' and a.record_id = (test.enrollment('f1')).id
          and a.actor_id = test.id('manager') and (a.new_data ->> 'performance_amount')::numeric = 9286
    ), 'with who confirmed what';
    raise notice 'ok: the history keeps every confirmation';
end
$$;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb;
    v_practice jsonb;
begin
    update public.project_farms set performance_amount = 10000, performance_note = 'Objectif dépassé' where id = (test.enrollment('f1')).id;
    v_portal := public.partner_portal(test.id('partner'));
    select p into v_practice from jsonb_array_elements(v_portal -> 'practices') p where p ->> 'id' = test.fp('f1', 'A1')::text;
    assert (v_practice -> 'enrollment' ->> 'performance_amount')::numeric = 10000
        and (v_practice -> 'enrollment' ->> 'performance_calculated')::numeric = 10000
        and v_practice -> 'enrollment' ->> 'performance_confirmed_at' is not null
        and v_practice -> 'enrollment' ->> 'id' = (test.enrollment('f1')).id::text,
        'the portal hands each practice''s enrollment over, with the confirmed amount';
    assert not (v_practice -> 'enrollment' ? 'performance_note') and not (v_practice -> 'enrollment' ? 'performance_confirmed_by'),
        'without the team''s note, nor who confirmed';
    assert (v_practice -> 'project' ->> 'incentives_start_year')::integer = 2028 and v_practice ? 'years' and v_practice ? 'farm',
        'and what it handed over before';
    raise notice 'ok: the partner portal hands the confirmation over';
end
$$;
reset role;

rollback;
