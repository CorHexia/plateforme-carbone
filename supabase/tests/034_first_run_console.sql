-- The first run and the console's settings (migration 20261214101000).
--
-- Pinned here:
--   * the setup code: 20 characters of Crockford's alphabet, read with SQL only;
--     setup_platform() refuses a wrong code, bad input and an address that has
--     an account, leaving nothing behind; with the right code (typed loosely)
--     it creates the console account with its password (no membership), the
--     organization, its logo and the second-factor choice, spends the code and
--     writes the journal; then it refuses everything, and no new code is made;
--   * only an operator with the code reads and changes the organization's name,
--     country and logo and the sign-in settings; a member gets OPERATOR_REQUIRED,
--     a visitor nothing;
--   * the logo: PNG, JPEG or WebP read from the bytes, 200 KB at most, set,
--     replaced and removed; the history keeps its fingerprint, never the image;
--   * the sign-in settings: their bounds, their effect on a password-only token
--     at once, my_access telling the app;
--   * each change in the console's journal and in the organization's history,
--     which the organization's admins read.
-- The first run itself is checked on a new installation only; on one already
-- set up, its refusal is.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'operator' then 'a3400000-0000-4000-8000-000000000001'
        when 'admin'    then 'a3400000-0000-4000-8000-000000000002'
        when 'viewer'   then 'a3400000-0000-4000-8000-000000000003'
        when 'org_a'    then 'b3400000-0000-4000-8000-000000000001'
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

-- Images in base64: a one-pixel PNG, the first bytes of a JPEG and of a WebP, an SVG, one too large.
create function test.image(p_kind text) returns text
language sql immutable as $$
    select case p_kind
        when 'png'  then 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        when 'jpeg' then encode('\xffd8ffe000104a46494600010100000100010000ffd9'::bytea, 'base64')
        when 'webp' then encode('\x524946461a000000574542505650384c0d0000002f0000000007d0ff0000'::bytea, 'base64')
        when 'svg'  then encode(convert_to('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'UTF8'), 'base64')
        when 'huge' then translate(encode('\x89504e470d0a1a0a'::bytea || decode(repeat('00', 204800), 'hex'), 'base64'), E'\n', '')
    end
$$;

grant execute on all functions in schema test to authenticated, anon;

do $$
begin
    perform set_config('test.fresh', case when exists (select 1 from public.organizations) then 'off' else 'on' end, true);
end
$$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', 'hash-of-' || u.name, now(), '{}', '{}', now(), now()
from unnest(array['operator', 'admin', 'viewer']) as u (name);

-- The setup code ------------------------------------------------------------------------------------

do $$
declare
    v_code text;
begin
    if current_setting('test.fresh') = 'off' then
        assert test.refusal('select private.new_setup_code()') like '55000 the platform is already set up%', 'a code for a platform set up';
        assert not exists (select 1 from private.setup), 'no code left once set up';
        raise notice 'ok: an installation already set up has no setup code, and gets none';
        return;
    end if;
    v_code := private.new_setup_code();
    assert v_code ~ '^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$', 'five groups of four, no I, L, O, U: ' || v_code;
    assert (select code from private.setup) = v_code, 'kept where the installer reads it';
    assert private.new_setup_code() <> v_code, 'a new one replaces it';
    assert (select count(*) from private.setup) = 1, 'one code at a time';
    perform set_config('test.code', (select code from private.setup), true);
    raise notice 'ok: a new installation has a setup code, read with SQL';
end
$$;

-- The first run, by a visitor (no account exists yet) ----------------------------------------------

set local role anon;
do $$
declare
    v_code text := current_setting('test.code', true);
    v_good text;
    v_refusal text;
begin
    if current_setting('test.fresh') = 'off' then
        v_refusal := test.refusal($q$select public.setup_platform('AAAA-AAAA-AAAA-AAAA-AAAA', 'x@example.com', null, 'un mot de passe solide', 'X')$q$);
        assert v_refusal = '42501 ALREADY_SET_UP', 'a setup over an installed platform: ' || v_refusal;
        raise notice 'ok: the first run is refused on an installation already set up';
        return;
    end if;

    v_good := format('select public.setup_platform(%L, %%L, %%L, %%L, %%L, %%L, %%L)', v_code);
    foreach v_refusal in array array[
        test.refusal(format('select public.setup_platform(%L, %L, null, %L, %L)', 'ABCD-EFGH-JKMN-PQRS-TVWX', 'premier@exemple.ca', 'un mot de passe solide', 'Coop')),
        test.refusal(format('select public.setup_platform(null, %L, null, %L, %L)', 'premier@exemple.ca', 'un mot de passe solide', 'Coop'))
    ] loop
        assert v_refusal = '42501 SETUP_CODE_INVALID', 'a wrong code: ' || v_refusal;
    end loop;
    assert test.refusal(format(v_good, 'premier@exemple.ca', null, 'court', 'Coop', 'CA', null)) = '22023 a password needs at least 12 characters', 'short password';
    assert test.refusal(format(v_good, 'premier@exemple.ca', null, 'un mot de passe solide', '  ', 'CA', null)) = '22023 the organization needs a name', 'no name';
    assert test.refusal(format(v_good, 'pas un courriel', null, 'un mot de passe solide', 'Coop', 'CA', null)) = '22023 invalid e-mail address', 'bad e-mail';
    assert test.refusal(format(v_good, 'premier@exemple.ca', null, 'un mot de passe solide', 'Coop', 'Canada', null)) = '22023 invalid country', 'bad country';
    assert test.refusal(format(v_good, 'premier@exemple.ca', null, 'un mot de passe solide', 'Coop', 'CA', test.image('svg'))) = '22023 invalid image', 'an SVG';
    assert test.refusal(format(v_good, 'Admin@Example.com', null, 'un mot de passe solide', 'Coop', 'CA', null)) = '23505 ACCOUNT_EXISTS', 'an address with an account';
    raise notice 'ok: a wrong code, bad input or an address with an account is refused';
end
$$;
reset role;

do $$
begin
    if current_setting('test.fresh') = 'off' then return; end if;
    assert not exists (select 1 from public.organizations), 'no organization left by a refused setup';
    assert not exists (select 1 from auth.users where email = 'premier@exemple.ca'), 'no account left by a refused setup';
    assert not exists (select 1 from private.operators), 'no operator left by a refused setup';
    assert exists (select 1 from private.setup), 'the code is still there';
end
$$;

set local role anon;
do $$
declare
    v_result jsonb;
    v_identity jsonb;
begin
    if current_setting('test.fresh') = 'off' then return; end if;
    -- Typed loosely: lower case, spaces instead of dashes.
    v_result := public.setup_platform(lower(replace(current_setting('test.code'), '-', ' ')), ' Premier.Operateur@Exemple.ca ', 'Premier Opérateur',
                                      'un mot de passe solide', ' Coop du Nord ', 'ca', test.image('png'), false);
    perform set_config('test.setup_user', v_result ->> 'user_id', true);
    perform set_config('test.setup_org', v_result ->> 'organization_id', true);

    v_identity := public.platform_identity();
    assert (v_identity ->> 'configured')::boolean and v_identity ->> 'name' = 'Coop du Nord', v_identity::text;
    assert v_identity ->> 'logo' = 'data:image/png;base64,' || test.image('png'), 'the logo, on the sign-in page at once';

    assert test.refusal(format('select public.setup_platform(%L, %L, null, %L, %L)', current_setting('test.code'), 'autre@exemple.ca',
                               'un mot de passe solide', 'Autre')) = '42501 ALREADY_SET_UP', 'a second setup, even with the code';
    raise notice 'ok: the right code sets the platform up, once';
end
$$;
reset role;

do $$
declare
    v_user uuid := nullif(current_setting('test.setup_user', true), '')::uuid;
    v_org uuid := nullif(current_setting('test.setup_org', true), '')::uuid;
begin
    if current_setting('test.fresh') = 'off' then return; end if;
    assert (select email = 'premier.operateur@exemple.ca' and email_confirmed_at is not null
                   and encrypted_password = extensions.crypt('un mot de passe solide', encrypted_password)
            from auth.users where id = v_user), 'the console account, confirmed, with the password chosen';
    assert (select full_name from public.profiles where id = v_user) = 'Premier Opérateur', 'its name';
    assert exists (select 1 from private.operators where user_id = v_user and active), 'an operator';
    assert not exists (select 1 from public.memberships where user_id = v_user), 'a member of nothing (20261130140000)';
    assert (select name || '/' || country_code from public.organizations where id = v_org) = 'Coop du Nord/CA', 'the organization, trimmed';
    assert (select mime_type from private.organization_logo where organization_id = v_org) = 'image/png', 'its logo';
    assert not (select second_factor_required from private.auth_settings), 'the code switched off, as chosen';
    assert not exists (select 1 from private.setup), 'the code spent';
    assert test.refusal('select private.new_setup_code()') like '55000 %', 'and no new one';
    assert (select count(*) from private.operator_log
            where action = 'setup.completed' and actor_id = v_user and actor_email = 'premier.operateur@exemple.ca'
              and organization_name = 'Coop du Nord' and details ->> 'second_factor_required' = 'false') = 1, 'in the journal';
    assert exists (select 1 from public.audit_log where table_name = 'organizations' and action = 'insert' and record_id = v_org),
        'the organization in its history';
    assert (select count(*) from public.audit_log
            where table_name = 'organization_logo' and organization_id = v_org and actor_id = v_user
              and new_data -> 'logo' ->> 'sha256' is not null and new_data::text not like '%iVBOR%') = 1,
        'the logo in its history, without the image';
    raise notice 'ok: the console account, the organization, its logo, the second factor, the journal and the history';
end
$$;

-- The console's settings ------------------------------------------------------------------------------
-- In this test's own organization (on a new installation, next to the one just set up), with sign-in
-- settings known in advance.

set local plateforme.allow_extra_organizations = on;
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
do $$ begin perform set_config('plateforme.test_organization', test.id('org_a')::text, true); end $$;
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
values (gen_random_uuid(), test.id('viewer'), 'Téléphone', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXP');
insert into private.operators (user_id) values (test.id('operator'));
update private.auth_settings set second_factor_required = false, session_max_hours = 144, idle_minutes = 2880;

-- A member, even the admin: OPERATOR_REQUIRED. A visitor: nothing.
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    foreach v_refusal in array array[
        test.refusal('select public.operator_organization()'),
        test.refusal($q$select public.operator_update_organization('Pris')$q$),
        test.refusal('select public.operator_set_logo(null)'),
        test.refusal('select public.operator_auth_settings()'),
        test.refusal('select public.operator_set_auth_settings(false)')
    ] loop
        assert v_refusal = '42501 OPERATOR_REQUIRED', 'a member: ' || v_refusal;
    end loop;
end
$$;
reset role;
set local role anon;
do $$
declare
    v_refusal text;
begin
    foreach v_refusal in array array[
        test.refusal('select public.operator_organization()'),
        test.refusal($q$select public.operator_update_organization('Pris')$q$),
        test.refusal('select public.operator_set_logo(null)'),
        test.refusal('select public.operator_auth_settings()'),
        test.refusal('select public.operator_set_auth_settings(false)')
    ] loop
        assert v_refusal like '42501 permission denied%', 'a visitor: ' || v_refusal;
    end loop;
    raise notice 'ok: only an operator reads and changes the organization and the sign-in settings';
end
$$;
reset role;

-- The name and the country.
do $$ begin perform test.become('operator'); end $$;
set local role authenticated;
do $$
declare
    v_org jsonb := public.operator_organization();
begin
    assert v_org ->> 'name' = 'Test org A' and v_org ->> 'country_code' = 'CA' and v_org ->> 'logo' is null, v_org::text;
    assert (v_org ->> 'members')::int = 2 and (v_org ->> 'admins')::int = 1, v_org::text;

    assert (public.operator_update_organization(' Coop Renommée ', 'us') ->> 'changed')::boolean, 'renamed';
    assert test.peek(format('select name || ''/'' || country_code from public.organizations where id = %L', test.id('org_a'))) = 'Coop Renommée/US',
        'trimmed, upper-cased';
    assert not (public.operator_update_organization('Coop Renommée') ->> 'changed')::boolean, 'the same name, the country kept';
    assert test.refusal($q$select public.operator_update_organization('  ')$q$) = '22023 the organization needs a name', 'no name';
    assert test.refusal($q$select public.operator_update_organization('Coop', 'Canada')$q$) = '22023 invalid country', 'bad country';
    assert public.platform_identity() ->> 'name' = 'Coop Renommée', 'the sign-in page has the new name';
    raise notice 'ok: the name and the country, checked and trimmed';
end
$$;

-- The logo.
do $$
declare
    v_result jsonb;
begin
    v_result := public.operator_set_logo(test.image('png'));
    assert (v_result ->> 'changed')::boolean and v_result ->> 'logo' = 'data:image/png;base64,' || test.image('png'), v_result::text;
    assert not (public.operator_set_logo(test.image('png')) ->> 'changed')::boolean, 'the same image: nothing changes';

    -- The type comes from the bytes, whatever the data: URL claims.
    v_result := public.operator_set_logo('data:image/png;base64,' || test.image('jpeg'));
    assert v_result ->> 'logo' like 'data:image/jpeg;base64,%', 'a JPEG, read as one: ' || left(v_result ->> 'logo', 30);
    assert public.operator_set_logo(test.image('webp')) ->> 'logo' like 'data:image/webp;base64,%', 'a WebP';

    assert test.refusal(format('select public.operator_set_logo(%L)', test.image('svg'))) = '22023 invalid image', 'an SVG';
    assert test.refusal($q$select public.operator_set_logo('pas du base64 !')$q$) = '22023 invalid image', 'not base64';
    assert test.refusal(format('select public.operator_set_logo(%L)', encode('GIF89a', 'base64'))) = '22023 invalid image', 'a GIF';
    assert test.refusal(format('select public.operator_set_logo(%L)', test.image('huge'))) = '22023 the image is too large', 'over 200 KB';
    v_result := public.operator_set_logo(null);
    assert (v_result ->> 'changed')::boolean and v_result ->> 'logo' is null, 'removed: ' || v_result::text;
    assert not (public.operator_set_logo('') ->> 'changed')::boolean, 'nothing left to remove';
    assert public.platform_identity() ->> 'logo' is null, 'the sign-in page has no logo';
    raise notice 'ok: the logo set, replaced and removed: PNG, JPEG or WebP from the bytes, 200 KB at most';
end
$$;

-- The sign-in settings.
do $$
declare
    v_settings jsonb := public.operator_auth_settings();
    v_result jsonb;
begin
    assert v_settings ->> 'second_factor_required' = 'false' and v_settings ->> 'session_max_hours' = '144'
           and v_settings ->> 'idle_minutes' = '2880', v_settings::text;
    assert (v_settings ->> 'members_without_mfa')::int = 1, 'the admin has no authenticator, the viewer has one: ' || v_settings::text;

    assert test.refusal('select public.operator_set_auth_settings(null, 0)') = '22023 invalid session length', '0 hours';
    assert test.refusal('select public.operator_set_auth_settings(null, 169)') = '22023 invalid session length', 'over a week';
    assert test.refusal('select public.operator_set_auth_settings(null, null, 4)') = '22023 invalid idle time', '4 minutes';
    assert test.refusal('select public.operator_set_auth_settings(null, 1, 120)') = '22023 the idle time is longer than the session', 'idle over the session';
    assert not (public.operator_set_auth_settings() ->> 'changed')::boolean, 'nothing asked, nothing changed';

    v_result := public.operator_set_auth_settings(true, 12, 240);
    assert (v_result ->> 'changed')::boolean and v_result ->> 'second_factor_required' = 'true'
           and v_result ->> 'session_max_hours' = '12' and v_result ->> 'idle_minutes' = '240', v_result::text;
    assert test.peek('select second_factor_required::text || ''/'' || session_max_hours || ''/'' || idle_minutes from private.auth_settings') = 'true/12/240',
        'kept';
    raise notice 'ok: the sign-in settings, within their bounds';
end
$$;
reset role;

-- At once: a password-only token is refused with the code on, and let in with it off; the app is told.
do $$ begin perform test.become('viewer', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert not authz.session_ok(), 'the code is on: the password alone opens nothing';
    assert public.my_access() -> 'session' ->> 'max_hours' = '12' and public.my_access() -> 'session' ->> 'second_factor_required' = 'true',
        'and the app is told';
end
$$;
reset role;
do $$ begin perform test.become('operator'); end $$;
set local role authenticated;
do $$ begin perform public.operator_set_auth_settings(false); end $$;
reset role;
do $$ begin perform test.become('viewer', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert authz.session_ok(), 'the code is off: the password is enough';
    raise notice 'ok: the second-factor switch applies at once, and the app is told';
end
$$;
reset role;

-- The journal and the organization's history ----------------------------------------------------------

do $$
declare
    v_log jsonb;
begin
    select jsonb_agg(to_jsonb(l) order by l.id) into v_log
    from private.operator_log l where l.actor_id = test.id('operator') and l.created_at >= now();
    assert (select array_agg(l ->> 'action' order by (l ->> 'id')::bigint) from jsonb_array_elements(v_log) l)
           = array['organization.updated', 'organization.updated', 'organization.updated', 'organization.updated', 'organization.updated',
                   'settings.updated', 'settings.updated'],
        'the rename, four logo changes, two settings changes: ' || v_log::text;
    assert v_log -> 0 -> 'details' -> 'name' = '["Test org A", "Coop Renommée"]'::jsonb, v_log::text;
    assert v_log -> 4 -> 'details' ->> 'logo' = 'removed', v_log::text;
    assert v_log -> 5 -> 'details' -> 'second_factor_required' = '[false, true]'::jsonb
           and v_log -> 5 -> 'details' -> 'session_max_hours' = '[144, 12]'::jsonb, v_log::text;
    assert v_log::text not like '%iVBOR%', 'no image in the journal';

    assert exists (select 1 from public.audit_log
                   where table_name = 'organizations' and record_id = test.id('org_a') and action = 'update'
                     and changed_fields = array['country_code', 'name'] and actor_id = test.id('operator')),
        'the rename in the organization''s history';
    assert (select array_agg(action order by id) from public.audit_log where table_name = 'organization_logo' and organization_id = test.id('org_a'))
           = array['insert', 'update', 'update', 'delete'], 'each logo change in the history';
    assert not exists (select 1 from public.audit_log where table_name = 'organization_logo' and (old_data::text like '%iVBOR%' or new_data::text like '%iVBOR%')),
        'never the image itself';
    assert (select changed_fields from public.audit_log where table_name = 'auth_settings' and organization_id = test.id('org_a') order by id limit 1)
           = array['second_factor_required', 'session_max_hours', 'idle_minutes'], 'the settings in the history';
end
$$;

-- The organization's admins read those rows in its history.
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.audit_log where table_name in ('organization_logo', 'auth_settings') and organization_id = test.id('org_a')) = 6,
        'the admin reads the logo and sign-in changes in the history';
    raise notice 'ok: every change in the console''s journal and in the organization''s history';
end
$$;
reset role;

rollback;
