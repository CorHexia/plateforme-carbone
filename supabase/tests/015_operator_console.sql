-- The operator console (migration 20261126180000), in an installation that
-- serves one organization (20261214100000).
--
-- Pinned here:
--   * only an active operator (private.operators) with the code (aal2) gets an
--     answer: an organization's admin gets OPERATOR_REQUIRED, a password-only
--     token MFA_REQUIRED (also while the platform's second factor is switched
--     off), a deactivated operator OPERATOR_REQUIRED again;
--     is_operator() alone answers after the password, about the caller;
--   * the organization as the console shows it; adding a member brings a new
--     account without a password, or with a temporary one, or an existing
--     account that keeps its own (the organization's name, logo and sign-in
--     settings, and the first run, are checked by 034);
--   * the accounts list shows authenticators, passwords and sessions, never a secret;
--   * removing an authenticator ends the sessions and is written to the
--     organization's history; never for one's own account;
--   * a temporary password, the end of every session, a role change, a disabled
--     membership; the organization keeps one active admin;
--   * every action is in the journal.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'operator' then 'a1500000-0000-4000-8000-000000000001'
        when 'admin'    then 'a1500000-0000-4000-8000-000000000002'
        when 'viewer'   then 'a1500000-0000-4000-8000-000000000003'
        when 'puser'    then 'a1500000-0000-4000-8000-000000000004'
        when 'former'   then 'a1500000-0000-4000-8000-000000000005'
        when 'loner'    then 'a1500000-0000-4000-8000-000000000006'
        when 'org_a'    then 'b1500000-0000-4000-8000-000000000001'
        when 'P'        then 'c1500000-0000-4000-8000-000000000001'
    end::uuid
$$;

-- The token the API would carry, with a live session row (as in 013).
create function test.token(p_name text, p_aal text) returns uuid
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
    return v_session;
end
$$;

-- Every console function, called with nulls through its door: the error each one raises.
create function test.console_errors() returns text[]
language plpgsql as $$
declare
    v_function record;
    v_errors text[] := '{}';
begin
    for v_function in
        select p.proname, p.pronargs
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'privileged' and p.proname like 'operator\_%'
        order by p.proname
    loop
        begin
            execute format('select public.%I(%s)', v_function.proname,
                           array_to_string(array_fill('null'::text, array[v_function.pronargs]), ', '));
            v_errors := v_errors || (v_function.proname || ': no error');
        exception when others then
            v_errors := v_errors || (v_function.proname || ': ' || sqlstate || ' ' || sqlerrm);
        end;
    end loop;
    return v_errors;
end
$$;

-- What the tables hold, read as their owner (the operator, a member of none, sees no row through RLS).
create function test.peek(p_query text) returns text
language plpgsql security definer as $$
declare
    v_result text;
begin
    execute p_query into v_result;
    return v_result;
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', extensions.crypt('their own password', extensions.gen_salt('bf', 4)), now(),
       '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['operator', 'admin', 'viewer', 'puser', 'former', 'loner']) as u (name);

-- The console works in the installation's organization: here, this test's own.
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
do $$ begin perform set_config('plateforme.test_organization', test.id('org_a')::text, true); end $$;
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));

insert into private.operators (user_id) values (test.id('operator')), (test.id('former'));
update private.operators set active = false where user_id = test.id('former');

-- The viewer's authenticator, verified, and a session on their phone.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
values (gen_random_uuid(), test.id('viewer'), 'Téléphone', 'totp', 'verified', now() - interval '3 days', now(), 'JBSWY3DPEHPK3PXP');
insert into auth.sessions (id, user_id, created_at, aal) values (gen_random_uuid(), test.id('viewer'), now() - interval '2 hours', 'aal2');

-- Not an operator, or not with the code: nothing ------------------------------------------------

do $$ begin perform test.token('admin', 'aal2'); end $$;
set local role authenticated;
do $$
declare
    v_error text;
    v_errors text[] := test.console_errors();
begin
    -- 10 left of 20261126180000's 13 (20261214100000), operator_set_app_release (20261209120000),
    -- the organization and sign-in settings (20261214101000), and the Outlook sync's three (20261214160000).
    assert cardinality(v_errors) = 19, format('19 console functions (%s)', cardinality(v_errors));
    assert public.is_operator() = false, 'is_operator: no for an organization''s admin';
    foreach v_error in array v_errors loop
        assert v_error like '%: 42501 OPERATOR_REQUIRED', format('an organization''s admin is no operator: %s', v_error);
    end loop;
    raise notice 'ok: an organization''s admin gets OPERATOR_REQUIRED from every console function';
end
$$;
reset role;

-- With the platform's second factor required, and without it (the organization can
-- turn it off): the console asks for the code either way.
update private.auth_settings set second_factor_required = true;
do $$ begin perform test.token('operator', 'aal1'); end $$;
set local role authenticated;
do $$
declare
    v_error text;
begin
    foreach v_error in array test.console_errors() loop
        assert v_error like '%: 42501 MFA_REQUIRED', format('an operator needs the code too: %s', v_error);
    end loop;
    -- Right after the password, the console asks this one question, about the caller only.
    assert public.is_operator(), 'is_operator answers yes after the password alone';
    raise notice 'ok: a password-only operator gets MFA_REQUIRED, is_operator() alone answers';
end
$$;
reset role;

update private.auth_settings set second_factor_required = false;
do $$ begin perform test.token('operator', 'aal1'); end $$;
set local role authenticated;
do $$
declare
    v_error text;
begin
    foreach v_error in array test.console_errors() loop
        assert v_error like '%: 42501 MFA_REQUIRED', format('the console keeps the code while the platform''s is off: %s', v_error);
    end loop;
    assert public.is_operator(), 'is_operator still answers after the password alone';
    raise notice 'ok: with the platform''s second factor off, the console still asks for the code';
end
$$;
reset role;

do $$ begin perform test.token('former', 'aal2'); end $$;
set local role authenticated;
do $$
begin
    assert public.is_operator() = false, 'is_operator: no for a deactivated operator';
    perform public.operator_organization();
    raise exception 'a deactivated operator read the organization';
exception when insufficient_privilege then
    assert sqlerrm = 'OPERATOR_REQUIRED', sqlerrm;
    raise notice 'ok: a deactivated operator is turned away';
end
$$;
reset role;

-- An operator with the code ----------------------------------------------------------------------

do $$ begin perform test.token('operator', 'aal2'); end $$;
set local role authenticated;
do $$
declare
    v_me jsonb := public.operator_me();
    v_org jsonb := public.operator_organization();
begin
    assert v_me ->> 'email' = 'operator@example.com', v_me::text;
    assert v_org ->> 'name' = 'Test org A' and v_org ->> 'country_code' = 'CA', v_org::text;
    -- admin and viewer active, the partner user too; one admin.
    assert (v_org ->> 'members')::int = 3 and (v_org ->> 'disabled')::int = 0 and (v_org ->> 'admins')::int = 1, v_org::text;
    assert to_regprocedure('public.operator_create_organization(text, text, text, text, text)') is null
       and to_regprocedure('public.operator_organizations()') is null, 'no way to create or list organizations';
    raise notice 'ok: the operator sees the organization it does not belong to, with its members';
end
$$;

-- A new member, a new account without a password (the e-mail comes next).
do $$
declare
    v_result jsonb := public.operator_add_member('Premiere.Manager@Example.com', 'Première Manager', 'manager');
    v_user uuid := (v_result ->> 'user_id')::uuid;
    v_line jsonb;
begin
    assert (v_result ->> 'created_account')::boolean, v_result::text;
    assert test.peek(format('select role || ''/'' || status from public.memberships where organization_id = %L and user_id = %L', test.id('org_a'), v_user))
           = 'manager/active', 'a manager of the organization';
    assert test.peek(format('select email from auth.users where id = %L', v_user)) = 'premiere.manager@example.com', 'the e-mail in lower case';

    select l into v_line from jsonb_array_elements(public.operator_accounts('premiere.manager')) l;
    assert v_line ->> 'email' = 'premiere.manager@example.com' and v_line ->> 'full_name' = 'Première Manager', v_line::text;
    assert not (v_line ->> 'has_password')::boolean and not (v_line ->> 'mfa_enabled')::boolean, 'no password, no authenticator yet';
    assert v_line ->> 'role' = 'manager' and v_line ->> 'status' = 'active', v_line::text;

    begin
        perform public.operator_add_member('pas un courriel', null, 'viewer');
        raise exception 'an invalid e-mail was taken';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.operator_add_member('court@example.com', null, 'viewer', 'court');
        raise exception 'a short temporary password was taken';
    exception when invalid_parameter_value then null;
    end;
    assert test.peek('select count(*) from auth.users where email = ''court@example.com''') = '0', 'nothing of a refused addition stays';
    raise notice 'ok: a new member with a new account, bad input refused';
end
$$;

-- With a temporary password; and an existing account keeps its own.
do $$
declare
    v_temp jsonb := public.operator_add_member('temp.admin@example.com', null, 'manager', 'Temporaire-2026');
    v_existing jsonb := public.operator_add_member('loner@example.com', null, 'viewer', 'Temporaire-2026');
    v_line jsonb;
begin
    select l into v_line from jsonb_array_elements(public.operator_accounts('temp.admin@')) l;
    assert (v_line ->> 'has_password')::boolean and (v_line ->> 'temporary_password')::boolean, v_line::text;

    assert not (v_existing ->> 'created_account')::boolean and (v_existing ->> 'user_id')::uuid = test.id('loner'), v_existing::text;
    select l into v_line from jsonb_array_elements(public.operator_accounts('loner@')) l;
    assert (v_line ->> 'has_password')::boolean and not (v_line ->> 'temporary_password')::boolean, 'the existing account kept its password';
    assert v_line ->> 'role' = 'viewer', v_line::text;
    raise notice 'ok: a temporary password, or an existing account that keeps its own';
end
$$;

-- Every account, the search, one account in full (never a secret).
do $$
declare
    v_all jsonb := public.operator_accounts();
    v_found jsonb := public.operator_accounts('VIEWER@');
    v_viewer jsonb;
    v_account jsonb := public.operator_account(test.id('viewer'));
begin
    assert exists (select 1 from jsonb_array_elements(v_all) l where l ->> 'user_id' = test.id('operator')::text and l ->> 'membership_id' is null
                                                                 and (l ->> 'is_operator')::boolean),
        'an account without a membership has its line';
    assert jsonb_array_length(v_found) = 1 and v_found -> 0 ->> 'email' = 'viewer@example.com', format('the search: %s', v_found);
    v_viewer := v_found -> 0;
    assert (v_viewer ->> 'mfa_enabled')::boolean and (v_viewer ->> 'live_sessions')::int = 1, v_viewer::text;
    select l into v_viewer from jsonb_array_elements(v_all) l where l ->> 'user_id' = test.id('puser')::text;
    assert v_viewer ->> 'role' = 'partner' and v_viewer ->> 'partner_name' = 'Laiterie P', v_viewer::text;
    assert jsonb_array_length(public.operator_accounts('Laiterie P')) = 1, 'found by the partner''s name';

    assert jsonb_array_length(v_account -> 'memberships') = 1, v_account::text;
    assert jsonb_array_length(v_account -> 'factors') = 1 and v_account -> 'factors' -> 0 ->> 'status' = 'verified', v_account::text;
    assert jsonb_array_length(v_account -> 'sessions') = 1, v_account::text;
    assert v_account::text not like '%JBSWY3DPEHPK3PXP%' and v_all::text not like '%JBSWY3DPEHPK3PXP%', 'no authenticator secret';
    assert v_account::text not like '%$2a$%' and v_all::text not like '%$2a$%', 'no password hash';
    raise notice 'ok: every account, search, one account in full, no secret';
end
$$;

-- A lost phone: the authenticator and the sessions go; the organization's history says so.
do $$
declare
    v_result jsonb;
begin
    begin
        perform public.operator_reset_mfa(test.id('operator'));
        raise exception 'an operator reset their own authenticator here';
    exception when insufficient_privilege then
        assert sqlerrm = 'OWN_ACCOUNT', sqlerrm;
    end;
    v_result := public.operator_reset_mfa(test.id('viewer'));
    assert (v_result ->> 'removed_factors')::int = 1 and (v_result ->> 'revoked_sessions')::int = 1, v_result::text;
    assert not (public.operator_account(test.id('viewer')) ->> 'mfa_enabled')::boolean, 'no authenticator left';
    raise notice 'ok: the authenticator removed, the sessions ended; not for one''s own account';
end
$$;
reset role;

do $$
begin
    assert not exists (select 1 from auth.mfa_factors where user_id = test.id('viewer')), 'factors deleted';
    assert not exists (select 1 from auth.sessions where user_id = test.id('viewer')), 'sessions deleted';
    assert (select count(*) from public.audit_log
            where table_name = 'memberships' and changed_fields = array['second_factor'] and actor_id = test.id('operator')
              and new_data ->> 'user_id' = test.id('viewer')::text and organization_id = test.id('org_a')) = 1,
        'written to the organization''s history';
end
$$;

-- Passwords, sessions, roles -------------------------------------------------------------------

do $$ begin perform test.token('operator', 'aal2'); end $$;
set local role authenticated;
do $$
declare
    v_line jsonb;
begin
    perform public.operator_set_temporary_password(test.id('admin'), 'Temporaire-2026');
    select l into v_line from jsonb_array_elements(public.operator_accounts()) l where l ->> 'user_id' = test.id('admin')::text;
    assert (v_line ->> 'temporary_password')::boolean, v_line::text;
    begin
        perform public.operator_set_temporary_password(test.id('admin'), 'court');
        raise exception 'a short temporary password was taken';
    exception when invalid_parameter_value then null;
    end;

    assert (public.operator_end_sessions(test.id('puser')) ->> 'revoked_sessions')::int = 0, 'no session to end';
    perform public.operator_password_email_sent(test.id('puser'), 'https://example.com/?reset=true');

    -- The only admin stays admin; a second one first, then the change goes through.
    begin
        perform public.operator_update_member(test.id('admin'), 'viewer');
        raise exception 'the last admin was demoted';
    exception when check_violation then null;
    end;
    perform public.operator_add_member('second.admin@example.com', 'Second Admin', 'admin');
    assert (public.operator_update_member(test.id('admin'), 'manager') ->> 'changed')::boolean, 'role changed';
    assert (public.operator_update_member(test.id('viewer'), null, 'disabled') ->> 'changed')::boolean, 'disabled';
    assert not (public.operator_update_member(test.id('viewer'), null, 'disabled') ->> 'changed')::boolean, 'nothing to change';
    begin
        perform public.operator_update_member(test.id('operator'), 'viewer');
        raise exception 'an account without a membership was changed';
    exception when no_data_found then
        assert sqlerrm = 'MEMBERSHIP_NOT_FOUND', sqlerrm;
    end;
    begin
        perform public.operator_update_member(test.id('puser'), 'viewer');
        raise exception 'a partner user became a viewer';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform public.operator_add_member('puser@example.com', null, 'viewer');
        raise exception 'a partner user was added again as a viewer';
    exception when invalid_parameter_value then
        assert sqlerrm = 'PARTNER_MEMBERSHIP', sqlerrm;
    end;
    perform public.operator_update_organization('Test org A renommée');
    raise notice 'ok: temporary password, sessions ended, roles and status, one admin kept, rename';
end
$$;

-- The journal -------------------------------------------------------------------------------------
do $$
declare
    -- This test's entries only (written in this transaction): a live journal also holds real ones.
    v_log jsonb := (
        select coalesce(jsonb_agg(l), '[]'::jsonb)
        from jsonb_array_elements(public.operator_log()) l
        where (l ->> 'created_at')::timestamptz >= now()
    );
    v_actions text[];
begin
    select array_agg(distinct l ->> 'action' order by l ->> 'action') into v_actions from jsonb_array_elements(v_log) l;
    assert v_actions = array['member.added', 'member.updated', 'mfa.reset', 'organization.updated',
                             'password.email', 'password.temporary', 'sessions.ended'], v_actions::text;
    assert not exists (select 1 from jsonb_array_elements(v_log) l where l ->> 'actor_email' <> 'operator@example.com'), 'the operator as actor';
    assert jsonb_array_length(public.operator_log(test.id('viewer'))) = 2, 'the viewer: the reset, the disabled membership';
    assert jsonb_array_length(public.operator_log(null, 1)) = 1, 'as many lines as asked';
    assert exists (select 1 from jsonb_array_elements(v_log) l where l ->> 'action' = 'organization.updated' and l ->> 'organization_name' = 'Test org A renommée'),
        'the rename, with the organization''s new name';
    assert (public.operator_log(test.id('puser')) -> 0 -> 'details' ->> 'email') = 'puser@example.com', 'the e-mail sent, with its address';
    raise notice 'ok: every action in the journal';
end
$$;
reset role;

rollback;
