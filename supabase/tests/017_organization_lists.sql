-- The organization's own lists (20261126190100): client types, meeting types and
-- document categories. New organizations get the defaults; admins rename,
-- recolour, add, archive and restore; system values keep their name and stay;
-- rows only hold codes of their organization's list; a value in use stays.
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
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'puser'    then 'a0000000-0000-4000-8000-000000000006'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'org_c'    then 'b0000000-0000-4000-8000-000000000003'
        when 'P'        then 'e1000000-0000-4000-8000-000000000001'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'd1'       then 'e4000000-0000-4000-8000-000000000001'
    end::uuid
$$;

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

-- Owner rights: a test may name a value the current user cannot see.
create function test.option(p_list text, p_organization text, p_code text) returns uuid
language plpgsql stable security definer as $$
declare
    v_id uuid;
begin
    execute format('select id from public.%I where organization_id = $1 and code = $2', p_list)
        into v_id using test.id(p_organization), p_code;
    return v_id;
end
$$;

grant execute on all functions in schema test to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'outsider', 'puser']) as u (name);

insert into public.organizations (id, name) values
    (test.id('org_a'), 'Test org A'),
    (test.id('org_b'), 'Test org B');

insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie du Nord');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('admin'), 'admin', null),
    (test.id('org_a'), test.id('manager'), 'manager', null),
    (test.id('org_a'), test.id('advisor'), 'advisor', null),
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P')),
    (test.id('org_b'), test.id('outsider'), 'admin', null);

insert into public.producers (id, organization_id, kind, first_name, last_name)
values (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name, production_types, client_type)
values (test.id('f1'), test.id('p1'), 'Ferme Test', array['dairy'], 'member');
insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/' || test.id('d1')::text || '/bail.pdf',
     '{"size": 1234, "mimetype": "application/pdf"}');

-- The defaults ---------------------------------------------------------------------------------

do $$
begin
    assert (select string_agg(code, ' ' order by sort_order) from public.client_types where organization_id = test.id('org_b'))
        = 'member client prospect', 'a new organization starts with the three client types';
    assert (select count(*) from public.event_types where organization_id = test.id('org_b')) = 9,
        'and the nine meeting types';
    assert (select count(*) from public.document_categories where organization_id = test.id('org_b')) = 11,
        'and the eleven document categories';
    assert (select string_agg(code, ' ' order by code) from public.document_categories where organization_id = test.id('org_b') and system)
        = 'decarbonization_plan ghg_report other proof', 'the program''s categories and "other" are the app''s own';
    assert (select string_agg(code, ' ') from public.event_types where organization_id = test.id('org_b') and system) = 'out_of_office',
        'so is "out of office"';
    raise notice 'ok: new organizations get the default lists';
end
$$;

-- Admins change the lists --------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_lease public.document_categories;
    v_rows integer;
    v_added integer;
begin
    update public.client_types set name = 'Membre associé', emoji = '💯', color = '#123456'
    where id = test.option('client_types', 'org_a', 'member');
    assert (select name from public.client_types where id = test.option('client_types', 'org_a', 'member')) = 'Membre associé',
        'an admin renames a client type';

    insert into public.document_categories (organization_id, name, emoji, color, sort_order)
    values (test.id('org_a'), ' Bail ', '🔑', '#22706a', 120)
    returning * into v_lease;
    perform set_config('test.lease', v_lease.code, true);
    assert v_lease.code ~ '^custom-[0-9a-f]{12}$' and v_lease.name = 'Bail' and not v_lease.system,
        format('an added category gets a code from the database, a trimmed name, and is not the app''s: %s', v_lease.code);
    assert exists (select 1 from public.audit_log where table_name = 'document_categories' and record_id = v_lease.id),
        'changes to the lists are in the history';

    begin
        insert into public.event_types (organization_id, name) values (test.id('org_a'), 'formation');
        raise exception 'two meeting types of the same name were accepted';
    exception when unique_violation then null;
    end;
    begin
        insert into public.event_types (organization_id, code, name) values (test.id('org_a'), 'visit', 'Visite');
        raise exception 'an admin chose a code';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.event_types (organization_id, name, system) values (test.id('org_a'), 'Visite', true);
        raise exception 'an admin made a value the app''s own';
    exception when insufficient_privilege then null;
    end;

    -- System values: description, emoji, colour and place change; the name and "offered" stay.
    update public.document_categories set emoji = '📈', color = '#000000', description = 'Notre texte', sort_order = 5
    where id = test.option('document_categories', 'org_a', 'ghg_report');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'a program category takes another emoji, colour, text and place';
    begin
        update public.document_categories set name = 'Bilan' where id = test.option('document_categories', 'org_a', 'ghg_report');
        raise exception 'a program category was renamed';
    exception when check_violation then null;
    end;
    begin
        update public.event_types set active = false where id = test.option('event_types', 'org_a', 'out_of_office');
        raise exception '"out of office" was archived';
    exception when check_violation then null;
    end;
    begin
        delete from public.document_categories where id = test.option('document_categories', 'org_a', 'other');
        raise exception 'the default category was deleted';
    exception when check_violation then null;
    end;

    -- Rows take the organization's codes, an added one included.
    insert into public.documents (id, producer_id, category, title, file_path, file_name)
    values (test.id('d1'), test.id('p1'), current_setting('test.lease'), 'Bail de la terre',
            test.id('org_a')::text || '/producers/' || test.id('p1')::text || '/' || test.id('d1')::text || '/bail.pdf', 'bail.pdf');
    begin
        update public.documents set category = 'lease' where id = test.id('d1');
        raise exception 'an unknown category was accepted';
    exception when check_violation then null;
    end;
    begin
        update public.farms set client_type = 'partial' where id = test.id('f1');
        raise exception 'an unknown client type was accepted';
    exception when check_violation then null;
    end;
    update public.farms set client_type = null where id = test.id('f1');
    update public.farms set client_type = 'prospect' where id = test.id('f1');
    assert (select client_type from public.farms where id = test.id('f1')) = 'prospect', 'a farm takes a client type, or none';

    insert into public.calendar_events (organization_id, title, event_type, starts_at, ends_at)
    values (test.id('org_a'), 'Congé', 'out_of_office', now(), now() + interval '1 day');
    begin
        insert into public.calendar_events (organization_id, title, event_type, starts_at, ends_at)
        values (test.id('org_a'), 'Pique-nique', 'picnic', now(), now() + interval '1 hour');
        raise exception 'an unknown meeting type was accepted';
    exception when check_violation then null;
    end;

    -- In use: archive, not delete.
    begin
        delete from public.document_categories where code = current_setting('test.lease');
        raise exception 'a category a document has was deleted';
    exception when foreign_key_violation then null;
    end;
    begin
        delete from public.client_types where id = test.option('client_types', 'org_a', 'prospect');
        raise exception 'a client type a farm has was deleted';
    exception when foreign_key_violation then null;
    end;
    update public.document_categories set active = false where code = current_setting('test.lease');
    update public.documents set title = 'Bail renouvelé' where id = test.id('d1');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'a document with an archived category can still be edited';

    delete from public.event_types where id = test.option('event_types', 'org_a', 'training');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'an unused meeting type is deleted';
    v_added := public.restore_default_options(test.id('org_a'), 'event_types');
    assert v_added = 1, format('restoring puts back the deleted default only, not %s', v_added);
    assert public.restore_default_options(test.id('org_a'), 'client_types') = 0, 'nothing to restore';
    assert (select name from public.client_types where id = test.option('client_types', 'org_a', 'member')) = 'Membre associé',
        'a renamed default keeps its new name';

    begin
        perform public.restore_default_options(test.id('org_a'), 'partners');
        raise exception 'a list that is not one was restored';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.restore_default_options(test.id('org_b'), 'client_types');
        raise exception 'an admin restored another organization''s list';
    exception when insufficient_privilege then null;
    end;
    assert not exists (select 1 from public.event_types where organization_id = test.id('org_b')),
        'an admin does not see another organization''s lists';
    raise notice 'ok: admins edit the lists, system values stay, rows take the codes, values in use stay';
end
$$;
reset role;

-- Others read, only admins change ------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.client_types) = 3, 'a manager reads the client types';
    update public.event_types set name = 'Non' where id = test.option('event_types', 'org_a', 'internal');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a manager cannot change a list';
    begin
        insert into public.document_categories (organization_id, name) values (test.id('org_a'), 'Pirate');
        raise exception 'a manager added a category';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.restore_default_options(test.id('org_a'), 'event_types');
        raise exception 'a manager restored a list';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: only admins change the lists';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.event_types) = 9 and (select count(*) from public.document_categories) = 12,
        'a partner user reads the meeting types and the categories (their portal names them)';
    raise notice 'ok: partner users read the lists';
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
    assert (select count(*) from public.document_categories) = 0, 'a password-only session reads nothing';
    begin
        perform public.restore_default_options(test.id('org_a'), 'event_types');
        raise exception 'a password-only session restored a list';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: the lists ask for the second factor';
end
$$;
reset role;

-- An organization can still be deleted with its lists (and their system values).
do $$
begin
    insert into public.organizations (id, name) values (test.id('org_c'), 'Test org C');
    delete from public.organizations where id = test.id('org_c');
    assert not exists (select 1 from public.event_types where organization_id = test.id('org_c')),
        'the lists go with their organization';
    raise notice 'ok: an organization is deleted with its lists';
end
$$;

rollback;
