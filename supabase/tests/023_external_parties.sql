-- External parties (20261128235000): outside organizations that are not
-- partners, with types from the organization's own list. Who reads and writes
-- them, the list's rules, a project's third-party verifier (an external party
-- of type verifier, one at most, or none), documents filed under an external
-- party, logos, and what an external party can never be given: a place among
-- a project's partners, portal users, shared documents.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'      then 'a0000000-0000-4000-8000-000000000001'
        when 'manager'    then 'a0000000-0000-4000-8000-000000000002'
        when 'advisor'    then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'     then 'a0000000-0000-4000-8000-000000000004'
        when 'puser'      then 'a0000000-0000-4000-8000-000000000005'
        when 'outsider'   then 'a0000000-0000-4000-8000-000000000006'
        when 'org_a'      then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'      then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'         then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'         then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'         then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'         then 'd0000000-0000-4000-8000-000000000002'
        when 'partner1'   then 'e1000000-0000-4000-8000-000000000001'
        when 'partner2'   then 'e1000000-0000-4000-8000-000000000002'
        when 'verifier1'  then 'e3000000-0000-4000-8000-000000000001'
        when 'lab1'       then 'e3000000-0000-4000-8000-000000000002'
        when 'verifier_b' then 'e3000000-0000-4000-8000-000000000003'
        when 'dExt'       then 'f0000000-0000-4000-8000-000000000001'
        when 'dBoth'      then 'f0000000-0000-4000-8000-000000000002'
        when 'dNew'       then 'f0000000-0000-4000-8000-000000000003'
        when 'gone'       then 'e3000000-0000-4000-8000-0000000000ff'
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

create function test.type_id(p_org text, p_code text) returns uuid
language sql stable security definer as $$
    select id from public.external_party_types where organization_id = test.id(p_org) and code = p_code
$$;

-- Read with owner rights, whoever the current user is.
create function test.verifier_of(p_project uuid) returns uuid
language sql stable security definer as $$
    select verifier_id from public.projects where id = p_project
$$;
create function test.party(p_party uuid) returns public.external_parties
language sql stable security definer as $$
    select * from public.external_parties where id = p_party
$$;
create function test.document(p_document uuid) returns public.documents
language sql stable security definer as $$
    select * from public.documents where id = p_document
$$;
create function test.audited(p_table text, p_record uuid, p_action text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log where table_name = p_table and record_id = p_record and action = p_action
$$;
create function test.audited_verifier(p_project uuid) returns text
language sql stable security definer as $$
    select new_data ->> 'verifier_id' from public.audit_log
    where table_name = 'projects' and record_id = p_project and action = 'update' and 'verifier_id' = any (changed_fields)
    order by id desc limit 1
$$;

-- A file put in place, as Storage would after an upload.
create function test.put_file(p_path text) returns void
language sql security definer as $$
    insert into storage.objects (bucket_id, name, metadata) values ('private', p_path, '{"size": 10, "mimetype": "application/pdf"}')
$$;
create function test.org_file(p_document text, p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/documents/' || test.id(p_document)::text || '/' || p_file
$$;
create function test.logo_file(p_party text, p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/external_parties/' || test.id(p_party)::text || '/logo/' || p_file
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'puser', 'outsider']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name, partner_types) values
    (test.id('partner1'), test.id('org_a'), 'Laiterie du Nord', array['funder', 'processor']),
    (test.id('partner2'), test.id('org_a'), 'Coop du Sud', array['cooperative']);
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id)
values (test.id('org_a'), test.id('puser'), 'partner', test.id('partner1'));

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Tremblay'),
    (test.id('f2'), test.id('p2'), 'Ferme Roy');
insert into public.external_parties (id, organization_id, name, party_types) values
    (test.id('verifier1'), test.id('org_a'), 'Vérif Carbone', array['verifier']),
    (test.id('lab1'), test.id('org_a'), 'Labo des sols', array['laboratory']),
    (test.id('verifier_b'), test.id('org_b'), 'Vérif de l''autre organisation', array['verifier']);

-- The defaults ---------------------------------------------------------------------------------

do $$
begin
    assert (select string_agg(code, ' ' order by sort_order) from public.external_party_types where organization_id = test.id('org_b'))
        = 'verifier laboratory consultant supplier government other',
        'a new organization starts with the six built-in types, in their order';
    assert (select string_agg(code, ' ') from public.external_party_types where organization_id = test.id('org_a') and system)
        = 'verifier', 'verifier is the app''s own';
    assert (select name || ' ' || emoji from public.external_party_types where id = test.type_id('org_a', 'verifier'))
        = 'Audit et vérification 🔎', 'with their names and emojis';
    assert not exists (select 1 from public.external_party_types where description is null and organization_id = test.id('org_a')),
        'and a description each';
    assert not exists (select 1 from public.partner_types where organization_id = test.id('org_b') and code = 'auditor'),
        'auditing is no longer a partner type of a new organization';
    assert (select count(*) from public.role_permissions where permission = 'external_parties.manage' and role in ('admin', 'manager')) = 2
       and (select count(*) from public.role_permissions where permission = 'external_parties.manage') = 2,
        'admins and managers manage the external parties, nobody else';
    raise notice 'ok: new organizations get the default external party types, without the auditor partner type';
end
$$;

-- Admins change the list of types ---------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_type public.external_party_types;
    v_added integer;
    v_rows integer;
begin
    update public.external_party_types set name = 'Labo', color = '#123456', emoji = '⚗️', description = 'Notre version'
    where id = test.type_id('org_a', 'laboratory');
    assert (select name || ' ' || color || ' ' || emoji from public.external_party_types where id = test.type_id('org_a', 'laboratory'))
        = 'Labo #123456 ⚗️', 'an admin renames and recolours a type';

    -- As the app adds one: no code, the database gives it.
    insert into public.external_party_types (organization_id, name, emoji, color, sort_order)
    values (test.id('org_a'), '  Institution financière  ', '🏦', '#225588', 70)
    returning * into v_type;
    assert v_type.code like 'custom-%' and v_type.name = 'Institution financière' and not v_type.system,
        'an added type gets its code, a trimmed name, and is not the app''s own';

    begin
        insert into public.external_party_types (organization_id, name) values (test.id('org_a'), 'institution financière');
        raise exception 'two types of the same name were accepted';
    exception when unique_violation then null;
    end;

    -- The app's own type keeps its name and stays offered; its look can change.
    begin
        update public.external_party_types set name = 'Auditeurs' where id = test.type_id('org_a', 'verifier');
        raise exception 'the verifier type was renamed';
    exception when check_violation then null;
    end;
    begin
        update public.external_party_types set active = false where id = test.type_id('org_a', 'verifier');
        raise exception 'the verifier type was archived';
    exception when check_violation then null;
    end;
    begin
        delete from public.external_party_types where id = test.type_id('org_a', 'verifier');
        raise exception 'the verifier type was deleted';
    exception when check_violation then null;
    end;
    update public.external_party_types set emoji = '🕵️', sort_order = 15 where id = test.type_id('org_a', 'verifier');
    assert (select emoji from public.external_party_types where id = test.type_id('org_a', 'verifier')) = '🕵️', 'its emoji and place change';

    -- A type in use is archived, not deleted; an unused one goes.
    begin
        delete from public.external_party_types where id = test.type_id('org_a', 'laboratory');
        raise exception 'a type in use was deleted';
    exception when foreign_key_violation then
        assert sqlerrm = 'option in use: laboratory', sqlerrm;
    end;
    update public.external_party_types set active = false where id = test.type_id('org_a', 'laboratory');
    assert (test.party(test.id('lab1'))).party_types = array['laboratory'], 'archiving keeps the type where it is';
    update public.external_party_types set active = true where id = test.type_id('org_a', 'laboratory');

    delete from public.external_party_types where id = test.type_id('org_a', 'supplier');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'an unused type is deleted';
    v_added := public.restore_default_options(test.id('org_a'), 'external_party_types');
    assert v_added = 1, format('restoring puts back the deleted default only, not %s', v_added);
    assert (select name from public.external_party_types where id = test.type_id('org_a', 'laboratory')) = 'Labo',
        'a renamed default keeps its new name';

    begin
        perform public.restore_default_options(test.id('org_b'), 'external_party_types');
        raise exception 'an admin restored another organization''s list';
    exception when insufficient_privilege then null;
    end;

    assert test.audited('external_party_types', v_type.id, 'insert') = 1, 'the list''s changes are in the history';
    raise notice 'ok: admins rename, add, archive, delete and restore the types; the verifier type stays as it is';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.external_party_types) = 7, 'a manager reads the types of its organization only';
    begin
        insert into public.external_party_types (organization_id, name) values (test.id('org_a'), 'Pas permis');
        raise exception 'a manager added a type';
    exception when insufficient_privilege then null;
    end;
    update public.external_party_types set name = 'Pas permis' where id = test.type_id('org_a', 'consultant');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a manager renames none';
    begin
        perform public.restore_default_options(test.id('org_a'), 'external_party_types');
        raise exception 'a manager restored the list';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: only admins change the list';
end
$$;
reset role;

-- Who reads and writes the external parties ------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_added public.external_parties;
begin
    -- As the app adds one: no id, the columns of its form.
    insert into public.external_parties (organization_id, name, legal_name, party_types, status, reference, email, contact_name, city, country_code)
    values (test.id('org_a'), 'Audit Agro', 'Audit Agro inc.', array['verifier', 'consultant'], 'active', 'EXT-1', 'info@auditagro.example', 'Paul Ouellet', 'Québec', 'CA')
    returning * into v_added;
    assert v_added.created_by = test.id('manager') and v_added.party_types = array['verifier', 'consultant'],
        'those who manage them add an external party, with several types';
    assert test.audited('external_parties', v_added.id, 'insert') = 1, 'in the history';

    update public.external_parties set notes = 'Mandat 2027', party_types = array['verifier'] where id = v_added.id;
    assert (test.party(v_added.id)).notes = 'Mandat 2027', 'and change it';

    begin
        insert into public.external_parties (organization_id, name, reference) values (test.id('org_a'), 'Doublon', 'EXT-1');
        raise exception 'two external parties share a reference';
    exception when unique_violation then null;
    end;

    begin
        insert into public.external_parties (organization_id, name, party_types) values (test.id('org_a'), 'Type inconnu', array['auditor']);
        raise exception 'an unknown type was accepted';
    exception when check_violation then
        assert sqlerrm = 'unknown external_party_types code: auditor', sqlerrm;
    end;
    begin
        update public.external_parties set party_types = array['verifier', 'funder'] where id = v_added.id;
        raise exception 'a partner type was accepted on an external party';
    exception when check_violation then null;
    end;

    begin
        insert into public.external_parties (organization_id, name) values (test.id('org_b'), 'Chez les autres');
        raise exception 'an external party was added to another organization';
    exception when insufficient_privilege then null;
    end;

    delete from public.external_parties where id = v_added.id;
    assert test.party(v_added.id) is null, 'and delete it';
    assert test.audited('external_parties', v_added.id, 'delete') = 1, 'the history keeps it';
    raise notice 'ok: managers add, change and delete external parties of their organization, with known types';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.external_parties) = 2, 'the team reads the external parties of its organization only';
    assert (select count(*) from public.external_party_types) = 7, 'and their types';
    begin
        insert into public.external_parties (organization_id, name) values (test.id('org_a'), 'Pas permis');
        raise exception 'an advisor added an external party';
    exception when insufficient_privilege then null;
    end;
    update public.external_parties set name = 'Pas permis' where id = test.id('lab1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an advisor changes none';
    delete from public.external_parties where id = test.id('lab1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor deletes one';
    raise notice 'ok: the team reads them, only those who manage them write';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.external_parties) = 0, 'a partner user sees no external party';
    assert (select count(*) from public.external_party_types) = 0, 'nor their types';
    raise notice 'ok: partner users see nothing of the external parties';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.external_parties) = 1 and (select count(*) from public.external_parties where organization_id = test.id('org_a')) = 0,
        'another organization sees its own only';
    update public.external_parties set name = 'Intrus' where id = test.id('verifier1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'and changes none of this one';
    raise notice 'ok: organizations do not see each other''s external parties';
end
$$;
reset role;

-- A project names its verifier ---------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_partnership uuid;
    v_no_partner uuid;
begin
    v_partnership := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Lait carboneutre', 'verifier_id', test.id('verifier1')),
        jsonb_build_array(jsonb_build_object('partner_id', test.id('partner1'), 'roles', jsonb_build_array('funder'))),
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'))));
    assert test.verifier_of(v_partnership) = test.id('verifier1'), 'create_project names the verifier';
    perform set_config('test.partnership', v_partnership::text, true);

    -- A project without partners may still have a verifier.
    v_no_partner := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Démarche de la ferme Roy',
                           'verifier_id', test.id('verifier1')),
        '[]'::jsonb,
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f2'))));
    assert test.verifier_of(v_no_partner) = test.id('verifier1'), 'a project without partners names a verifier too';
    perform set_config('test.no_partner', v_no_partner::text, true);

    -- Optional: none at all.
    update public.projects set verifier_id = null where id = v_no_partner;
    assert test.verifier_of(v_no_partner) is null, 'the verifier can be taken off';
    update public.projects set verifier_id = test.id('verifier1') where id = v_no_partner;
    assert test.audited_verifier(v_no_partner) = test.id('verifier1')::text, 'the history keeps who verifies';

    begin
        update public.projects set verifier_id = test.id('lab1') where id = v_partnership;
        raise exception 'an external party that is not a verifier was named';
    exception when check_violation then
        assert sqlerrm = 'the project''s verifier must be an external party of its organization whose types include verifier', sqlerrm;
    end;

    begin
        update public.projects set verifier_id = test.id('verifier_b') where id = v_partnership;
        raise exception 'another organization''s verifier was named';
    exception when check_violation then
        assert sqlerrm = 'the project''s verifier must be an external party of its organization whose types include verifier', sqlerrm;
    end;

    begin
        update public.projects set verifier_id = test.id('partner2') where id = v_partnership;
        raise exception 'a partner was named as the verifier';
    exception when check_violation then
        assert sqlerrm = 'the project''s verifier must be an external party of its organization whose types include verifier', sqlerrm;
    end;

    begin
        perform public.create_project(
            jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Vérifié par un laboratoire', 'verifier_id', test.id('lab1')),
            jsonb_build_array(jsonb_build_object('partner_id', test.id('partner2'))),
            jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'))));
        raise exception 'create_project named a laboratory as the verifier';
    exception when check_violation then
        assert sqlerrm = 'the project''s verifier must be an external party of its organization whose types include verifier', sqlerrm;
    end;
    assert test.verifier_of(v_partnership) = test.id('verifier1'), 'the refused changes left the verifier';

    raise notice 'ok: a project names a verifier among its organization''s external parties of that type, or none';
end
$$;
reset role;

-- What holds a verifier ---------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_partnership uuid := current_setting('test.partnership')::uuid;
    v_no_partner uuid := current_setting('test.no_partner')::uuid;
begin
    -- More types are fine; losing the verifier type is not, while projects name it.
    update public.external_parties set party_types = array['verifier', 'consultant'] where id = test.id('verifier1');
    begin
        update public.external_parties set party_types = array['consultant'] where id = test.id('verifier1');
        raise exception 'a verifier named on projects lost the verifier type';
    exception when check_violation then
        assert sqlerrm = 'still verifies projects', sqlerrm;
    end;

    begin
        delete from public.external_parties where id = test.id('verifier1');
        raise exception 'a verifier named on a project was deleted';
    exception when foreign_key_violation or restrict_violation then null;
    end;
    assert (test.party(test.id('verifier1'))).id is not null, 'it is still there';

    -- Once no project names it, it can change type, or go.
    update public.projects set verifier_id = null where id in (v_partnership, v_no_partner);
    update public.external_parties set party_types = array['consultant'] where id = test.id('verifier1');
    begin
        update public.projects set verifier_id = test.id('verifier1') where id = v_partnership;
        raise exception 'a consultant was named as the verifier';
    exception when check_violation then null;
    end;
    update public.external_parties set party_types = array['verifier'] where id = test.id('verifier1');
    update public.projects set verifier_id = test.id('verifier1') where id = v_partnership;

    raise notice 'ok: an external party that verifies projects keeps the verifier type and cannot be deleted';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_partnership uuid := current_setting('test.partnership')::uuid;
begin
    assert (select verifier_id from public.projects where id = v_partnership) = test.id('verifier1'), 'the team reads who verifies';
    update public.projects set verifier_id = null where id = v_partnership;
    assert test.verifier_of(v_partnership) = test.id('verifier1'), 'an advisor does not change it (projects.manage)';
    raise notice 'ok: only those who manage projects name the verifier';
end
$$;
reset role;

-- Never a partner: no project partnership, no portal users, no shares ----------------------------
-- With owner rights, so that only the tables' own rules can refuse.

do $$
declare
    v_partnership uuid := current_setting('test.partnership')::uuid;
begin
    begin
        insert into public.project_partners (project_id, partner_id) values (v_partnership, test.id('verifier1'));
        raise exception 'an external party joined a project as a partner';
    exception when check_violation or foreign_key_violation then null;
    end;
    begin
        insert into public.memberships (organization_id, user_id, role, partner_id)
        values (test.id('org_a'), test.id('viewer'), 'partner', test.id('verifier1'));
        raise exception 'an external party got a portal user';
    exception when check_violation or foreign_key_violation or unique_violation then null;
    end;
    raise notice 'ok: an external party is never a project''s partner and has no portal users';
end
$$;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.create_project(
            jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Intervenant partenaire'),
            jsonb_build_array(jsonb_build_object('partner_id', test.id('verifier1'))),
            jsonb_build_array(jsonb_build_object('farm_id', test.id('f1'))));
        raise exception 'create_project took an external party as a partner';
    exception when check_violation or foreign_key_violation then null;
    end;
    raise notice 'ok: create_project takes partners only as partners';
end
$$;
reset role;

-- Documents about an external party -----------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_partnership uuid := current_setting('test.partnership')::uuid;
    v_document public.documents;
begin
    perform test.put_file(test.org_file('dExt', 'rapport.pdf'));
    insert into public.documents (id, external_party_id, category, title, file_path, file_name)
    values (test.id('dExt'), test.id('verifier1'), 'report', 'Rapport de vérification 2027', test.org_file('dExt', 'rapport.pdf'), 'rapport.pdf')
    returning * into v_document;
    assert v_document.organization_id = test.id('org_a'), 'the organization comes from the external party';
    assert v_document.producer_id is null and v_document.partner_id is null and v_document.project_id is null, 'no other link';
    assert not exists (select 1 from public.document_shares where document_id = test.id('dExt')), 'and no share';

    -- Next to its other links: the project it verifies, a partner too.
    perform test.put_file(test.org_file('dBoth', 'offre.pdf'));
    insert into public.documents (id, project_id, partner_id, external_party_id, category, title, file_path, file_name)
    values (test.id('dBoth'), v_partnership, test.id('partner1'), test.id('verifier1'), 'contract', 'Offre de service',
            test.org_file('dBoth', 'offre.pdf'), 'offre.pdf')
    returning * into v_document;
    assert v_document.partner_id = test.id('partner1') and v_document.external_party_id = test.id('verifier1'),
        'a partner and an external party are two links of the same document';

    -- Changed afterwards, like the other links.
    update public.documents set external_party_id = test.id('lab1') where id = test.id('dBoth');
    assert (test.document(test.id('dBoth'))).external_party_id = test.id('lab1'), 'the link changes afterwards';
    update public.documents set external_party_id = null where id = test.id('dBoth');
    assert (test.document(test.id('dBoth'))).external_party_id is null, 'or is taken off';

    begin
        update public.documents set external_party_id = test.id('verifier_b') where id = test.id('dBoth');
        raise exception 'a document was linked to another organization''s external party';
    exception when check_violation then
        assert sqlerrm = 'a document and what it is linked to belong to one organization', sqlerrm;
    end;
    begin
        perform test.put_file(test.org_file('dNew', 'x.pdf'));
        insert into public.documents (id, organization_id, external_party_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('org_a'), test.id('verifier_b'), 'Deux organisations', test.org_file('dNew', 'x.pdf'), 'x.pdf');
        raise exception 'a document was added across organizations';
    exception when check_violation then null;
    end;
    begin
        insert into public.documents (id, external_party_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('partner1'), 'Un partenaire', test.org_file('dNew', 'x.pdf'), 'x.pdf');
        raise exception 'a partner was taken for an external party';
    exception when foreign_key_violation then null;
    end;
    raise notice 'ok: a document is filed under an external party of its organization, next to its other links';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.documents where id in (test.id('dExt'), test.id('dBoth'))) = 2,
        'the team reads the documents filed under an external party';
    update public.documents set title = 'Renommé' where id = test.id('dExt');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'the link opens no right: an advisor does not change it';
    begin
        perform test.put_file(test.org_file('dNew', 'y.pdf'));
        insert into public.documents (id, external_party_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('verifier1'), 'Pas permis', test.org_file('dNew', 'y.pdf'), 'y.pdf');
        raise exception 'an advisor filed a document under an external party alone';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: the link to an external party opens no right';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.documents) = 0, 'a partner user reads none of them';
    raise notice 'ok: partner users do not see those documents';
end
$$;
reset role;

-- Deleting an external party leaves its documents to the organization.
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_partnership uuid := current_setting('test.partnership')::uuid;
begin
    update public.projects set verifier_id = null where id = v_partnership;
    delete from public.external_parties where id = test.id('verifier1');
    assert (test.document(test.id('dExt'))).id is not null and (test.document(test.id('dExt'))).external_party_id is null,
        'the document stays, without the link';
    raise notice 'ok: a deleted external party leaves its documents to the organization';
end
$$;
reset role;

-- Logos ------------------------------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    assert authz.can_access_external_party_object(test.logo_file('lab1', 'logo.png'), true), 'those who manage them upload a logo';
    assert not authz.can_access_external_party_object(test.id('org_b')::text || '/external_parties/' || test.id('lab1')::text || '/logo/logo.png', true),
        'only under its own organization';
    assert not authz.can_access_external_party_object(test.id('org_a')::text || '/external_parties/' || test.id('lab1')::text || '/logo.png', true),
        'only in its logo folder';
    -- The app deletes the row, then the logo: the folder of an external party that is gone can still be cleared.
    assert authz.can_access_external_party_object(test.logo_file('gone', 'logo.png'), true)
       and authz.can_access_external_party_object(test.logo_file('gone', 'logo.png'), false),
        'a deleted external party''s logo can be cleared (Storage reads a file before deleting it)';
    assert not authz.can_access_external_party_object(test.id('org_b')::text || '/external_parties/' || test.id('gone')::text || '/logo/logo.png', true),
        'and only in one''s own organization';
    assert not authz.can_access_partner_object(test.id('org_a')::text || '/partners/' || test.id('lab1')::text || '/logo/logo.png', true),
        'and not among the partners'' logos';

    perform test.put_file(test.logo_file('lab1', 'logo.png'));
    update public.external_parties set logo_path = test.logo_file('lab1', 'logo.png') where id = test.id('lab1');
    assert (test.party(test.id('lab1'))).logo_path is not null, 'the logo is recorded';

    begin
        update public.external_parties set logo_path = test.logo_file('lab1', 'absent.png') where id = test.id('lab1');
        raise exception 'a logo that was not uploaded was recorded';
    exception when foreign_key_violation then null;
    end;
    begin
        update public.external_parties set logo_path = test.id('org_a')::text || '/partners/' || test.id('partner1')::text || '/logo/x.png'
        where id = test.id('lab1');
        raise exception 'a logo from another folder was recorded';
    exception when check_violation then null;
    end;
    raise notice 'ok: a logo lives in the external party''s own folder';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert authz.can_access_external_party_object(test.logo_file('lab1', 'logo.png'), false), 'the team sees the logos';
    assert not authz.can_access_external_party_object(test.logo_file('lab1', 'logo.png'), true), 'without changing them';
    assert not authz.can_access_external_party_object(test.logo_file('gone', 'logo.png'), true)
       and not authz.can_access_external_party_object(test.logo_file('gone', 'logo.png'), false), 'and nothing of a deleted one''s';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert not authz.can_access_external_party_object(test.logo_file('lab1', 'logo.png'), false), 'a partner user sees no logo of theirs';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert not authz.can_access_external_party_object(test.logo_file('lab1', 'logo.png'), false), 'nor does another organization';
    assert not authz.can_access_external_party_object(test.logo_file('lab1', 'logo.png'), true)
       and not authz.can_access_external_party_object(test.logo_file('gone', 'logo.png'), true)
       and not authz.can_access_external_party_object(test.logo_file('gone', 'logo.png'), false), 'which reaches nothing here either';
    raise notice 'ok: logos are seen by the team and changed by those who manage the external parties';
end
$$;
reset role;

-- Without the second factor, nothing, when it is required (the organization can turn
-- it off; 013 checks both positions of the switch).
update private.auth_settings set second_factor_required = true;
do $$ begin perform test.become_password_only('manager'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.external_parties) = 0 and (select count(*) from public.external_party_types) = 0,
        'a password-only session reads nothing';
    assert not authz.session_ok(), 'the session is refused, so are the private bucket''s files (logos)';
    begin
        perform public.restore_default_options(test.id('org_a'), 'external_party_types');
        raise exception 'a password-only session restored the list';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: external parties and their types ask for the second factor';
end
$$;
reset role;

rollback;
