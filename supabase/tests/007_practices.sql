-- Reduction practices: the organization's catalogue, the practices of a farm
-- (with their years, notes and documents) and the program's view of a farm
-- (dashboard columns, carbon assessments). Throwaway fixtures in one
-- transaction that rolls back at the end.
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
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'partner'  then 'e1000000-0000-4000-8000-000000000001'
        when 'project'  then 'e2000000-0000-4000-8000-000000000001'
        when 'doc'      then 'e4000000-0000-4000-8000-000000000001'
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

-- Rows created during the test, by the name they were saved under (ids are the database's).
create function test.ref(p_name text) returns uuid
language sql stable as $$
    select current_setting('test.' || p_name)::uuid
$$;

-- Owner rights: a test may name a practice the current user cannot see.
create function test.practice(p_organization text, p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id(p_organization) and code = p_code
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'outsider']) as u (name);

insert into public.organizations (id, name) values
    (test.id('org_a'), 'Test org A'),
    (test.id('org_b'), 'Test org B');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name, production_types) values
    (test.id('f1'), test.id('p1'), 'Ferme Test', array['dairy']),
    (test.id('f2'), test.id('p2'), 'Ferme Roy', array['dairy']);

insert into public.partners (id, organization_id, name) values (test.id('partner'), test.id('org_a'), 'Laiterie du Nord');
insert into public.projects (id, organization_id, name, start_date, end_date, adoption_incentive, performance_incentive)
values (test.id('project'), test.id('org_a'), 'Projet 2027-2031', '2027-01-01', '2031-12-31', 1000, 10000);
insert into public.project_partners (project_id, partner_id) values (test.id('project'), test.id('partner'));
insert into public.project_farms (project_id, farm_id) values
    (test.id('project'), test.id('f1')),
    (test.id('project'), test.id('f2'));

-- The catalogue -----------------------------------------------------------------------------

do $$
begin
    assert (select count(*) from public.practices where organization_id = test.id('org_a')) = 8,
        'a new organization starts with the eight default practices';
    assert (select string_agg(code, ' ' order by sort_order) from public.practices where organization_id = test.id('org_b'))
        = 'A1 A2 A3 A4 A6 A7 A8 V6', 'in the default order';
    assert (select name from public.practices where id = test.practice('org_a', 'A8')) = 'Ajouter le Bovaer (3-NOP) à la ration',
        'with the default names';
    raise notice 'ok: new organizations get the default catalogue';
end
$$;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_added integer;
begin
    update public.practices set name = 'Ration optimisée', color = '#123456', description = 'Notre version'
    where id = test.practice('org_a', 'A1');
    insert into public.practices (organization_id, code, name, color, sort_order)
    values (test.id('org_a'), 'C1', 'Couvrir la fosse', '#22706a', 90);

    begin
        insert into public.practices (organization_id, code, name, color) values (test.id('org_a'), 'C2', 'Couleur', 'green');
        raise exception 'a colour that is not #rrggbb was accepted';
    exception when check_violation then null;
    end;
    begin
        insert into public.practices (organization_id, code, name) values (test.id('org_a'), 'C1', 'Doublon');
        raise exception 'a duplicate code was accepted';
    exception when unique_violation then null;
    end;

    delete from public.practices where id = test.practice('org_a', 'A7');
    v_added := public.restore_default_practices(test.id('org_a'));
    assert v_added = 1, 'restoring puts back the deleted default only';
    assert (select name from public.practices where id = test.practice('org_a', 'A1')) = 'Ration optimisée',
        'a renamed default keeps its new name';

    begin
        perform public.restore_default_practices(test.id('org_b'));
        raise exception 'an admin restored another organization''s catalogue';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: admins edit the catalogue and restore the defaults';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.practices) = 9, 'a manager reads the catalogue';
    update public.practices set name = 'Non' where id = test.practice('org_a', 'A2');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a manager cannot change the catalogue';
    begin
        perform public.restore_default_practices(test.id('org_a'));
        raise exception 'a manager restored the catalogue';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: only admins change the catalogue';
end
$$;
reset role;

-- Practices of a farm --------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_practice public.farm_practices;
    v_rows integer;
begin
    insert into public.farm_practices (
        farm_id, practice_id, project_id, status, planned_year, implemented_year, duration_years,
        estimated_reduction_t, estimated_reduction_pct, follow_up, cost_level, subsidy, performance_eligible
    ) values (
        test.id('f1'), test.practice('org_a', 'A1'), test.id('project'), 'planned', 2027, 2027, 5,
        50, 4, 'pending', 'low', 'no', 'yes'
    ) returning * into v_practice;
    perform set_config('test.fp1', v_practice.id::text, true);
    assert v_practice.status = 'implemented', 'an actual implementation year means the practice is implemented';
    assert v_practice.organization_id = test.id('org_a') and v_practice.producer_id = test.id('p1'),
        'the practice takes the farm''s organization and producer';
    assert v_practice.estimated_total_t = 250, 'estimated total = 50 t/yr × 5 years';
    assert v_practice.created_by = test.id('advisor'), 'the author is recorded';

    insert into public.farm_practices (farm_id, practice_id, project_id, status, planned_year, implemented_year, duration_years, estimated_reduction_t, estimated_reduction_pct)
    values (test.id('f1'), test.practice('org_a', 'A3'), test.id('project'), 'in_progress', 2028, 2029, 4, 25, 2)
    returning * into v_practice;
    perform set_config('test.fp2', v_practice.id::text, true);
    assert v_practice.status = 'implemented', 'in progress with an actual year becomes implemented';

    begin
        insert into public.farm_practices (farm_id, practice_id, project_id)
        values (test.id('f1'), test.practice('org_a', 'A1'), test.id('project'));
        raise exception 'the same practice was planned twice in the same project';
    exception when unique_violation then null;
    end;
    -- Without a project, once per farm too (null counts as a value).
    insert into public.farm_practices (farm_id, practice_id) values (test.id('f1'), test.practice('org_a', 'V6'));
    begin
        insert into public.farm_practices (farm_id, practice_id) values (test.id('f1'), test.practice('org_a', 'V6'));
        raise exception 'the same practice was planned twice without a project';
    exception when unique_violation then null;
    end;

    begin
        insert into public.farm_practices (farm_id, practice_id) values (test.id('f1'), test.practice('org_b', 'A1'));
        raise exception 'another organization''s practice was used';
    exception when check_violation then null;
    end;
    begin
        insert into public.farm_practices (farm_id, practice_id, status) values (test.id('f1'), test.practice('org_a', 'A4'), 'done');
        raise exception 'an unknown status was accepted';
    exception when check_violation then null;
    end;
    begin
        insert into public.farm_practices (farm_id, practice_id) values (test.id('f2'), test.practice('org_a', 'A4'));
        raise exception 'the advisor planned a practice for an unassigned producer';
    exception when insufficient_privilege then null;
    end;

    -- The year-by-year follow-up of the sheet.
    -- The adoption incentive's eligibility is never typed: it follows from proof and verification.
    insert into public.farm_practice_years (farm_practice_id, year, reduction_t, reduction_pct, proof_received, advisor_verified)
    select test.ref('fp1'), y, 50, 4, 'yes', 'yes' from generate_series(2027, 2031) as y;
    insert into public.farm_practice_years (farm_practice_id, year, reduction_t, reduction_pct, proof_received, advisor_verified)
    values (test.ref('fp2'), 2027, null, null, 'no', 'no'),
           (test.ref('fp2'), 2028, 0, 0, 'no', 'no'),
           (test.ref('fp2'), 2029, 25, 2, 'yes', 'yes'),
           (test.ref('fp2'), 2030, 25, 2, 'yes', 'yes'),
           (test.ref('fp2'), 2031, 25, 2, 'yes', 'yes');
    assert (select array_agg(adoption_eligible order by year) from public.farm_practice_years where farm_practice_id = test.ref('fp2'))
        = array['na', 'na', 'yes', 'yes', 'yes'], 'NA before the practice is in place, yes once proven and verified (the sheet''s A3 row)';
    assert (select bool_and(adoption_eligible = 'yes') from public.farm_practice_years where farm_practice_id = test.ref('fp1')),
        'every verified year of A1 is eligible';
    assert (select status from public.farm_practices where id = test.ref('fp1')) = 'verified', 'an advisor''s verification makes the practice verified';
    assert exists (
        select 1 from public.audit_log
        where table_name = 'farm_practices' and record_id = test.ref('fp1') and action = 'update'
          and changed_fields = array['status'] and actor_id = test.id('advisor')
    ), 'the automatic progress is in the history, with who caused it';

    begin
        insert into public.farm_practice_years (farm_practice_id, year, adoption_eligible) values (test.ref('fp1'), 2032, 'yes');
        raise exception 'the eligibility was typed by hand';
    exception when insufficient_privilege then null;
    end;
    insert into public.farm_practice_years (farm_practice_id, year, proof_received) values (test.ref('fp1'), 2032, 'pending');
    assert (select adoption_eligible from public.farm_practice_years where farm_practice_id = test.ref('fp1') and year = 2032) = 'pending',
        'a proof still expected leaves it pending';
    update public.farm_practice_years set advisor_verified = 'no' where farm_practice_id = test.ref('fp1') and year = 2032;
    assert (select adoption_eligible from public.farm_practice_years where farm_practice_id = test.ref('fp1') and year = 2032) = 'no',
        'a refused verification makes the year ineligible';
    delete from public.farm_practice_years where farm_practice_id = test.ref('fp1') and year = 2032;

    -- Put in place a year earlier: 2028 is followed now (and was not verified).
    update public.farm_practices set implemented_year = 2028 where id = test.ref('fp2');
    assert (select adoption_eligible from public.farm_practice_years where farm_practice_id = test.ref('fp2') and year = 2028) = 'no',
        'changing the implementation year recomputes the years';
    assert (select adoption_eligible from public.farm_practice_years where farm_practice_id = test.ref('fp2') and year = 2027) = 'na',
        'the year before stays NA';
    update public.farm_practices set implemented_year = 2029 where id = test.ref('fp2');
    assert (select farm_id from public.farm_practice_years where farm_practice_id = test.ref('fp1') limit 1) = test.id('f1'),
        'years take the practice''s farm';
    begin
        insert into public.farm_practice_years (farm_practice_id, year) values (test.ref('fp1'), 2027);
        raise exception 'a year was recorded twice';
    exception when unique_violation then null;
    end;
    -- The sheet's totals: 325 t observed against 350 t estimated.
    assert (select sum(reduction_t) from public.farm_practice_years where farm_id = test.id('f1')) = 325, 'total observed';
    assert (select sum(estimated_total_t) from public.farm_practices where id in (test.ref('fp1'), test.ref('fp2'))) = 350, 'total estimated';

    -- Notes.
    insert into public.farm_practice_notes (farm_practice_id, body) values (test.ref('fp1'), 'Ration revue avec le nutritionniste.');
    update public.farm_practice_notes set body = 'Ration revue avec la nutritionniste.' where farm_practice_id = test.ref('fp1');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'the author edits their note';

    update public.farm_practices set status = 'abandoned' where id = test.ref('fp2');
    update public.farm_practice_years set advisor_verified = 'yes' where farm_practice_id = test.ref('fp2') and year = 2028;
    assert (select status from public.farm_practices where id = test.ref('fp2')) = 'abandoned', 'a verification never revives an abandoned practice';
    update public.farm_practices set status = 'verified' where id = test.ref('fp2');

    raise notice 'ok: advisors plan practices, follow them year by year and write notes';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
    v_id uuid;
begin
    insert into public.farm_practice_notes (farm_practice_id, body) values (test.ref('fp1'), 'Note de la gestionnaire.');
    update public.farm_practice_notes set body = 'Corrigée par la gestionnaire.' where body like 'Ration revue%';
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'a manager edits anyone''s note';

    -- p2 is in the project and f2 is p2's farm.
    insert into public.farm_practices (farm_id, practice_id, project_id)
    values (test.id('f2'), test.practice('org_a', 'A1'), test.id('project'))
    returning id into v_id;
    perform set_config('test.fp3', v_id::text, true);
    raise notice 'ok: managers write any note and any farm''s practices';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.farm_practice_notes set body = 'Réécrite' where body = 'Note de la gestionnaire.';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an advisor cannot change someone else''s note';
    delete from public.farm_practice_notes where body = 'Note de la gestionnaire.';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor delete it';
    raise notice 'ok: advisors only change their own notes';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.farm_practices) = 4, 'a viewer reads the farms'' practices';
    assert (select count(*) from public.farm_practice_notes) = 2, 'and their notes';
    update public.farm_practices set status = 'abandoned' where id = test.ref('fp2');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a viewer cannot change a practice';
    begin
        insert into public.farm_practice_notes (farm_practice_id, body) values (test.ref('fp1'), 'Non');
        raise exception 'a viewer wrote a note';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: viewers read practices, cannot change them';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.farm_practices) = 0, 'another organization sees no practice';
    assert (select count(*) from public.farm_practice_years) = 0, 'no follow-up';
    assert (select count(*) from public.farm_practice_notes) = 0, 'no note';
    assert (select count(*) from public.practices) = 8, 'only its own catalogue';
    raise notice 'ok: practices are isolated by organization';
end
$$;
reset role;

-- Documents of a practice ------------------------------------------------------------------------

insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/' || test.id('doc')::text || '/facture.pdf',
     '{"size": 2000, "mimetype": "application/pdf"}');

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_path text := test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/' || test.id('doc')::text || '/facture.pdf';
    v_document public.documents;
begin
    begin
        insert into public.documents (id, producer_id, farm_practice_id, title, file_path, file_name)
        values (test.id('doc'), test.id('p1'), test.ref('fp3'), 'Mauvaise pratique', v_path, 'facture.pdf');
        raise exception 'a document was tied to another producer''s practice';
    exception when check_violation then null;
    end;

    insert into public.documents (id, producer_id, farm_practice_id, title, file_path, file_name)
    values (test.id('doc'), test.id('p1'), test.ref('fp1'), 'Facture Bovaer', v_path, 'facture.pdf')
    returning * into v_document;
    assert v_document.farm_id = test.id('f1'), 'a practice''s document belongs to the practice''s farm';
    assert (select count(*) from public.document_versions where document_id = test.id('doc')) = 1, 'with its first version';
    raise notice 'ok: documents tied to a practice';
end
$$;
reset role;

-- The catalogue cannot lose a practice in use; archived ones are not offered ------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    begin
        delete from public.practices where id = test.practice('org_a', 'A1');
        raise exception 'a practice in use was deleted';
    exception when foreign_key_violation then null;
    end;
    update public.practices set active = false where id = test.practice('org_a', 'A6');
    begin
        insert into public.farm_practices (farm_id, practice_id) values (test.id('f1'), test.practice('org_a', 'A6'));
        raise exception 'an archived practice was planned';
    exception when check_violation then null;
    end;
    raise notice 'ok: practices in use are archived, not deleted';
end
$$;
reset role;

-- The project link follows the farm's enrollment ------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_site2 uuid;
begin
    begin
        insert into public.farm_practices (farm_id, practice_id, project_id)
        values (test.id('f2'), test.practice('org_a', 'A4'), gen_random_uuid());
        raise exception 'a practice was filed under a project that does not exist';
    exception when foreign_key_violation then null;
    end;

    -- A farm outside the project cannot have practices under it, even when
    -- another farm of its producer takes part.
    insert into public.farms (producer_id, name) values (test.id('p1'), 'Ferme Test, site 2') returning id into v_site2;
    begin
        insert into public.farm_practices (farm_id, practice_id, project_id)
        values (v_site2, test.practice('org_a', 'A4'), test.id('project'));
        raise exception 'a practice was filed under a project its farm is not in';
    exception when foreign_key_violation then null;
    end;

    -- When f2 leaves the project, its practice stays, without the project.
    delete from public.project_farms where project_id = test.id('project') and farm_id = test.id('f2');
    assert (select project_id from public.farm_practices where farm_id = test.id('f2')) is null,
        'the practice of a farm that left keeps going without the project';
    raise notice 'ok: practices under a project belong to its farms';
end
$$;
reset role;

-- The program's view of a farm ---------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_assessment public.farm_carbon_assessments;
begin
    update public.farms set
        cooperative = 'Coop du Ruisseau', client_type = 'member', expert_agro = 'Nadia Caron',
        decarbonization_plan = 'yes', reduction_practices = 'yes'
    where id = test.id('f1');
    begin
        update public.farms set client_type = 'partial' where id = test.id('f1');
        raise exception 'an unknown client type was accepted';
    exception when check_violation then null;
    end;

    insert into public.farm_carbon_assessments (farm_id, kind, year, collection_year, total_t_co2e, intensity_kg_per_kg_milk, report_status)
    values (test.id('f1'), 'reference', 2026, 2026, 1791, 1.17, 'yes')
    returning * into v_assessment;
    assert v_assessment.producer_id = test.id('p1'), 'an assessment takes the farm''s producer';
    insert into public.farm_carbon_assessments (farm_id, kind, year, collection_year, report_status)
    values (test.id('f1'), 'follow_up', 2027, 2027, 'no');
    begin
        insert into public.farm_carbon_assessments (farm_id, kind, year) values (test.id('f1'), 'reference', 2026);
        raise exception 'two reference assessments for the same year';
    exception when unique_violation then null;
    end;
    begin
        insert into public.farm_carbon_assessments (farm_id, kind, year) values (test.id('f2'), 'reference', 2026);
        raise exception 'the advisor wrote an assessment for an unassigned producer';
    exception when insufficient_privilege then null;
    end;
    assert exists (
        select 1 from public.audit_log where table_name = 'farm_carbon_assessments' and producer_id = test.id('p1')
    ), 'assessments are in the producer''s history';
    raise notice 'ok: dashboard columns and carbon assessments';
end
$$;
reset role;

-- Deleting a producer takes everything along, the project link included ------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    -- p1's farm is the project's last one: the cascade is let through.
    delete from public.producers where id = test.id('p1');
    assert not exists (select 1 from public.farm_practices where producer_id = test.id('p1')), 'practices go with the producer';
    assert not exists (select 1 from public.farm_practice_years where producer_id = test.id('p1')), 'and their years';
    assert not exists (select 1 from public.farm_practice_notes where producer_id = test.id('p1')), 'and their notes';
    assert not exists (select 1 from public.farm_carbon_assessments where producer_id = test.id('p1')), 'and the assessments';

    delete from public.projects where id = test.id('project');
    assert not exists (select 1 from public.projects where id = test.id('project')), 'the project can still be deleted';
    raise notice 'ok: deleting a producer or a project cascades cleanly';
end
$$;
reset role;

rollback;
