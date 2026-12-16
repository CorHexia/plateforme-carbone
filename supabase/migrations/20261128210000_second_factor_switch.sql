-- The second factor becomes a switch.
--
-- Since 20261126120000 the database has refused every password-only (aal1)
-- token. With the switch off, the e-mail and the password are enough to sign
-- in, for the team and for partner users alike:
-- private.auth_settings.second_factor_required is false. The first run
-- (20261214101000) chooses its position, and the console changes it. The rest of the
-- session rules stay as they are. A token passes only while its session
-- exists in auth.sessions, so a sign-out, an admin's reset or a new password
-- still end it at once. Its session must also be younger than
-- session_max_hours (12), and the app still signs out after idle_minutes (240)
-- without activity.
--
-- The app reads the switch from my_access() (session.second_factor_required).
-- Off, it asks for no code and sets up no authenticator. On, it asks as before.
-- Authenticators already set up are kept. When it is turned on, people who
-- have one type its code again, and the others set one up at their next
-- sign-in. No new build of the app is needed:
--     update private.auth_settings set second_factor_required = true;
-- Password-only sessions are then refused at once, and the app sends their
-- users back to the sign-in page, which asks for the code.
--
-- The operators' console (20261126180000) keeps the code whatever the switch
-- says, because it acts on every organization: private.require_operator() now
-- checks for aal2 itself.
--
-- Checked by supabase/tests/013_second_factor.sql (both positions of the
-- switch) and 015_operator_console.sql (the console keeps the code). Tests 014
-- and 017 turn the switch on for their password-only checks.

alter table private.auth_settings
    add column second_factor_required boolean not null default true;

comment on column private.auth_settings.second_factor_required is
    'The sign-in asks for the authenticator app''s code (aal2). Off: the password alone opens the platform. The operators'' console always asks for it.';

-- Off until the first run chooses (20261214101000).
update private.auth_settings set second_factor_required = false;

-- The check: the code when the switch asks for it; a live session that is not too old, always.
create or replace function authz.session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select 1
        from auth.sessions s
        cross join private.auth_settings cfg
        where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
          and s.user_id = auth.uid()
          and s.created_at > now() - make_interval(hours => cfg.session_max_hours)
          and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or not cfg.second_factor_required)
    )
$$;

-- The console always asks for the code. Every console function calls this
-- right after private.require_mfa(), which no longer does while the switch is off.
create or replace function private.require_operator() returns void
language plpgsql set search_path = '' as $$
begin
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
        raise exception 'MFA_REQUIRED' using errcode = '42501',
            hint = 'The operators'' console always asks for the code of the authenticator app.';
    end if;
    if not exists (select 1 from private.operators o where o.user_id = auth.uid() and o.active) then
        raise exception 'OPERATOR_REQUIRED' using errcode = '42501', hint = 'This account is not an operator of the platform.';
    end if;
end
$$;

-- Who the user is (20261126120000, moved to privileged by 20261126150000), now
-- also telling the app whether to ask for the code.
create or replace function privileged.my_access() returns jsonb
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
        -- and the database's own check count from the same moment; and whether the
        -- sign-in asks for the code (false when the switch is off).
        'session', (
            select jsonb_build_object(
                'max_hours', cfg.session_max_hours,
                'idle_minutes', cfg.idle_minutes,
                'second_factor_required', cfg.second_factor_required,
                'started_at', (
                    select s.created_at from auth.sessions s
                    where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = auth.uid()
                )
            )
            from private.auth_settings cfg
        )
    )
$$;
