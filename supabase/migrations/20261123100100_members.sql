-- Colleagues.
--
-- An admin adds a colleague with a temporary password: the account is created
-- here, already confirmed (no e-mail needed), and the app asks the person to
-- choose their own password at first sign-in. "Must change" is not a flag that
-- anyone can clear: it holds while the account's password hash is still the
-- temporary one, so it ends exactly when the person sets their own.

create table private.temporary_passwords (
    user_id uuid primary key references auth.users (id) on delete cascade,
    password_hash text not null,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now()
);

-- Names and e-mails next to memberships and assignments: PostgREST embeds
-- profiles through these keys.
alter table public.memberships
    add constraint memberships_profile_fkey
    foreign key (user_id) references public.profiles (id) on delete cascade;
alter table public.producer_assignments
    add constraint producer_assignments_profile_fkey
    foreign key (user_id) references public.profiles (id) on delete cascade;

create function private.check_temporary_password(p_password text) returns void
language plpgsql immutable set search_path = '' as $$
begin
    if p_password is null or length(p_password) < 10 then
        raise exception 'a temporary password needs at least 10 characters' using errcode = '22023';
    end if;
end
$$;

-- Sets the password, remembers it as temporary, and signs the account out everywhere.
create function private.set_temporary_password(p_user_id uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_hash text := extensions.crypt(p_password, extensions.gen_salt('bf', 10));
begin
    update auth.users set encrypted_password = v_hash, updated_at = now() where id = p_user_id;
    insert into private.temporary_passwords (user_id, password_hash, created_by)
    values (p_user_id, v_hash, auth.uid())
    on conflict (user_id) do update
        set password_hash = excluded.password_hash, created_by = excluded.created_by, created_at = now();
    delete from auth.sessions where user_id = p_user_id;
end
$$;

-- Adds a colleague to an organization. A new e-mail gets an account with the
-- temporary password; an existing account keeps its own password and only
-- gains the membership.
create function public.add_member(
    p_organization_id uuid,
    p_email text,
    p_full_name text,
    p_role text,
    p_temporary_password text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    v_email text := lower(btrim(p_email));
    v_full_name text := nullif(btrim(p_full_name), '');
    v_user_id uuid;
    v_created boolean := false;
begin
    if not p_organization_id = any (authz.orgs_with('members.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        raise exception 'invalid e-mail address' using errcode = '22023';
    end if;
    if p_role is null or p_role not in ('admin', 'manager', 'advisor', 'viewer') then
        raise exception 'invalid role' using errcode = '22023';
    end if;

    select u.id into v_user_id from auth.users u where lower(u.email) = v_email;

    if v_user_id is null then
        perform private.check_temporary_password(p_temporary_password);
        v_user_id := gen_random_uuid();

        -- GoTrue reads the token columns as strings: they must be '' rather than null.
        insert into auth.users (
            instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
            confirmation_token, recovery_token, email_change_token_new, email_change,
            email_change_token_current, phone_change, phone_change_token, reauthentication_token
        ) values (
            '00000000-0000-0000-0000-000000000000', v_user_id, 'authenticated', 'authenticated', v_email,
            '', now(),
            jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
            case when v_full_name is null then '{}'::jsonb else jsonb_build_object('full_name', v_full_name) end,
            now(), now(),
            '', '', '', '', '', '', '', ''
        );
        insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
        values (
            gen_random_uuid(), v_user_id, v_user_id::text, 'email',
            jsonb_build_object('sub', v_user_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
            now(), now()
        );

        perform private.set_temporary_password(v_user_id, p_temporary_password);
        v_created := true;
    end if;

    insert into public.memberships (organization_id, user_id, role)
    values (p_organization_id, v_user_id, p_role)
    on conflict (organization_id, user_id) do update set role = excluded.role, status = 'active';

    return jsonb_build_object('user_id', v_user_id, 'created', v_created);
end
$$;

-- Gives a member a new temporary password. Refused for an account that also
-- belongs to an organization the caller does not administer: an admin here
-- must not be able to take over someone's access elsewhere.
create function public.reset_member_password(
    p_organization_id uuid,
    p_user_id uuid,
    p_temporary_password text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
    if not p_organization_id = any (authz.orgs_with('members.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    if not exists (
        select 1 from public.memberships m
        where m.organization_id = p_organization_id and m.user_id = p_user_id
    ) then
        raise exception 'not a member of this organization' using errcode = '42501';
    end if;
    if exists (
        select 1 from public.memberships m
        where m.user_id = p_user_id and not m.organization_id = any (authz.orgs_with('members.manage'))
    ) then
        raise exception 'this account also belongs to another organization' using errcode = '42501';
    end if;

    perform private.check_temporary_password(p_temporary_password);
    perform private.set_temporary_password(p_user_id, p_temporary_password);
end
$$;

create function authz.must_change_password() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select 1
        from private.temporary_passwords t
        join auth.users u on u.id = t.user_id
        where t.user_id = auth.uid() and u.encrypted_password = t.password_hash
    )
$$;

create or replace function public.my_access() returns jsonb
language sql stable security invoker set search_path = '' as $$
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
                'permissions', (
                    select coalesce(jsonb_agg(rp.permission order by rp.permission), '[]'::jsonb)
                    from public.role_permissions rp where rp.role = m.role
                )
            ) order by o.name)
            from public.memberships m
            join public.organizations o on o.id = m.organization_id
            where m.user_id = auth.uid() and m.status = 'active'
        ), '[]'::jsonb)
    )
$$;

grant execute on function
    public.add_member(uuid, text, text, text, text),
    public.reset_member_password(uuid, uuid, text),
    authz.must_change_password()
to authenticated;
