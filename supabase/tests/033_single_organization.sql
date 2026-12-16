-- One organization per installation (migration 20261214100000), and what anyone
-- learns of it before signing in (platform_identity, 20261214101000).
--
-- Pinned here:
--   * the database refuses a second organization, whoever asks, even two at
--     once; the checks lift the rule for their own transaction only (set
--     local), and it holds again as soon as the setting is off;
--   * the console's ways to list and create organizations are gone, and no
--     console function takes an organization any more;
--   * the organization's name and country change in the console only: an
--     admin of the platform keeps the document-sharing default;
--   * private.the_organization(): the installation's one, or the checks' own;
--   * platform_identity() answers anyone, signed in or not, with three things
--     only: set up or not, the name, the logo; nothing else answers a visitor.
-- Runs on a new installation (no organization yet) and on one already set up.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a3300000-0000-4000-8000-000000000001'
        when 'viewer'   then 'a3300000-0000-4000-8000-000000000002'
        when 'org_a'    then 'b3300000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b3300000-0000-4000-8000-000000000002'
        when 'org_c'    then 'b3300000-0000-4000-8000-000000000003'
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

-- A one-pixel PNG.
create function test.png() returns text
language sql immutable as $$
    select 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
$$;

grant execute on all functions in schema test to authenticated, anon;

-- A new installation, or one already set up?
do $$
begin
    perform set_config('test.fresh', case when exists (select 1 from public.organizations) then 'off' else 'on' end, true);
end
$$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', 'hash-of-' || u.name, now(), '{}', '{}', now(), now()
from unnest(array['admin', 'viewer']) as u (name);

-- Before any organization: the sign-in page learns that much, and nothing more ------------------

set local role anon;
do $$
declare
    v_identity jsonb := public.platform_identity();
begin
    if current_setting('test.fresh') = 'on' then
        assert v_identity = '{"configured": false, "name": null, "logo": null}'::jsonb, v_identity::text;
        raise notice 'ok: a new installation says it is not set up, and nothing more';
    else
        assert (v_identity ->> 'configured')::boolean and v_identity ->> 'name' is not null, v_identity::text;
        raise notice 'ok: an installation already set up says so, with its name';
    end if;
end
$$;
reset role;

-- One organization ---------------------------------------------------------------------------------

do $$
declare
    v_refusal text;
begin
    assert coalesce(current_setting('plateforme.allow_extra_organizations', true), '') <> 'on', 'the rule starts in force';
    if current_setting('test.fresh') = 'on' then
        v_refusal := test.refusal(format('insert into public.organizations (id, name) values (%L, %L), (%L, %L)',
                                         test.id('org_a'), 'Test org A', test.id('org_b'), 'Test org B'));
        assert v_refusal = '23505 ONE_ORGANIZATION', 'two at once on a new installation: ' || v_refusal;
        insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
    end if;
    v_refusal := test.refusal(format('insert into public.organizations (id, name) values (%L, %L)', test.id('org_b'), 'Test org B'));
    assert v_refusal = '23505 ONE_ORGANIZATION', 'a second organization: ' || v_refusal;
    raise notice 'ok: the first organization goes in, a second never does';
end
$$;

-- The checks' own lift, for this transaction only, and the rule back as soon as it is off.
set local plateforme.allow_extra_organizations = on;
insert into public.organizations (id, name) select test.id('org_a'), 'Test org A' where current_setting('test.fresh') = 'off';
insert into public.organizations (id, name) values (test.id('org_b'), 'Test org B');
set local plateforme.allow_extra_organizations = off;
do $$
begin
    assert test.refusal(format('insert into public.organizations (id, name) values (%L, %L)', test.id('org_c'), 'Test org C'))
           = '23505 ONE_ORGANIZATION', 'the rule holds again';
    raise notice 'ok: the checks lift the rule for their own transaction, and it holds again once off';
end
$$;
set local plateforme.allow_extra_organizations = on;

-- The installation's organization: the oldest, or the checks' own when they name it.
do $$
begin
    if current_setting('test.fresh') = 'on' then
        assert private.the_organization() = test.id('org_a'), 'the first one';
    else
        assert private.the_organization() not in (test.id('org_a'), test.id('org_b')), 'the installation''s own';
    end if;
    perform set_config('plateforme.test_organization', test.id('org_b')::text, true);
    assert private.the_organization() = test.id('org_b'), 'the checks'' own';
    perform set_config('plateforme.test_organization', gen_random_uuid()::text, true);
    assert private.the_organization() is not null and private.the_organization() not in (test.id('org_b')), 'an unknown id names none';
    perform set_config('plateforme.test_organization', test.id('org_a')::text, true);
    assert private.the_organization() = test.id('org_a'), 'A from here on';
    raise notice 'ok: the installation''s organization, or the checks'' own';
end
$$;

-- The console no longer deals in organizations ---------------------------------------------------

do $$
declare
    v_found text;
begin
    assert to_regprocedure('public.operator_organizations()') is null
       and to_regprocedure('privileged.operator_organizations()') is null
       and to_regprocedure('public.operator_create_organization(text, text, text, text, text)') is null
       and to_regprocedure('privileged.operator_create_organization(text, text, text, text, text)') is null
       and to_regprocedure('public.operator_update_organization(uuid, text, text)') is null,
        'the console''s list and creation of organizations are gone';
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'privileged'::regnamespace)
      and p.proname like 'operator\_%' and pg_get_function_arguments(p.oid) like '%organization%';
    assert v_found is null, 'console functions that still take an organization: ' || v_found;
    raise notice 'ok: no console function lists, creates or takes an organization';
end
$$;

-- The name changes in the console only -------------------------------------------------------------

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer');

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('update public.organizations set name = %L where id = %L', 'Renommée par l''admin', test.id('org_a')));
    assert v_refusal like '42501 permission denied%', 'an admin renamed the organization: ' || v_refusal;
    v_refusal := test.refusal(format('update public.organizations set country_code = %L where id = %L', 'US', test.id('org_a')));
    assert v_refusal like '42501 permission denied%', 'an admin changed its country: ' || v_refusal;
    update public.organizations set document_sharing = 'all' where id = test.id('org_a');
    assert test.peek(format('select name || ''/'' || country_code || ''/'' || document_sharing from public.organizations where id = %L', test.id('org_a')))
           = 'Test org A/CA/all', 'the name and country as they were, the sharing default changed';
    raise notice 'ok: an admin keeps the document-sharing default, the name and country are the console''s';
end
$$;
reset role;

-- Before signing in: platform_identity, and nothing else -----------------------------------------

do $$ begin perform private.store_logo(test.id('org_a'), test.png(), null); end $$;

set local role anon;
do $$
declare
    v_identity jsonb := public.platform_identity();
    v_refusal text;
begin
    assert (select array_agg(k order by k) from jsonb_object_keys(v_identity) k) = array['configured', 'logo', 'name'], v_identity::text;
    assert (v_identity ->> 'configured')::boolean and v_identity ->> 'name' = 'Test org A', v_identity::text;
    assert v_identity ->> 'logo' = 'data:image/png;base64,' || test.png(), 'the logo, ready for an <img>';

    foreach v_refusal in array array[
        test.refusal('select count(*) from public.organizations'),
        test.refusal('select count(*) from public.memberships'),
        test.refusal('select public.my_access()'),
        test.refusal('select public.app_release()'),
        test.refusal('select public.operator_organization()'),
        test.refusal('select public.operator_auth_settings()'),
        test.refusal('select count(*) from private.organization_logo'),
        test.refusal('select count(*) from private.setup')
    ] loop
        assert v_refusal like '42501 %', 'a visitor got an answer: ' || coalesce(nullif(v_refusal, ''), 'no error');
    end loop;
    raise notice 'ok: a visitor learns whether the platform is set up, its name and its logo, and nothing else';
end
$$;
reset role;

-- Signed in, with the password alone or with the code, the same answer.
update private.auth_settings set second_factor_required = true;
do $$ begin perform test.become('viewer', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert public.platform_identity() ->> 'name' = 'Test org A', 'after the password alone';
end
$$;
reset role;
do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert public.platform_identity() ->> 'name' = 'Test org A', 'with the code';
    assert public.my_access() -> 'memberships' -> 0 ->> 'organization_name' = 'Test org A', 'the membership names the same organization';
    raise notice 'ok: signed in, the same name and logo';
end
$$;
reset role;

rollback;
