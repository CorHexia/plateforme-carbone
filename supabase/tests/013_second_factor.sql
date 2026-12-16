-- The second factor and the session length (migration 20261126120000).
--
-- Pinned here:
--   * a password-only (aal1) token reads no row of any table and no file, writes
--     nothing, and gets MFA_REQUIRED from every function that runs with its
--     owner's rights; my_access() alone answers, with the session settings
--     (platform_identity and setup_platform answer anyone, signed in or not:
--     033 and 034 check them);
--   * an aal2 token passes only while its session exists and is younger than
--     private.auth_settings.session_max_hours;
--   * partner users are held to the same rule as the team;
--   * reset_member_mfa() and member_security(): admins of the member's
--     organization only, never for oneself or for an account of another
--     organization; a reset removes the authenticator and ends the sessions;
--   * the switch (private.auth_settings.second_factor_required, 20261128210000):
--     off, a password alone opens what the role allows, for partner users too,
--     while an ended or too old session still opens nothing and the console's
--     functions still ask for the code; on again, password-only tokens are
--     refused at once.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

-- Everything up to the last part checks the second factor ON, whatever the
-- database's switch says (the organization can turn it off).
update private.auth_settings set second_factor_required = true;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a1300000-0000-4000-8000-000000000001'
        when 'viewer'   then 'a1300000-0000-4000-8000-000000000002'
        when 'puser'    then 'a1300000-0000-4000-8000-000000000003'
        when 'outsider' then 'a1300000-0000-4000-8000-000000000004'
        when 'both'     then 'a1300000-0000-4000-8000-000000000005'
        when 'org_a'    then 'b1300000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b1300000-0000-4000-8000-000000000002'
        when 'P'        then 'c1300000-0000-4000-8000-000000000001'
        when 'p1'       then 'd1300000-0000-4000-8000-000000000001'
        when 'f1'       then 'e1300000-0000-4000-8000-000000000001'
        when 'X'        then 'f1300000-0000-4000-8000-000000000001'
    end::uuid
$$;

-- The token the API would carry: its assurance level, and its session (created p_age ago;
-- null: a session id that has no row, as after a sign-out).
create function test.token(p_name text, p_aal text, p_age interval default interval '1 minute') returns uuid
language plpgsql security definer as $$
declare
    v_session uuid := gen_random_uuid();
begin
    if p_age is not null then
        insert into auth.sessions (id, user_id, created_at) values (v_session, test.id(p_name), now() - p_age);
    end if;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', p_aal, 'session_id', v_session)::text,
        true
    );
    return v_session;
end
$$;

-- The same session again (after a reset, for instance).
create function test.resume(p_name text, p_session uuid) returns text
language sql as $$
    select set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal2', 'session_id', p_session)::text,
        true
    )
$$;

-- Rows the current caller sees, all tables together, and files of the private bucket.
create function test.rows() returns bigint
language plpgsql as $$
declare
    v_table text;
    v_count bigint;
    v_total bigint := 0;
begin
    for v_table in
        select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')
    loop
        execute format('select count(*) from public.%I', v_table) into v_count;
        v_total := v_total + v_count;
    end loop;
    return v_total;
end
$$;

create function test.files() returns bigint
language sql as $$
    select count(*) from storage.objects where bucket_id = 'private' and name like 'b1300000-%'
$$;

-- Every function that runs with its owner's rights, called with nulls through its door in
-- public, the way the app calls it: the error each one raises.
create function test.definer_errors() returns text[]
language plpgsql as $$
declare
    v_function record;
    v_errors text[] := '{}';
begin
    for v_function in
        select p.proname, p.pronargs, p.proretset
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'privileged' and p.prokind = 'f' and p.prosecdef
          and p.proname not in ('my_access', 'is_operator', 'platform_identity', 'setup_platform')
        order by p.proname
    loop
        begin
            execute format(
                case when v_function.proretset then 'select count(*) from public.%I(%s)' else 'select public.%I(%s)' end,
                v_function.proname, array_to_string(array_fill('null'::text, array[v_function.pronargs]), ', ')
            );
            v_errors := v_errors || (v_function.proname || ': no error');
        exception when others then
            v_errors := v_errors || (v_function.proname || ': ' || sqlstate || ' ' || sqlerrm);
        end;
    end loop;
    return v_errors;
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------
-- Org A: an admin, a viewer with an authenticator, a partner user of P. Org B is run by
-- "outsider"; "both" is a viewer of A and the admin of B.

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['admin', 'viewer', 'puser', 'outsider', 'both']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_a'), test.id('both'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin'),
    (test.id('org_b'), test.id('both'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test');
insert into public.farms (id, producer_id, name) values (test.id('f1'), test.id('p1'), 'Ferme Test');
insert into public.projects (id, organization_id, name) values (test.id('X'), test.id('org_a'), 'Projet X');
insert into public.project_partners (project_id, partner_id) values (test.id('X'), test.id('P'));
insert into public.project_farms (project_id, farm_id, enrolled_on) values (test.id('X'), test.id('f1'), '2026-12-01');

insert into storage.objects (bucket_id, name)
values ('private', test.id('org_a') || '/producers/' || test.id('p1') || '/avatar/photo.jpg');

-- The viewer's authenticator, verified.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
values (gen_random_uuid(), test.id('viewer'), 'Téléphone', 'totp', 'verified', now() - interval '3 days', now(), 'JBSWY3DPEHPK3PXP');

-- With the code, a live session: the organization as the role allows ------------------------

do $$ begin perform test.token('admin', 'aal2'); end $$;
set local role authenticated;
do $$
begin
    assert test.rows() > 0, 'an aal2 token reads the organization';
    assert exists (select 1 from public.producers where id = test.id('p1')), 'its producers';
    assert test.files() = 1, 'and its files';
    raise notice 'ok: password and code, a fresh session: the organization as the role allows';
end
$$;
reset role;

-- Password only: nothing ----------------------------------------------------------------------

do $$ begin perform test.token('admin', 'aal1'); end $$;
set local role authenticated;
do $$
declare
    v_access jsonb := public.my_access();
    v_errors text[] := test.definer_errors();
    v_error text;
begin
    assert test.rows() = 0, 'no row of any table, reference tables included';
    assert test.files() = 0, 'no file';
    assert (select count(*) from public.search_producers('')) = 0, 'the search finds nothing';
    assert (public.dashboard_summary() ->> 'producers_total')::int = 0, 'the overview counts nothing';

    foreach v_error in array v_errors loop
        assert v_error like '%: 42501 MFA_REQUIRED', format('every owner-rights function asks for the code first: %s', v_error);
    end loop;
    assert cardinality(v_errors) >= 12, format('all of them were called (%s)', cardinality(v_errors));

    begin
        insert into public.producers (organization_id, kind, first_name) values (test.id('org_a'), 'individual', 'Intrus');
        raise exception 'a password-only token added a producer';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into storage.objects (bucket_id, name) values ('private', test.id('org_a') || '/producers/' || test.id('p1') || '/avatar/x.jpg');
        raise exception 'a password-only token stored a file';
    exception when insufficient_privilege then null;
    end;

    assert jsonb_array_length(v_access -> 'memberships') = 1, 'my_access still answers: the sign-in needs it';
    assert v_access -> 'session' ->> 'max_hours' = '144' and v_access -> 'session' ->> 'idle_minutes' = '2880',
        'with the session settings: 6 days, and 48 hours without activity (20261130130000)';
    assert v_access -> 'session' ->> 'second_factor_required' = 'true', 'and that the code is asked';
    assert (v_access -> 'session' ->> 'started_at')::timestamptz between now() - interval '2 minutes' and now(),
        'and when this session began';
    raise notice 'ok: a password-only token reads nothing, writes nothing, and is asked for the code by every function';
end
$$;
reset role;

-- The session decides too ---------------------------------------------------------------------

-- 6 days since 20261130130000 (12 hours before it): the next morning, and the one
-- after, are still the same session.
do $$ begin perform test.token('admin', 'aal2', interval '5 days 23 hours'); end $$;
set local role authenticated;
do $$ begin assert test.rows() > 0 and test.files() > 0, 'a session of almost 6 days still opens what the role allows'; end $$;
reset role;

do $$ begin perform test.token('admin', 'aal2', interval '6 days 1 hour'); end $$;
set local role authenticated;
do $$ begin assert test.rows() = 0 and test.files() = 0, 'a session older than 6 days opens nothing'; end $$;
reset role;

do $$ begin perform test.token('admin', 'aal2', null); end $$;
set local role authenticated;
do $$ begin assert test.rows() = 0, 'a session that no longer exists opens nothing'; end $$;
reset role;

select set_config('request.jwt.claims',
    json_build_object('sub', test.id('admin'), 'role', 'authenticated', 'aal', 'aal2')::text, true) is not null as no_session_claim \gset
set local role authenticated;
do $$ begin assert test.rows() = 0, 'nor does a token without a session'; end $$;
reset role;

update private.auth_settings set session_max_hours = 1;
do $$ begin perform test.token('admin', 'aal2', interval '2 hours'); end $$;
set local role authenticated;
do $$ begin assert test.rows() = 0, 'a shorter length applies at once'; end $$;
reset role;
do $$ begin perform test.token('admin', 'aal2', interval '30 minutes'); end $$;
set local role authenticated;
do $$
begin
    assert test.rows() > 0, 'a session within it still works';
    assert public.my_access() -> 'session' ->> 'max_hours' = '1', 'and the app is told';
    raise notice 'ok: only a session that exists and is younger than session_max_hours';
end
$$;
reset role;
update private.auth_settings set session_max_hours = 144;

-- Both settings go up to a week (the idle time stopped at a day before 20261130130000), no further.
do $$
begin
    update private.auth_settings set session_max_hours = 168, idle_minutes = 10080;
    begin
        update private.auth_settings set idle_minutes = 10081;
        raise exception 'an idle time longer than a week was accepted';
    exception when check_violation then null;
    end;
    begin
        update private.auth_settings set session_max_hours = 169;
        raise exception 'a session longer than a week was accepted';
    exception when check_violation then null;
    end;
    update private.auth_settings set session_max_hours = 144, idle_minutes = 2880;
    raise notice 'ok: the session length and the idle time accept up to a week';
end
$$;

-- Partner users: the same rule ---------------------------------------------------------------------

do $$ begin perform test.token('puser', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.partner_portal();
        raise exception 'a partner user opened the portal with a password alone';
    exception when insufficient_privilege then
        assert sqlerrm = 'MFA_REQUIRED', sqlerrm;
    end;
end
$$;
reset role;
do $$ begin perform test.token('puser', 'aal2'); end $$;
set local role authenticated;
do $$
begin
    assert public.partner_portal() -> 'projects' -> 0 ->> 'name' = 'Projet X', 'with the code, their portal';
    raise notice 'ok: partner users need the code as well';
end
$$;
reset role;

-- Who has an authenticator, and a reset ---------------------------------------------------------------

do $$ begin perform test.token('viewer', 'aal2'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.member_security(test.id('org_a'));
        raise exception 'a viewer listed the members'' authenticators';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.reset_member_mfa(test.id('org_a'), test.id('admin'));
        raise exception 'a viewer reset an authenticator';
    exception when insufficient_privilege then null;
    end;
end
$$;
reset role;

do $$ begin perform test.token('outsider', 'aal2'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.reset_member_mfa(test.id('org_a'), test.id('viewer'));
        raise exception 'the admin of another organization reset a member';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.member_security(test.id('org_a'));
        raise exception 'the admin of another organization listed its members';
    exception when insufficient_privilege then null;
    end;
end
$$;
reset role;

-- The viewer's own session, to see it end.
select test.token('viewer', 'aal2') as viewer_session \gset
do $$ begin perform test.token('admin', 'aal2'); end $$;
set local role authenticated;
do $$
declare
    v_viewer record;
    v_result jsonb;
begin
    select * into v_viewer from public.member_security(test.id('org_a')) s where s.user_id = test.id('viewer');
    assert v_viewer.mfa_enabled and v_viewer.mfa_enabled_at < now() - interval '2 days', 'the viewer has an authenticator, since 3 days';
    assert not (select s.mfa_enabled from public.member_security(test.id('org_a')) s where s.user_id = test.id('admin')), 'the admin none';
    assert (select count(*) from public.member_security(test.id('org_a'))) = 4, 'one line per member of the organization';

    begin
        perform public.reset_member_mfa(test.id('org_a'), test.id('admin'));
        raise exception 'an admin reset their own authenticator here';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.reset_member_mfa(test.id('org_a'), test.id('both'));
        raise exception 'an admin reset an account that another organization runs too';
    exception when insufficient_privilege then
        assert sqlerrm like '%another organization%', sqlerrm;
    end;

    v_result := public.reset_member_mfa(test.id('org_a'), test.id('viewer'));
    assert (v_result ->> 'removed_factors')::int = 1 and (v_result ->> 'revoked_sessions')::int >= 1, v_result::text;
    assert not (select s.mfa_enabled from public.member_security(test.id('org_a')) s where s.user_id = test.id('viewer')),
        'the authenticator is gone';
    raise notice 'ok: admins of the organization see who has an authenticator and reset one, not their own nor a shared account''s';
end
$$;
reset role;

do $$
begin
    assert not exists (select 1 from auth.sessions where user_id = test.id('viewer')), 'the viewer''s sessions are gone';
    assert exists (
        select 1 from public.audit_log
        where table_name = 'memberships' and changed_fields = array['second_factor']
          and new_data ->> 'user_id' = test.id('viewer')::text
          and (old_data ->> 'second_factor')::boolean and not (new_data ->> 'second_factor')::boolean
          and actor_id = test.id('admin')
    ), 'the reset is in the organization''s history';
end
$$;

select test.resume('viewer', :'viewer_session'::uuid) is not null as resumed \gset
set local role authenticated;
do $$
begin
    assert test.rows() = 0, 'the token of an ended session opens nothing, though not expired yet';
    raise notice 'ok: a reset ends the person''s sessions at once and is logged';
end
$$;
reset role;

-- The switch off: the organization does not require the second factor ---------------------------------

update private.auth_settings set second_factor_required = false;

do $$ begin perform test.token('admin', 'aal1'); end $$;
set local role authenticated;
do $$
declare
    v_access jsonb := public.my_access();
    v_errors text[] := test.definer_errors();
    v_error text;
begin
    assert v_access -> 'session' ->> 'second_factor_required' = 'false', 'the app is told not to ask for the code';
    assert test.rows() > 0, 'a password alone reads the organization';
    assert exists (select 1 from public.producers where id = test.id('p1')), 'its producers';
    assert test.files() = 1, 'and its files';
    assert (public.dashboard_summary() ->> 'producers_total')::int = 1, 'the overview counts them';

    foreach v_error in array v_errors loop
        if v_error like 'operator\_%' then
            assert v_error like '%: 42501 MFA_REQUIRED', format('the console still asks for the code: %s', v_error);
        else
            assert v_error not like '%MFA_REQUIRED%', format('no function of the platform asks for it: %s', v_error);
        end if;
    end loop;
    assert cardinality(v_errors) >= 12, format('all of them were called (%s)', cardinality(v_errors));
    raise notice 'ok: second factor off: a password alone opens what the role allows; the console still asks for the code';
end
$$;
reset role;

do $$ begin perform test.token('puser', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert public.partner_portal() -> 'projects' -> 0 ->> 'name' = 'Projet X', 'a partner user opens their portal with the password alone';
    raise notice 'ok: partner users as well';
end
$$;
reset role;

-- The roles and the session rules stay.
do $$ begin perform test.token('outsider', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert not exists (select 1 from public.producers where id = test.id('p1')), 'another organization''s admin sees nothing of this one';
    assert test.files() = 0, 'nor its files';
end
$$;
reset role;

do $$ begin perform test.token('admin', 'aal1', interval '5 days 23 hours'); end $$;
set local role authenticated;
do $$ begin assert test.rows() > 0 and test.files() > 0, 'a password-only session of almost 6 days still opens what the role allows'; end $$;
reset role;

do $$ begin perform test.token('admin', 'aal1', interval '6 days 1 hour'); end $$;
set local role authenticated;
do $$ begin assert test.rows() = 0 and test.files() = 0, 'a session older than 6 days still opens nothing'; end $$;
reset role;

do $$ begin perform test.token('admin', 'aal1', null); end $$;
set local role authenticated;
do $$
begin
    assert test.rows() = 0 and test.files() = 0, 'nor does a session that was ended';
    begin
        perform public.member_security(test.id('org_a'));
        raise exception 'an ended session got an answer from an owner-rights function';
    exception when insufficient_privilege then
        assert sqlerrm = 'MFA_REQUIRED', sqlerrm;
    end;
    raise notice 'ok: second factor off, the session rules still hold';
end
$$;
reset role;

-- On again: password-only tokens are refused at once, even of a live session.
select test.token('admin', 'aal1') as password_session \gset
set local role authenticated;
do $$ begin assert test.rows() > 0, 'off: this password-only session reads the organization'; end $$;
reset role;
update private.auth_settings set second_factor_required = true;
select set_config('request.jwt.claims',
    json_build_object('sub', test.id('admin'), 'role', 'authenticated', 'aal', 'aal1', 'session_id', :'password_session')::text,
    true) is not null as same_session \gset
set local role authenticated;
do $$
begin
    assert test.rows() = 0 and test.files() = 0, 'on again: the same session reads nothing';
    assert public.my_access() -> 'session' ->> 'second_factor_required' = 'true', 'and the app is told to ask for the code';
    raise notice 'ok: the switch back on refuses password-only sessions at once';
end
$$;
reset role;

rollback;
