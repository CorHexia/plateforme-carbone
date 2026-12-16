-- Partner types: each organization's own list (20261126170000). New
-- organizations get the defaults; admins rename, recolour, add, archive and
-- restore; partners and project roles only hold codes of their organization's
-- list; a type in use cannot be deleted. Throwaway fixtures in one transaction
-- that rolls back at the end.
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
        when 'viewer'   then 'a0000000-0000-4000-8000-000000000004'
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'puser'    then 'a0000000-0000-4000-8000-000000000006'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'P'        then 'e1000000-0000-4000-8000-000000000001'
        when 'Q'        then 'e1000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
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

-- Owner rights: a test may name a type the current user cannot see.
create function test.type_id(p_organization text, p_code text) returns uuid
language sql stable security definer as $$
    select id from public.partner_types where organization_id = test.id(p_organization) and code = p_code
$$;

create function test.audited(p_table text, p_record uuid, p_action text) returns boolean
language sql stable security definer as $$
    select exists (select 1 from public.audit_log where table_name = p_table and record_id = p_record and action = p_action)
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'viewer', 'outsider', 'puser']) as u (name);

insert into public.organizations (id, name) values
    (test.id('org_a'), 'Test org A'),
    (test.id('org_b'), 'Test org B');

insert into public.partners (id, organization_id, name, partner_types) values
    (test.id('P'), test.id('org_a'), 'Laiterie du Nord', array['funder', 'processor']),
    (test.id('Q'), test.id('org_a'), 'Fonds vert', array['funder']);

insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('admin'), 'admin', null),
    (test.id('org_a'), test.id('manager'), 'manager', null),
    (test.id('org_a'), test.id('viewer'), 'viewer', null),
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P')),
    (test.id('org_b'), test.id('outsider'), 'admin', null);

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test');
insert into public.farms (id, producer_id, name, production_types) values
    (test.id('f1'), test.id('p1'), 'Ferme Test', array['dairy']);

-- The defaults ---------------------------------------------------------------------------------

do $$
begin
    assert (select string_agg(code, ' ' order by sort_order) from public.partner_types where organization_id = test.id('org_b'))
        = 'funder advisory cooperative processor government research other',
        'a new organization starts with the seven built-in types, in their order';
    assert (select name || ' ' || emoji from public.partner_types where id = test.type_id('org_a', 'funder')) = 'Bailleur de fonds 💰',
        'with their names and emojis';
    assert not exists (select 1 from public.partner_types where description is null and organization_id = test.id('org_a')),
        'and a description each';
    raise notice 'ok: new organizations get the default types';
end
$$;

-- Admins change the list ----------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_type public.partner_types;
    v_added integer;
    v_rows integer;
begin
    update public.partner_types set name = 'Bailleur', color = '#123456', emoji = '🏦', description = 'Notre version'
    where id = test.type_id('org_a', 'funder');
    assert (select name || emoji from public.partner_types where id = test.type_id('org_a', 'funder')) = 'Bailleur🏦',
        'an admin renames a type and changes its emoji';

    insert into public.partner_types (organization_id, name, emoji, color, sort_order)
    values (test.id('org_a'), '  Banque  ', '💳', '#22706a', 90)
    returning * into v_type;
    perform set_config('test.bank', v_type.code, true);
    assert v_type.code ~ '^custom-[0-9a-f]{12}$', format('an added type gets a code from the database, not %s', v_type.code);
    assert v_type.name = 'Banque', 'its name is trimmed';
    assert v_type.created_by = test.id('admin'), 'the author is recorded';
    assert test.audited('partner_types', v_type.id, 'insert'), 'changes to the list are in the history';

    begin
        insert into public.partner_types (organization_id, name) values (test.id('org_a'), 'banque');
        raise exception 'two types of the same name were accepted';
    exception when unique_violation then null;
    end;
    begin
        insert into public.partner_types (organization_id, name, color) values (test.id('org_a'), 'Couleur', 'green');
        raise exception 'a colour that is not #rrggbb was accepted';
    exception when check_violation then null;
    end;
    begin
        insert into public.partner_types (organization_id, code, name) values (test.id('org_a'), 'bank', 'Banque 2');
        raise exception 'an admin chose a code';
    exception when insufficient_privilege then null;
    end;
    begin
        update public.partner_types set code = 'lender' where id = v_type.id;
        raise exception 'a code was changed';
    exception when insufficient_privilege then null;
    end;

    -- In use: partners and project roles take the organization's codes, the new one included.
    update public.partners set partner_types = array['funder', current_setting('test.bank')] where id = test.id('Q');
    assert (select partner_types from public.partners where id = test.id('Q')) = array['funder', current_setting('test.bank')],
        'a partner takes an added type';
    begin
        update public.partners set partner_types = array['funder', 'bank'] where id = test.id('Q');
        raise exception 'an unknown type was accepted on a partner';
    exception when check_violation then null;
    end;
    begin
        update public.partners set partner_types = array['custom-' || left(replace(test.type_id('org_b', 'funder')::text, '-', ''), 12)]
        where id = test.id('Q');
        raise exception 'a code that is not of the organization was accepted';
    exception when check_violation then null;
    end;

    begin
        delete from public.partner_types where code = current_setting('test.bank');
        raise exception 'a type a partner has was deleted';
    exception when foreign_key_violation then null;
    end;
    update public.partner_types set active = false where code = current_setting('test.bank');
    assert (select partner_types from public.partners where id = test.id('Q')) = array['funder', current_setting('test.bank')],
        'an archived type stays on the partners that have it';
    update public.partners set description = 'Toujours valide' where id = test.id('Q');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'a partner with an archived type can still be edited';

    delete from public.partner_types where code = 'research';
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'an unused type is deleted';
    v_added := public.restore_default_partner_types(test.id('org_a'));
    assert v_added = 1, format('restoring puts back the deleted default only, not %s', v_added);
    assert (select name from public.partner_types where id = test.type_id('org_a', 'funder')) = 'Bailleur',
        'a renamed default keeps its new name';

    begin
        perform public.restore_default_partner_types(test.id('org_b'));
        raise exception 'an admin restored another organization''s list';
    exception when insufficient_privilege then null;
    end;
    assert test.type_id('org_b', 'funder') is not null
        and not exists (select 1 from public.partner_types where organization_id = test.id('org_b')),
        'an admin does not see another organization''s list';
    raise notice 'ok: admins edit the list, partners take its codes, a type in use stays';
end
$$;
reset role;

-- Project roles ------------------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_project uuid;
    v_rows integer;
begin
    v_project := public.create_project(
        jsonb_build_object('organization_id', test.id('org_a'), 'name', 'Projet test', 'start_date', '2027-01-01'),
        jsonb_build_array(jsonb_build_object('partner_id', test.id('Q'), 'roles', jsonb_build_array(current_setting('test.bank')))),
        jsonb_build_array(jsonb_build_object('farm_id', test.id('f1')))
    );
    assert (select roles from public.project_partners where project_id = v_project) = array[current_setting('test.bank')],
        'a project role can be an added type';
    begin
        update public.project_partners set roles = array['funder', 'bank'] where project_id = v_project;
        raise exception 'an unknown role was accepted';
    exception when check_violation then null;
    end;

    update public.partner_types set name = 'Non' where id = test.type_id('org_a', 'other');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a manager cannot change the list';
    begin
        insert into public.partner_types (organization_id, name) values (test.id('org_a'), 'Pirate');
        raise exception 'a manager added a type';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.restore_default_partner_types(test.id('org_a'));
        raise exception 'a manager restored the list';
    exception when insufficient_privilege then null;
    end;
    assert (select count(*) from public.partner_types) = 8, 'a manager reads the list';
    raise notice 'ok: project roles take the organization''s codes; only admins change the list';
end
$$;
reset role;

-- A type only a project role uses still cannot be deleted.
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    update public.partners set partner_types = array['funder'] where id = test.id('Q');
    begin
        delete from public.partner_types where code = current_setting('test.bank');
        raise exception 'a type a project role uses was deleted';
    exception when foreign_key_violation then null;
    end;
    raise notice 'ok: a type used as a project role stays';
end
$$;
reset role;

-- Partner users read the names, nothing more -------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.partner_types) = 8, 'a partner user reads the list (the portal names roles)';
    update public.partner_types set name = 'Non' where id = test.type_id('org_a', 'other');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a partner user cannot change the list';
    raise notice 'ok: partner users read the list';
end
$$;
reset role;

-- Without the second factor, nothing, when it is required (the organization can turn
-- it off; 013 checks both positions of the switch).
update private.auth_settings set second_factor_required = true;
do $$
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub', test.id('admin'), 'role', 'authenticated', 'aal', 'aal1', 'session_id', test.id('admin'))::text, true);
end
$$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.partner_types) = 0, 'a password-only session reads nothing';
    begin
        perform public.restore_default_partner_types(test.id('org_a'));
        raise exception 'a password-only session restored the list';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: the list asks for the second factor';
end
$$;
reset role;

rollback;
