-- Partners and projects: who manages them, who sees them, and how partners and
-- farms join and leave a project (none is needed since 20261214110000).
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
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'p3'       then 'c0000000-0000-4000-8000-000000000003'
        when 'pb'       then 'c0000000-0000-4000-8000-000000000009'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f1b'      then 'd0000000-0000-4000-8000-000000000011'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'f3'       then 'd0000000-0000-4000-8000-000000000003'
        when 'fb'       then 'd0000000-0000-4000-8000-000000000009'
        when 'partner1' then 'e1000000-0000-4000-8000-000000000001'
        when 'partner2' then 'e1000000-0000-4000-8000-000000000002'
        when 'partnerb' then 'e1000000-0000-4000-8000-000000000009'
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

-- Whether the history recorded a change, read with owner rights: organization-level
-- history (partners, projects) is for admins only.
create function test.audited(p_table text, p_record uuid, p_action text, p_fields text[]) returns boolean
language sql stable security definer as $$
    select exists (
        select 1 from public.audit_log
        where table_name = p_table and record_id = p_record and action = p_action and changed_fields = p_fields
    )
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
    (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy'),
    (test.id('p3'), test.id('org_a'), 'individual', 'Ana', 'Côté'),
    (test.id('pb'), test.id('org_b'), 'individual', 'Paul', 'Autre');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Tremblay'),
    (test.id('f1b'), test.id('p1'), 'Ferme Tremblay, site 2'),
    (test.id('f2'), test.id('p2'), 'Ferme Roy'),
    (test.id('f3'), test.id('p3'), 'Ferme Côté'),
    (test.id('fb'), test.id('pb'), 'Ferme ailleurs');

insert into public.partners (id, organization_id, name, partner_types) values
    (test.id('partner1'), test.id('org_a'), 'Laiterie du Nord', array['funder', 'processor']),
    (test.id('partner2'), test.id('org_a'), 'Vérif Carbone', array['research']),
    (test.id('partnerb'), test.id('org_b'), 'Partenaire B', '{}');

-- Partners: managers create, everyone reads -------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_partner public.partners;
begin
    insert into public.partners (organization_id, name, partner_types, website, contact_name)
    values (test.id('org_a'), 'Coop du Ruisseau', array['cooperative'], 'ruisseau.example', 'Marie Côté')
    returning * into v_partner;
    assert v_partner.created_by = test.id('manager'), 'the creator is recorded';
    assert v_partner.status = 'active', 'a new partner is active';

    begin
        insert into public.partners (organization_id, name, partner_types)
        values (test.id('org_a'), 'Mauvais type', array['bank']);
        raise exception 'an unknown partner type was accepted';
    exception when check_violation then null;
    end;

    begin
        insert into public.partners (organization_id, name) values (test.id('org_b'), 'Ailleurs');
        raise exception 'a manager created a partner in another organization';
    exception when insufficient_privilege then null;
    end;

    update public.partners set description = 'Transformateur laitier régional' where id = test.id('partner1');
    assert test.audited('partners', test.id('partner1'), 'update', array['description']), 'partner changes are in the history';
    assert (select count(*) from public.audit_log where table_name = 'partners') = 0,
        'a manager does not read organization-level history';

    raise notice 'ok: managers create and edit partners';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.partners) = 3, 'an advisor sees the organization''s partners';
    begin
        insert into public.partners (organization_id, name) values (test.id('org_a'), 'Non permis');
        raise exception 'an advisor created a partner';
    exception when insufficient_privilege then null;
    end;
    update public.partners set name = 'Renommé' where id = test.id('partner1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an advisor cannot edit a partner';
    raise notice 'ok: advisors read partners, cannot change them';
end
$$;
reset role;

-- Projects: created with partners and farms, or without -----------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_project_id uuid;
    v_empty uuid;
begin
    -- Without a partner, without a farm: saved as entered (20261214110000; 035 checks it in full).
    v_empty := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Sans partenaire'),
        '[]'::jsonb,
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'))));
    assert not exists (select 1 from public.project_partners where project_id = v_empty), 'a project without a partner is created';
    v_empty := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Sans ferme'),
        jsonb_build_array(jsonb_build_object('partner_id', test.id('partner1'))),
        '[]'::jsonb);
    assert not exists (select 1 from public.project_farms where project_id = v_empty), 'a project without a farm is created';

    begin
        perform public.create_project(
            jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Partenaire étranger'),
            jsonb_build_array(jsonb_build_object('partner_id', test.id('partnerb'))),
            jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'))));
        raise exception 'a partner of another organization joined a project';
    exception when check_violation then null;
    end;

    begin
        perform public.create_project(
            jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Ferme étrangère'),
            jsonb_build_array(jsonb_build_object('partner_id', test.id('partner1'))),
            jsonb_build_array(jsonb_build_object('farm_id', test.id('fb'))));
        raise exception 'a farm of another organization joined a project';
    exception when check_violation then null;
    end;

    -- Straight into the table, without lists: kept as it is.
    insert into public.projects (organization_id, name) values (test.id('org_a'), 'Vide') returning id into v_empty;
    assert exists (select 1 from public.projects where id = v_empty), 'a project is inserted on its own';
    delete from public.projects where name in ('Sans partenaire', 'Sans ferme', 'Vide');

    v_project_id := public.create_project(
        jsonb_build_object(
            'organization_id', test.id('org_a'), 'name', 'Lait carboneutre 2027-2031', 'code', 'LC-2027',
            'status', 'active', 'start_date', '2027-01-01', 'end_date', '2031-12-31', 'reference_year', 2026,
            'adoption_incentive', 1000, 'performance_incentive', 10000,
            -- Never taken from the client:
            'id', gen_random_uuid(), 'created_by', test.id('admin')),
        jsonb_build_array(
            jsonb_build_object('partner_id', test.id('partner1'), 'roles', jsonb_build_array('funder', 'processor')),
            jsonb_build_object('partner_id', test.id('partner2'), 'roles', jsonb_build_array('research')),
            jsonb_build_object('partner_id', test.id('partner2'), 'roles', jsonb_build_array('research'))),
        jsonb_build_array(
            jsonb_build_object('farm_id', test.id('f1'), 'enrolled_on', '2026-11-01'),
            jsonb_build_object('farm_id', test.id('f2')),
            jsonb_build_object('farm_id', test.id('f2'))));

    perform set_config('test.project', v_project_id::text, true);
    assert (select created_by from public.projects where id = v_project_id) = test.id('manager'), 'the caller is the author';
    assert (select status from public.projects where id = v_project_id) = 'active', 'fields come from the JSON';
    assert (select count(*) from public.project_partners where project_id = v_project_id) = 2, 'duplicates are dropped';
    assert (select roles from public.project_partners where project_id = v_project_id and partner_id = test.id('partner1'))
        = array['funder', 'processor'], 'a partner comes with all its roles';
    assert (select count(*) from public.project_farms where project_id = v_project_id) = 2, 'both farms are enrolled, once each';
    assert (select organization_id from public.project_farms where project_id = v_project_id limit 1) = test.id('org_a'),
        'enrollments take the project''s organization';
    assert (select producer_id from public.project_farms where project_id = v_project_id and farm_id = test.id('f2')) = test.id('p2'),
        'and the farm''s producer';
    assert (select enrolled_on from public.project_farms where project_id = v_project_id and farm_id = test.id('f1')) = '2026-11-01',
        'with the date given';
    assert not exists (select 1 from public.project_farms where farm_id = test.id('f1b')),
        'a producer''s other farm is not enrolled with the first';

    raise notice 'ok: projects are created with partners and farms, or without';
end
$$;
reset role;

-- Roles: several per partner, among the partner types' codes ------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_project_id uuid := current_setting('test.project')::uuid;
    v_row uuid;
begin
    select id into v_row from public.project_partners where project_id = v_project_id and partner_id = test.id('partner2');
    update public.project_partners set roles = array['research', 'advisory'] where id = v_row;
    assert (select roles from public.project_partners where id = v_row) = array['research', 'advisory'],
        'a manager changes a partner''s roles';
    assert test.audited('project_partners', v_row, 'update', array['roles']), 'role changes are in the history';

    update public.project_partners set roles = '{}' where id = v_row;
    assert (select cardinality(roles) from public.project_partners where id = v_row) = 0, 'no specific role is an empty list';

    begin
        update public.project_partners set roles = array['funder', 'bank'] where id = v_row;
        raise exception 'an unknown role was accepted';
    exception when check_violation then null;
    end;

    begin
        update public.project_partners set roles = null where id = v_row;
        raise exception 'a missing list of roles was accepted';
    exception when not_null_violation then null;
    end;

    raise notice 'ok: a partner holds several roles in a project';
end
$$;
reset role;

-- Partners and farms leave, the last ones too ---------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_project_id uuid := current_setting('test.project')::uuid;
    v_rows integer;
    v_last_partner integer;
    v_last_farm integer;
begin
    delete from public.project_partners where project_id = v_project_id and partner_id = test.id('partner2');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'one of two partners can be removed';
    delete from public.project_farms where project_id = v_project_id and farm_id = test.id('f2');

    -- The last of each leaves too (20261214110000), undone here: what follows needs them.
    begin
        delete from public.project_partners where project_id = v_project_id;
        get diagnostics v_last_partner = row_count;
        delete from public.project_farms where project_id = v_project_id;
        get diagnostics v_last_farm = row_count;
        raise exception 'undo' using errcode = 'P0001';
    exception when sqlstate 'P0001' then null;
    end;
    assert v_last_partner = 1, 'the last partner can be removed';
    assert v_last_farm = 1, 'the last farm can be removed';

    begin
        delete from public.partners where id = test.id('partner1');
        raise exception 'a partner taking part in a project was deleted';
    exception when foreign_key_violation then null;
    end;

    insert into public.project_farms (project_id, farm_id) values (v_project_id, test.id('f3'));
    update public.project_farms set status = 'withdrawn' where project_id = v_project_id and farm_id = test.id('f3');
    assert exists (
        select 1 from public.audit_log
        where table_name = 'project_farms' and producer_id = test.id('p3') and action = 'update'
    ), 'enrollments are in the producer''s history';

    -- A producer's second farm is enrolled on its own; the producer is the farm's.
    begin
        insert into public.project_farms (project_id, farm_id, producer_id) values (v_project_id, test.id('f1b'), test.id('p3'));
        raise exception 'a client named the producer of an enrollment';
    exception when insufficient_privilege then null;
    end;
    insert into public.project_farms (project_id, farm_id) values (v_project_id, test.id('f1b'));
    assert (select producer_id from public.project_farms where farm_id = test.id('f1b')) = test.id('p1'),
        'the enrollment takes the farm''s producer';

    begin
        insert into public.project_farms (project_id, farm_id) values (v_project_id, test.id('f1'));
        raise exception 'a farm was enrolled twice in a project';
    exception when unique_violation then null;
    end;

    begin
        insert into public.project_farms (project_id, farm_id) values (v_project_id, test.id('fb'));
        raise exception 'a farm of another organization was enrolled';
    exception when check_violation then null;
    end;

    raise notice 'ok: partners and farms leave a project, the last ones too';
end
$$;
reset role;

-- Who sees the enrollments -------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_project_id uuid := current_setting('test.project')::uuid;
    v_rows integer;
begin
    assert (select count(*) from public.projects) = 1, 'an advisor sees the projects';
    assert (select count(*) from public.project_partners) = 1, 'and their partners';
    assert (select count(*) from public.project_farms) = 2, 'but only the enrollments of their producers'' farms';
    assert (select array_agg(farm_id order by farm_id) from public.project_farms) = array[test.id('f1'), test.id('f1b')],
        'both farms of the assigned producer';

    update public.projects set name = 'Renommé' where id = v_project_id;
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an advisor cannot edit a project';
    update public.project_partners set roles = array['research'] where project_id = v_project_id;
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor a partner''s roles';
    begin
        insert into public.project_farms (project_id, farm_id) values (v_project_id, test.id('f2'));
        raise exception 'an advisor enrolled a farm';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: advisors see projects and the enrollments of their producers';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.projects) = 0, 'another organization sees no project';
    assert (select count(*) from public.partners) = 1, 'only its own partner';
    assert (select count(*) from public.project_farms) = 0, 'no enrollment';
    raise notice 'ok: partners and projects are isolated by organization';
end
$$;
reset role;

-- Logos ---------------------------------------------------------------------------------------

insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.id('org_a')::text || '/partners/' || test.id('partner1')::text || '/logo/logo.png',
     '{"size": 4000, "mimetype": "image/png"}');

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_folder text := test.id('org_a')::text || '/partners/' || test.id('partner1')::text || '/logo/';
begin
    assert authz.can_access_partner_object(v_folder || 'new.png', true), 'a manager may upload a logo';
    update public.partners set logo_path = v_folder || 'logo.png' where id = test.id('partner1');
    begin
        update public.partners set logo_path = v_folder || 'missing.png' where id = test.id('partner1');
        raise exception 'a logo that was never uploaded was accepted';
    exception when foreign_key_violation then null;
    end;
    begin
        update public.partners set logo_path = test.id('org_a')::text || '/producers/x/logo/logo.png' where id = test.id('partner1');
        raise exception 'a logo outside the partner''s folder was accepted';
    exception when check_violation then null;
    end;
    raise notice 'ok: logos live in the partner''s folder';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_folder text := test.id('org_a')::text || '/partners/' || test.id('partner1')::text || '/logo/';
begin
    assert authz.can_access_partner_object(v_folder || 'logo.png', false), 'a viewer sees a logo';
    assert not authz.can_access_partner_object(v_folder || 'logo.png', true), 'a viewer cannot change it';
    assert not authz.can_access_partner_object(
        test.id('org_b')::text || '/partners/' || test.id('partner1')::text || '/logo/logo.png', false
    ), 'a path naming another organization is refused';
    assert not authz.can_access_partner_object(v_folder || 'deeper/logo.png', false), 'only the logo folder';
    raise notice 'ok: logos follow the partner rules';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert not authz.can_access_partner_object(
        test.id('org_a')::text || '/partners/' || test.id('partner1')::text || '/logo/logo.png', false
    ), 'another organization cannot see the logo';
    raise notice 'ok: logos are isolated';
end
$$;
reset role;

-- Deleting: the project, a producer or a farm takes its lists along -----------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_project_id uuid := current_setting('test.project')::uuid;
    v_other uuid;
begin
    -- A second project whose only farm is p2's: deleting p2 is not blocked by it.
    v_other := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Projet de Luc'),
        jsonb_build_array(jsonb_build_object('partner_id', test.id('partner2'))),
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f2'))));
    assert (select roles from public.project_partners where project_id = v_other) = '{}', 'roles may be left out';
    delete from public.producers where id = test.id('p2');
    assert not exists (select 1 from public.project_farms where producer_id = test.id('p2')), 'the enrollment went with the producer';

    delete from public.farms where id = test.id('f3');
    assert not exists (select 1 from public.project_farms where farm_id = test.id('f3')), 'and with a deleted farm';

    delete from public.projects where id = v_project_id;
    assert not exists (select 1 from public.project_partners where project_id = v_project_id), 'partners lists go with the project';
    assert not exists (select 1 from public.project_farms where project_id = v_project_id), 'and enrollments too';
    delete from public.projects where id = v_other;

    delete from public.partners where id = test.id('partner1');
    assert not exists (select 1 from public.partners where id = test.id('partner1')), 'a partner without projects can be deleted';
    raise notice 'ok: deleting a project, a producer or a farm takes its lists along';
end
$$;
reset role;

rollback;
