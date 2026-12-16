-- The first run, the organization's name and logo, and the sign-in settings,
-- all from the operator console (console/).
--
-- First run. A new installation has no organization and no console account.
-- This migration then leaves a one-time setup code in private.setup, which the
-- person installing the platform reads with SQL (Supabase Studio's SQL editor,
-- or psql):
--     select code from private.setup;
-- The console finds nothing set up (platform_identity) and opens its setup
-- screen: the code, the console account (e-mail, name, password), the
-- organization's name, country and logo, and whether the platform asks for the
-- authenticator's code. setup_platform() checks the code, creates all of it at
-- once and spends the code. The platform's sign-in page says to open the
-- console until then. A stranger who finds the site first cannot claim it: the
-- code has 20 characters drawn from 32 (100 bits) and is never shown anywhere
-- but in the database. A new code, as long as nothing is set up:
--     select private.new_setup_code();
--
-- The console account runs the platform from outside the organization (as
-- since 20261130140000): it is no member, and the platform's admins cannot
-- touch it. Right after the setup, the console asks for the platform's first
-- admin.
--
-- Two functions answer before anyone signs in, the only ones (listed in
-- supabase/tests/000_catalog_safety.sql):
--   * platform_identity(): is the platform set up, the organization's name and
--     its logo, for the sign-in pages of the platform and the console. Nothing
--     else.
--   * setup_platform(): the first run above; refused once anything is set up.
--
-- The logo is kept in the database (private.organization_logo): the sign-in
-- page shows it before anyone signs in, which the private bucket's files do
-- not allow. PNG, JPEG or WebP only (read from the file's own first bytes,
-- whatever it claims to be), 200 KB at most: the console shrinks it first.
--
-- The console then changes, each change in its journal (operator_log) and in
-- the organization's history (audit_log):
--   * the organization's name and country (operator_update_organization; the
--     history row comes from the organizations trigger);
--   * its logo (operator_set_logo; the history keeps the type, size and
--     fingerprint of each image, never the image itself);
--   * the sign-in settings of private.auth_settings: the authenticator's code
--     on or off, the session's length and idle time (operator_set_auth_settings).
--
-- A new installation asks for the code (second_factor_required = true); the
-- setup screen offers to turn it off. An installation already set up keeps its
-- setting.
--
-- Checked by supabase/tests/034_first_run_console.sql.

-- The setup code ------------------------------------------------------------------------------------

create table private.setup (
    singleton boolean primary key default true check (singleton),
    code text not null,
    created_at timestamptz not null default now()
);

comment on table private.setup is
    'The one-time code of the console''s first-run setup. Read it with: select code from private.setup; spent by the setup.';

create function private.new_setup_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
    -- Crockford's base 32: no I, L, O, U to misread. 256 is a multiple of 32, so each letter is as likely.
    v_alphabet constant text := 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';
    v_bytes bytea := extensions.gen_random_bytes(20);
    v_code text := '';
begin
    if exists (select 1 from public.organizations) then
        raise exception 'the platform is already set up: a setup code is only for a new installation' using errcode = '55000';
    end if;
    for i in 0..19 loop
        v_code := v_code || substr(v_alphabet, get_byte(v_bytes, i) % 32 + 1, 1);
        if i % 4 = 3 and i < 19 then
            v_code := v_code || '-';
        end if;
    end loop;
    insert into private.setup (code) values (v_code)
    on conflict (singleton) do update set code = excluded.code, created_at = now();
    return v_code;
end
$$;

-- The code as typed: letters and digits only, in capitals, I and L read as 1 and O as 0 (Crockford).
create function private.normalize_setup_code(p_code text) returns text
language sql immutable set search_path = '' as $$
    select translate(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'ILO', '110')
$$;

-- The logo ------------------------------------------------------------------------------------------

create table private.organization_logo (
    organization_id uuid primary key references public.organizations (id) on delete cascade,
    mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
    data bytea not null check (octet_length(data) between 1 and 204800),
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users (id) on delete set null
);

comment on table private.organization_logo is
    'The organization''s logo, shown on the sign-in page (platform_identity). Set from the console.';

-- What the file is, from its first bytes: PNG, JPEG, WebP, or nothing we take.
create function private.image_type(p_data bytea) returns text
language sql immutable set search_path = '' as $$
    select case
        when substring(p_data from 1 for 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
        when substring(p_data from 1 for 3) = '\xffd8ff'::bytea then 'image/jpeg'
        when substring(p_data from 1 for 4) = '\x52494646'::bytea and substring(p_data from 9 for 4) = '\x57454250'::bytea then 'image/webp'
    end
$$;

create function private.logo_data_url(p_organization_id uuid) returns text
language sql stable set search_path = '' as $$
    select 'data:' || l.mime_type || ';base64,' || translate(encode(l.data, 'base64'), E'\n', '')
    from private.organization_logo l where l.organization_id = p_organization_id
$$;

-- What the history keeps of a logo: never the image.
create function private.logo_trace(p_logo private.organization_logo) returns jsonb
language sql immutable set search_path = '' as $$
    select case when p_logo.data is null then null else jsonb_build_object(
        'logo', jsonb_build_object('type', p_logo.mime_type, 'bytes', octet_length(p_logo.data), 'sha256', encode(sha256(p_logo.data), 'hex'))
    ) end
$$;

-- Sets (base64, a data: URL accepted) or removes (null, '') the logo, with a row in the history.
-- Answers whether anything changed.
create function private.store_logo(p_organization_id uuid, p_logo text, p_actor_id uuid) returns boolean
language plpgsql volatile set search_path = '' as $$
declare
    v_before private.organization_logo;
    v_after private.organization_logo;
    v_data bytea;
    v_type text;
begin
    select * into v_before from private.organization_logo l where l.organization_id = p_organization_id for update;

    if nullif(btrim(coalesce(p_logo, '')), '') is null then
        if v_before.organization_id is null then
            return false;
        end if;
        delete from private.organization_logo where organization_id = p_organization_id;
    else
        begin
            v_data := decode(regexp_replace(btrim(p_logo), '^data:[^,]*,', ''), 'base64');
        exception when others then
            raise exception 'invalid image' using errcode = '22023', hint = 'A PNG, JPEG or WebP image, in base64.';
        end;
        v_type := private.image_type(v_data);
        if v_type is null then
            raise exception 'invalid image' using errcode = '22023', hint = 'A PNG, JPEG or WebP image, in base64.';
        end if;
        if octet_length(v_data) > 204800 then
            raise exception 'the image is too large' using errcode = '22023', hint = '200 KB at most.';
        end if;
        if v_before.data = v_data then
            return false;
        end if;
        insert into private.organization_logo (organization_id, mime_type, data, updated_at, updated_by)
        values (p_organization_id, v_type, v_data, now(), p_actor_id)
        on conflict (organization_id) do update
            set mime_type = excluded.mime_type, data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by
        returning * into v_after;
    end if;

    insert into public.audit_log (organization_id, table_name, record_id, action, changed_fields, old_data, new_data, actor_id, actor_email)
    values (
        p_organization_id, 'organization_logo', p_organization_id,
        case when v_before.organization_id is null then 'insert' when v_after.organization_id is null then 'delete' else 'update' end,
        array['logo'], private.logo_trace(v_before), private.logo_trace(v_after),
        p_actor_id, (select u.email from auth.users u where u.id = p_actor_id)
    );
    return true;
end
$$;

-- The sign-in settings as the console shows them, with how many active members have no authenticator.
create function private.auth_settings_summary() returns jsonb
language sql stable set search_path = '' as $$
    select jsonb_build_object(
        'second_factor_required', cfg.second_factor_required,
        'session_max_hours', cfg.session_max_hours,
        'idle_minutes', cfg.idle_minutes,
        'updated_at', cfg.updated_at,
        'members_without_mfa', (
            select count(*) from public.memberships m
            where m.organization_id = private.the_organization() and m.status = 'active'
              and not exists (
                  select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.factor_type = 'totp' and f.status = 'verified'
              )
        )
    )
    from private.auth_settings cfg
$$;

revoke execute on function
    private.new_setup_code(),
    private.normalize_setup_code(text),
    private.image_type(bytea),
    private.logo_data_url(uuid),
    private.logo_trace(private.organization_logo),
    private.store_logo(uuid, text, uuid),
    private.auth_settings_summary()
from public, anon, authenticated;

comment on table private.operators is
    'Who may use the operator console. The first one is made by the console''s first run (setup_platform); active = false takes the console away at once.';

-- The journal knows the new actions.
alter table private.operator_log drop constraint operator_log_action_check;
alter table private.operator_log add constraint operator_log_action_check check (action in (
    'organization.created', 'organization.updated', 'member.added', 'member.updated',
    'mfa.reset', 'sessions.ended', 'password.temporary', 'password.email',
    'release.updated', 'setup.completed', 'settings.updated'
));

-- Before anyone signs in -------------------------------------------------------------------------

-- Is the platform set up, and the organization's name and logo. Nothing else, to anyone.
create function privileged.platform_identity() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'configured', o.id is not null,
        'name', o.name,
        'logo', private.logo_data_url(o.id)
    )
    from (select 1) one
    left join public.organizations o on o.id = private.the_organization()
$$;

-- The first run: the console account, the organization, its logo, the second factor; the code is spent.
create function privileged.setup_platform(
    p_code text,
    p_email text,
    p_full_name text,
    p_password text,
    p_organization_name text,
    p_country_code text default 'CA',
    p_logo text default null,
    p_second_factor_required boolean default true
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_code text;
    v_name text := btrim(coalesce(p_organization_name, ''));
    v_country text := upper(btrim(coalesce(p_country_code, 'CA')));
    v_account record;
    v_organization_id uuid;
begin
    -- One setup at a time: a second one waits here, then finds the platform set up.
    select s.code into v_code from private.setup s for update;
    if exists (select 1 from public.organizations) then
        raise exception 'ALREADY_SET_UP' using errcode = '42501', hint = 'The platform is set up: sign in to the console.';
    end if;
    if v_code is null or private.normalize_setup_code(p_code) <> private.normalize_setup_code(v_code) then
        raise exception 'SETUP_CODE_INVALID' using errcode = '42501', hint = 'Read it with: select code from private.setup;';
    end if;
    if v_name = '' or length(v_name) > 200 then
        raise exception 'the organization needs a name' using errcode = '22023';
    end if;
    if v_country !~ '^[A-Z]{2}$' then
        raise exception 'invalid country' using errcode = '22023';
    end if;
    if p_password is null or length(p_password) < 12 then
        raise exception 'a password needs at least 12 characters' using errcode = '22023';
    end if;
    if p_second_factor_required is null then
        raise exception 'say whether the platform asks for the code' using errcode = '22023';
    end if;
    if exists (select 1 from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, '')))) then
        raise exception 'ACCOUNT_EXISTS' using errcode = '23505', hint = 'Use an address that has no account yet.';
    end if;

    -- The console account: confirmed, with the password chosen here. Its authenticator is set up at
    -- its first sign-in to the console, which always asks for the code.
    select * into v_account from private.ensure_account(p_email, p_full_name, null);
    update auth.users
    set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
    where id = v_account.o_user_id;
    insert into private.operators (user_id, created_by) values (v_account.o_user_id, v_account.o_user_id);

    insert into public.organizations (name, country_code) values (v_name, v_country) returning id into v_organization_id;
    perform private.store_logo(v_organization_id, p_logo, v_account.o_user_id);
    update private.auth_settings set second_factor_required = p_second_factor_required where singleton;
    delete from private.setup where singleton;

    insert into private.operator_log (actor_id, actor_email, action, organization_id, organization_name, user_id, user_email, details)
    select u.id, u.email, 'setup.completed', v_organization_id, v_name, u.id, u.email,
           jsonb_build_object('country_code', v_country, 'logo', nullif(btrim(coalesce(p_logo, '')), '') is not null,
                              'second_factor_required', p_second_factor_required)
    from auth.users u where u.id = v_account.o_user_id;

    return jsonb_build_object('user_id', v_account.o_user_id, 'organization_id', v_organization_id);
end
$$;

-- The console ---------------------------------------------------------------------------------------

-- The organization as the console shows it.
create function privileged.operator_organization() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    v_organization_id uuid;
begin
    perform private.require_mfa();
    perform private.require_operator();
    v_organization_id := private.the_organization();
    if v_organization_id is null then
        raise exception 'ORGANIZATION_NOT_FOUND' using errcode = 'P0002';
    end if;
    return (
        select jsonb_build_object(
            'name', o.name,
            'country_code', o.country_code,
            'created_at', o.created_at,
            'logo', private.logo_data_url(o.id),
            'logo_updated_at', (select l.updated_at from private.organization_logo l where l.organization_id = o.id),
            'members', (select count(*) from public.memberships m where m.organization_id = o.id and m.status = 'active'),
            'disabled', (select count(*) from public.memberships m where m.organization_id = o.id and m.status <> 'active'),
            'admins', (
                select count(*) from public.memberships m
                where m.organization_id = o.id and m.role = 'admin' and m.status = 'active'
            )
        )
        from public.organizations o where o.id = v_organization_id
    );
end
$$;

create function privileged.operator_update_organization(p_name text, p_country_code text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_before public.organizations;
    v_name text := btrim(coalesce(p_name, ''));
    v_country text := upper(btrim(coalesce(p_country_code, '')));
begin
    perform private.require_mfa();
    perform private.require_operator();
    select * into v_before from public.organizations o where o.id = private.the_organization() for update;
    if not found then
        raise exception 'ORGANIZATION_NOT_FOUND' using errcode = 'P0002';
    end if;
    if v_name = '' or length(v_name) > 200 then
        raise exception 'the organization needs a name' using errcode = '22023';
    end if;
    v_country := coalesce(nullif(v_country, ''), v_before.country_code);
    if v_country !~ '^[A-Z]{2}$' then
        raise exception 'invalid country' using errcode = '22023';
    end if;
    if v_name = v_before.name and v_country = v_before.country_code then
        return jsonb_build_object('changed', false);
    end if;

    -- The organizations trigger writes the history row (20261122233300).
    update public.organizations set name = v_name, country_code = v_country where id = v_before.id;
    perform private.log_operator('organization.updated', v_before.id, null,
        jsonb_build_object('name', jsonb_build_array(v_before.name, v_name), 'country_code', jsonb_build_array(v_before.country_code, v_country)));
    return jsonb_build_object('changed', true);
end
$$;

-- The logo: base64 (a data: URL accepted), or null to remove it.
create function privileged.operator_set_logo(p_logo text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_organization_id uuid;
    v_changed boolean;
begin
    perform private.require_mfa();
    perform private.require_operator();
    v_organization_id := private.the_organization();
    if v_organization_id is null then
        raise exception 'ORGANIZATION_NOT_FOUND' using errcode = 'P0002';
    end if;
    v_changed := private.store_logo(v_organization_id, p_logo, auth.uid());
    if v_changed then
        perform private.log_operator('organization.updated', v_organization_id, null,
            jsonb_build_object('logo', case when nullif(btrim(coalesce(p_logo, '')), '') is null then 'removed' else 'changed' end));
    end if;
    return jsonb_build_object('changed', v_changed, 'logo', private.logo_data_url(v_organization_id));
end
$$;

create function privileged.operator_auth_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    return private.auth_settings_summary();
end
$$;

-- The authenticator's code on or off, the session's length (hours) and idle time (minutes); null keeps.
-- Turned on, password-only sessions end at once (authz.session_ok), and the people who have no
-- authenticator set one up at their next sign-in.
create function privileged.operator_set_auth_settings(
    p_second_factor_required boolean default null,
    p_session_max_hours integer default null,
    p_idle_minutes integer default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_before private.auth_settings;
    v_after private.auth_settings;
    v_changed text[];
    v_organization_id uuid := private.the_organization();
begin
    perform private.require_mfa();
    perform private.require_operator();
    select * into v_before from private.auth_settings where singleton for update;
    v_after := v_before;
    v_after.second_factor_required := coalesce(p_second_factor_required, v_before.second_factor_required);
    v_after.session_max_hours := coalesce(p_session_max_hours, v_before.session_max_hours);
    v_after.idle_minutes := coalesce(p_idle_minutes, v_before.idle_minutes);

    if v_after.session_max_hours not between 1 and 168 then
        raise exception 'invalid session length' using errcode = '22023', hint = 'From 1 to 168 hours.';
    end if;
    if v_after.idle_minutes not between 5 and 10080 then
        raise exception 'invalid idle time' using errcode = '22023', hint = 'From 5 minutes to 7 days.';
    end if;
    if v_after.idle_minutes > v_after.session_max_hours * 60 then
        raise exception 'the idle time is longer than the session' using errcode = '22023';
    end if;

    v_changed := array_remove(array[
        case when v_after.second_factor_required <> v_before.second_factor_required then 'second_factor_required' end,
        case when v_after.session_max_hours <> v_before.session_max_hours then 'session_max_hours' end,
        case when v_after.idle_minutes <> v_before.idle_minutes then 'idle_minutes' end
    ], null);
    if cardinality(v_changed) = 0 then
        return private.auth_settings_summary() || jsonb_build_object('changed', false);
    end if;

    update private.auth_settings
    set second_factor_required = v_after.second_factor_required,
        session_max_hours = v_after.session_max_hours,
        idle_minutes = v_after.idle_minutes
    where singleton;

    if v_organization_id is not null then
        insert into public.audit_log (organization_id, table_name, record_id, action, changed_fields, old_data, new_data, actor_id, actor_email)
        values (
            v_organization_id, 'auth_settings', v_organization_id, 'update', v_changed,
            jsonb_build_object('second_factor_required', v_before.second_factor_required,
                               'session_max_hours', v_before.session_max_hours, 'idle_minutes', v_before.idle_minutes),
            jsonb_build_object('second_factor_required', v_after.second_factor_required,
                               'session_max_hours', v_after.session_max_hours, 'idle_minutes', v_after.idle_minutes),
            auth.uid(), (select u.email from auth.users u where u.id = auth.uid())
        );
    end if;

    perform private.log_operator('settings.updated', v_organization_id, null, jsonb_build_object(
        'second_factor_required', jsonb_build_array(v_before.second_factor_required, v_after.second_factor_required),
        'session_max_hours', jsonb_build_array(v_before.session_max_hours, v_after.session_max_hours),
        'idle_minutes', jsonb_build_array(v_before.idle_minutes, v_after.idle_minutes)));

    return private.auth_settings_summary() || jsonb_build_object('changed', true);
end
$$;

revoke execute on all functions in schema privileged from public, anon;
grant usage on schema privileged to anon;
grant execute on function privileged.platform_identity(), privileged.setup_platform(text, text, text, text, text, text, text, boolean)
to anon, authenticated;
grant execute on function
    privileged.operator_organization(),
    privileged.operator_update_organization(text, text),
    privileged.operator_set_logo(text),
    privileged.operator_auth_settings(),
    privileged.operator_set_auth_settings(boolean, integer, integer)
to authenticated;

-- The doors in public (see 20261126150000) ----------------------------------------------------------

create function public.platform_identity() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.platform_identity();
end;

create function public.setup_platform(
    p_code text,
    p_email text,
    p_full_name text,
    p_password text,
    p_organization_name text,
    p_country_code text default 'CA',
    p_logo text default null,
    p_second_factor_required boolean default true
) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.setup_platform(p_code, p_email, p_full_name, p_password, p_organization_name, p_country_code, p_logo, p_second_factor_required);
end;

create function public.operator_organization() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_organization();
end;

create function public.operator_update_organization(p_name text, p_country_code text default null) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_update_organization(p_name, p_country_code);
end;

create function public.operator_set_logo(p_logo text) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_set_logo(p_logo);
end;

create function public.operator_auth_settings() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_auth_settings();
end;

create function public.operator_set_auth_settings(
    p_second_factor_required boolean default null,
    p_session_max_hours integer default null,
    p_idle_minutes integer default null
) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_set_auth_settings(p_second_factor_required, p_session_max_hours, p_idle_minutes);
end;

revoke execute on function
    public.platform_identity(),
    public.setup_platform(text, text, text, text, text, text, text, boolean),
    public.operator_organization(),
    public.operator_update_organization(text, text),
    public.operator_set_logo(text),
    public.operator_auth_settings(),
    public.operator_set_auth_settings(boolean, integer, integer)
from public, anon;
grant execute on function public.platform_identity(), public.setup_platform(text, text, text, text, text, text, text, boolean)
to anon, authenticated;
grant execute on function
    public.operator_organization(),
    public.operator_update_organization(text, text),
    public.operator_set_logo(text),
    public.operator_auth_settings(),
    public.operator_set_auth_settings(boolean, integer, integer)
to authenticated;

-- A new installation: the code to claim it, and the second factor on until the setup says otherwise.
do $$
begin
    if not exists (select 1 from public.organizations) then
        perform private.new_setup_code();
        update private.auth_settings set second_factor_required = true where singleton;
    end if;
end
$$;
