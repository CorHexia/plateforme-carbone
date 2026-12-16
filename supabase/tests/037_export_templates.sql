-- Saved Excel exports (20261214130000): who sees, makes, shares, changes and
-- deletes an export template, and what the database accepts as one.
--
-- Pinned here:
--   * admins and managers may share (exports.share), nobody else;
--   * everyone on the team (admin, manager, advisor, viewer) saves personal
--     templates, which nobody else sees, not even an admin;
--   * a shared template is seen by the whole team; only those who may share
--     make one shared, change it or delete it; the others copy it;
--   * partner users, people without a membership or with a disabled one, and
--     a session without the code (aal1) see nothing and save nothing;
--   * the author and the dates are the database's;
--   * names: trimmed, unique among the shared ones and among each person's own;
--   * the definition: an object with a level and 1 to 500 columns, 64 KiB at most;
--   * every change is in the change history.
-- Throwaway fixtures in one transaction that rolls back at the end. The test
-- uses the platform's organization when there is one (a single one is allowed),
-- and makes one otherwise. On an installed platform it reads only the rows it
-- made itself (created_at >= now(): now() is the transaction's start), so the
-- organization's real templates never change its counts.
begin;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a3700000-0000-4000-8000-000000000001'
        when 'manager'  then 'a3700000-0000-4000-8000-000000000002'
        when 'advisor'  then 'a3700000-0000-4000-8000-000000000003'
        when 'viewer'   then 'a3700000-0000-4000-8000-000000000004'
        when 'puser'    then 'a3700000-0000-4000-8000-000000000005'
        when 'nobody'   then 'a3700000-0000-4000-8000-000000000006'
        when 'former'   then 'a3700000-0000-4000-8000-000000000007'
        when 'partner1' then 'c3700000-0000-4000-8000-000000000001'
        when 'new_org'  then 'b3700000-0000-4000-8000-000000000001'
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

-- A template's row as the table holds it, whoever asks.
create function test.template(p_name text) returns public.export_templates
language sql stable security definer as $$
    select * from public.export_templates where name = p_name and organization_id = test.org() and created_at >= now()
$$;
create function test.audited(p_record uuid, p_action text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log where table_name = 'export_templates' and record_id = p_record and action = p_action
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

-- A definition the app would write: a level and some columns.
create function test.definition(p_level text default 'practice', p_columns integer default 2) returns jsonb
language sql immutable as $$
    select jsonb_build_object(
        'version', 1, 'level', p_level,
        'columns', coalesce((select jsonb_agg(jsonb_build_object('key', 'farm.name', 'label', 'Ferme ' || n)) from generate_series(1, p_columns) n), '[]'::jsonb),
        'filters', '{}'::jsonb
    )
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
from (values ('admin', 'admin'), ('manager', 'manager'), ('advisor', 'advisor'), ('viewer', 'viewer'), ('former', 'manager')) as m (name, role);
insert into public.memberships (organization_id, user_id, role, partner_id) values (test.org(), test.id('puser'), 'partner', test.id('partner1'));
update public.memberships set status = 'disabled' where user_id = test.id('former');

-- Who may share ------------------------------------------------------------------------------

do $$
begin
    assert (select array_agg(role order by role) from public.role_permissions where permission = 'exports.share') = array['admin', 'manager'],
        'admins and managers share export templates, nobody else';
    raise notice 'ok: exports.share belongs to admins and managers';
end
$$;

-- Everyone on the team saves personal templates, seen by their author only --------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_row public.export_templates;
begin
    insert into public.export_templates (organization_id, name, description, definition)
    values (test.org(), '  Mes fermes  ', '   ', test.definition('farm'))
    returning * into v_row;
    assert v_row.name = 'Mes fermes' and v_row.description is null and not v_row.shared, 'trimmed name, blank description, personal by default';
    assert v_row.created_by = test.id('advisor'), 'the author is the one who saved it';

    assert test.refusal(format('insert into public.export_templates (organization_id, name, definition, created_by) values (%L, %L, %L, %L)',
        test.org(), 'Au nom d''un autre', test.definition(), test.id('admin'))) = '42501', 'nobody saves a template in someone else''s name';
    assert test.refusal(format('insert into public.export_templates (organization_id, name, shared, definition) values (%L, %L, true, %L)',
        test.org(), 'Pour l''équipe', test.definition())) = '42501', 'an advisor cannot share a template';
    assert test.refusal(format('update public.export_templates set shared = true where id = %L', v_row.id)) = '42501',
        'nor share their own afterwards';
    assert test.refusal(format('update public.export_templates set created_by = %L where id = %L', test.id('viewer'), v_row.id)) = '42501',
        'nor hand it to someone else';

    update public.export_templates set name = 'Mes fermes suivies', definition = test.definition('farm', 3) where id = v_row.id;
    assert (test.template('Mes fermes suivies')).updated_at >= v_row.updated_at
       and jsonb_array_length((test.template('Mes fermes suivies')).definition -> 'columns') = 3, 'the author changes their own';

    assert test.refusal(format('insert into public.export_templates (organization_id, name, definition) values (%L, %L, %L)',
        test.org(), 'MES FERMES SUIVIES ', test.definition())) = '23505', 'two of one''s own templates do not share a name';
    raise notice 'ok: an advisor saves and changes a personal template, and cannot share it';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    insert into public.export_templates (organization_id, name, definition) values (test.org(), 'Mes fermes suivies', test.definition());
    assert (select count(*) from public.export_templates where created_at >= now()) = 1, 'a viewer saves one too, of the same name as someone else''s, and sees only their own';
    raise notice 'ok: a viewer saves a personal template and does not see the advisor''s';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert not exists (select 1 from public.export_templates where created_at >= now()), 'an admin does not see the others'' personal templates';
    update public.export_templates set name = 'Pris' where name = 'Mes fermes suivies' and created_at >= now();
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor change them';
    delete from public.export_templates where name = 'Mes fermes suivies' and created_at >= now();
    get diagnostics v_rows = row_count;
    assert v_rows = 0 and (test.template('Mes fermes suivies')).id is not null, 'nor delete them';

    insert into public.export_templates (organization_id, name, description, shared, definition)
    values (test.org(), 'Bilan des pratiques', 'Pour le rapport annuel', true, test.definition());
    insert into public.export_templates (organization_id, name, definition) values (test.org(), 'Brouillon admin', test.definition('project'));
    assert test.refusal(format('insert into public.export_templates (organization_id, name, shared, definition) values (%L, %L, true, %L)',
        test.org(), ' bilan des PRATIQUES', test.definition())) = '23505', 'two shared templates do not share a name';
    raise notice 'ok: an admin shares a template and cannot reach anyone''s personal ones';
end
$$;
reset role;

-- A shared template: the team sees it, only those who may share change it ----------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select array_agg(name order by name) from public.export_templates where created_at >= now()) = array['Bilan des pratiques', 'Mes fermes suivies'],
        'the advisor sees the shared template and their own, not the admin''s draft';
    update public.export_templates set name = 'Changé' where name = 'Bilan des pratiques' and created_at >= now();
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an advisor does not change a shared template';
    delete from public.export_templates where name = 'Bilan des pratiques' and created_at >= now();
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor delete it';
    -- The copy keeps the name: a personal name and a shared one do not collide.
    insert into public.export_templates (organization_id, name, definition)
    select organization_id, name, definition from public.export_templates where name = 'Bilan des pratiques' and created_at >= now();
    assert (select count(*) from public.export_templates where name = 'Bilan des pratiques' and created_at >= now()) = 2, 'but copies it into a personal one';
    raise notice 'ok: an advisor reads a shared template, copies it, and cannot change or delete it';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_id uuid := (test.template('Brouillon admin')).id;
    v_shared uuid;
begin
    select id into v_shared from public.export_templates where name = 'Bilan des pratiques' and shared and created_at >= now();
    update public.export_templates set description = 'Revu', definition = test.definition('practice', 4) where id = v_shared;
    assert (select description from public.export_templates where id = v_shared) = 'Revu', 'a manager changes a shared template';
    assert (select created_by from public.export_templates where id = v_shared) = test.id('admin'), 'which keeps its author';

    -- Making someone else's shared template personal would hand it to nobody: refused.
    assert test.refusal(format('update public.export_templates set shared = false where id = %L', v_shared)) = '42501',
        'a manager cannot make someone else''s template personal';

    insert into public.export_templates (organization_id, name, definition) values (test.org(), 'Brouillon gestion', test.definition());
    update public.export_templates set shared = true where name = 'Brouillon gestion' and created_at >= now();
    assert (select shared from public.export_templates where name = 'Brouillon gestion' and created_at >= now()), 'a manager shares their own';
    update public.export_templates set shared = false where name = 'Brouillon gestion' and created_at >= now();
    assert not (select shared from public.export_templates where name = 'Brouillon gestion' and created_at >= now()), 'and makes it personal again';
    update public.export_templates set shared = true where name = 'Brouillon gestion' and created_at >= now();

    assert not exists (select 1 from public.export_templates where id = v_id), 'the admin''s personal draft stays out of sight';
    delete from public.export_templates where id = v_shared;
    assert (test.template('Bilan des pratiques')).shared is false, 'a manager deletes a shared template; the advisor''s copy stays';
    raise notice 'ok: a manager changes, shares, unshares and deletes shared templates';
end
$$;
reset role;

-- People outside the team see nothing --------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert not exists (select 1 from public.export_templates), 'a partner user sees no template, shared or not';
    assert test.refusal(format('insert into public.export_templates (organization_id, name, definition) values (%L, %L, %L)',
        test.org(), 'Portail', test.definition())) = '42501', 'and saves none';
    raise notice 'ok: partner users have no export templates';
end
$$;
reset role;

create function test.outside(p_who text) returns void
language plpgsql as $$
begin
    assert not exists (select 1 from public.export_templates), format('%s sees no template', p_who);
    assert test.refusal(format('insert into public.export_templates (organization_id, name, definition) values (%L, %L, %L)',
        test.org(), 'Hors équipe', test.definition())) = '42501', format('%s saves none', p_who);
end
$$;
grant execute on function test.outside(text) to authenticated;

do $$ begin perform test.become('nobody'); end $$;
set local role authenticated;
do $$ begin perform test.outside('someone without a membership'); end $$;
reset role;
do $$ begin perform test.become('former'); end $$;
set local role authenticated;
do $$ begin perform test.outside('someone whose membership is disabled'); end $$;
reset role;
do $$ begin raise notice 'ok: someone without a membership, or with a disabled one, sees and saves nothing'; end $$;

do $$ begin perform test.become('admin', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert not exists (select 1 from public.export_templates), 'without the code, nothing is read';
    assert test.refusal(format('insert into public.export_templates (organization_id, name, definition) values (%L, %L, %L)',
        test.org(), 'Sans code', test.definition())) = '42501', 'and nothing is saved';
    raise notice 'ok: a session without the second factor reaches no template';
end
$$;
reset role;

set local role anon;
do $$
begin
    assert test.refusal('select count(*) from public.export_templates') = '42501', 'a visitor without an account reads nothing';
    raise notice 'ok: anon has no access';
end
$$;
reset role;

-- What the database accepts as a template ------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_statement text := 'insert into public.export_templates (organization_id, name, definition) values (%L, %L, %L)';
begin
    assert test.refusal(format(v_statement, test.org(), 'Liste', '[]')) = '23514', 'a definition is an object';
    assert test.refusal(format(v_statement, test.org(), 'Sans niveau', '{"columns": [{"key": "farm.name"}]}')) = '23514', 'with a level';
    assert test.refusal(format(v_statement, test.org(), 'Sans colonne', test.definition('farm', 0))) = '23514', 'and at least one column';
    assert test.refusal(format(v_statement, test.org(), 'Colonnes', '{"level": "farm", "columns": {"key": "farm.name"}}')) = '23514',
        'columns are a list';
    assert test.refusal(format(v_statement, test.org(), 'Trop', test.definition('farm', 501))) = '23514', '500 columns at most';
    assert test.refusal(format(v_statement, test.org(), 'Lourd',
        jsonb_build_object('level', 'farm', 'columns', jsonb_build_array(jsonb_build_object('key', 'farm.name')), 'note', repeat('x', 70000)))) = '23514',
        '64 KiB at most';
    assert test.refusal(format(v_statement, test.org(), '   ', test.definition())) = '23514', 'a name is required';
    assert test.refusal(format(v_statement, test.org(), repeat('n', 121), test.definition())) = '23514', '120 characters at most';
    assert test.refusal(format(v_statement, test.org(), 'Cinq cents', test.definition('farm', 500))) = '', 'up to 500 columns are fine';
    raise notice 'ok: the definition''s shape and size, and the name, are checked';
end
$$;
reset role;

-- The change history -----------------------------------------------------------------------------

do $$
declare
    v_id uuid := (test.template('Brouillon gestion')).id;
begin
    assert test.audited(v_id, 'insert') = 1 and test.audited(v_id, 'update') = 3, 'saving and each change are in the change history';
    assert (select count(*) from public.audit_log where table_name = 'export_templates' and action = 'delete' and created_at >= now()) = 1, 'and so is a deletion';
    raise notice 'ok: every change to a template is in the change history';
end
$$;

rollback;
