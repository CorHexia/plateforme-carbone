-- Custom project fields (20261214130100): who defines them, who fills them in,
-- what a value may be, and what happens to values when a field changes.
--
-- Pinned here:
--   * the whole team reads the fields (admin, manager, advisor, viewer); only
--     admins (settings.manage) add, change, archive and delete them;
--   * names are trimmed and unique whatever their case; a list has 1 to 100
--     distinct choices, the other types none; a field's type never changes;
--   * those who manage projects (admins, managers) fill the values in; the
--     advisors and viewers read them and change nothing;
--   * each new or changed value fits its field (text, number, date, choice) and
--     belongs to a field of the project's organization; emptied values go;
--   * a value saved unchanged is left as it is: a choice removed from a list,
--     or an archived field, keeps the projects that hold it as they were, and an
--     archived field takes no new value;
--   * a field some project holds a value for is archived, not deleted;
--   * create_project saves a project's values in the same call;
--   * partner users, people without an active membership, a session without the
--     code (aal1) and anonymous visitors read no field and no value;
--   * every change is in the change history.
-- Throwaway fixtures in one transaction that rolls back at the end; on an
-- installed platform it reads only the rows it made (created_at >= now(), the
-- transaction's start). The test uses the platform's organization when there
-- is one, makes one otherwise, and
-- adds a second organization (allowed in this transaction only) to show that a
-- field of another organization is foreign to the project.
begin;
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a3710000-0000-4000-8000-000000000001'
        when 'manager'  then 'a3710000-0000-4000-8000-000000000002'
        when 'advisor'  then 'a3710000-0000-4000-8000-000000000003'
        when 'viewer'   then 'a3710000-0000-4000-8000-000000000004'
        when 'puser'    then 'a3710000-0000-4000-8000-000000000005'
        when 'nobody'   then 'a3710000-0000-4000-8000-000000000006'
        when 'former'   then 'a3710000-0000-4000-8000-000000000007'
        when 'partner1' then 'c3710000-0000-4000-8000-000000000001'
        when 'project1' then 'd3710000-0000-4000-8000-000000000001'
        when 'new_org'  then 'b3710000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b3710000-0000-4000-8000-000000000002'
        when 'field_b'  then 'e3710000-0000-4000-8000-000000000001'
    end::uuid
$$;

-- The organization the test works in: the platform's own, or one made for the test.
create table test.ctx (org uuid not null);
insert into test.ctx select coalesce((select id from public.organizations order by created_at, id limit 1), test.id('new_org'));
insert into public.organizations (id, name)
select org, 'Test org' from test.ctx where not exists (select 1 from public.organizations o where o.id = test.ctx.org);
grant select on test.ctx to authenticated, anon;
create function test.org() returns uuid language sql stable as $$ select org from test.ctx $$;

-- A password-and-code (aal2) token of a live session, or the password alone (aal1).
create function test.become(p_name text, p_aal text default 'aal2') returns void
language plpgsql security definer as $$
declare
    v_session uuid := gen_random_uuid();
begin
    insert into auth.sessions (id, user_id, created_at) values (v_session, test.id(p_name), now() - interval '1 minute');
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', p_aal, 'session_id', v_session)::text,
        true
    );
end
$$;

-- A field's id by its name, and a project's values, whoever asks.
create function test.field(p_name text) returns text
language sql stable security definer as $$
    select id::text from public.project_fields where name = p_name and organization_id = test.org() and created_at >= now()
$$;
create function test.values_of(p_project uuid default test.id('project1')) returns jsonb
language sql stable security definer as $$
    select custom_values from public.projects where id = p_project
$$;

-- The error a statement raises ('' when it raises none), run with the caller's rights.
create function test.refusal(p_statement text) returns text
language plpgsql as $$
begin
    execute p_statement;
    return '';
exception when others then
    return sqlstate;
end
$$;

-- Sets the project's values to an object (the app sends the whole object), and tells how it went.
create function test.set_values(p_values jsonb) returns text
language plpgsql as $$
begin
    return test.refusal(format('update public.projects set custom_values = %L where id = %L', p_values, test.id('project1')));
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'puser', 'nobody', 'former']) as u (name);

insert into public.partners (id, organization_id, name) values (test.id('partner1'), test.org(), 'Laiterie du Nord');
insert into public.memberships (organization_id, user_id, role)
select test.org(), test.id(m.name), m.role
from (values ('admin', 'admin'), ('manager', 'manager'), ('advisor', 'advisor'), ('viewer', 'viewer'), ('former', 'admin')) as m (name, role);
insert into public.memberships (organization_id, user_id, role, partner_id) values (test.org(), test.id('puser'), 'partner', test.id('partner1'));
update public.memberships set status = 'disabled' where user_id = test.id('former');

insert into public.projects (id, organization_id, name, code) values (test.id('project1'), test.org(), 'Lait carboneutre', 'T037-CF');

-- Another organization and one of its fields.
insert into public.organizations (id, name) values (test.id('org_b'), 'Org B');
insert into public.project_fields (id, organization_id, name, field_type) values (test.id('field_b'), test.id('org_b'), 'Dossier B', 'text');

-- Admins define the fields, the team reads them ---------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_row public.project_fields;
begin
    insert into public.project_fields (organization_id, name, description, field_type, sort_order)
    values (test.org(), '  N° de dossier T037 ', '   ', 'text', 10) returning * into v_row;
    assert v_row.name = 'N° de dossier T037' and v_row.description is null and v_row.active, 'trimmed name, blank hint, offered by default';
    assert v_row.created_by = test.id('admin'), 'the author is the one who added it';
    insert into public.project_fields (organization_id, name, description, field_type, sort_order)
    values (test.org(), 'Budget T037', 'En dollars, taxes comprises', 'number', 20);
    insert into public.project_fields (organization_id, name, field_type, sort_order) values (test.org(), 'Signature T037', 'date', 30);
    insert into public.project_fields (organization_id, name, field_type, choices, sort_order)
    values (test.org(), 'Région T037', 'list', array[' Nord ', '', 'Sud', 'Est'], 40) returning * into v_row;
    assert v_row.choices = array['Nord', 'Sud', 'Est'], 'choices trimmed, blanks dropped, order kept';
    insert into public.project_fields (organization_id, name, field_type, sort_order) values (test.org(), 'Inutile T037', 'text', 50);
    assert (select count(*) from public.project_fields where created_at >= now()) = 5, 'an admin sees the organization''s fields, not another organization''s';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.project_fields where created_at >= now()) = 5, 'a manager reads the fields';
    assert test.refusal(format('insert into public.project_fields (organization_id, name, field_type) values (%L, %L, %L)',
        test.org(), 'Par la gestion', 'text')) = '42501', 'a manager adds no field';
    update public.project_fields set name = 'Changé' where name = 'Budget T037';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor changes one';
    delete from public.project_fields where name = 'Inutile T037';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor deletes one';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.project_fields where created_at >= now()) = 5, 'an advisor reads the fields';
    assert test.refusal(format('insert into public.project_fields (organization_id, name, field_type) values (%L, %L, %L)',
        test.org(), 'Par un conseiller', 'text')) = '42501', 'and adds none';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.project_fields where created_at >= now()) = 5, 'a viewer reads the fields';
    raise notice 'ok: the team reads the fields, admins alone define them';
end
$$;
reset role;

-- What a field may be --------------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_statement text := 'insert into public.project_fields (organization_id, name, field_type, choices) values (%L, %L, %L, %L)';
begin
    assert test.refusal(format(v_statement, test.org(), ' budget t037 ', 'number', '{}')) = '23505', 'one name per field, whatever its case';
    assert test.refusal(format(v_statement, test.org(), '   ', 'text', '{}')) = '23514', 'a name is required';
    assert test.refusal(format(v_statement, test.org(), repeat('n', 81), 'text', '{}')) = '23514', '80 characters at most';
    assert test.refusal(format(v_statement, test.org(), 'Case', 'checkbox', '{}')) = '23514', 'text, number, date or list';
    assert test.refusal(format(v_statement, test.org(), 'Vide', 'list', '{}')) = '23514', 'a list has choices';
    assert test.refusal(format(v_statement, test.org(), 'Blancs', 'list', array['  ', ''])) = '23514', 'blank ones do not count';
    assert test.refusal(format(v_statement, test.org(), 'Texte à choix', 'text', array['A'])) = '23514', 'the other types have none';
    assert test.refusal(format(v_statement, test.org(), 'Doublon', 'list', array['Oui', ' oui'])) = '23514', 'each choice once';
    assert test.refusal(format(v_statement, test.org(), 'Long', 'list', array[repeat('c', 81)])) = '23514', 'a choice of 80 characters at most';
    assert test.refusal(format(v_statement, test.org(), 'Beaucoup', 'list', (select array_agg('Choix ' || n) from generate_series(1, 101) n))) = '23514',
        '100 choices at most';
    assert test.refusal(format('update public.project_fields set field_type = %L where id = %L', 'text', test.field('Budget T037'))) = '42501',
        'the type is given once';
    raise notice 'ok: a field''s name, type and choices are checked';
end
$$;
reset role;

do $$
begin
    assert test.refusal(format('update public.project_fields set field_type = %L where id = %L', 'text', test.field('Budget T037'))) = '23514',
        'not even the table''s owner changes a field''s type';
end
$$;

-- Values: filled in by those who manage projects ------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    assert test.set_values(jsonb_build_object(
        test.field('N° de dossier T037'), '  PAEF-2027-114 ',
        test.field('Budget T037'), 12500.5,
        test.field('Signature T037'), '2027-03-01',
        test.field('Région T037'), 'Sud',
        test.field('Inutile T037'), '   '
    )) = '', 'a manager fills the fields in';
    assert test.values_of() = jsonb_build_object(
        test.field('N° de dossier T037'), 'PAEF-2027-114',
        test.field('Budget T037'), 12500.5,
        test.field('Signature T037'), '2027-03-01',
        test.field('Région T037'), 'Sud'
    ), 'text is trimmed and an emptied value is dropped';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select custom_values from public.projects where id = test.id('project1')) ->> test.field('N° de dossier T037') = 'PAEF-2027-114',
        'an advisor reads the values';
    update public.projects set custom_values = '{}' where id = test.id('project1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0 and test.values_of() ? test.field('Budget T037'), 'and changes none';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.projects set custom_values = '{}' where id = test.id('project1');
    get diagnostics v_rows = row_count;
    assert v_rows = 0 and test.values_of() ? test.field('Budget T037'), 'nor does a viewer';
    raise notice 'ok: admins and managers fill the values in, advisors and viewers read them';
end
$$;
reset role;

-- Each value fits its field ------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_now jsonb := test.values_of();
begin
    assert test.set_values(v_now || jsonb_build_object(gen_random_uuid()::text, 'x')) = '23514', 'no value without a field';
    assert test.set_values(v_now || jsonb_build_object('pas-un-uuid', 'x')) = '23514', 'whatever the key';
    assert test.set_values(v_now || jsonb_build_object(test.id('field_b')::text, 'x')) = '23514', 'nor for another organization''s field';
    assert test.set_values(v_now || jsonb_build_object(test.field('N° de dossier T037'), repeat('t', 2001))) = '23514', 'text: 2,000 characters at most';
    assert test.set_values(v_now || jsonb_build_object(test.field('N° de dossier T037'), 114)) = '23514', 'text is text';
    assert test.set_values(v_now || jsonb_build_object(test.field('Budget T037'), '12500')) = '23514', 'a number is a number';
    assert test.set_values(v_now || jsonb_build_object(test.field('Budget T037'), 1e15)) = '23514', 'of a sensible size';
    assert test.set_values(v_now || jsonb_build_object(test.field('Budget T037'), -250)) = '', 'negative numbers are fine';
    assert test.set_values(v_now || jsonb_build_object(test.field('Signature T037'), '2027-02-30')) = '23514', 'a date is a real day';
    assert test.set_values(v_now || jsonb_build_object(test.field('Signature T037'), '01/03/2027')) = '23514', 'written YYYY-MM-DD';
    assert test.set_values(v_now || jsonb_build_object(test.field('Signature T037'), '1850-01-01')) = '23514', 'between 1900 and 2199';
    assert test.set_values(v_now || jsonb_build_object(test.field('Région T037'), 'Ouest')) = '23514', 'a list takes one of its choices';
    assert test.set_values(v_now || jsonb_build_object(test.field('Région T037'), 'sud')) = '23514', 'exactly as written';
    assert test.set_values('[]') = '23514', 'the values are an object';
    assert test.values_of() = v_now || jsonb_build_object(test.field('Budget T037'), -250), 'nothing refused was saved';
    -- Each check reads in a statement of its own: a stable function sees the database as its statement began.
    assert test.set_values(test.values_of() || jsonb_build_object(test.field('Budget T037'), null)) = '', 'a value set to nothing is saved';
    assert not test.values_of() ? test.field('Budget T037'), 'and goes';
    raise notice 'ok: each value fits its field and belongs to the project''s organization';
end
$$;
reset role;

-- Archived fields and removed choices --------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
update public.project_fields set choices = array['Nord', 'Est', 'Ouest'] where name = 'Région T037';
update public.project_fields set active = false where name = 'N° de dossier T037';
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_now jsonb := test.values_of();
begin
    assert v_now ->> test.field('Région T037') = 'Sud' and v_now ->> test.field('N° de dossier T037') = 'PAEF-2027-114',
        'a removed choice and an archived field leave the values where they are';
    assert test.set_values(v_now || jsonb_build_object(test.field('Budget T037'), 9000)) = '', 'saving the project with them unchanged works';
    assert test.set_values(test.values_of() || jsonb_build_object(test.field('N° de dossier T037'), 'PAEF-2027-200')) = '23514',
        'an archived field takes no new value';
    assert test.set_values(test.values_of() || jsonb_build_object(test.field('Région T037'), 'Ouest')) = '', 'a new choice is taken';
    assert test.set_values(test.values_of() || jsonb_build_object(test.field('Région T037'), 'Sud')) = '23514', 'a removed one no longer';
    assert test.set_values(test.values_of() - test.field('N° de dossier T037')) = '', 'an archived field''s value can be cleared';
    assert not test.values_of() ? test.field('N° de dossier T037'), 'and is gone';
    raise notice 'ok: archived fields and removed choices keep the values given before, and take no new one';
end
$$;
reset role;

-- A field in use is archived, not deleted ------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal(format('delete from public.project_fields where id = %L', test.field('Budget T037'))) = '23503', 'a field in use stays';
    assert test.refusal(format('delete from public.project_fields where id = %L', test.field('Inutile T037'))) = '', 'an unused one is deleted';
    assert test.field('Inutile T037') is null, 'and is gone';
    assert test.refusal(format('delete from public.project_fields where id = %L', test.field('N° de dossier T037'))) = '',
        'so is one whose values were cleared';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$ begin assert test.set_values(test.values_of() - test.field('Budget T037')) = '', 'the manager clears the budget'; end $$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal(format('delete from public.project_fields where id = %L', test.field('Budget T037'))) = '', 'then the field is deleted';
    assert test.field('Budget T037') is null, 'and is gone';
    raise notice 'ok: a field some project holds a value for is archived, not deleted';
end
$$;
reset role;

-- A project created with its values ----------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_id uuid;
begin
    v_id := public.create_project(jsonb_build_object(
        'organization_id', test.org(), 'name', 'Nouveau projet',
        'custom_values', jsonb_build_object(test.field('Signature T037'), '2028-01-15', test.field('Région T037'), 'Nord')
    ));
    assert test.values_of(v_id) = jsonb_build_object(test.field('Signature T037'), '2028-01-15', test.field('Région T037'), 'Nord'),
        'create_project saves the values with the project';
    assert test.refusal(format('select public.create_project(%L)', jsonb_build_object(
        'organization_id', test.org(), 'name', 'Projet refusé', 'custom_values', jsonb_build_object(test.field('Région T037'), 'Sud')
    ))) = '23514', 'and refuses the project when a value does not fit';
    assert not exists (select 1 from public.projects where name = 'Projet refusé'), 'nothing of it is saved';
    v_id := public.create_project(jsonb_build_object('organization_id', test.org(), 'name', 'Sans valeurs'));
    assert test.values_of(v_id) = '{}'::jsonb, 'a project without values has none';
    raise notice 'ok: a project is created with its custom fields in one call';
end
$$;
reset role;

-- Nobody outside the team reads them -----------------------------------------------------------

create function test.outside(p_who text) returns void
language plpgsql as $$
begin
    assert not exists (select 1 from public.project_fields), format('%s reads no field', p_who);
    assert not exists (select 1 from public.projects), format('%s reads no project, hence no value', p_who);
    assert test.refusal(format('insert into public.project_fields (organization_id, name, field_type) values (%L, %L, %L)',
        test.org(), 'Hors équipe', 'text')) = '42501', format('%s adds no field', p_who);
end
$$;
grant execute on function test.outside(text) to authenticated;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$ begin perform test.outside('a partner user'); end $$;
reset role;
do $$ begin perform test.become('nobody'); end $$;
set local role authenticated;
do $$ begin perform test.outside('someone without a membership'); end $$;
reset role;
do $$ begin perform test.become('former'); end $$;
set local role authenticated;
do $$ begin perform test.outside('an admin whose membership is disabled'); end $$;
reset role;
do $$ begin perform test.become('admin', 'aal1'); end $$;
set local role authenticated;
do $$ begin perform test.outside('a session without the code'); end $$;
reset role;
set local role anon;
do $$
begin
    assert test.refusal('select count(*) from public.project_fields') = '42501', 'a visitor without an account reads no field';
    assert test.refusal('select custom_values from public.projects') = '42501', 'and no value';
    raise notice 'ok: partner users, people outside the team, sessions without the code and visitors read no field and no value';
end
$$;
reset role;

-- The change history -----------------------------------------------------------------------------

do $$
declare
    v_region uuid := test.field('Région T037')::uuid;
begin
    assert (select count(*) from public.audit_log where table_name = 'project_fields' and action = 'insert' and organization_id = test.org() and created_at >= now()) = 5,
        'each field added';
    assert (select count(*) from public.audit_log where table_name = 'project_fields' and record_id = v_region and action = 'update') = 1,
        'each change to a field';
    assert (select count(*) from public.audit_log where table_name = 'project_fields' and action = 'delete' and created_at >= now()) = 3, 'each field deleted';
    assert (select count(*) from public.audit_log
            where table_name = 'projects' and record_id = test.id('project1') and action = 'update' and 'custom_values' = any (changed_fields)) >= 6,
        'and each change to a project''s values';
    raise notice 'ok: every change to a field and to a project''s values is in the change history';
end
$$;

rollback;
