-- What open pages do when a newer version is online (migration 20261209120000).
--
-- Pinned here:
--   * every signed-in page reads the choice (public.app_release); a visitor
--     without an account cannot;
--   * only an active operator, with the code (aal2), changes it; a member, an
--     inactive operator or a password-only session are refused and the row stays;
--   * the change is written to the operators' journal, before → after;
--   * the message is trimmed, blank means none, "silent" keeps none, 300
--     characters at most; an unknown mode is refused;
--   * a new row starts on "notify".
-- Throwaway fixtures in one transaction that rolls back at the end. The row the
-- platform runs on is read first and compared with, not assumed.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'operator' then 'a3200000-0000-4000-8000-000000000001'
        when 'former'   then 'a3200000-0000-4000-8000-000000000002'
        when 'admin'    then 'a3200000-0000-4000-8000-000000000003'
        when 'org_a'    then 'b3200000-0000-4000-8000-000000000001'
    end::uuid
$$;

-- The token the API would carry, with a live session row: password and code (aal2), or the password alone.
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

-- What the tables hold, read as their owner.
create function test.peek(p_query text) returns text
language plpgsql security definer as $$
declare
    v_result text;
begin
    execute p_query into v_result;
    return v_result;
end
$$;

-- The error a statement raises ('' when it raises none), run with the caller's rights.
create function test.refusal(p_statement text) returns text
language plpgsql as $$
begin
    execute p_statement;
    return '';
exception when others then
    return sqlstate || ' ' || sqlerrm;
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- The row as the platform has it now (the end of the test puts nothing back: it all rolls back).
create table test.before as select mode, message, updated_at from private.app_release;
grant select on test.before to authenticated;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', 'hash-of-' || u.name, now(), '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['operator', 'former', 'admin']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.memberships (organization_id, user_id, role) values (test.id('org_a'), test.id('admin'), 'admin');

insert into private.operators (user_id) values (test.id('operator')), (test.id('former'));
update private.operators set active = false where user_id = test.id('former');

-- One row, and a new one would start on "notify" ------------------------------------------------

do $$
begin
    assert test.peek('select count(*) from private.app_release') = '1', 'one row';
    assert test.peek($q$select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                        where d.adrelid = 'private.app_release'::regclass and a.attname = 'mode'$q$) = '''notify''::text',
        'the default mode';
    assert test.refusal('insert into private.app_release (singleton) values (false)') like '23514 %', 'no second row';
    raise notice 'ok: one row, "notify" when new';
end
$$;

-- Anyone signed in reads it; a visitor cannot ----------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_release jsonb := public.app_release();
begin
    assert v_release ->> 'mode' = (select mode from test.before), 'a member reads the mode: ' || v_release::text;
    assert (v_release ->> 'message') is not distinct from (select message from test.before), 'and the message';
    assert v_release ? 'updated_at', 'and since when';
    raise notice 'ok: a signed-in member reads what open pages do';
end
$$;
reset role;

set local role anon;
do $$
begin
    assert test.refusal('select public.app_release()') like '42501 %', 'a visitor without an account';
    assert test.refusal($q$select public.operator_set_app_release('force')$q$) like '42501 %', 'nor changes it';
    raise notice 'ok: a visitor without an account neither reads nor changes it';
end
$$;
reset role;

-- Only an active operator with the code changes it ------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text := test.refusal($q$select public.operator_set_app_release('force', 'Rechargez')$q$);
begin
    assert v_refusal = '42501 OPERATOR_REQUIRED', 'an organization''s admin: ' || v_refusal;
    raise notice 'ok: an organization''s admin is refused';
end
$$;
reset role;

do $$ begin perform test.become('former'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text := test.refusal($q$select public.operator_set_app_release('force')$q$);
begin
    assert v_refusal = '42501 OPERATOR_REQUIRED', 'an inactive operator: ' || v_refusal;
    raise notice 'ok: an inactive operator is refused';
end
$$;
reset role;

do $$ begin perform test.become('operator', 'aal1'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text := test.refusal($q$select public.operator_set_app_release('force')$q$);
begin
    assert v_refusal = '42501 MFA_REQUIRED', 'an operator with the password alone: ' || v_refusal;
    raise notice 'ok: an operator without the code is refused, whatever the platform''s switch says';
end
$$;
reset role;

do $$
begin
    assert test.peek('select mode from private.app_release') = (select mode from test.before), 'the refusals changed nothing';
    assert test.peek($q$select count(*) from private.operator_log where action = 'release.updated' and actor_id in
                        ('a3200000-0000-4000-8000-000000000002', 'a3200000-0000-4000-8000-000000000003',
                         'a3200000-0000-4000-8000-000000000001')$q$) = '0', 'and wrote no journal line';
end
$$;

-- The operator's choice, its journal line and what members then read ---------------------------------

do $$ begin perform test.become('operator'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
    v_refusal text;
begin
    v_result := public.operator_set_app_release('force', '  Correctif du calcul : rechargez la page.  ');
    assert v_result ->> 'mode' = 'force', 'force: ' || v_result::text;
    assert v_result ->> 'message' = 'Correctif du calcul : rechargez la page.', 'the message, trimmed: ' || v_result::text;

    v_result := public.operator_set_app_release('notify', '   ');
    assert v_result ->> 'mode' = 'notify' and v_result -> 'message' = 'null'::jsonb, 'a blank message is none: ' || v_result::text;

    v_result := public.operator_set_app_release('silent', 'Pas de bandeau');
    assert v_result ->> 'mode' = 'silent' and v_result -> 'message' = 'null'::jsonb, '"silent" keeps no message: ' || v_result::text;

    v_refusal := test.refusal($q$select public.operator_set_app_release('loud')$q$);
    assert v_refusal = '22023 invalid mode', 'an unknown mode: ' || v_refusal;
    v_refusal := test.refusal($q$select public.operator_set_app_release(null)$q$);
    assert v_refusal = '22023 invalid mode', 'no mode: ' || v_refusal;
    v_refusal := test.refusal(format('select public.operator_set_app_release(%L, %L)', 'notify', repeat('é', 301)));
    assert v_refusal = '22023 the message is too long', '301 characters: ' || v_refusal;
    assert public.operator_set_app_release('notify', repeat('é', 300)) ->> 'mode' = 'notify', '300 characters are fine';

    v_result := public.operator_set_app_release('force', 'Mise à jour obligatoire');
    assert (public.app_release() ->> 'mode') = 'force', 'the operator reads it back';
    raise notice 'ok: an operator changes it; message trimmed, blank or silent means none, 300 characters at most';
end
$$;
reset role;

do $$
declare
    v_lines integer := test.peek($q$select count(*) from private.operator_log
                                   where action = 'release.updated' and actor_id = 'a3200000-0000-4000-8000-000000000001'$q$)::integer;
begin
    assert v_lines = 5, 'one journal line per change: ' || v_lines;
    assert test.peek($q$select details::text from private.operator_log
                       where action = 'release.updated' and actor_id = 'a3200000-0000-4000-8000-000000000001'
                       order by id limit 1$q$)::jsonb
        = jsonb_build_object('mode', jsonb_build_array((select mode from test.before), 'force'),
                             'message', 'Correctif du calcul : rechargez la page.'),
        'the first line says before → after and the message';
    assert test.peek($q$select actor_email || ' ' || (organization_id is null)::text || ' ' || (user_id is null)::text
                       from private.operator_log where action = 'release.updated'
                         and actor_id = 'a3200000-0000-4000-8000-000000000001' order by id desc limit 1$q$)
        = 'operator@example.com true true', 'about no organization and no account, by the operator';
    assert test.peek('select updated_by from private.app_release') = 'a3200000-0000-4000-8000-000000000001', 'the row says who';
    raise notice 'ok: each change is in the operators'' journal, before → after';
end
$$;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_release jsonb := public.app_release();
begin
    assert v_release ->> 'mode' = 'force' and v_release ->> 'message' = 'Mise à jour obligatoire', 'members read the new choice: ' || v_release::text;
    raise notice 'ok: members read the operator''s choice at once';
end
$$;
reset role;

rollback;
