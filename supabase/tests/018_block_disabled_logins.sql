-- No active access, no sign-in (migration 20261126200000).
--
-- Pinned here:
--   * an admin disabling someone's last membership (the app's own path, as an
--     authenticated user with the code) blocks the login account and ends its
--     sessions; turning it back on lifts the block;
--   * someone still active in another organization keeps signing in;
--   * removing the last membership blocks too; the operator console's change does the same;
--   * an operator is never blocked; a block placed by hand (dashboard) is never lifted here,
--     nor one changed by hand after ours;
--   * deleting the account still works; a refused change (the last admin) blocks nobody.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a1800000-0000-4000-8000-000000000001'
        when 'viewer'   then 'a1800000-0000-4000-8000-000000000002'
        when 'multi'    then 'a1800000-0000-4000-8000-000000000003'
        when 'removed'  then 'a1800000-0000-4000-8000-000000000004'
        when 'operator' then 'a1800000-0000-4000-8000-000000000005'
        when 'handban'  then 'a1800000-0000-4000-8000-000000000006'
        when 'later'    then 'a1800000-0000-4000-8000-000000000007'
        when 'gone'     then 'a1800000-0000-4000-8000-000000000008'
        when 'console'  then 'a1800000-0000-4000-8000-000000000009'
        when 'org_a'    then 'b1800000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b1800000-0000-4000-8000-000000000002'
    end::uuid
$$;

-- The token the API would carry, with a live session row (as in 013).
create function test.token(p_name text) returns uuid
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
    return v_session;
end
$$;

-- An account as Supabase Auth sees it (read as the owner).
create function test.blocked(p_name text) returns boolean
language sql security definer as $$
    select coalesce(u.banned_until > now(), false) from auth.users u where u.id = test.id(p_name)
$$;
create function test.locked(p_name text) returns boolean
language sql security definer as $$
    select exists (select 1 from private.login_locks l where l.user_id = test.id(p_name))
$$;
create function test.sessions(p_name text) returns bigint
language sql security definer as $$
    select count(*) from auth.sessions s where s.user_id = test.id(p_name)
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', '', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'viewer', 'multi', 'removed', 'operator', 'handban', 'later', 'gone']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_a'), test.id('multi'), 'viewer'),
    (test.id('org_b'), test.id('multi'), 'admin'),
    (test.id('org_a'), test.id('removed'), 'viewer'),
    (test.id('org_a'), test.id('operator'), 'viewer'),
    (test.id('org_a'), test.id('handban'), 'viewer'),
    (test.id('org_a'), test.id('later'), 'viewer'),
    (test.id('org_a'), test.id('gone'), 'viewer');
-- An operator who is also a member can no longer be made (20261130140000): the rules are set
-- aside for this one row, because the block must still leave such an account alone.
set local session_replication_role = replica;
insert into private.operators (user_id) values (test.id('operator'));
set local session_replication_role = origin;

-- Blocked by hand in the dashboard, until 2030.
update auth.users set banned_until = '2030-01-01 00:00:00+00' where id = test.id('handban');
-- The viewer is signed in on two devices.
insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), test.id('viewer'), now()), (gen_random_uuid(), test.id('viewer'), now());

do $$
begin
    assert not test.blocked('viewer') and not test.blocked('multi') and not test.blocked('admin'), 'nobody active is blocked';
    raise notice 'ok: active members sign in';
end
$$;

-- The app's path: the admin, signed in with the code, switches memberships ----------------------

do $$ begin perform test.token('admin'); end $$;
set local role authenticated;
update public.memberships set status = 'disabled' where user_id = test.id('viewer');
update public.memberships set status = 'disabled' where user_id = test.id('multi') and organization_id = test.id('org_a');
delete from public.memberships where user_id = test.id('removed');
update public.memberships set status = 'disabled' where user_id in (test.id('operator'), test.id('handban'), test.id('later'));
reset role;

do $$
begin
    assert test.blocked('viewer'), 'the disabled viewer can still sign in';
    assert test.locked('viewer'), 'the block is not remembered';
    assert test.sessions('viewer') = 0, 'the viewer''s sessions are still open';
    assert (select banned_until > now() + interval '99 years' from auth.users where id = test.id('viewer')), 'a block for good (100 years)';
    assert not test.blocked('multi'), 'someone still active in organization B was blocked';
    assert test.blocked('removed'), 'someone removed from their only organization can still sign in';
    assert not test.blocked('operator'), 'an operator was blocked';
    assert (select banned_until = '2030-01-01 00:00:00+00' from auth.users where id = test.id('handban')), 'a block by hand was changed';
    assert not test.locked('handban'), 'a block by hand was taken for ours';
    raise notice 'ok: disabling or removing someone''s last access blocks their sign-in and ends their sessions';
    raise notice 'ok: not when they are active elsewhere, nor an operator; a block by hand is left as it is';
end
$$;

-- Back on: the block is lifted (only ours) ---------------------------------------------------------

-- The dashboard changes "later"'s block after ours: it is theirs now.
update auth.users set banned_until = '2031-06-01 00:00:00+00' where id = test.id('later');

do $$ begin perform test.token('admin'); end $$;
set local role authenticated;
update public.memberships set status = 'active' where user_id in (test.id('viewer'), test.id('handban'), test.id('later'));
reset role;

do $$
begin
    assert not test.blocked('viewer') and not test.locked('viewer'), 'turning the viewer back on did not lift the block';
    assert (select banned_until is null from auth.users where id = test.id('viewer')), 'banned_until is cleared';
    assert (select banned_until = '2030-01-01 00:00:00+00' from auth.users where id = test.id('handban')), 'a block by hand was lifted';
    assert (select banned_until = '2031-06-01 00:00:00+00' from auth.users where id = test.id('later')), 'a block changed by hand was lifted';
    assert not test.locked('later'), 'the old record stays behind';
    raise notice 'ok: turning access back on lifts our block, and only ours';
end
$$;

-- Several organizations: blocked only once the last one goes ------------------------------------

do $$ begin perform test.token('admin'); end $$;
set local role authenticated;
-- The admin of A cannot touch B: as B's admin, "multi" disables nothing of theirs here.
update public.memberships set status = 'disabled' where user_id = test.id('multi') and organization_id = test.id('org_b');
reset role;
do $$
begin
    assert (select status = 'active' from public.memberships where user_id = test.id('multi') and organization_id = test.id('org_b')),
        'the admin of A changed a membership in B';
    assert not test.blocked('multi'), 'still active in B, still signs in';
end
$$;

-- B gets a second admin, who then disables "multi" there too.
insert into public.memberships (organization_id, user_id, role) values (test.id('org_b'), test.id('admin'), 'admin');
do $$ begin perform test.token('admin'); end $$;
set local role authenticated;
update public.memberships set status = 'disabled' where user_id = test.id('multi') and organization_id = test.id('org_b');
reset role;
do $$
begin
    assert test.blocked('multi'), 'no active membership left in any organization, and still signs in';
    raise notice 'ok: someone in two organizations is blocked only when the last one turns them off';
end
$$;

-- Added again (add_member reactivates): the block is lifted.
do $$ begin perform test.token('admin'); end $$;
set local role authenticated;
do $$ begin perform public.add_member(test.id('org_a'), 'multi@example.com', null, 'viewer', null); end $$;
reset role;
do $$
begin
    assert not test.blocked('multi'), 'added again with add_member, and still blocked';
    raise notice 'ok: adding them back (add_member) lifts the block';
end
$$;

-- A refused change blocks nobody ------------------------------------------------------------------

do $$
begin
    delete from public.memberships where organization_id = test.id('org_b') and user_id = test.id('multi');
    begin
        update public.memberships set status = 'disabled' where user_id = test.id('admin');
        raise exception 'the last admin of an organization was disabled';
    exception when check_violation then null;
    end;
    assert not test.blocked('admin'), 'a refused change blocked the admin';
    raise notice 'ok: a refused change (the last admin) blocks nobody';
end
$$;

-- Deleting an account still works ---------------------------------------------------------------

do $$
begin
    delete from auth.users where id = test.id('gone');
    delete from auth.users where id = test.id('removed');
    assert not exists (select 1 from private.login_locks where user_id in (test.id('gone'), test.id('removed'))), 'records outlive the account';
    raise notice 'ok: deleting an account (and its memberships) still works';
end
$$;

-- The operator console's change does the same -----------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (test.id('console'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'console@example.com', '', now(), '{}', '{}', now(), now());
insert into private.operators (user_id) values (test.id('console'));
-- The console works in the installation's organization (20261214100000): here, A.
do $$ begin perform set_config('plateforme.test_organization', test.id('org_a')::text, true); end $$;

do $$ begin perform test.token('console'); end $$;
set local role authenticated;
do $$ begin perform public.operator_update_member(test.id('viewer'), null, 'disabled'); end $$;
reset role;
do $$
begin
    assert test.blocked('viewer'), 'disabled from the console, and still signs in';
    raise notice 'ok: disabling from the operator console blocks too';
end
$$;

rollback;
