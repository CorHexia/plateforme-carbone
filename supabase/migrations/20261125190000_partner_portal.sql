-- The partner portal: what a partner's users see, and what the team shares with them.
--
-- Until now partner users read the program's tables themselves, through extra
-- row policies: whole rows of their projects, of the farms enrolled in them,
-- of those farms' producers (contacts included), of the practices, their
-- follow-up and the carbon assessments, of every co-partner, and the
-- documents tied to the practices. Whole rows carried the team's own words
-- too: the notes on projects, partners, enrollments, follow-ups and
-- assessments, the producers' addresses, phones and e-mails.
--
-- Now:
--   1. Partner users read none of those tables. Their policies go, and the
--      organization's partners, projects and practice catalogue take
--      organization.read again, as the rest of the team's material does.
--   2. public.partner_portal() hands them their portal in one call, column by
--      column: their projects (not the team's notes), the farms enrolled in
--      them (name, place, productions; not the producers' other farms), each
--      farm's producer (name and picture), the practices filed under those
--      projects with their yearly follow-up, the farms' carbon assessments,
--      the documents shared with their partner and the meetings they are
--      invited to.
--   3. A document reaches a partner only once it is shared with that partner
--      (public.document_shares), by those who manage partners, and only while
--      the document's farm (or, for a producer's own document, one of its
--      farms) takes part in one of the partner's projects.
--   4. Sharing documents, and adding the partner to a project, tell the
--      partner's users (notifications).
--   5. Those who manage partners can open any partner's portal as its users
--      see it: partner_portal(<partner>).

-- 1. Partner users no longer read the tables -----------------------------------------------------

drop policy producers_select_partner on public.producers;
drop policy farms_select_partner on public.farms;
drop policy project_farms_select_partner on public.project_farms;
drop policy farm_practices_select_partner on public.farm_practices;
drop policy farm_practice_years_select_partner on public.farm_practice_years;
drop policy farm_carbon_assessments_select_partner on public.farm_carbon_assessments;
drop policy documents_select_partner on public.documents;
drop policy document_versions_select_partner on public.document_versions;
drop policy farm_transfers_select_partner on public.farm_transfers;
-- Written with the contacts list, which may come before or after this migration
-- (when it comes after, it no longer creates this policy).
do $$
begin
    if to_regclass('public.producer_contacts') is not null then
        drop policy if exists producer_contacts_select_partner on public.producer_contacts;
    end if;
end
$$;

drop policy partners_select on public.partners;
create policy partners_select on public.partners for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));

drop policy projects_select on public.projects;
create policy projects_select on public.projects for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));

drop policy project_partners_select on public.project_partners;
create policy project_partners_select on public.project_partners for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));

drop policy practices_select on public.practices;
create policy practices_select on public.practices for select to authenticated
    using (organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));

-- The app still learns the name of the partner a partner user represents. The
-- partner's row is closed to them now, so the function runs with its owner's
-- rights; it reads nothing but the caller's own profile and memberships.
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
        ), '[]'::jsonb)
    )
$$;

-- 2. Documents shared with a partner -----------------------------------------------------------------

create table public.document_shares (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    document_id uuid not null,
    -- The document's producer, kept in step with it (a farm handed over takes its documents along):
    -- the share shows in that producer's history, and reads by the producer's rules.
    producer_id uuid not null,
    partner_id uuid not null references public.partners (id) on delete cascade,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    unique (document_id, partner_id),
    constraint document_shares_document_id_fkey foreign key (document_id, producer_id)
        references public.documents (id, producer_id) on update cascade on delete cascade
);

create index document_shares_partner_idx on public.document_shares (partner_id);
create index document_shares_producer_idx on public.document_shares (producer_id);

comment on table public.document_shares is
    'A document the partner''s users see in their portal, while its farm (or one of its producer''s farms) takes part in one of the partner''s projects.';

-- Only to a partner of a project the document's farm takes part in; a document
-- without a farm, to a partner of a project one of the producer's farms takes part in.
create function private.prepare_document_share() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_document record;
begin
    select d.organization_id, d.producer_id, d.farm_id into v_document
    from public.documents d where d.id = new.document_id;
    if not found then
        raise exception 'document % does not exist', new.document_id using errcode = '23503';
    end if;
    new.organization_id := v_document.organization_id;
    new.producer_id := v_document.producer_id;

    if not exists (
        select 1
        from public.project_partners pp
        join public.project_farms pf on pf.project_id = pp.project_id
        where pp.partner_id = new.partner_id
          and pp.organization_id = v_document.organization_id
          and (pf.farm_id = v_document.farm_id or (v_document.farm_id is null and pf.producer_id = v_document.producer_id))
    ) then
        raise exception 'this partner takes part in no project of the document''s farm' using errcode = '23514';
    end if;
    return new;
end
$$;

create trigger document_shares_prepare before insert on public.document_shares
    for each row execute function private.prepare_document_share();
create trigger document_shares_stamp before insert on public.document_shares
    for each row execute function private.stamp_created_by();
create trigger document_shares_audit after insert or delete on public.document_shares
    for each row execute function private.audit_row_change();

-- Read like the documents themselves; shared and withdrawn by those who manage partners.
alter table public.document_shares enable row level security;

create policy document_shares_select on public.document_shares for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy document_shares_insert on public.document_shares for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]));
create policy document_shares_delete on public.document_shares for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]));

grant select, delete on public.document_shares to authenticated;
grant insert (document_id, partner_id) on public.document_shares to authenticated;

-- 3. Partner users are told ----------------------------------------------------------------------------

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
    'assigned_producer', 'event_invitation', 'document_added', 'welcome', 'document_shared', 'project_joined'
));

-- Documents shared together make one notification per partner user: the
-- title when there is one document, the number otherwise.
create function private.notify_document_shares() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_group record;
begin
    for v_group in
        select s.partner_id, s.organization_id, count(*) as total,
               (array_agg(d.title order by d.title))[1] as title,
               (array_agg(d.id order by d.title))[1] as document_id
        from shared s
        join public.documents d on d.id = s.document_id
        group by s.partner_id, s.organization_id
    loop
        perform private.notify(m.user_id, v_group.organization_id, 'document_shared',
            jsonb_build_object('count', v_group.total, 'title', v_group.title, 'document_id', v_group.document_id),
            case when v_group.total = 1 then '/documents?document=' || v_group.document_id else '/documents' end)
        from public.memberships m
        where m.partner_id = v_group.partner_id and m.status = 'active';
    end loop;
    return null;
end
$$;

create trigger document_shares_notify after insert on public.document_shares
    referencing new table as shared
    for each statement execute function private.notify_document_shares();

create function private.notify_project_partner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    perform private.notify(m.user_id, new.organization_id, 'project_joined',
        jsonb_build_object('project_id', new.project_id, 'project_name', p.name),
        '/projects/' || new.project_id)
    from public.memberships m
    join public.projects p on p.id = new.project_id
    where m.partner_id = new.partner_id and m.status = 'active';
    return null;
end
$$;

create trigger project_partners_notify after insert on public.project_partners
    for each row execute function private.notify_project_partner();

-- 4. A partner user's files ------------------------------------------------------------------------------
-- The pictures of the producers in their portal, and the files (every
-- version) of the documents shared with their partner, while those are in
-- the portal. Partner logos keep their own rule (authz.can_access_partner_object).

drop policy "Partner users: read project files" on storage.objects;

create or replace function authz.partner_documents() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct d.id), '{}')
    from public.memberships m
    join public.role_permissions rp on rp.role = m.role and rp.permission = 'projects.read_partner'
    join public.document_shares s on s.partner_id = m.partner_id
    join public.documents d on d.id = s.document_id
    where m.user_id = auth.uid() and m.status = 'active'
      and (d.farm_id = any (authz.partner_farms())
           or (d.farm_id is null and d.producer_id = any (authz.partner_producers())))
$$;

create or replace function authz.can_read_project_object(p_name text) returns boolean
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

    if v_parts[4] = 'avatar' then
        return v_producer_id = any (authz.partner_producers())
            and exists (select 1 from public.producers p where p.id = v_producer_id and p.organization_id::text = v_parts[1]);
    end if;

    begin
        v_document_id := v_parts[4]::uuid;
    exception when invalid_text_representation then
        return false;
    end;
    -- Wherever the file was first filed: a farm may have changed hands since.
    return v_document_id = any (authz.partner_documents())
        and exists (select 1 from public.documents d where d.id = v_document_id and d.organization_id::text = v_parts[1]);
end
$$;

create policy "Partner users: read shared files" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_read_project_object(name));

-- No longer used: practices are read through the portal.
drop function authz.partner_practices();

-- 5. The portal ---------------------------------------------------------------------------------------------
-- Without argument: the caller's own partner (a partner user). With one: that
-- partner's portal, for those who manage partners (a partner user may only
-- name their own). Each list holds only the columns the portal shows.
create function public.partner_portal(p_partner_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    v_own uuid;
    v_partner public.partners;
    v_preview boolean := false;
    v_users uuid[];
    v_projects uuid[];
    v_farms uuid[];
    v_producers uuid[];
begin
    select m.partner_id into v_own
    from public.memberships m
    join public.role_permissions rp on rp.role = m.role and rp.permission = 'projects.read_partner'
    where m.user_id = auth.uid() and m.status = 'active'
    order by m.created_at
    limit 1;

    if p_partner_id is null or p_partner_id = v_own then
        select * into v_partner from public.partners where id = v_own;
        -- Their own invitations.
        v_users := array[auth.uid()];
    else
        select * into v_partner from public.partners where id = p_partner_id;
        v_preview := true;
        -- Everything the partner's users are invited to.
        select coalesce(array_agg(m.user_id), '{}') into v_users
        from public.memberships m where m.partner_id = p_partner_id and m.status = 'active';
    end if;

    if v_partner.id is null or (v_preview and not v_partner.organization_id = any (authz.orgs_with('partners.manage'))) then
        raise exception 'not allowed' using errcode = '42501';
    end if;

    select coalesce(array_agg(pp.project_id), '{}') into v_projects
    from public.project_partners pp where pp.partner_id = v_partner.id;

    select coalesce(array_agg(distinct pf.farm_id), '{}'), coalesce(array_agg(distinct pf.producer_id), '{}')
    into v_farms, v_producers
    from public.project_farms pf where pf.project_id = any (v_projects);

    return jsonb_build_object(
        'preview', v_preview,
        'organization', (
            select jsonb_build_object('id', o.id, 'name', o.name) from public.organizations o where o.id = v_partner.organization_id
        ),
        'partner', jsonb_build_object(
            'id', v_partner.id, 'organization_id', v_partner.organization_id, 'name', v_partner.name,
            'logo_path', v_partner.logo_path, 'partner_types', to_jsonb(v_partner.partner_types)
        ),
        -- In a preview: who the partner's users are.
        'users', case when v_preview then (
            select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.email))
                                      order by coalesce(nullif(p.full_name, ''), p.email)), '[]'::jsonb)
            from public.profiles p where p.id = any (v_users)
        ) end,
        'projects', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', p.id, 'organization_id', p.organization_id, 'name', p.name, 'code', p.code, 'status', p.status,
                'description', p.description, 'start_date', p.start_date, 'end_date', p.end_date,
                'reference_year', p.reference_year, 'adoption_incentive', p.adoption_incentive,
                'performance_incentive', p.performance_incentive,
                -- What this partner does in the project.
                'roles', to_jsonb(mine.roles),
                'partners', (
                    select coalesce(jsonb_agg(jsonb_build_object(
                        'id', pp.id, 'partner_id', pp.partner_id, 'roles', to_jsonb(pp.roles),
                        'partner', jsonb_build_object(
                            'id', pa.id, 'organization_id', pa.organization_id, 'name', pa.name, 'logo_path', pa.logo_path,
                            'partner_types', to_jsonb(pa.partner_types), 'website', pa.website)
                    ) order by pp.partner_id <> v_partner.id, pa.name), '[]'::jsonb)
                    from public.project_partners pp
                    join public.partners pa on pa.id = pp.partner_id
                    where pp.project_id = p.id
                ),
                'farms', (
                    select coalesce(jsonb_agg(jsonb_build_object(
                        'id', pf.id, 'status', pf.status, 'farm_id', pf.farm_id, 'producer_id', pf.producer_id,
                        'enrolled_on', pf.enrolled_on,
                        'farm', jsonb_build_object('id', f.id, 'name', f.name),
                        'producer', jsonb_build_object(
                            'id', pr.id, 'organization_id', pr.organization_id, 'display_name', pr.display_name,
                            'avatar_path', pr.avatar_path)
                    ) order by f.name), '[]'::jsonb)
                    from public.project_farms pf
                    join public.farms f on f.id = pf.farm_id
                    join public.producers pr on pr.id = pf.producer_id
                    where pf.project_id = p.id
                )
            ) order by p.start_date desc nulls last, p.name), '[]'::jsonb)
            from public.projects p
            join public.project_partners mine on mine.project_id = p.id and mine.partner_id = v_partner.id
        ),
        'farms', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', f.id, 'organization_id', f.organization_id, 'producer_id', f.producer_id, 'name', f.name,
                'city', f.city, 'region', f.region, 'country_code', f.country_code,
                'production_types', to_jsonb(f.production_types), 'total_area_ha', f.total_area_ha,
                'decarbonization_plan', f.decarbonization_plan, 'reduction_practices', f.reduction_practices
            ) order by f.name), '[]'::jsonb)
            from public.farms f where f.id = any (v_farms)
        ),
        'producers', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', pr.id, 'organization_id', pr.organization_id, 'display_name', pr.display_name, 'avatar_path', pr.avatar_path
            ) order by pr.display_name), '[]'::jsonb)
            from public.producers pr where pr.id = any (v_producers)
        ),
        -- Not the team's notes, nor its own assessment of cost, subsidy and fields.
        'practices', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', fp.id, 'organization_id', fp.organization_id, 'producer_id', fp.producer_id, 'farm_id', fp.farm_id,
                'practice_id', fp.practice_id, 'project_id', fp.project_id, 'status', fp.status,
                'planned_year', fp.planned_year, 'implemented_year', fp.implemented_year, 'duration_years', fp.duration_years,
                'area_ha', fp.area_ha, 'estimated_reduction_t', fp.estimated_reduction_t,
                'estimated_reduction_pct', fp.estimated_reduction_pct, 'estimated_total_t', fp.estimated_total_t,
                'follow_up', fp.follow_up, 'performance_eligible', fp.performance_eligible, 'created_at', fp.created_at,
                'practice', jsonb_build_object(
                    'id', pc.id, 'code', pc.code, 'name', pc.name, 'color', pc.color, 'description', pc.description,
                    'active', pc.active, 'scope', pc.scope),
                'project', jsonb_build_object(
                    'id', p.id, 'name', p.name, 'code', p.code, 'start_date', p.start_date, 'end_date', p.end_date),
                'farm', jsonb_build_object('id', f.id, 'name', f.name),
                'years', (
                    select coalesce(jsonb_agg(jsonb_build_object(
                        'id', y.id, 'farm_practice_id', y.farm_practice_id, 'year', y.year,
                        'reduction_t', y.reduction_t, 'reduction_pct', y.reduction_pct,
                        'proof_received', y.proof_received, 'advisor_verified', y.advisor_verified,
                        'adoption_eligible', y.adoption_eligible
                    ) order by y.year), '[]'::jsonb)
                    from public.farm_practice_years y where y.farm_practice_id = fp.id
                )
            ) order by f.name, pc.sort_order, pc.code), '[]'::jsonb)
            from public.farm_practices fp
            join public.practices pc on pc.id = fp.practice_id
            join public.projects p on p.id = fp.project_id
            join public.farms f on f.id = fp.farm_id
            where fp.project_id = any (v_projects)
        ),
        'assessments', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', a.id, 'farm_id', a.farm_id, 'kind', a.kind, 'year', a.year, 'total_t_co2e', a.total_t_co2e,
                'intensity_kg_per_kg_milk', a.intensity_kg_per_kg_milk, 'report_status', a.report_status
            ) order by a.year, a.kind), '[]'::jsonb)
            from public.farm_carbon_assessments a where a.farm_id = any (v_farms)
        ),
        'documents', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', d.id, 'organization_id', d.organization_id, 'producer_id', d.producer_id, 'farm_id', d.farm_id,
                'title', d.title, 'description', d.description, 'category', d.category,
                'document_date', d.document_date, 'year', d.year, 'file_path', d.file_path, 'thumbnail_path', d.thumbnail_path,
                'file_name', d.file_name, 'file_kind', d.file_kind, 'mime_type', d.mime_type, 'size_bytes', d.size_bytes,
                'image_width', d.image_width, 'image_height', d.image_height, 'version_number', d.version_number,
                'created_at', d.created_at, 'shared_at', s.created_at
            ) order by s.created_at desc, d.title), '[]'::jsonb)
            from public.document_shares s
            join public.documents d on d.id = s.document_id
            where s.partner_id = v_partner.id
              and (d.farm_id = any (v_farms) or (d.farm_id is null and d.producer_id = any (v_producers)))
        ),
        -- A meeting's farm and producer are named only when they are in the portal.
        'events', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', e.id, 'title', e.title, 'event_type', e.event_type, 'status', e.status,
                'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day,
                'location', e.location, 'description', e.description,
                'farm_id', case when e.farm_id = any (v_farms) then e.farm_id end,
                'farm_name', case when e.farm_id = any (v_farms) then f.name end,
                'producer_id', case when e.producer_id = any (v_producers) then e.producer_id end,
                'producer_name', case when e.producer_id = any (v_producers) then pr.display_name end,
                'participants', (
                    select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(nullif(p.full_name, ''), p.email))
                                              order by coalesce(nullif(p.full_name, ''), p.email)), '[]'::jsonb)
                    from public.calendar_event_members m
                    join public.profiles p on p.id = m.user_id
                    where m.event_id = e.id
                )
            ) order by e.starts_at), '[]'::jsonb)
            from public.calendar_events e
            left join public.farms f on f.id = e.farm_id
            left join public.producers pr on pr.id = e.producer_id
            where e.organization_id = v_partner.organization_id
              and exists (select 1 from public.calendar_event_members m where m.event_id = e.id and m.user_id = any (v_users))
        )
    );
end
$$;

revoke execute on function public.partner_portal(uuid) from public, anon;
grant execute on function public.partner_portal(uuid) to authenticated;
