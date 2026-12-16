-- The overview shows the three gases, not only methane, and each producer's
-- picture next to the latest producers.

create or replace function public.dashboard_summary() returns jsonb
language sql stable security invoker set search_path = '' as $$
    with latest_year as (
        select max(year) as year from public.livestock_inventories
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
