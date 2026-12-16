-- Every signed-in request needs the second factor (Supabase Auth MFA, an
-- authenticator app's code), and a session lasts at most 12 hours.
--
-- Until now a password alone opened everything a role allows. From here the
-- database itself refuses a password-only (aal1) token, for the team and for
-- partner users alike: on every table, on the files of the private bucket and
-- in every function that runs with its owner's rights. Only my_access() still
-- answers at aal1: the sign-in reads it to know whether the account belongs to
-- an organization before asking for the code.
--
-- A request passes (authz.session_ok()) when its token:
--   * is aal2: the password, then the code of the authenticator app;
--   * belongs to a session that still exists in auth.sessions, so a sign-out,
--     an admin's reset or a new password ends it at once, not when the token
--     expires;
--   * comes from a session younger than private.auth_settings.session_max_hours
--     (12). Supabase's own time-box needs the Pro plan; this one works on any
--     plan, and the two can run side by side.
--
-- private.auth_settings also holds idle_minutes (240): the app signs out after
-- that long without a click or a key. The database cannot tell idleness (a
-- token refresh looks like activity): on the Pro plan, enter the same value in
-- Authentication > Sessions > Inactivity timeout, and the same session length
-- as the time-box. Both values change with SQL, for every organization:
--     update private.auth_settings set session_max_hours = 8, idle_minutes = 120;
--
-- Also here:
--   * private.require_mfa(): the first line of every SECURITY DEFINER function
--     the app calls (they skip the table rules); added in place to the
--     existing ones below, so their bodies stay exactly as they were.
--   * private.require_mfa_on(table): the rule for one table. A migration that
--     creates a table calls it, as 20261124230000 does for producer_contacts.
--   * public.reset_member_mfa(): an admin removes a lost authenticator; the
--     person sets up a new one at their next sign-in.
--   * public.member_security(): which members have an authenticator.
--
-- Checked by supabase/tests/013_second_factor.sql; 000_catalog_safety.sql fails
-- if a table, a file or a function is left without it.

-- Session settings ------------------------------------------------------------------------------

create table private.auth_settings (
    singleton boolean primary key default true check (singleton),
    session_max_hours integer not null default 12 check (session_max_hours between 1 and 168),
    idle_minutes integer not null default 240 check (idle_minutes between 5 and 1440),
    updated_at timestamptz not null default now()
);

create trigger auth_settings_touch before update on private.auth_settings
    for each row execute function private.touch_updated_at();

insert into private.auth_settings default values;

-- The check --------------------------------------------------------------------------------------

create function authz.session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
    select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
       and exists (
           select 1
           from auth.sessions s
           cross join private.auth_settings cfg
           where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
             and s.user_id = auth.uid()
             and s.created_at > now() - make_interval(hours => cfg.session_max_hours)
       )
$$;

revoke execute on function authz.session_ok() from public, anon;
grant execute on function authz.session_ok() to authenticated;

create function private.require_mfa() returns void
language plpgsql security definer set search_path = '' as $$
begin
    if not authz.session_ok() then
        raise exception 'MFA_REQUIRED' using errcode = '42501',
            hint = 'Sign in again: the password, then the code of the authenticator app.';
    end if;
end
$$;

revoke execute on function private.require_mfa() from public, anon, authenticated;

-- The rule on one table: ANDed with its other policies, for every command.
create function private.require_mfa_on(p_table regclass) returns void
language plpgsql set search_path = '' as $$
declare
    v_policy text := (select c.relname from pg_class c where c.oid = p_table) || '_second_factor';
begin
    if exists (select 1 from pg_policy p where p.polrelid = p_table and p.polname = v_policy) then
        execute format('drop policy %I on %s', v_policy, p_table);
    end if;
    execute format(
        'create policy %I on %s as restrictive for all to authenticated '
        'using ((select authz.session_ok())) with check ((select authz.session_ok()))',
        v_policy, p_table
    );
end
$$;

revoke execute on function private.require_mfa_on(regclass) from public, anon, authenticated;

-- Every table of the app.
do $$
declare
    v_table regclass;
begin
    for v_table in
        select c.oid::regclass
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')
    loop
        perform private.require_mfa_on(v_table);
    end loop;
end
$$;

-- Every file of the private bucket (documents, photos, producers' pictures, partners' logos).
create policy "Private bucket: second factor" on storage.objects
    as restrictive for all to authenticated
    using (bucket_id is distinct from 'private' or (select authz.session_ok()))
    with check (bucket_id is distinct from 'private' or (select authz.session_ok()));

-- The functions that run with their owner's rights ------------------------------------------------
-- They skip the rules above, so each one checks the session first. The line is
-- added to the bodies the database holds now, rather than restating them here:
-- they change often, and a copy would quietly undo a newer version.

do $$
declare
    v_function record;
    v_body text;
begin
    for v_function in
        select p.oid, p.prosrc
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.prokind = 'f'
          and p.prosecdef
          and p.proname not in ('my_access', 'rls_auto_enable')
          and p.prosrc not like '%private.require_mfa()%'
    loop
        -- The body's own "begin", at the start of a line (inner blocks are indented).
        v_body := regexp_replace(v_function.prosrc, '^begin$', E'begin\n    perform private.require_mfa();', 'n');
        if v_body = v_function.prosrc then
            raise exception 'cannot add the second-factor check to %', v_function.oid::regprocedure;
        end if;
        execute replace(pg_get_functiondef(v_function.oid), v_function.prosrc, v_body);
    end loop;
end
$$;

-- Who the user is: also answers at aal1 (the sign-in needs it), now with the
-- session settings the app's timers use.
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'user_id', auth.uid(),
        'profile', (
            select jsonb_build_object(
                'email', p.email,
                'full_name', p.full_name,
                'locale', p.locale,
                'must_change_password', authz.must_change_password()
            )
            from public.profiles p where p.id = auth.uid()
        ),
        'memberships', coalesce((
            select jsonb_agg(jsonb_build_object(
                'organization_id', m.organization_id,
                'organization_name', o.name,
                'role', m.role,
                'partner_id', m.partner_id,
                'partner_name', pa.name,
                'permissions', (
                    select coalesce(jsonb_agg(rp.permission order by rp.permission), '[]'::jsonb)
                    from public.role_permissions rp where rp.role = m.role
                )
            ) order by o.name)
            from public.memberships m
            join public.organizations o on o.id = m.organization_id
            left join public.partners pa on pa.id = m.partner_id
            where m.user_id = auth.uid() and m.status = 'active'
        ), '[]'::jsonb),
        -- When this session began (the password step), so the app's 12-hour timer
        -- and the database's own check count from the same moment.
        'session', (
            select jsonb_build_object(
                'max_hours', cfg.session_max_hours,
                'idle_minutes', cfg.idle_minutes,
                'started_at', (
                    select s.created_at from auth.sessions s
                    where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = auth.uid()
                )
            )
            from private.auth_settings cfg
        )
    )
$$;

-- A lost or replaced phone ------------------------------------------------------------------------
-- The authenticator goes, and so do the person's sessions: on a lost phone,
-- they are exactly the ones nobody can vouch for. At the next sign-in the
-- password is asked, then the app has them set up a new authenticator.
-- Refused for one's own account (Paramètres changes it) and, like
-- reset_member_password, for an account that also belongs to an organization
-- the admin does not run.
create function public.reset_member_mfa(p_organization_id uuid, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    v_membership public.memberships;
    v_factors integer;
    v_sessions integer;
begin
    perform private.require_mfa();
    if not p_organization_id = any (authz.orgs_with('members.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    select * into v_membership
    from public.memberships m
    where m.organization_id = p_organization_id and m.user_id = p_user_id;
    if not found then
        raise exception 'not a member of this organization' using errcode = '42501';
    end if;
    if p_user_id = auth.uid() then
        raise exception 'own authenticator: change it in Settings' using errcode = '42501';
    end if;
    if exists (
        select 1 from public.memberships m
        where m.user_id = p_user_id and not m.organization_id = any (authz.orgs_with('members.manage'))
    ) then
        raise exception 'this account also belongs to another organization' using errcode = '42501';
    end if;

    -- Challenges go with their factor; refresh tokens and amr claims with their session.
    delete from auth.mfa_factors where user_id = p_user_id;
    get diagnostics v_factors = row_count;
    delete from auth.sessions where user_id = p_user_id;
    get diagnostics v_sessions = row_count;
    delete from auth.refresh_tokens where user_id = p_user_id::text;

    -- In the organization's history, next to the member's role changes.
    insert into public.audit_log (
        organization_id, table_name, record_id, action, changed_fields, old_data, new_data, actor_id, actor_email
    ) values (
        p_organization_id, 'memberships', v_membership.id, 'update', array['second_factor'],
        jsonb_build_object('user_id', p_user_id, 'role', v_membership.role, 'second_factor', v_factors > 0),
        jsonb_build_object('user_id', p_user_id, 'role', v_membership.role, 'second_factor', false),
        auth.uid(), nullif(auth.jwt() ->> 'email', '')
    );

    return jsonb_build_object('removed_factors', v_factors, 'revoked_sessions', v_sessions);
end
$$;

revoke execute on function public.reset_member_mfa(uuid, uuid) from public, anon;
grant execute on function public.reset_member_mfa(uuid, uuid) to authenticated;

-- Utilisateurs: who has set up an authenticator, and when they last signed in.
create function public.member_security(p_organization_id uuid)
returns table (user_id uuid, mfa_enabled boolean, mfa_enabled_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
    perform private.require_mfa();
    if not p_organization_id = any (authz.orgs_with('members.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    return query
        select m.user_id,
               coalesce(bool_or(f.status = 'verified'), false),
               min(f.created_at) filter (where f.status = 'verified'),
               u.last_sign_in_at
        from public.memberships m
        join auth.users u on u.id = m.user_id
        left join auth.mfa_factors f on f.user_id = m.user_id and f.factor_type = 'totp'
        where m.organization_id = p_organization_id
        group by m.user_id, u.last_sign_in_at;
end
$$;

revoke execute on function public.member_security(uuid) from public, anon;
grant execute on function public.member_security(uuid) to authenticated;

-- Nothing left out ------------------------------------------------------------------------------------
do $$
declare
    v_found text;
begin
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
      and p.proname not in ('my_access', 'rls_auto_enable')
      and p.prosrc not like '%private.require_mfa()%';
    if v_found is not null then
        raise exception 'functions without the second-factor check: %', v_found;
    end if;
end
$$;
