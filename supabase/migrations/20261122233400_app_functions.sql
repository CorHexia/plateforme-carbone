-- Functions the app calls directly. Both run as the caller (security invoker),
-- so every number they return already respects RLS.

-- Who the caller is and what they may do, for the UI. RLS stays the real
-- gate; the app only uses this to hide buttons and pick the organization.
create function public.my_access() returns jsonb
language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object(
        'user_id', auth.uid(),
        'profile', (
            select jsonb_build_object('email', p.email, 'full_name', p.full_name, 'locale', p.locale)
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

-- Overview page: producers by status and kind, farms, the latest livestock
-- year, and the latest estimate of each farm.
create function public.dashboard_summary() returns jsonb
language sql stable security invoker set search_path = '' as $$
    with latest_year as (
        select max(year) as year from public.livestock_inventories
    ),
    latest_estimates as (
        select distinct on (e.farm_id) e.farm_id, e.ch4_kg, e.co2e_kg
        from public.emission_estimates e
        order by e.farm_id, e.year desc, e.created_at desc
    )
    select jsonb_build_object(
        'producers_total', (select count(*) from public.producers),
        'producers_by_status', (
            select coalesce(jsonb_object_agg(s.status, s.total), '{}'::jsonb)
            from (select status, count(*) as total from public.producers group by status) as s
        ),
        'producers_by_kind', (
            select coalesce(jsonb_object_agg(k.kind, k.total), '{}'::jsonb)
            from (select kind, count(*) as total from public.producers group by kind) as k
        ),
        'farms_total', (select count(*) from public.farms),
        'livestock_year', (select year from latest_year),
        'livestock_by_category', (
            select coalesce(jsonb_object_agg(l.category_code, l.heads), '{}'::jsonb)
            from (
                select li.category_code, sum(li.head_count) as heads
                from public.livestock_inventories li
                where li.year = (select year from latest_year)
                group by li.category_code
            ) as l
        ),
        'estimates', (
            select jsonb_build_object(
                'farms_estimated', count(*),
                'ch4_kg', coalesce(sum(le.ch4_kg), 0),
                'co2e_kg', coalesce(sum(le.co2e_kg), 0)
            )
            from latest_estimates as le
        ),
        'recent_producers', (
            select coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb)
            from (
                select id, display_name, kind, status, created_at
                from public.producers
                order by created_at desc
                limit 5
            ) as r
        )
    )
$$;

grant execute on function public.my_access(), public.dashboard_summary() to authenticated;
