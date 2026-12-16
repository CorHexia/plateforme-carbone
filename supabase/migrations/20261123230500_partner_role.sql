-- Partner users: people of a partner organization who follow, read-only, the
-- projects their organization takes part in.
--
-- A membership with the role "partner" names the partner it represents
-- (memberships.partner_id). Such a user reads:
--   the projects of that partner and the other partners of those projects;
--   the producers enrolled in them, with their farms and carbon assessments;
--   the farms' reduction practices filed under those projects, their yearly
--   follow-up, and the documents tied to them (files included).
-- Nothing else: no other producer, partner or project, and none of the
-- team's own material (colleagues, calendar, history, livestock, estimates,
-- the notes written on practices). Partner users change nothing.
--
-- What every other role sees of the organization as a whole (its team, its
-- calendar, all its partners and projects) now requires organization.read,
-- which every role but partner has.

alter table public.memberships drop constraint memberships_role_check;
alter table public.memberships add constraint memberships_role_check
    check (role in ('admin', 'manager', 'advisor', 'viewer', 'partner'));
alter table public.role_permissions drop constraint role_permissions_role_check;
alter table public.role_permissions add constraint role_permissions_role_check
    check (role in ('admin', 'manager', 'advisor', 'viewer', 'partner'));

insert into public.role_permissions (role, permission) values
    ('admin', 'organization.read'),
    ('manager', 'organization.read'),
    ('advisor', 'organization.read'),
    ('viewer', 'organization.read'),
    ('partner', 'projects.read_partner');

-- Which partner a partner user represents --------------------------------------------

alter table public.memberships
    add column partner_id uuid references public.partners (id) on delete restrict;
alter table public.memberships
    add constraint memberships_partner_check check ((role = 'partner') = (partner_id is not null));

create index memberships_partner_idx on public.memberships (partner_id) where partner_id is not null;

create function private.check_membership_partner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if new.partner_id is not null and not exists (
        select 1 from public.partners p where p.id = new.partner_id and p.organization_id = new.organization_id
    ) then
        raise exception 'partner not in this organization' using errcode = '23514';
    end if;
    return new;
end
$$;

create trigger memberships_partner before insert or update of partner_id, organization_id on public.memberships
    for each row execute function private.check_membership_partner();

grant insert (partner_id) on public.memberships to authenticated;
grant update (partner_id) on public.memberships to authenticated;

-- What a partner user may read ------------------------------------------------------------
-- Arrays, like the other helpers, so that a policy evaluates each once per
-- statement. For everyone else they are empty.

create function authz.partner_projects() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct pp.project_id), '{}')
    from public.memberships m
    join public.role_permissions rp on rp.role = m.role and rp.permission = 'projects.read_partner'
    join public.project_partners pp on pp.partner_id = m.partner_id and pp.organization_id = m.organization_id
    where m.user_id = auth.uid() and m.status = 'active'
$$;

-- The partner itself and its co-partners in those projects.
create function authz.partner_partners() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct partners.id), '{}')
    from (
        select m.partner_id as id
        from public.memberships m
        join public.role_permissions rp on rp.role = m.role and rp.permission = 'projects.read_partner'
        where m.user_id = auth.uid() and m.status = 'active'
        union
        select pp.partner_id from public.project_partners pp where pp.project_id = any (authz.partner_projects())
    ) as partners
$$;

create function authz.partner_producers() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct pr.producer_id), '{}')
    from public.project_producers pr
    where pr.project_id = any (authz.partner_projects())
$$;

create function authz.partner_practices() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(fp.id), '{}')
    from public.farm_practices fp
    where fp.project_id = any (authz.partner_projects())
$$;

create function authz.partner_documents() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(d.id), '{}')
    from public.documents d
    where d.farm_practice_id = any (authz.partner_practices())
$$;

revoke execute on function
    authz.partner_projects(), authz.partner_partners(), authz.partner_producers(),
    authz.partner_practices(), authz.partner_documents()
from public, anon;
grant execute on function
    authz.partner_projects(), authz.partner_partners(), authz.partner_producers(),
    authz.partner_practices(), authz.partner_documents()
to authenticated;

-- Partner users read their projects' data (added policies: permissive ones add up) ----------

create policy producers_select_partner on public.producers for select to authenticated
    using (id = any ((select authz.partner_producers())::uuid[]));
create policy farms_select_partner on public.farms for select to authenticated
    using (producer_id = any ((select authz.partner_producers())::uuid[]));
create policy project_producers_select_partner on public.project_producers for select to authenticated
    using (project_id = any ((select authz.partner_projects())::uuid[]));
create policy farm_practices_select_partner on public.farm_practices for select to authenticated
    using (project_id = any ((select authz.partner_projects())::uuid[]));
create policy farm_practice_years_select_partner on public.farm_practice_years for select to authenticated
    using (farm_practice_id = any ((select authz.partner_practices())::uuid[]));
create policy farm_carbon_assessments_select_partner on public.farm_carbon_assessments for select to authenticated
    using (producer_id = any ((select authz.partner_producers())::uuid[]));
create policy documents_select_partner on public.documents for select to authenticated
    using (farm_practice_id = any ((select authz.partner_practices())::uuid[]));
create policy document_versions_select_partner on public.document_versions for select to authenticated
    using (document_id = any ((select authz.partner_documents())::uuid[]));

-- The organization as a whole: organization.read, or a partner user's share ------------------

drop policy partners_select on public.partners;
create policy partners_select on public.partners for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    or id = any ((select authz.partner_partners())::uuid[])
);

drop policy projects_select on public.projects;
create policy projects_select on public.projects for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    or id = any ((select authz.partner_projects())::uuid[])
);

drop policy project_partners_select on public.project_partners;
create policy project_partners_select on public.project_partners for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    or project_id = any ((select authz.partner_projects())::uuid[])
);

-- One's own membership is always visible (the app reads the role from it).
drop policy memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    or user_id = (select auth.uid())
);

drop policy calendar_events_select on public.calendar_events;
create policy calendar_events_select on public.calendar_events for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));
drop policy calendar_event_members_select on public.calendar_event_members;
create policy calendar_event_members_select on public.calendar_event_members for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));

-- Colleagues' names and e-mails: only through a membership that reads the organization.
-- A partner user sees their own profile only; the team sees partner users.
create or replace function authz.colleague_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct other.user_id), '{}')
    from public.memberships mine
    join public.role_permissions rp on rp.role = mine.role and rp.permission = 'organization.read'
    join public.memberships other on other.organization_id = mine.organization_id
    where mine.user_id = auth.uid() and mine.status = 'active'
$$;

-- Files ----------------------------------------------------------------------------------------

-- Partner logos: the organization (organization.read) or the partner users who see that partner.
create or replace function authz.can_access_partner_object(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_partner_id uuid;
    v_organization_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) <> 5 or v_parts[2] <> 'partners' or v_parts[4] <> 'logo' then
        return false;
    end if;

    begin
        v_partner_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;

    select organization_id into v_organization_id from public.partners where id = v_partner_id;
    if v_organization_id is null or v_parts[1] <> v_organization_id::text then
        return false;
    end if;

    if p_write then
        return v_organization_id = any (authz.orgs_with('partners.manage'));
    end if;
    return v_organization_id = any (authz.orgs_with('organization.read'))
        or v_partner_id = any (authz.partner_partners());
end
$$;

-- A partner user's files: the pictures of their projects' producers, and the
-- files (every version) of the documents tied to their projects' practices:
--   <organization>/producers/<producer>/avatar/<file>
--   <organization>/producers/<producer>/<document>/[v-<id>/]<file>
create function authz.can_read_project_object(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_producer_id uuid;
    v_document_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) < 5 or v_parts[2] <> 'producers' then
        return false;
    end if;

    begin
        v_producer_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;
    if not v_producer_id = any (authz.partner_producers()) then
        return false;
    end if;

    if v_parts[4] = 'avatar' then
        return exists (select 1 from public.producers p where p.id = v_producer_id and p.organization_id::text = v_parts[1]);
    end if;

    begin
        v_document_id := v_parts[4]::uuid;
    exception when invalid_text_representation then
        return false;
    end;
    return exists (
        select 1 from public.documents d
        where d.id = v_document_id and d.producer_id = v_producer_id and d.organization_id::text = v_parts[1]
          and d.farm_practice_id = any (authz.partner_practices())
    );
end
$$;

revoke execute on function authz.can_read_project_object(text) from public, anon;
grant execute on function authz.can_read_project_object(text) to authenticated;

create policy "Partner users: read project files" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_read_project_object(name));

-- Adding a partner user ---------------------------------------------------------------------------

drop function public.add_member(uuid, text, text, text, text);

-- Adds a colleague, or a partner user (role partner, with the partner they
-- represent). A new e-mail gets an account with the temporary password; an
-- existing account keeps its own password and only gains the membership.
create function public.add_member(
    p_organization_id uuid,
    p_email text,
    p_full_name text,
    p_role text,
    p_temporary_password text,
    p_partner_id uuid default null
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
    if p_role is null or p_role not in ('admin', 'manager', 'advisor', 'viewer', 'partner') then
        raise exception 'invalid role' using errcode = '22023';
    end if;
    if (p_role = 'partner') <> (p_partner_id is not null) then
        raise exception 'a partner user represents one partner; other roles none' using errcode = '22023';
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

    insert into public.memberships (organization_id, user_id, role, partner_id)
    values (p_organization_id, v_user_id, p_role, p_partner_id)
    on conflict (organization_id, user_id) do update
        set role = excluded.role, partner_id = excluded.partner_id, status = 'active';

    return jsonb_build_object('user_id', v_user_id, 'created', v_created);
end
$$;

revoke execute on function public.add_member(uuid, text, text, text, text, uuid) from public, anon;
grant execute on function public.add_member(uuid, text, text, text, text, uuid) to authenticated;

-- The app learns the partner a partner user represents ------------------------------------------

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
        ), '[]'::jsonb)
    )
$$;
