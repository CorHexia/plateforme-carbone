-- Temporary passwords: longer, short-lived, and good for one thing only
-- (migration 20261130140300).
--
-- Pinned here:
--   * a temporary password needs 14 characters, whoever sets it;
--   * while the account is still on its temporary password, a signed-in session
--     reads no table and no file, and every function answers
--     PASSWORD_CHANGE_REQUIRED; my_access() alone answers, saying so and how long
--     a temporary password lasts;
--   * when the code is asked and missing, the answer stays MFA_REQUIRED;
--   * once the person has chosen their own password, everything opens;
--   * past its life, the hourly job empties the password and ends the sessions;
--     a temporary password within its life, and a person's own password, are
--     left alone; the notes of passwords since replaced are cleared;
--   * where the database has a scheduler, the job is scheduled.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin' then 'a3000000-0000-4000-8000-000000000001'
        when 'org_a' then 'b3000000-0000-4000-8000-000000000001'
        when 'p1'    then 'c3000000-0000-4000-8000-000000000001'
        when 'P'     then 'e1300000-0000-4000-8000-000000000001'
    end::uuid
$$;

-- A signed-in session of any account (by its id), with or without the code.
create function test.sign_in(p_user uuid, p_aal text default 'aal2') returns void
language plpgsql security definer as $$
declare
    v_session uuid := gen_random_uuid();
begin
    insert into auth.sessions (id, user_id, created_at) values (v_session, p_user, now() - interval '1 minute');
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', p_user, 'role', 'authenticated', 'email', 'x@example.com', 'aal', p_aal, 'session_id', v_session)::text,
        true
    );
end
$$;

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

-- What a session reaches: rows of a few tables, and files.
create function test.reach() returns text
language sql stable as $$
    select concat_ws('/',
        (select count(*) from public.organizations),
        (select count(*) from public.memberships),
        (select count(*) from public.profiles),
        (select count(*) from public.producers),
        (select count(*) from public.emission_factors),
        (select count(*) from storage.objects where bucket_id = 'private' and name like test.id('org_a') || '/%'))
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (test.id('admin'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'admin@example.com', 'the-admin-own-password-hash', now(), '{}', '{"full_name":"Admin"}', now(), now());
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.memberships (organization_id, user_id, role) values (test.id('org_a'), test.id('admin'), 'admin');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Un');
insert into storage.objects (bucket_id, name, metadata)
values ('private', test.id('org_a') || '/producers/' || test.id('p1') || '/avatar/photo.jpg', '{"size": 10, "mimetype": "image/jpeg"}');

-- Length ---------------------------------------------------------------------------------------------

do $$ begin perform test.sign_in(test.id('admin')); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format($q$select public.add_member(%L, 'short@example.com', 'Short', 'viewer', 'Grange-4821-V')$q$, test.id('org_a')));
    assert v_refusal like '22023 %at least 14 characters%', '13 characters: ' || v_refusal;
    v_refusal := test.refusal(format($q$select public.reset_member_password(%L, %L, 'Silo-4821-Org')$q$, test.id('org_a'), test.id('admin')));
    assert v_refusal like '22023 %at least 14 characters%', 'a reset with 13 characters: ' || v_refusal;
    assert test.refusal(format($q$select public.add_member(%L, 'nouvelle@example.com', 'Nouvelle', 'manager', 'Silo-4821-Orge')$q$, test.id('org_a'))) = '',
        'the shortest password the earlier app makes (14 characters) is still taken';
    assert test.refusal(format($q$select public.add_member(%L, 'partenaire@example.com', 'Partenaire', 'partner', 'Grange-4821-7365-Verger', %L)$q$,
                               test.id('org_a'), test.id('P'))) = '', 'and the app''s new ones';
    raise notice 'ok: a temporary password needs 14 characters';
end
$$;
reset role;

-- On a temporary password: nothing but the password screen ---------------------------------------------

do $$ begin perform test.sign_in((select id from auth.users where email = 'nouvelle@example.com')); end $$;
set local role authenticated;
do $$
declare
    v_access jsonb := public.my_access();
    v_refusal text;
begin
    assert (v_access -> 'profile' ->> 'must_change_password')::boolean, 'my_access does not say the password is temporary';
    assert jsonb_array_length(v_access -> 'memberships') = 1 and v_access -> 'memberships' -> 0 ->> 'role' = 'manager',
        'my_access no longer names the organization';
    assert (v_access -> 'session' ->> 'temporary_password_hours')::integer = 72, 'my_access does not say how long a temporary password lasts';

    assert test.reach() = '0/0/0/0/0/0', 'a session on a temporary password reaches rows or files: ' || test.reach();

    v_refusal := test.refusal('select public.dashboard_summary()');
    assert v_refusal = '', 'a function that only reads tables answers, with nothing in it: ' || v_refusal;
    assert (public.dashboard_summary() ->> 'producers_total')::integer = 0, 'the dashboard counted producers';
    v_refusal := test.refusal(format('select count(*) from public.member_security(%L)', test.id('org_a')));
    assert v_refusal = '42501 PASSWORD_CHANGE_REQUIRED', 'member_security: ' || v_refusal;
    v_refusal := test.refusal(format($q$select public.preview_emission_estimate('{}'::jsonb)$q$));
    assert v_refusal = '42501 PASSWORD_CHANGE_REQUIRED', 'preview_emission_estimate: ' || v_refusal;
    v_refusal := test.refusal(format($q$select public.transfer_farm(gen_random_uuid(), %L, current_date)$q$, test.id('p1')));
    assert v_refusal = '42501 PASSWORD_CHANGE_REQUIRED', 'transfer_farm: ' || v_refusal;
    v_refusal := test.refusal(format($q$insert into public.producers (organization_id, kind, first_name, last_name) values (%L, 'individual', 'X', 'Y')$q$, test.id('org_a')));
    assert v_refusal like '42501 %row-level security%', 'writing a row: ' || v_refusal;
    raise notice 'ok: on a temporary password a session reads no table and no file, and functions answer PASSWORD_CHANGE_REQUIRED';
end
$$;
reset role;

-- A partner's user, the same.
do $$ begin perform test.sign_in((select id from auth.users where email = 'partenaire@example.com')); end $$;
set local role authenticated;
do $$
declare
    v_refusal text := test.refusal('select public.partner_portal()');
begin
    assert v_refusal = '42501 PASSWORD_CHANGE_REQUIRED', 'the partner portal on a temporary password: ' || v_refusal;
    assert (public.my_access() -> 'profile' ->> 'must_change_password')::boolean, 'my_access for the partner''s user';
    raise notice 'ok: a partner''s user on a temporary password gets PASSWORD_CHANGE_REQUIRED from the portal';
end
$$;
reset role;

-- When the code is asked and missing, that comes first.
update private.auth_settings set second_factor_required = true;
do $$ begin perform test.sign_in((select id from auth.users where email = 'nouvelle@example.com'), 'aal1'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text := test.refusal(format('select count(*) from public.member_security(%L)', test.id('org_a')));
begin
    assert v_refusal = '42501 MFA_REQUIRED', 'password only while the code is asked: ' || v_refusal;
    raise notice 'ok: without the code when it is asked, the answer is still MFA_REQUIRED';
end
$$;
reset role;
update private.auth_settings set second_factor_required = false;

-- The person chooses their own password (Supabase Auth writes its hash) -------------------------------

update auth.users set encrypted_password = 'her-own-password-hash' where email = 'nouvelle@example.com';

do $$ begin perform test.sign_in((select id from auth.users where email = 'nouvelle@example.com')); end $$;
set local role authenticated;
do $$
begin
    assert not (public.my_access() -> 'profile' ->> 'must_change_password')::boolean, 'my_access still asks for a new password';
    assert test.reach() = '1/3/3/1/' || (select count(*) from public.emission_factors) || '/1',
        'her own password does not open the organization: ' || test.reach();
    raise notice 'ok: with her own password, the same person reaches the organization';
end
$$;
reset role;

-- The end of a temporary password's life ------------------------------------------------------------

-- The partner's user never signed in: its temporary password is four days old.
update private.temporary_passwords set created_at = now() - interval '4 days'
where user_id = (select id from auth.users where email = 'partenaire@example.com');
insert into auth.sessions (id, user_id, created_at)
values (gen_random_uuid(), (select id from auth.users where email = 'partenaire@example.com'), now());
-- A third account: a temporary password given an hour ago.
do $$ begin perform test.sign_in(test.id('admin')); end $$;
set local role authenticated;
do $$ begin perform public.add_member(test.id('org_a'), 'recent@example.com', 'Recent', 'viewer', 'Grange-4821-7365-Verger'); end $$;
reset role;

do $$
declare
    v_before_admin text := test.peek(format('select encrypted_password from auth.users where id = %L', test.id('admin')));
    v_before_recent text := test.peek($q$select encrypted_password from auth.users where email = 'recent@example.com'$q$);
    -- On a database in use, real accounts may be past their temporary password's life too.
    v_others integer := (
        select count(*) from private.temporary_passwords t join auth.users u on u.id = t.user_id
        where u.encrypted_password = t.password_hash and u.email not like '%@example.com'
          and t.created_at < now() - make_interval(hours => private.temporary_password_hours())
    );
    v_expired integer := private.expire_temporary_passwords();
begin
    assert v_expired = 1 + v_others, format('%s accounts expired, expected %s', v_expired, 1 + v_others);
    assert test.peek($q$select encrypted_password from auth.users where email = 'partenaire@example.com'$q$) = '',
        'the expired temporary password still signs in';
    assert test.peek($q$select count(*) from auth.sessions s join auth.users u on u.id = s.user_id where u.email = 'partenaire@example.com'$q$) = '0',
        'its sessions were not ended';
    assert test.peek($q$select encrypted_password from auth.users where email = 'recent@example.com'$q$) = v_before_recent,
        'a temporary password within its life was touched';
    assert test.peek(format('select encrypted_password from auth.users where id = %L', test.id('admin'))) = v_before_admin
       and test.peek($q$select encrypted_password from auth.users where email = 'nouvelle@example.com'$q$) = 'her-own-password-hash',
        'a person''s own password was touched';
    -- One note is left: the temporary password still in use and within its life.
    assert test.peek('select count(*) from private.temporary_passwords t join auth.users u on u.id = t.user_id where u.email like ''%@example.com''') = '1',
        'the notes of replaced and expired passwords were not cleared';
    assert private.expire_temporary_passwords() = 0, 'a second run found more to expire';
    raise notice 'ok: past its life a temporary password is emptied and its sessions ended; others are left alone';
end
$$;

-- An admin gives a new one: the account works again, on a temporary password.
do $$ begin perform test.sign_in(test.id('admin')); end $$;
set local role authenticated;
do $$
begin
    perform public.reset_member_password(test.id('org_a'), (select user_id from public.memberships where role = 'partner' and organization_id = test.id('org_a')),
                                         'Verger-1234-5678-Silo');
end
$$;
reset role;
do $$
begin
    assert test.peek($q$select (encrypted_password <> '')::text from auth.users where email = 'partenaire@example.com'$q$) = 'true',
        'a new temporary password did not bring the account back';
    raise notice 'ok: an admin gives a new temporary password and the account signs in again';
end
$$;

-- The schedule (only where the database has a scheduler: Supabase).
do $$
declare
    v_jobs integer;
begin
    if to_regclass('cron.job') is null then
        raise notice 'ok: no scheduler here, the job is not scheduled (as the migration said)';
        return;
    end if;
    execute $q$select count(*) from cron.job where jobname = 'expire-temporary-passwords' and active
               and command = 'select private.expire_temporary_passwords()' and schedule = '7 * * * *'$q$ into v_jobs;
    assert v_jobs = 1, 'the hourly job is not scheduled';
    raise notice 'ok: the hourly job is scheduled';
end
$$;

rollback;
