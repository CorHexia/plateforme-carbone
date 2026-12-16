-- The overview's livestock card adds up each farm's latest year, the way the
-- emissions card adds up each farm's latest estimate. It used to take the
-- latest year across all farms, so the first farm to enter a new year hid the
-- animals of every other farm.
--
-- livestock_year stays the latest of those years, so a page loaded before this
-- change still shows a title; livestock_year_from is the earliest.

create or replace function public.dashboard_summary() returns jsonb
language sql stable security invoker set search_path = '' as $$
    with latest_livestock as (
        select l.year, l.category_code, l.head_count
        from (
            select li.year, li.category_code, li.head_count,
                   max(li.year) over (partition by li.farm_id) as farm_latest_year
            from public.livestock_inventories li
        ) as l
        where l.year = l.farm_latest_year
    ),
    latest_estimates as (
        select distinct on (e.farm_id) e.farm_id, e.ch4_kg, e.n2o_kg, e.co2_kg, e.co2e_kg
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
        'documents_total', (select count(*) from public.documents),
        'livestock_year', (select max(year) from latest_livestock),
        'livestock_year_from', (select min(year) from latest_livestock),
        'livestock_by_category', (
            select coalesce(jsonb_object_agg(l.category_code, l.heads), '{}'::jsonb)
            from (
                select category_code, sum(head_count) as heads
                from latest_livestock
                group by category_code
            ) as l
        ),
        'estimates', (
            select jsonb_build_object(
                'farms_estimated', count(*),
                'ch4_kg', coalesce(sum(le.ch4_kg), 0),
                'n2o_kg', coalesce(sum(le.n2o_kg), 0),
                'co2_kg', coalesce(sum(le.co2_kg), 0),
                'co2e_kg', coalesce(sum(le.co2e_kg), 0)
            )
            from latest_estimates as le
        ),
        'recent_producers', (
            select coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb)
            from (
                select id, organization_id, display_name, kind, status, avatar_path, city, region, created_at
                from public.producers
                order by created_at desc
                limit 6
            ) as r
        )
    )
$$;
