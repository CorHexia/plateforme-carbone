-- One organization per installation.
--
-- Each installation of the platform serves one organization: the one that
-- installed it. organization_id stays on every table as an internal key (the
-- access rules, the history and every table use it), but the database now
-- refuses a second organization, and the paths that served several go:
--   * a trigger refuses an organization while another exists;
--   * the console's list and creation of organizations go
--     (operator_organizations, operator_create_organization, the
--     operator_update_organization that took an id);
--   * the console's account functions no longer take an organization:
--     operator_add_member, operator_update_member, operator_accounts and
--     operator_log work in the installation's one organization;
--   * the organization's name and country change in the console only, where
--     the change is written to the console's journal: the platform's admins
--     keep their say on the document-sharing default only.
--
-- The organization itself, its name and its logo are set up once, from the
-- console (20261214101000_first_run_console.sql).
--
-- The automated checks (supabase/tests) each build their own organizations in
-- a transaction that rolls back, some of them two, to prove that one never
-- sees the other. They lift the rule for their own transaction only:
--     set local plateforme.allow_extra_organizations = on;
-- and those that call the console's functions name the organization those
-- work in (private.the_organization() below). Only an SQL session can set
-- either: requests through the API cannot.
--
-- Checked by supabase/tests/033_single_organization.sql.

do $$
begin
    if (select count(*) from public.organizations) > 1 then
        raise exception 'this database holds % organizations: keep one before this migration', (select count(*) from public.organizations);
    end if;
end
$$;

-- The rule ---------------------------------------------------------------------------------------

create function private.one_organization() returns trigger
language plpgsql set search_path = '' as $$
begin
    if coalesce(current_setting('plateforme.allow_extra_organizations', true), '') = 'on' then
        return new;
    end if;
    -- Two inserts at the same moment: the second waits here, then sees the first.
    perform pg_advisory_xact_lock(hashtext('public.organizations: one organization'));
    if exists (select 1 from public.organizations o where o.id <> new.id) then
        raise exception 'ONE_ORGANIZATION' using errcode = '23505',
            hint = 'This installation serves one organization: rename it in the console instead.';
    end if;
    return new;
end
$$;

create trigger organizations_one before insert on public.organizations
    for each row execute function private.one_organization();

-- The installation's organization (null before the first-run setup). The checks that call the
-- console's functions point it at their own organization for their transaction, so that on an
-- installed platform they never touch the real one:
--     set local plateforme.test_organization = '<its id>';
create function private.the_organization() returns uuid
language sql stable set search_path = '' as $$
    select coalesce(
        (select o.id from public.organizations o where o.id = nullif(current_setting('plateforme.test_organization', true), '')::uuid),
        (select o.id from public.organizations o order by o.created_at, o.id limit 1)
    )
$$;

revoke execute on function private.one_organization(), private.the_organization() from public, anon, authenticated;

-- The name and the country change in the console only.
revoke update (name, country_code) on public.organizations from authenticated;

-- The console's organizations go -----------------------------------------------------------------

drop function public.operator_organizations();
drop function privileged.operator_organizations();
drop function public.operator_create_organization(text, text, text, text, text);
drop function privileged.operator_create_organization(text, text, text, text, text);
drop function public.operator_update_organization(uuid, text, text);
drop function privileged.operator_update_organization(uuid, text, text);

-- The console's accounts, in the one organization ------------------------------------------------
-- Same bodies as before (20261126180000, 20261130150000), the organization found here.

drop function public.operator_add_member(uuid, text, text, text, text);
drop function privileged.operator_add_member(uuid, text, text, text, text);
drop function public.operator_update_member(uuid, uuid, text, text);
drop function privileged.operator_update_member(uuid, uuid, text, text);
drop function public.operator_accounts(uuid, text);
drop function privileged.operator_accounts(uuid, text);
drop function public.operator_log(uuid, uuid, integer);
drop function privileged.operator_log(uuid, uuid, integer);

-- A member added by an operator. Partner users are added from the partner's page in the app,
-- which ties them to their partner.
create function privileged.operator_add_member(p_email text, p_full_name text, p_role text, p_temporary_password text default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_organization_id uuid;
    v_account record;
    v_existing public.memberships;
begin
    perform private.require_mfa();
    perform private.require_operator();
    v_organization_id := private.the_organization();
    if v_organization_id is null then
        raise exception 'ORGANIZATION_NOT_FOUND' using errcode = 'P0002';
    end if;
    if p_role is null or p_role not in ('admin', 'manager', 'advisor', 'viewer') then
        raise exception 'invalid role' using errcode = '22023';
    end if;

    select * into v_account from private.ensure_account(p_email, p_full_name, p_temporary_password);
    select * into v_existing from public.memberships m
    where m.organization_id = v_organization_id and m.user_id = v_account.o_user_id;
    if found and v_existing.role = 'partner' then
        raise exception 'PARTNER_MEMBERSHIP' using errcode = '22023', hint = 'This account is a partner user of this organization.';
    end if;

    insert into public.memberships (organization_id, user_id, role)
    values (v_organization_id, v_account.o_user_id, p_role)
    on conflict (organization_id, user_id) do update set role = excluded.role, status = 'active';

    if p_temporary_password is null then
        perform private.note_invitation(v_account.o_user_id, v_organization_id, null, null);
    end if;

    perform private.log_operator('member.added', v_organization_id, v_account.o_user_id,
        jsonb_build_object('role', p_role, 'created_account', v_account.o_created,
                           'temporary_password', v_account.o_created and p_temporary_password is not null));

    return jsonb_build_object('user_id', v_account.o_user_id, 'created_account', v_account.o_created);
end
$$;

-- A role or a status (active, disabled). The organization keeps one active admin (keep_one_admin);
-- a partner user's role stays partner.
create function privileged.operator_update_member(p_user_id uuid, p_role text default null, p_status text default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_before public.memberships;
    v_role text;
    v_status text;
begin
    perform private.require_mfa();
    perform private.require_operator();
    select * into v_before from public.memberships m where m.organization_id = private.the_organization() and m.user_id = p_user_id;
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

    perform private.log_operator('member.updated', v_before.organization_id, p_user_id,
        jsonb_build_object('role', jsonb_build_array(v_before.role, v_role), 'status', jsonb_build_array(v_before.status, v_status)));
    return jsonb_build_object('changed', true);
end
$$;

-- Every account, with its membership if it has one (an operator, a sign-up have none). At most 500.
create function privileged.operator_accounts(p_search text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
    perform private.require_mfa();
    perform private.require_operator();
    return coalesce((
        select jsonb_agg(line order by line ->> 'membership_id' is null, coalesce(line ->> 'full_name', line ->> 'email'))
        from (
            select private.account_summary(u.id) || jsonb_build_object(
                'membership_id', m.id,
                'role', m.role,
                'status', m.status,
                'partner_name', pa.name
            ) as line
            from auth.users u
            left join public.memberships m on m.user_id = u.id
            left join public.partners pa on pa.id = m.partner_id
            left join public.profiles p on p.id = u.id
            where v_search is null
               or u.email ilike '%' || v_search || '%'
               or coalesce(p.full_name, '') ilike '%' || v_search || '%'
               or coalesce(pa.name, '') ilike '%' || v_search || '%'
               or u.id::text = v_search
            order by m.id is null, coalesce(p.full_name, u.email)
            limit 500
        ) lines
    ), '[]'::jsonb);
end
$$;

-- The journal, newest first, for one account or everything (at most 500 lines).
create function privileged.operator_log(p_user_id uuid default null, p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    return coalesce((
        select jsonb_agg(to_jsonb(l) order by l.created_at desc, l.id desc)
        from (
            select l.* from private.operator_log l
            where p_user_id is null or l.user_id = p_user_id
            order by l.created_at desc, l.id desc
            limit least(greatest(coalesce(p_limit, 200), 1), 500)
        ) l
    ), '[]'::jsonb);
end
$$;

revoke execute on function
    privileged.operator_add_member(text, text, text, text),
    privileged.operator_update_member(uuid, text, text),
    privileged.operator_accounts(text),
    privileged.operator_log(uuid, integer)
from public, anon;
grant execute on function
    privileged.operator_add_member(text, text, text, text),
    privileged.operator_update_member(uuid, text, text),
    privileged.operator_accounts(text),
    privileged.operator_log(uuid, integer)
to authenticated;

-- The doors in public (see 20261126150000) ----------------------------------------------------------

create function public.operator_add_member(p_email text, p_full_name text, p_role text, p_temporary_password text default null)
returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_add_member(p_email, p_full_name, p_role, p_temporary_password);
end;

create function public.operator_update_member(p_user_id uuid, p_role text default null, p_status text default null)
returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_update_member(p_user_id, p_role, p_status);
end;

create function public.operator_accounts(p_search text default null) returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_accounts(p_search);
end;

create function public.operator_log(p_user_id uuid default null, p_limit integer default 200) returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_log(p_user_id, p_limit);
end;

revoke execute on function
    public.operator_add_member(text, text, text, text),
    public.operator_update_member(uuid, text, text),
    public.operator_accounts(text),
    public.operator_log(uuid, integer)
from public, anon;
grant execute on function
    public.operator_add_member(text, text, text, text),
    public.operator_update_member(uuid, text, text),
    public.operator_accounts(text),
    public.operator_log(uuid, integer)
to authenticated;
