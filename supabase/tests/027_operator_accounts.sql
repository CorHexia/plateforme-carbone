-- Operator accounts stay out of the organizations (migration 20261130140000).
--
-- Pinned here:
--   * an organization's admin cannot add an operator's account as a member, by
--     add_member or by a row of their own; nor can the table's owner, nor the
--     console (operator_add_member);
--   * a member cannot be made an operator;
--   * reset_member_password and reset_member_mfa refuse an operator's account
--     even if it were a member: its password and authenticator stay as they are;
--   * a deactivated operator is still an operator's account;
--   * nothing changes for ordinary accounts: adding, resetting, and the refusal
--     of an account that also belongs to another organization.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'operator' then 'a2700000-0000-4000-8000-000000000001'
        when 'former'   then 'a2700000-0000-4000-8000-000000000002'
        when 'admin'    then 'a2700000-0000-4000-8000-000000000003'
        when 'viewer'   then 'a2700000-0000-4000-8000-000000000004'
        when 'outsider' then 'a2700000-0000-4000-8000-000000000005'
        when 'org_a'    then 'b2700000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b2700000-0000-4000-8000-000000000002'
    end::uuid
$$;

-- The token the API would carry (password and code), with a live session row.
create function test.become(p_name text) returns void
language plpgsql security definer as $$
declare
    v_session uuid := gen_random_uuid();
begin
    insert into auth.sessions (id, user_id, created_at) values (v_session, test.id(p_name), now() - interval '1 minute');
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal2', 'session_id', v_session)::text,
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

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', 'hash-of-' || u.name, now(), '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['operator', 'former', 'admin', 'viewer', 'outsider']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');

insert into private.operators (user_id) values (test.id('operator')), (test.id('former'));
update private.operators set active = false where user_id = test.id('former');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
values (gen_random_uuid(), test.id('operator'), 'phone', 'totp', 'verified', now(), now(), 'SECRET');

-- An admin cannot bring the operator in ------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format(
        $q$select public.add_member(%L, 'operator@example.com', 'Operator', 'viewer', 'Grange-4821-7365-Verger')$q$, test.id('org_a')));
    assert v_refusal = '42501 OPERATOR_ACCOUNT', 'add_member with the operator''s e-mail: ' || v_refusal;
    -- The e-mail in another case, with spaces around: the same account.
    v_refusal := test.refusal(format(
        $q$select public.add_member(%L, '  Operator@Example.com ', null, 'admin', 'Grange-4821-7365-Verger')$q$, test.id('org_a')));
    assert v_refusal = '42501 OPERATOR_ACCOUNT', 'add_member, e-mail typed differently: ' || v_refusal;
    v_refusal := test.refusal(format(
        $q$insert into public.memberships (organization_id, user_id, role) values (%L, %L, 'viewer')$q$, test.id('org_a'), test.id('operator')));
    assert v_refusal = '42501 OPERATOR_ACCOUNT', 'a membership row of the admin''s own: ' || v_refusal;
    v_refusal := test.refusal(format(
        $q$select public.add_member(%L, 'former@example.com', null, 'viewer', 'Grange-4821-7365-Verger')$q$, test.id('org_a')));
    assert v_refusal = '42501 OPERATOR_ACCOUNT', 'a deactivated operator is still an operator''s account: ' || v_refusal;

    assert test.peek(format('select count(*) from public.memberships where user_id in (%L, %L)', test.id('operator'), test.id('former'))) = '0',
        'no membership was left behind';
    raise notice 'ok: an admin cannot add an operator''s account to the organization, by add_member or by a row';
end
$$;
reset role;

-- Nor can the table's owner, and a member cannot be made an operator.
do $$
begin
    assert test.refusal(format(
        $q$insert into public.memberships (organization_id, user_id, role) values (%L, %L, 'admin')$q$, test.id('org_a'), test.id('operator')))
        = '42501 OPERATOR_ACCOUNT', 'the owner''s own insert';
    assert test.refusal(format('insert into private.operators (user_id) values (%L)', test.id('viewer'))) like '23514 %',
        'a member made an operator';
    assert test.refusal(format('update private.operators set user_id = %L where user_id = %L', test.id('viewer'), test.id('former'))) like '23514 %',
        'an operator row moved onto a member';
    raise notice 'ok: neither the owner nor a later change puts an account on both sides';
end
$$;

-- The console cannot either ---------------------------------------------------------------------

-- The console works in the installation's organization (20261214100000): here, A.
do $$ begin perform set_config('plateforme.test_organization', test.id('org_a')::text, true); end $$;
do $$ begin perform test.become('operator'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal($q$select public.operator_add_member('operator@example.com', 'Operator', 'admin')$q$);
    assert v_refusal = '42501 OPERATOR_ACCOUNT', 'the console adding its own operator: ' || v_refusal;
    assert test.peek(format('select count(*) from public.memberships where user_id = %L', test.id('operator'))) = '0', 'no membership was made';
    raise notice 'ok: the console cannot make an operator a member';
end
$$;
reset role;

-- The resets refuse an operator's account by themselves ------------------------------------------
-- (as if a membership had slipped in: the rules are set aside for one row)

set local session_replication_role = replica;
insert into public.memberships (organization_id, user_id, role) values (test.id('org_a'), test.id('operator'), 'viewer');
set local session_replication_role = origin;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format(
        $q$select public.reset_member_password(%L, %L, 'Grange-4821-7365-Verger')$q$, test.id('org_a'), test.id('operator')));
    assert v_refusal = '42501 OPERATOR_ACCOUNT', 'reset_member_password on the operator: ' || v_refusal;
    v_refusal := test.refusal(format('select public.reset_member_mfa(%L, %L)', test.id('org_a'), test.id('operator')));
    assert v_refusal = '42501 OPERATOR_ACCOUNT', 'reset_member_mfa on the operator: ' || v_refusal;

    assert test.peek(format('select encrypted_password from auth.users where id = %L', test.id('operator'))) = 'hash-of-operator',
        'the operator''s password is untouched';
    assert test.peek(format('select count(*) from auth.mfa_factors where user_id = %L', test.id('operator'))) = '1',
        'the operator''s authenticator is still there';
    assert test.peek(format('select count(*) from private.temporary_passwords where user_id = %L', test.id('operator'))) = '0',
        'no temporary password was recorded for it';
    raise notice 'ok: reset_member_password and reset_member_mfa refuse an operator''s account, and change nothing';
end
$$;
reset role;
delete from public.memberships where user_id = test.id('operator');

-- Ordinary accounts: as before -------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_added jsonb;
    v_refusal text;
begin
    v_added := public.add_member(test.id('org_a'), 'new.member@example.com', 'New Member', 'advisor', 'Grange-4821-7365-Verger');
    assert (v_added ->> 'created')::boolean, 'a new colleague still gets an account';

    perform public.reset_member_password(test.id('org_a'), test.id('viewer'), 'Silo-1234-5678-Orge');
    assert test.peek(format('select encrypted_password from auth.users where id = %L', test.id('viewer'))) <> 'hash-of-viewer',
        'a member''s password is still reset';
    assert (public.reset_member_mfa(test.id('org_a'), test.id('viewer')) ->> 'removed_factors') = '0', 'and their authenticator';

    -- An account of another organization, added here: still out of reach.
    v_added := public.add_member(test.id('org_a'), 'outsider@example.com', null, 'viewer', 'Grange-4821-7365-Verger');
    assert not (v_added ->> 'created')::boolean, 'an existing account keeps its own password';
    v_refusal := test.refusal(format(
        $q$select public.reset_member_password(%L, %L, 'Grange-4821-7365-Verger')$q$, test.id('org_a'), test.id('outsider')));
    assert v_refusal like '42501 %another organization%', 'an account of another organization: ' || v_refusal;
    raise notice 'ok: ordinary accounts are added and reset as before; another organization''s account stays refused';
end
$$;
reset role;

rollback;
