-- Emission estimates.
--
-- An estimate is computed by public.create_emission_estimate() and never
-- edited: no client can insert, update or delete one. Each row keeps what it
-- was computed from (the livestock snapshot, the emission-factor set, the GWP
-- set and the method version), so a number can be explained years later. A
-- new estimate for the same farm and year points to the one it supersedes.
--
-- First method: IPCC 2006 Tier 1, enteric fermentation (CH4 from digestion):
--   CH4 (kg/yr) = Σ head_count × emission factor (kg CH4 per head per year)

-- Global warming potentials (100-year) -------------------------------------------

create table public.gwp_sets (
    code text primary key,
    name text not null,
    ch4 numeric not null check (ch4 > 0),
    n2o numeric not null check (n2o > 0),
    co2 numeric not null default 1,
    source text not null
);

insert into public.gwp_sets (code, name, ch4, n2o, source) values
    ('AR6', 'IPCC AR6 (2021), GWP-100', 27.0, 273,
     'IPCC AR6 WG1, Chapter 7, Table 7.15 (CH4 of non-fossil origin: 27.0; N2O: 273)'),
    ('AR5', 'IPCC AR5 (2013), GWP-100', 28, 265,
     'IPCC AR5 WG1, Chapter 8, Table 8.7 (without climate-carbon feedbacks)');

-- Emission factors ----------------------------------------------------------------

create table public.emission_factor_sets (
    id uuid primary key default gen_random_uuid(),
    code text not null unique,
    name text not null,
    source text not null,
    region text,
    is_default boolean not null default false,
    created_at timestamptz not null default now()
);

create unique index emission_factor_sets_one_default on public.emission_factor_sets (is_default)
    where is_default;

create table public.emission_factors (
    id uuid primary key default gen_random_uuid(),
    factor_set_id uuid not null references public.emission_factor_sets (id) on delete cascade,
    source_type text not null check (source_type in ('enteric_fermentation')),
    category_code text not null references public.livestock_categories (code),
    gas text not null check (gas in ('CH4', 'N2O', 'CO2')),
    value numeric not null check (value >= 0),
    unit text not null default 'kg/head/yr',
    source_ref text not null,
    unique (factor_set_id, source_type, category_code, gas)
);

-- Values checked against the IPCC 2006 Guidelines PDF (Vol. 4, Ch. 10):
-- Table 10.11 for cattle (North America), Table 10.10 for the other species
-- (developed countries). Poultry has no Tier 1 enteric factor ("insufficient
-- data"), so estimates report it as a warning instead of a number.
with factor_set as (
    insert into public.emission_factor_sets (code, name, source, region, is_default)
    values (
        'ipcc2006-t1-enteric-na',
        'IPCC 2006 Tier 1, enteric fermentation (North America)',
        'IPCC 2006 Guidelines for National Greenhouse Gas Inventories, Vol. 4, Ch. 10, Tables 10.10 and 10.11',
        'North America; developed-country defaults for non-cattle species',
        true
    )
    returning id
)
insert into public.emission_factors (factor_set_id, source_type, category_code, gas, value, source_ref)
select factor_set.id, 'enteric_fermentation', f.category_code, 'CH4', f.value, f.source_ref
from factor_set, (values
    ('dairy_cattle', 128,  'IPCC 2006 Vol. 4 Table 10.11, North America, dairy'),
    ('other_cattle', 53,   'IPCC 2006 Vol. 4 Table 10.11, North America, other cattle'),
    ('buffalo',      55,   'IPCC 2006 Vol. 4 Table 10.10, buffalo'),
    ('sheep',        8,    'IPCC 2006 Vol. 4 Table 10.10, sheep, developed countries'),
    ('goats',        5,    'IPCC 2006 Vol. 4 Table 10.10, goats'),
    ('swine',        1.5,  'IPCC 2006 Vol. 4 Table 10.10, swine, developed countries'),
    ('horses',       18,   'IPCC 2006 Vol. 4 Table 10.10, horses'),
    ('mules_asses',  10,   'IPCC 2006 Vol. 4 Table 10.10, mules and asses'),
    ('camels',       46,   'IPCC 2006 Vol. 4 Table 10.10, camels'),
    ('deer',         20,   'IPCC 2006 Vol. 4 Table 10.10, deer'),
    ('alpacas',      8,    'IPCC 2006 Vol. 4 Table 10.10, alpacas')
) as f (category_code, value, source_ref);

-- Estimates -----------------------------------------------------------------------

create table public.emission_estimates (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid not null references public.farms (id) on delete cascade,
    year integer not null check (year between 1990 and 2100),
    method_code text not null,
    method_version integer not null,
    factor_set_id uuid not null references public.emission_factor_sets (id),
    gwp_set_code text not null references public.gwp_sets (code),
    inputs jsonb not null,
    results jsonb not null,
    warnings text[] not null default '{}',
    ch4_kg numeric not null default 0,
    n2o_kg numeric not null default 0,
    co2_kg numeric not null default 0,
    co2e_kg numeric not null default 0,
    supersedes_id uuid references public.emission_estimates (id) on delete set null,
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now()
);

create index emission_estimates_farm_year_idx on public.emission_estimates (farm_id, year, created_at desc);
create index emission_estimates_producer_idx on public.emission_estimates (producer_id);

create trigger emission_estimates_inherit before insert on public.emission_estimates
    for each row execute function private.inherit_from_farm();
create trigger emission_estimates_stamp before insert on public.emission_estimates
    for each row execute function private.stamp_created_by();

-- Deleting a farm or producer cascades here through a foreign-key trigger
-- (depth > 1); that is the only change allowed.
create function private.estimates_are_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
    if pg_trigger_depth() > 1 then
        if tg_op = 'DELETE' then return old; end if;
        return new;
    end if;
    raise exception 'emission estimates cannot be changed or deleted; create a new estimate instead'
        using errcode = '42501';
end
$$;

create trigger emission_estimates_immutable before update or delete on public.emission_estimates
    for each row execute function private.estimates_are_immutable();

-- The only way to create an estimate. Security definer, so it checks the
-- caller's right to write this farm's data itself.
create function public.create_emission_estimate(
    p_farm_id uuid,
    p_year integer,
    p_gwp_set_code text default 'AR6',
    p_notes text default null
) returns public.emission_estimates
language plpgsql security definer set search_path = '' as $$
declare
    v_organization_id uuid;
    v_producer_id uuid;
    v_factor_set_id uuid;
    v_gwp public.gwp_sets;
    v_livestock jsonb;
    v_breakdown jsonb;
    v_ch4_kg numeric;
    v_missing text[];
    v_previous_id uuid;
    v_estimate public.emission_estimates;
begin
    select f.organization_id, f.producer_id into v_organization_id, v_producer_id
    from public.farms f where f.id = p_farm_id;

    if v_producer_id is null or not (
        v_organization_id = any (authz.orgs_with('producers.write_all'))
        or v_producer_id = any (authz.assigned_producers('producers.write_assigned'))
    ) then
        raise exception 'farm not found or not allowed' using errcode = '42501';
    end if;

    select * into v_gwp from public.gwp_sets where code = p_gwp_set_code;
    if not found then
        raise exception 'unknown GWP set: %', p_gwp_set_code using errcode = '22023';
    end if;

    select id into v_factor_set_id from public.emission_factor_sets where is_default;

    with inventory as (
        select li.category_code, li.head_count, c.sort_order, ef.value as factor, ef.source_ref
        from public.livestock_inventories li
        join public.livestock_categories c on c.code = li.category_code
        left join public.emission_factors ef
            on ef.factor_set_id = v_factor_set_id
           and ef.source_type = 'enteric_fermentation'
           and ef.gas = 'CH4'
           and ef.category_code = li.category_code
        where li.farm_id = p_farm_id and li.year = p_year and li.head_count > 0
    )
    select
        coalesce(jsonb_agg(jsonb_build_object('category', category_code, 'head_count', head_count)
                 order by sort_order), '[]'::jsonb),
        coalesce(jsonb_agg(jsonb_build_object(
                     'source', 'enteric_fermentation',
                     'category', category_code,
                     'head_count', head_count,
                     'factor_kg_ch4_per_head', factor,
                     'ch4_kg', round(head_count * factor, 3),
                     'factor_source', source_ref)
                 order by sort_order) filter (where factor is not null), '[]'::jsonb),
        coalesce(sum(head_count * factor), 0),
        coalesce(array_agg(category_code order by sort_order) filter (where factor is null), '{}')
    into v_livestock, v_breakdown, v_ch4_kg, v_missing
    from inventory;

    if v_livestock = '[]'::jsonb then
        raise exception 'no livestock recorded for this farm in %', p_year using errcode = '22023';
    end if;

    select e.id into v_previous_id
    from public.emission_estimates e
    where e.farm_id = p_farm_id and e.year = p_year and e.method_code = 'ipcc2006_tier1_enteric'
    order by e.created_at desc
    limit 1;

    insert into public.emission_estimates (
        farm_id, year, method_code, method_version, factor_set_id, gwp_set_code,
        inputs, results, warnings, ch4_kg, co2e_kg, supersedes_id, notes
    ) values (
        p_farm_id, p_year, 'ipcc2006_tier1_enteric', 1, v_factor_set_id, v_gwp.code,
        jsonb_build_object(
            'livestock', v_livestock,
            'gwp', jsonb_build_object('code', v_gwp.code, 'ch4', v_gwp.ch4, 'n2o', v_gwp.n2o)
        ),
        jsonb_build_object('breakdown', v_breakdown),
        array(select 'no_factor:' || m from unnest(v_missing) as m),
        round(v_ch4_kg, 3),
        round(v_ch4_kg * v_gwp.ch4, 3),
        v_previous_id,
        nullif(btrim(p_notes), '')
    )
    returning * into v_estimate;

    return v_estimate;
end
$$;

-- Access ------------------------------------------------------------------------

alter table public.gwp_sets enable row level security;
alter table public.emission_factor_sets enable row level security;
alter table public.emission_factors enable row level security;
alter table public.emission_estimates enable row level security;

create policy gwp_sets_select on public.gwp_sets for select to authenticated using (true);
create policy emission_factor_sets_select on public.emission_factor_sets for select to authenticated using (true);
create policy emission_factors_select on public.emission_factors for select to authenticated using (true);

create policy emission_estimates_select on public.emission_estimates for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);

grant select on public.gwp_sets, public.emission_factor_sets, public.emission_factors to authenticated;
grant select on public.emission_estimates to authenticated;
grant execute on function public.create_emission_estimate(uuid, integer, text, text) to authenticated;
