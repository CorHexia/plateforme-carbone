-- The operator console (console/, its own site): the people who run the
-- platform create organizations and look after every organization's accounts.
--
-- An operator is an account listed in private.operators, nothing in the token:
-- removing the row (or setting active = false) takes the console away at the
-- next request. Operators sign in like everyone else, with the password and the
-- authenticator's code (aal2), and every function below asks for both first.
-- They need no membership: they act on organizations from the outside.
--
-- One exception, is_operator(): it answers at aal1, right after the password,
-- so the console turns anyone else away before asking for a code (as
-- my_access() does for the platform). It tells the caller about their own
-- account only, and nothing else.
--
-- What the console does, each through one function here:
--   * organizations: list them, create one with its first admin, rename one;
--   * accounts, across organizations: who has an authenticator, a password, a
--     live session; add a member, change a role, disable or enable a membership;
--   * on a lost or new phone: remove the authenticator (the person sets up a
--     new one at their next sign-in, so nobody has to change it themselves);
--   * on a forgotten password: the e-mail is Supabase Auth's own "forgot
--     password" (the console sends it, SQL cannot), logged here afterwards; or
--     a temporary password, as add_member gives;
--   * end every session of an account.
-- Every action lands in private.operator_log (the console's journal). Removing
-- an authenticator is also written to the organization's own history, as when
-- one of its admins does it (reset_member_mfa).
--
-- Like every owner-rights function since 20261126150000, these live in schema
-- privileged, start with private.require_mfa(), and are called through a door
-- of the same name in public. The first operator is added with SQL:
--     psql -v email=prenom.nom@example.com -f supabase/seed/operator.sql
--
-- Checked by supabase/tests/015_operator_console.sql.

-- Operators and their journal ------------------------------------------------------------------

create table private.operators (
    user_id uuid primary key references auth.users (id) on delete cascade,
    active boolean not null default true,
    created_at timestamptz not null default now(),
    created_by uuid references auth.users (id) on delete set null
);

comment on table private.operators is
    'Who may use the operator console. Added with supabase/seed/operator.sql; active = false takes the console away at once.';

-- No foreign keys on purpose: the journal outlives accounts and organizations.
create table private.operator_log (
    id bigint generated always as identity primary key,
    created_at timestamptz not null default now(),
    actor_id uuid,
    actor_email text,
    action text not null check (action in (
        'organization.created', 'organization.updated', 'member.added', 'member.updated',
        'mfa.reset', 'sessions.ended', 'password.temporary', 'password.email'
    )),
    organization_id uuid,
    organization_name text,
    user_id uuid,
    user_email text,
    details jsonb not null default '{}'
);

create index operator_log_created_idx on private.operator_log (created_at desc, id desc);
create index operator_log_user_idx on private.operator_log (user_id, created_at desc);
create index operator_log_organization_idx on private.operator_log (organization_id, created_at desc);

-- Helpers (called from the functions below, never by the API) ------------------------------------

create function private.require_operator() returns void
language plpgsql set search_path = '' as $$
begin
    if not exists (select 1 from private.operators o where o.user_id = auth.uid() and o.active) then
        raise exception 'OPERATOR_REQUIRED' using errcode = '42501', hint = 'This account is not an operator of the platform.';
    end if;
end
$$;

create function private.log_operator(p_action text, p_organization_id uuid, p_user_id uuid, p_details jsonb default '{}')
returns void
language sql set search_path = '' as $$
    insert into private.operator_log (actor_id, actor_email, action, organization_id, organization_name, user_id, user_email, details)
    values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        p_action,
        p_organization_id,
        (select o.name from public.organizations o where o.id = p_organization_id),
        p_user_id,
        (select u.email from auth.users u where u.id = p_user_id),
        coalesce(p_details, '{}')
    )
$$;

-- An operator acts on other people's accounts; their own is changed in the app's settings.
create function private.require_other_account(p_user_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
    if p_user_id = auth.uid() then
        raise exception 'OWN_ACCOUNT' using errcode = '42501', hint = 'Your own account: change it in the app''s settings.';
    end if;
    if not exists (select 1 from auth.users u where u.id = p_user_id) then
        raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
    end if;
end
$$;

-- The account of an e-mail, created when there is none (as add_member does). With a temporary
-- password the person changes it at first sign-in; without one the account has no password yet,
-- and the "forgot password" e-mail the console sends next lets them choose it. An existing
-- account keeps its own password.
create function private.ensure_account(
    p_email text, p_full_name text, p_temporary_password text,
    out o_user_id uuid, out o_created boolean
)
language plpgsql set search_path = '' as $$
declare
    v_email text := lower(btrim(p_email));
    v_full_name text := nullif(btrim(p_full_name), '');
begin
    if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        raise exception 'invalid e-mail address' using errcode = '22023';
    end if;

    select u.id into o_user_id from auth.users u where lower(u.email) = v_email;
    o_created := o_user_id is null;
    if not o_created then return; end if;

    if p_temporary_password is not null then
        perform private.check_temporary_password(p_temporary_password);
    end if;
    o_user_id := gen_random_uuid();

    -- GoTrue reads the token columns as strings: they must be '' rather than null.
    insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) values (
        '00000000-0000-0000-0000-000000000000', o_user_id, 'authenticated', 'authenticated', v_email,
        '', now(),
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
        case when v_full_name is null then '{}'::jsonb else jsonb_build_object('full_name', v_full_name) end,
        now(), now(),
        '', '', '', '', '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
    values (
        gen_random_uuid(), o_user_id, o_user_id::text, 'email',
        jsonb_build_object('sub', o_user_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
        now(), now()
    );

    if p_temporary_password is not null then
        perform private.set_temporary_password(o_user_id, p_temporary_password);
    end if;
end
$$;

-- One account as the console shows it in a list.
create function private.account_summary(p_user_id uuid) returns jsonb
language sql stable set search_path = '' as $$
    select jsonb_build_object(
        'user_id', u.id,
        'email', u.email,
        'full_name', coalesce(p.full_name, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), '')),
        'created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at,
        'has_password', coalesce(u.encrypted_password, '') <> '',
        'temporary_password', exists (
            select 1 from private.temporary_passwords t where t.user_id = u.id and t.password_hash = u.encrypted_password
        ),
        'mfa_enabled', exists (
            select 1 from auth.mfa_factors f where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'
        ),
        'mfa_enabled_at', (
            select min(f.created_at) from auth.mfa_factors f where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'
        ),
        'mfa_pending', exists (
            select 1 from auth.mfa_factors f where f.user_id = u.id and f.status <> 'verified'
        ),
        'live_sessions', (
            select count(*)
            from auth.sessions s cross join private.auth_settings cfg
            where s.user_id = u.id
              and s.created_at > now() - make_interval(hours => cfg.session_max_hours)
              and (s.not_after is null or s.not_after > now())
        ),
        'is_operator', exists (select 1 from private.operators o where o.user_id = u.id and o.active)
    )
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.id = p_user_id
$$;

revoke execute on function
    private.require_operator(),
    private.log_operator(text, uuid, uuid, jsonb),
    private.require_other_account(uuid),
    private.ensure_account(text, text, text),
    private.account_summary(uuid)
from public, anon, authenticated;

-- The console's functions -------------------------------------------------------------------------

-- Is the caller an operator? Asked after the password, before the code: no second-factor check here,
-- on purpose (000_catalog_safety.sql lists it next to my_access).
create function privileged.is_operator() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (select 1 from private.operators o where o.user_id = auth.uid() and o.active)
$$;

-- Who is signed in to the console. OPERATOR_REQUIRED for anyone else: the console then signs out.
create function privileged.operator_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    return (
        select jsonb_build_object('user_id', u.id, 'email', u.email, 'full_name', p.full_name)
        from auth.users u left join public.profiles p on p.id = u.id
        where u.id = auth.uid()
    );
end
$$;

create function privileged.operator_organizations() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', o.id,
            'name', o.name,
            'country_code', o.country_code,
            'created_at', o.created_at,
            'members', (select count(*) from public.memberships m where m.organization_id = o.id and m.status = 'active'),
            'disabled', (select count(*) from public.memberships m where m.organization_id = o.id and m.status <> 'active'),
            'without_mfa', (
                select count(*) from public.memberships m
                where m.organization_id = o.id and m.status = 'active'
                  and not exists (
                      select 1 from auth.mfa_factors f
                      where f.user_id = m.user_id and f.factor_type = 'totp' and f.status = 'verified'
                  )
            ),
            'admins', (
                select coalesce(jsonb_agg(u.email order by u.email), '[]'::jsonb)
                from public.memberships m join auth.users u on u.id = m.user_id
                where m.organization_id = o.id and m.role = 'admin' and m.status = 'active'
            ),
            'last_sign_in_at', (
                select max(u.last_sign_in_at)
                from public.memberships m join auth.users u on u.id = m.user_id
                where m.organization_id = o.id
            )
        ) order by o.name)
        from public.organizations o
    ), '[]'::jsonb);
end
$$;

-- A new organization (its practice catalogue comes with it) and its first admin.
create function privileged.operator_create_organization(
    p_name text, p_country_code text, p_admin_email text, p_admin_name text, p_temporary_password text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_name text := btrim(p_name);
    v_country text := upper(btrim(coalesce(p_country_code, 'CA')));
    v_organization_id uuid;
    v_account record;
begin
    perform private.require_mfa();
    perform private.require_operator();
    if v_name is null or v_name = '' then
        raise exception 'the organization needs a name' using errcode = '22023';
    end if;
    if exists (select 1 from public.organizations o where lower(o.name) = lower(v_name)) then
        raise exception 'ORGANIZATION_EXISTS' using errcode = '23505';
    end if;

    insert into public.organizations (name, country_code) values (v_name, v_country) returning id into v_organization_id;
    select * into v_account from private.ensure_account(p_admin_email, p_admin_name, p_temporary_password);
    insert into public.memberships (organization_id, user_id, role) values (v_organization_id, v_account.o_user_id, 'admin');

    perform private.log_operator('organization.created', v_organization_id, v_account.o_user_id,
        jsonb_build_object('country_code', v_country, 'created_account', v_account.o_created,
                           'temporary_password', v_account.o_created and p_temporary_password is not null));

    return jsonb_build_object('organization_id', v_organization_id, 'user_id', v_account.o_user_id, 'created_account', v_account.o_created);
end
$$;

create function privileged.operator_update_organization(p_organization_id uuid, p_name text, p_country_code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_before public.organizations;
    v_name text := btrim(p_name);
    v_country text := upper(btrim(p_country_code));
begin
    perform private.require_mfa();
    perform private.require_operator();
    select * into v_before from public.organizations o where o.id = p_organization_id;
    if not found then
        raise exception 'ORGANIZATION_NOT_FOUND' using errcode = 'P0002';
    end if;
    if exists (select 1 from public.organizations o where lower(o.name) = lower(v_name) and o.id <> p_organization_id) then
        raise exception 'ORGANIZATION_EXISTS' using errcode = '23505';
    end if;

    update public.organizations
    set name = coalesce(nullif(v_name, ''), name), country_code = coalesce(nullif(v_country, ''), country_code)
    where id = p_organization_id;

    perform private.log_operator('organization.updated', p_organization_id, null,
        jsonb_build_object('name', jsonb_build_array(v_before.name, coalesce(nullif(v_name, ''), v_before.name)),
                           'country_code', jsonb_build_array(v_before.country_code, coalesce(nullif(v_country, ''), v_before.country_code))));
    return jsonb_build_object('organization_id', p_organization_id);
end
$$;

-- Accounts: one line per membership; an account without one (an operator, a sign-up) gets one line
-- with no organization, unless the list is for a given organization. At most 500 lines.
create function privileged.operator_accounts(p_organization_id uuid default null, p_search text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
    perform private.require_mfa();
    perform private.require_operator();
    return coalesce((
        select jsonb_agg(line order by line ->> 'organization_name' nulls last, coalesce(line ->> 'full_name', line ->> 'email'))
        from (
            select private.account_summary(u.id) || jsonb_build_object(
                'membership_id', m.id,
                'organization_id', m.organization_id,
                'organization_name', o.name,
                'role', m.role,
                'status', m.status,
                'partner_name', pa.name
            ) as line
            from auth.users u
            left join public.memberships m on m.user_id = u.id
            left join public.organizations o on o.id = m.organization_id
            left join public.partners pa on pa.id = m.partner_id
            left join public.profiles p on p.id = u.id
            where (p_organization_id is null or m.organization_id = p_organization_id)
              and (v_search is null
                   or u.email ilike '%' || v_search || '%'
                   or coalesce(p.full_name, '') ilike '%' || v_search || '%'
                   or coalesce(o.name, '') ilike '%' || v_search || '%'
                   or u.id::text = v_search)
            order by o.name nulls last, coalesce(p.full_name, u.email)
            limit 500
        ) lines
    ), '[]'::jsonb);
end
$$;

-- One account in full: its memberships, authenticators (never their secret), sessions and journal.
create function privileged.operator_account(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    if not exists (select 1 from auth.users u where u.id = p_user_id) then
        raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
    end if;
    return private.account_summary(p_user_id) || jsonb_build_object(
        'email_confirmed_at', (select u.email_confirmed_at from auth.users u where u.id = p_user_id),
        'banned_until', (select u.banned_until from auth.users u where u.id = p_user_id),
        'memberships', coalesce((
            select jsonb_agg(jsonb_build_object(
                'membership_id', m.id, 'organization_id', m.organization_id, 'organization_name', o.name,
                'role', m.role, 'status', m.status, 'partner_name', pa.name, 'created_at', m.created_at
            ) order by o.name)
            from public.memberships m
            join public.organizations o on o.id = m.organization_id
            left join public.partners pa on pa.id = m.partner_id
            where m.user_id = p_user_id
        ), '[]'::jsonb),
        'factors', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', f.id, 'friendly_name', f.friendly_name, 'factor_type', f.factor_type, 'status', f.status,
                'created_at', f.created_at, 'last_challenged_at', f.last_challenged_at
            ) order by f.created_at)
            from auth.mfa_factors f where f.user_id = p_user_id
        ), '[]'::jsonb),
        'sessions', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', s.id, 'created_at', s.created_at, 'refreshed_at', s.refreshed_at, 'aal', s.aal,
                'user_agent', s.user_agent, 'ip', host(s.ip),
                'expired', s.created_at <= now() - make_interval(hours => cfg.session_max_hours)
                           or coalesce(s.not_after <= now(), false)
            ) order by s.created_at desc)
            from auth.sessions s cross join private.auth_settings cfg
            where s.user_id = p_user_id
        ), '[]'::jsonb),
        'log', coalesce((
            select jsonb_agg(to_jsonb(l) order by l.created_at desc, l.id desc)
            from (
                select l.* from private.operator_log l where l.user_id = p_user_id
                order by l.created_at desc, l.id desc limit 50
            ) l
        ), '[]'::jsonb)
    );
end
$$;

-- A member added by an operator (a second admin, someone the organization's admin cannot reach).
-- Partner users are added from the partner's page in the app, which ties them to their partner.
create function privileged.operator_add_member(
    p_organization_id uuid, p_email text, p_full_name text, p_role text, p_temporary_password text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_account record;
    v_existing public.memberships;
begin
    perform private.require_mfa();
    perform private.require_operator();
    if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
        raise exception 'ORGANIZATION_NOT_FOUND' using errcode = 'P0002';
    end if;
    if p_role is null or p_role not in ('admin', 'manager', 'advisor', 'viewer') then
        raise exception 'invalid role' using errcode = '22023';
    end if;

    select * into v_account from private.ensure_account(p_email, p_full_name, p_temporary_password);
    select * into v_existing from public.memberships m
    where m.organization_id = p_organization_id and m.user_id = v_account.o_user_id;
    if found and v_existing.role = 'partner' then
        raise exception 'PARTNER_MEMBERSHIP' using errcode = '22023', hint = 'This account is a partner user of this organization.';
    end if;

    insert into public.memberships (organization_id, user_id, role)
    values (p_organization_id, v_account.o_user_id, p_role)
    on conflict (organization_id, user_id) do update set role = excluded.role, status = 'active';

    perform private.log_operator('member.added', p_organization_id, v_account.o_user_id,
        jsonb_build_object('role', p_role, 'created_account', v_account.o_created,
                           'temporary_password', v_account.o_created and p_temporary_password is not null));

    return jsonb_build_object('user_id', v_account.o_user_id, 'created_account', v_account.o_created);
end
$$;

-- A role or a status (active, disabled). The organization keeps one active admin (keep_one_admin);
-- a partner user's role stays partner.
create function privileged.operator_update_member(
    p_organization_id uuid, p_user_id uuid, p_role text default null, p_status text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_before public.memberships;
    v_role text;
    v_status text;
begin
    perform private.require_mfa();
    perform private.require_operator();
    select * into v_before from public.memberships m where m.organization_id = p_organization_id and m.user_id = p_user_id;
    if not found then
        raise exception 'MEMBERSHIP_NOT_FOUND' using errcode = 'P0002';
    end if;
    v_role := coalesce(p_role, v_before.role);
    v_status := coalesce(p_status, v_before.status);
    if v_status not in ('active', 'disabled') then
        raise exception 'invalid status' using errcode = '22023';
    end if;
    if v_role is distinct from v_before.role and (v_before.role = 'partner' or v_role not in ('admin', 'manager', 'advisor', 'viewer')) then
        raise exception 'invalid role' using errcode = '22023';
    end if;
    if v_role = v_before.role and v_status = v_before.status then
        return jsonb_build_object('changed', false);
    end if;

    update public.memberships set role = v_role, status = v_status where id = v_before.id;

    perform private.log_operator('member.updated', p_organization_id, p_user_id,
        jsonb_build_object('role', jsonb_build_array(v_before.role, v_role), 'status', jsonb_build_array(v_before.status, v_status)));
    return jsonb_build_object('changed', true);
end
$$;

-- A lost or new phone: the authenticator goes, and so do the sessions (on a lost phone, nobody can
-- vouch for them). At the next sign-in the app asks for the password, then has the person set up
-- the new phone. Also written to the history of each organization the account belongs to.
create function privileged.operator_reset_mfa(p_user_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_factors integer;
    v_sessions integer;
    v_membership public.memberships;
begin
    perform private.require_mfa();
    perform private.require_operator();
    perform private.require_other_account(p_user_id);

    delete from auth.mfa_factors where user_id = p_user_id;
    get diagnostics v_factors = row_count;
    delete from auth.sessions where user_id = p_user_id;
    get diagnostics v_sessions = row_count;
    delete from auth.refresh_tokens where user_id = p_user_id::text;

    for v_membership in select * from public.memberships m where m.user_id = p_user_id loop
        insert into public.audit_log (
            organization_id, table_name, record_id, action, changed_fields, old_data, new_data, actor_id, actor_email
        ) values (
            v_membership.organization_id, 'memberships', v_membership.id, 'update', array['second_factor'],
            jsonb_build_object('user_id', p_user_id, 'role', v_membership.role, 'second_factor', v_factors > 0),
            jsonb_build_object('user_id', p_user_id, 'role', v_membership.role, 'second_factor', false),
            auth.uid(), (select u.email from auth.users u where u.id = auth.uid())
        );
    end loop;

    perform private.log_operator('mfa.reset', null, p_user_id,
        jsonb_build_object('removed_factors', v_factors, 'revoked_sessions', v_sessions));
    return jsonb_build_object('removed_factors', v_factors, 'revoked_sessions', v_sessions);
end
$$;

-- Signs the account out everywhere (a shared or stolen computer). Its password and authenticator stay.
create function privileged.operator_end_sessions(p_user_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_sessions integer;
begin
    perform private.require_mfa();
    perform private.require_operator();
    perform private.require_other_account(p_user_id);

    delete from auth.sessions where user_id = p_user_id;
    get diagnostics v_sessions = row_count;
    delete from auth.refresh_tokens where user_id = p_user_id::text;

    perform private.log_operator('sessions.ended', null, p_user_id, jsonb_build_object('revoked_sessions', v_sessions));
    return jsonb_build_object('revoked_sessions', v_sessions);
end
$$;

-- A temporary password (no e-mail needed): the person chooses their own at the next sign-in. Every
-- session ends. The authenticator stays: the code is still asked.
create function privileged.operator_set_temporary_password(p_user_id uuid, p_temporary_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    perform private.require_other_account(p_user_id);
    perform private.check_temporary_password(p_temporary_password);
    perform private.set_temporary_password(p_user_id, p_temporary_password);
    perform private.log_operator('password.temporary', null, p_user_id);
    return jsonb_build_object('user_id', p_user_id);
end
$$;

-- The console has just sent Supabase Auth's "forgot password" e-mail (which the database never
-- sees): the journal keeps it, with the address it went to.
create function privileged.operator_password_email_sent(p_user_id uuid, p_redirect_to text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    perform private.require_other_account(p_user_id);
    perform private.log_operator('password.email', null, p_user_id,
        jsonb_build_object('email', (select u.email from auth.users u where u.id = p_user_id), 'redirect_to', p_redirect_to));
    return jsonb_build_object('user_id', p_user_id);
end
$$;

-- The journal, newest first, for one account, one organization or everything (at most 500 lines).
create function privileged.operator_log(p_user_id uuid default null, p_organization_id uuid default null, p_limit integer default 200)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    return coalesce((
        select jsonb_agg(to_jsonb(l) order by l.created_at desc, l.id desc)
        from (
            select l.* from private.operator_log l
            where (p_user_id is null or l.user_id = p_user_id)
              and (p_organization_id is null
                   or l.organization_id = p_organization_id
                   or l.user_id in (select m.user_id from public.memberships m where m.organization_id = p_organization_id))
            order by l.created_at desc, l.id desc
            limit least(greatest(coalesce(p_limit, 200), 1), 500)
        ) l
    ), '[]'::jsonb);
end
$$;

revoke execute on all functions in schema privileged from public, anon;
grant execute on function
    privileged.is_operator(),
    privileged.operator_me(),
    privileged.operator_organizations(),
    privileged.operator_create_organization(text, text, text, text, text),
    privileged.operator_update_organization(uuid, text, text),
    privileged.operator_accounts(uuid, text),
    privileged.operator_account(uuid),
    privileged.operator_add_member(uuid, text, text, text, text),
    privileged.operator_update_member(uuid, uuid, text, text),
    privileged.operator_reset_mfa(uuid),
    privileged.operator_end_sessions(uuid),
    privileged.operator_set_temporary_password(uuid, text),
    privileged.operator_password_email_sent(uuid, text),
    privileged.operator_log(uuid, uuid, integer)
to authenticated;

-- The doors in public (see 20261126150000) ----------------------------------------------------------

create function public.is_operator() returns boolean
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.is_operator();
end;

create function public.operator_me() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_me();
end;

create function public.operator_organizations() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_organizations();
end;

create function public.operator_create_organization(
    p_name text, p_country_code text, p_admin_email text, p_admin_name text, p_temporary_password text default null
) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_create_organization(p_name, p_country_code, p_admin_email, p_admin_name, p_temporary_password);
end;

create function public.operator_update_organization(p_organization_id uuid, p_name text, p_country_code text) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_update_organization(p_organization_id, p_name, p_country_code);
end;

create function public.operator_accounts(p_organization_id uuid default null, p_search text default null) returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_accounts(p_organization_id, p_search);
end;

create function public.operator_account(p_user_id uuid) returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_account(p_user_id);
end;

create function public.operator_add_member(
    p_organization_id uuid, p_email text, p_full_name text, p_role text, p_temporary_password text default null
) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_add_member(p_organization_id, p_email, p_full_name, p_role, p_temporary_password);
end;

create function public.operator_update_member(
    p_organization_id uuid, p_user_id uuid, p_role text default null, p_status text default null
) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_update_member(p_organization_id, p_user_id, p_role, p_status);
end;

create function public.operator_reset_mfa(p_user_id uuid) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_reset_mfa(p_user_id);
end;

create function public.operator_end_sessions(p_user_id uuid) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_end_sessions(p_user_id);
end;

create function public.operator_set_temporary_password(p_user_id uuid, p_temporary_password text) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_set_temporary_password(p_user_id, p_temporary_password);
end;

create function public.operator_password_email_sent(p_user_id uuid, p_redirect_to text default null) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_password_email_sent(p_user_id, p_redirect_to);
end;

create function public.operator_log(p_user_id uuid default null, p_organization_id uuid default null, p_limit integer default 200)
returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_log(p_user_id, p_organization_id, p_limit);
end;

revoke execute on function
    public.is_operator(),
    public.operator_me(),
    public.operator_organizations(),
    public.operator_create_organization(text, text, text, text, text),
    public.operator_update_organization(uuid, text, text),
    public.operator_accounts(uuid, text),
    public.operator_account(uuid),
    public.operator_add_member(uuid, text, text, text, text),
    public.operator_update_member(uuid, uuid, text, text),
    public.operator_reset_mfa(uuid),
    public.operator_end_sessions(uuid),
    public.operator_set_temporary_password(uuid, text),
    public.operator_password_email_sent(uuid, text),
    public.operator_log(uuid, uuid, integer)
from public, anon;
grant execute on function
    public.is_operator(),
    public.operator_me(),
    public.operator_organizations(),
    public.operator_create_organization(text, text, text, text, text),
    public.operator_update_organization(uuid, text, text),
    public.operator_accounts(uuid, text),
    public.operator_account(uuid),
    public.operator_add_member(uuid, text, text, text, text),
    public.operator_update_member(uuid, uuid, text, text),
    public.operator_reset_mfa(uuid),
    public.operator_end_sessions(uuid),
    public.operator_set_temporary_password(uuid, text),
    public.operator_password_email_sent(uuid, text),
    public.operator_log(uuid, uuid, integer)
to authenticated;
