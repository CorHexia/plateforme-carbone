-- Temporary passwords: longer, short-lived, and good for one thing only.
--
-- Until now a temporary password (the one an admin reads out to a new
-- colleague) had about ten million combinations, worked for
-- as long as nobody changed it, and only the app made the person choose their
-- own: the database served a session opened with it like any other.
--
--   * Length: at least 14 characters (the app now makes them of two words and
--     eight digits, about 10^11 combinations).
--   * Use: while the account's password is still the temporary one, the session
--     reaches no table, no file and no function. Only my_access() answers, so
--     the app can show the screen where the person chooses a password. Functions
--     answer PASSWORD_CHANGE_REQUIRED (not MFA_REQUIRED, on which the app signs
--     the person out).
--   * Life: 72 hours (private.temporary_password_hours()). Past that, an hourly
--     job empties the password: the sign-in page then answers as for a wrong
--     password, and an admin gives a new one. A "forgot password" e-mail still
--     works, since it never needed the old password.

create function private.temporary_password_hours() returns integer
language sql
immutable
set search_path = ''
as $$
    select 72
$$;

create or replace function private.check_temporary_password(p_password text) returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
    if p_password is null or length(p_password) < 14 then
        raise exception 'a temporary password needs at least 14 characters' using errcode = '22023';
    end if;
end
$$;

-- The session rule ----------------------------------------------------------------------------------
-- authz.session_ok() is what every table's and the bucket's restrictive policy calls, by its
-- identity: it must stay the same function. Its present test (a live session, young enough,
-- with the code when the code is asked) is copied as it stands into authz.session_live(), and
-- session_ok() becomes that test plus "not on a temporary password".

do $$
declare
    v_definition text := pg_get_functiondef('authz.session_ok()'::regprocedure);
    v_copy text := replace(v_definition, 'FUNCTION authz.session_ok()', 'FUNCTION authz.session_live()');
begin
    if v_copy = v_definition or v_definition like '%must_change_password%' then
        raise exception 'authz.session_ok() is not the function this migration expects';
    end if;
    execute v_copy;
end
$$;

revoke all on function authz.session_live() from public;

create or replace function authz.session_ok() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select authz.session_live() and not authz.must_change_password()
$$;

create or replace function private.require_mfa() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if authz.session_ok() then
        return;
    end if;
    -- A sound session on a temporary password: the person is signed in, and has one thing to do.
    if authz.session_live() then
        raise exception 'PASSWORD_CHANGE_REQUIRED' using errcode = '42501',
            hint = 'Choose your own password first: a temporary password only opens the screen that replaces it.';
    end if;
    raise exception 'MFA_REQUIRED' using errcode = '42501',
        hint = 'Sign in again: the password, then the code of the authenticator app.';
end
$$;

-- What the app needs to say how long a temporary password lasts.
do $$
declare
    v_definition text := pg_get_functiondef('privileged.my_access()'::regprocedure);
    v_anchor constant text := $a$'second_factor_required', cfg.second_factor_required,$a$;
    v_patched text;
begin
    if (length(v_definition) - length(replace(v_definition, v_anchor, ''))) <> length(v_anchor) then
        raise exception 'my_access: the session settings were not found exactly once';
    end if;
    v_patched := replace(v_definition, v_anchor, v_anchor || $a$
                'temporary_password_hours', private.temporary_password_hours(),$a$);
    execute v_patched;
end
$$;

-- The end of a temporary password's life ------------------------------------------------------------

-- Run by the hourly job below. Returns how many accounts lost an expired temporary password.
create function private.expire_temporary_passwords() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_expired integer;
begin
    -- Replaced by the person's own password since: the note has done its work.
    delete from private.temporary_passwords t
    using auth.users u
    where u.id = t.user_id and u.encrypted_password is distinct from t.password_hash;

    -- Still in use past its life: the account is left without a password, and without sessions.
    with expired as (
        delete from private.temporary_passwords t
        where t.created_at < now() - make_interval(hours => private.temporary_password_hours())
        returning t.user_id, t.password_hash
    ),
    closed as (
        update auth.users u
        set encrypted_password = '', updated_at = now()
        from expired e
        where u.id = e.user_id and u.encrypted_password = e.password_hash
        returning u.id
    ),
    sessions_ended as (
        delete from auth.sessions s using closed c where s.user_id = c.id
    ),
    tokens_ended as (
        delete from auth.refresh_tokens r using closed c where r.user_id = c.id::text
    )
    select count(*) into v_expired from closed;
    return v_expired;
end
$$;

revoke all on function private.expire_temporary_passwords() from public;

-- Every hour, where the database has a scheduler (Supabase: pg_cron). The job's own log is
-- kept two weeks.
do $$
begin
    if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
        raise notice 'pg_cron is not available here: private.expire_temporary_passwords() is not scheduled';
        return;
    end if;
    create extension if not exists pg_cron;
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname in ('expire-temporary-passwords', 'trim-scheduler-log');
    perform cron.schedule('expire-temporary-passwords', '7 * * * *', 'select private.expire_temporary_passwords()');
    perform cron.schedule('trim-scheduler-log', '23 3 * * *',
        $job$delete from cron.job_run_details where end_time < now() - interval '14 days'$job$);
end
$$;
