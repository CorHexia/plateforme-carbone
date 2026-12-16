-- Emission estimates, version 2: the three gases from a farm.
--
--   CH4  enteric fermentation and manure management (by average temperature)
--   N2O  manure management (direct, per manure system, and indirect through
--        volatilisation), manure left on pasture, synthetic and organic
--        nitrogen applied to soils (direct, volatilisation, leaching)
--   CO2  liming, urea, and fuel burned on the farm
--
-- All IPCC 2006 Tier 1 (Vol. 4 Ch. 10–11) except fuel (Vol. 2 defaults). The
-- factors live in one versioned factor set (a JSON book); one function
-- computes, used both to store an estimate and to preview one (the quick
-- calculator), so the two can never disagree. Every line of a result keeps
-- the numbers it was computed from, for the formula shown next to it.

-- Livestock: two more categories, and the manure system of each row ----------------------

insert into public.livestock_categories (code, sort_order) values
    ('breeding_swine', 65),
    ('laying_hens', 125);

alter table public.livestock_inventories
    add column manure_system text not null default 'solid_storage' check (manure_system in (
        'pasture', 'daily_spread', 'solid_storage', 'dry_lot', 'liquid_slurry', 'liquid_slurry_crust',
        'anaerobic_lagoon', 'pit_storage', 'anaerobic_digester', 'deep_bedding', 'deep_bedding_mixed',
        'composting_static', 'composting_windrow', 'poultry_litter', 'poultry_no_litter'
    ));

-- Typical systems in Quebec, as a starting point for existing rows.
update public.livestock_inventories set manure_system = case category_code
    when 'dairy_cattle' then 'liquid_slurry'
    when 'other_cattle' then 'pasture'
    when 'swine' then 'liquid_slurry'
    when 'breeding_swine' then 'liquid_slurry'
    when 'poultry' then 'poultry_litter'
    when 'laying_hens' then 'poultry_no_litter'
    else 'solid_storage'
end;

grant insert (manure_system) on public.livestock_inventories to authenticated;
grant update (manure_system) on public.livestock_inventories to authenticated;

-- Farms: climate --------------------------------------------------------------------------

alter table public.farms
    add column average_temperature_c numeric(4, 1) check (average_temperature_c between -30 and 40),
    add column wet_climate boolean not null default true;

comment on column public.farms.average_temperature_c is
    'Average annual temperature; picks the manure CH4 factor (IPCC 2006 Tables 10.14–10.15). Empty means 10 °C or less.';
comment on column public.farms.wet_climate is
    'Whether nitrogen leaching occurs (FracLEACH-(H) applies): true in humid regions such as Quebec.';

grant insert (average_temperature_c, wet_climate) on public.farms to authenticated;
grant update (average_temperature_c, wet_climate) on public.farms to authenticated;

-- Farm inputs per year ---------------------------------------------------------------------

create table public.farm_inputs (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid not null references public.farms (id) on delete cascade,
    year integer not null check (year between 1990 and 2100),
    synthetic_n_kg numeric(14, 2) not null default 0 check (synthetic_n_kg >= 0),
    organic_n_kg numeric(14, 2) not null default 0 check (organic_n_kg >= 0),
    urea_t numeric(12, 3) not null default 0 check (urea_t >= 0),
    limestone_t numeric(12, 3) not null default 0 check (limestone_t >= 0),
    dolomite_t numeric(12, 3) not null default 0 check (dolomite_t >= 0),
    diesel_l numeric(14, 2) not null default 0 check (diesel_l >= 0),
    gasoline_l numeric(14, 2) not null default 0 check (gasoline_l >= 0),
    propane_l numeric(14, 2) not null default 0 check (propane_l >= 0),
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (farm_id, year)
);

create trigger farm_inputs_inherit before insert or update of farm_id on public.farm_inputs
    for each row execute function private.inherit_from_farm();
create trigger farm_inputs_stamp before insert on public.farm_inputs
    for each row execute function private.stamp_created_by();
create trigger farm_inputs_touch before update on public.farm_inputs
    for each row execute function private.touch_updated_at();
create trigger farm_inputs_audit after insert or update or delete on public.farm_inputs
    for each row execute function private.audit_row_change();

alter table public.farm_inputs enable row level security;

create policy farm_inputs_select on public.farm_inputs for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy farm_inputs_insert on public.farm_inputs for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_inputs_update on public.farm_inputs for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_inputs_delete on public.farm_inputs for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

grant select, delete on public.farm_inputs to authenticated;
grant insert (farm_id, year, synthetic_n_kg, organic_n_kg, urea_t, limestone_t, dolomite_t, diesel_l, gasoline_l, propane_l, notes)
    on public.farm_inputs to authenticated;
grant update (year, synthetic_n_kg, organic_n_kg, urea_t, limestone_t, dolomite_t, diesel_l, gasoline_l, propane_l, notes)
    on public.farm_inputs to authenticated;

-- The factor book -----------------------------------------------------------------------------
-- Values checked against the IPCC 2006 PDFs (Vol. 4 Ch. 10 and 11). Manure CH4
-- for cattle and swine is given per degree (10 = "10 °C or less", 28 = "28 °C
-- or more"); for other species per climate band. Fractions are 0–1.

alter table public.emission_factor_sets add column factors jsonb;

update public.emission_factor_sets set is_default = false where is_default;

insert into public.emission_factor_sets (code, name, source, region, is_default, factors)
values (
    'ipcc2006-t1-farm-na',
    'IPCC 2006 Tier 1, farm (North America)',
    'IPCC 2006 Guidelines, Vol. 4 Ch. 10 (Tables 10.10, 10.11, 10.14, 10.15, 10.19, 10.21, 10.22, 10A-4 to 10A-9) and Ch. 11 (Tables 11.1, 11.3, Eq. 11.12, 11.13); Vol. 2 Ch. 1 (Tables 1.2, 1.4)',
    'North America; developed-country defaults where IPCC has no North American value',
    true,
    jsonb_build_object(
        'enteric', jsonb_build_object(
            'dairy_cattle', 128, 'other_cattle', 53, 'buffalo', 55, 'sheep', 8, 'goats', 5,
            'swine', 1.5, 'breeding_swine', 1.5, 'horses', 18, 'mules_asses', 10, 'camels', 46,
            'deer', 20, 'alpacas', 8
        ),
        'manure_ch4', jsonb_build_object(
            'dairy_cattle', jsonb_build_object('10', 48, '11', 50, '12', 53, '13', 55, '14', 58, '15', 63, '16', 65,
                '17', 68, '18', 71, '19', 74, '20', 78, '21', 81, '22', 85, '23', 89, '24', 93, '25', 98, '26', 105,
                '27', 110, '28', 112),
            'other_cattle', jsonb_build_object('10', 1, '11', 1, '12', 1, '13', 1, '14', 1, '15', 2, '16', 2, '17', 2,
                '18', 2, '19', 2, '20', 2, '21', 2, '22', 2, '23', 2, '24', 2, '25', 2, '26', 2, '27', 2, '28', 2),
            'swine', jsonb_build_object('10', 10, '11', 11, '12', 11, '13', 12, '14', 12, '15', 13, '16', 13, '17', 14,
                '18', 15, '19', 15, '20', 16, '21', 17, '22', 18, '23', 18, '24', 19, '25', 20, '26', 22, '27', 23, '28', 23),
            'breeding_swine', jsonb_build_object('10', 19, '11', 20, '12', 21, '13', 22, '14', 23, '15', 24, '16', 26,
                '17', 27, '18', 28, '19', 29, '20', 31, '21', 32, '22', 34, '23', 35, '24', 37, '25', 39, '26', 41,
                '27', 44, '28', 45),
            'sheep', jsonb_build_object('cool', 0.19, 'temperate', 0.28, 'warm', 0.37),
            'goats', jsonb_build_object('cool', 0.13, 'temperate', 0.20, 'warm', 0.26),
            'camels', jsonb_build_object('cool', 1.58, 'temperate', 2.37, 'warm', 3.17),
            'horses', jsonb_build_object('cool', 1.56, 'temperate', 2.34, 'warm', 3.13),
            'mules_asses', jsonb_build_object('cool', 0.76, 'temperate', 1.10, 'warm', 1.52),
            'poultry', jsonb_build_object('cool', 0.02, 'temperate', 0.02, 'warm', 0.02),
            'laying_hens', jsonb_build_object('cool', 0.03, 'temperate', 0.03, 'warm', 0.03),
            'laying_hens_wet', jsonb_build_object('cool', 1.2, 'temperate', 1.4, 'warm', 1.4)
        ),
        'n_rate', jsonb_build_object(
            'dairy_cattle', 0.44, 'other_cattle', 0.31, 'swine', 0.42, 'breeding_swine', 0.24,
            'poultry', 1.10, 'laying_hens', 0.83, 'sheep', 0.42, 'goats', 0.45, 'horses', 0.30,
            'mules_asses', 0.30, 'camels', 0.38
        ),
        'tam', jsonb_build_object(
            'dairy_cattle', 604, 'other_cattle', 389, 'swine', 46, 'breeding_swine', 198,
            'poultry', 0.9, 'laying_hens', 1.8, 'sheep', 48.5, 'goats', 38.5, 'horses', 377,
            'mules_asses', 130, 'camels', 217
        ),
        'ef3', jsonb_build_object(
            'daily_spread', 0, 'solid_storage', 0.005, 'dry_lot', 0.02, 'liquid_slurry', 0,
            'liquid_slurry_crust', 0.005, 'anaerobic_lagoon', 0, 'pit_storage', 0.002, 'anaerobic_digester', 0,
            'deep_bedding', 0.01, 'deep_bedding_mixed', 0.07, 'composting_static', 0.006,
            'composting_windrow', 0.01, 'poultry_litter', 0.001, 'poultry_no_litter', 0.001
        ),
        'frac_gas_ms', jsonb_build_object(
            'swine', jsonb_build_object('anaerobic_lagoon', 0.40, 'pit_storage', 0.25, 'deep_bedding', 0.40,
                'deep_bedding_mixed', 0.40, 'liquid_slurry', 0.48, 'liquid_slurry_crust', 0.48, 'solid_storage', 0.45),
            'dairy', jsonb_build_object('anaerobic_lagoon', 0.35, 'liquid_slurry', 0.40, 'liquid_slurry_crust', 0.40,
                'pit_storage', 0.28, 'dry_lot', 0.20, 'solid_storage', 0.30, 'daily_spread', 0.07),
            'poultry', jsonb_build_object('poultry_no_litter', 0.55, 'anaerobic_lagoon', 0.40, 'poultry_litter', 0.40),
            'other_cattle', jsonb_build_object('dry_lot', 0.30, 'solid_storage', 0.45, 'deep_bedding', 0.30,
                'deep_bedding_mixed', 0.30),
            'other', jsonb_build_object('deep_bedding', 0.25, 'deep_bedding_mixed', 0.25, 'solid_storage', 0.12)
        ),
        'soils', jsonb_build_object(
            'ef1', 0.01, 'ef3_prp_cpp', 0.02, 'ef3_prp_so', 0.01, 'ef4', 0.01, 'ef5', 0.0075,
            'frac_gasf', 0.10, 'frac_gasm', 0.20, 'frac_leach', 0.30
        ),
        'liming', jsonb_build_object('limestone', 0.12, 'dolomite', 0.13),
        'urea', 0.20,
        -- kg CO2 per litre = EF (kg CO2/TJ) × NCV (TJ/Gg) × density (kg/L) / 10^6
        'fuels', jsonb_build_object('diesel', 2.676, 'gasoline', 2.272, 'propane', 1.522),
        'sources', jsonb_build_object(
            'enteric', 'IPCC 2006 Vol. 4 Tables 10.10 and 10.11',
            'manure_ch4', 'IPCC 2006 Vol. 4 Tables 10.14 and 10.15',
            'n_excretion', 'IPCC 2006 Vol. 4 Table 10.19 (N rate), Tables 10A-4 to 10A-9 (mass), Eq. 10.30',
            'manure_n2o', 'IPCC 2006 Vol. 4 Table 10.21, Eq. 10.25',
            'manure_n2o_indirect', 'IPCC 2006 Vol. 4 Table 10.22, Eq. 10.26–10.27; EF4 Table 11.3',
            'soils', 'IPCC 2006 Vol. 4 Tables 11.1 and 11.3, Eq. 11.1, 11.9, 11.10',
            'liming', 'IPCC 2006 Vol. 4 Eq. 11.12',
            'urea', 'IPCC 2006 Vol. 4 Eq. 11.13',
            'fuels', 'IPCC 2006 Vol. 2 Tables 1.2 and 1.4 (diesel 74,100 kg/TJ × 43.0 TJ/Gg × 0.84 kg/L; gasoline 69,300 × 44.3 × 0.74; LPG 63,100 × 47.3 × 0.51)'
        )
    )
);

-- The engine ----------------------------------------------------------------------------

create function private.manure_group(p_category text) returns text
language sql immutable set search_path = '' as $$
    select case
        when p_category = 'dairy_cattle' then 'dairy'
        when p_category in ('other_cattle', 'buffalo') then 'other_cattle'
        when p_category in ('swine', 'breeding_swine') then 'swine'
        when p_category in ('poultry', 'laying_hens') then 'poultry'
        else 'other'
    end
$$;

/**
 * p_inputs: { temperature_c?, wet_climate?, livestock: [{category, head_count, manure_system}],
 *             inputs: {synthetic_n_kg, organic_n_kg, urea_t, limestone_t, dolomite_t, diesel_l, gasoline_l, propane_l} }
 * returns  { lines: [{source, gas, category?, kg, values}], totals: {CH4, N2O, CO2},
 *            co2e: {CH4, N2O, CO2, total}, gwp: {...}, temperature_c, climate_band, warnings: [...] }
 */
create function private.compute_farm_emissions(p_inputs jsonb, p_factors jsonb, p_gwp public.gwp_sets) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
    k_n2o constant numeric := 44.0 / 28.0;
    k_co2 constant numeric := 44.0 / 12.0;
    v_temperature integer := least(28, greatest(10, round(coalesce((p_inputs ->> 'temperature_c')::numeric, 10))));
    v_band text;
    v_wet boolean := coalesce((p_inputs ->> 'wet_climate')::boolean, true);
    v_soils jsonb := p_factors -> 'soils';
    v_lines jsonb := '[]'::jsonb;
    v_warnings text[] := '{}';
    v_row jsonb;
    v_category text;
    v_heads numeric;
    v_system text;
    v_factor numeric;
    v_rate numeric;
    v_mass numeric;
    v_nex numeric;
    v_n numeric;
    v_frac numeric;
    v_prp_n numeric := 0;
    v_value numeric;
    v_ch4 numeric := 0;
    v_n2o numeric := 0;
    v_co2 numeric := 0;
    v_in jsonb := coalesce(p_inputs -> 'inputs', '{}'::jsonb);
    v_fuel text;
begin
    v_band := case when v_temperature < 15 then 'cool' when v_temperature <= 25 then 'temperate' else 'warm' end;

    for v_row in select value from jsonb_array_elements(coalesce(p_inputs -> 'livestock', '[]'::jsonb)) loop
        v_category := v_row ->> 'category';
        v_heads := coalesce((v_row ->> 'head_count')::numeric, 0);
        v_system := coalesce(v_row ->> 'manure_system', 'solid_storage');
        continue when v_heads <= 0;

        -- CH4, enteric fermentation: N × EF
        v_factor := (p_factors -> 'enteric' ->> v_category)::numeric;
        if v_factor is null then
            v_warnings := v_warnings || ('no_factor:enteric:' || v_category);
        else
            v_value := v_heads * v_factor;
            v_ch4 := v_ch4 + v_value;
            v_lines := v_lines || jsonb_build_object('source', 'enteric', 'gas', 'CH4', 'category', v_category,
                'kg', round(v_value, 3), 'values', jsonb_build_object('heads', v_heads, 'ef', v_factor));
        end if;

        -- CH4, manure management: N × EF(temperature)
        v_factor := coalesce(
            (p_factors -> 'manure_ch4' -> v_category ->> v_temperature::text)::numeric,
            (p_factors -> 'manure_ch4' ->
                (case when v_category = 'laying_hens' and v_system in ('liquid_slurry', 'liquid_slurry_crust', 'anaerobic_lagoon')
                      then 'laying_hens_wet' else v_category end) ->> v_band)::numeric
        );
        if v_factor is null then
            v_warnings := v_warnings || ('no_factor:manure_ch4:' || v_category);
        else
            v_value := v_heads * v_factor;
            v_ch4 := v_ch4 + v_value;
            v_lines := v_lines || jsonb_build_object('source', 'manure_ch4', 'gas', 'CH4', 'category', v_category,
                'kg', round(v_value, 3), 'values', jsonb_build_object('heads', v_heads, 'ef', v_factor,
                    'temperature_c', v_temperature, 'band', v_band));
        end if;

        -- Nitrogen excreted: Nex = N rate × mass / 1000 × 365
        v_rate := (p_factors -> 'n_rate' ->> v_category)::numeric;
        v_mass := (p_factors -> 'tam' ->> v_category)::numeric;
        if v_rate is null or v_mass is null then
            v_warnings := v_warnings || ('no_factor:n_excretion:' || v_category);
            continue;
        end if;
        v_nex := v_rate * v_mass / 1000 * 365;
        v_n := v_heads * v_nex;

        if v_system = 'pasture' then
            -- N2O, dung and urine on pasture: N × Nex × EF3PRP × 44/28
            v_factor := case when v_category in ('sheep', 'goats', 'horses', 'mules_asses', 'camels', 'deer', 'alpacas')
                             then (v_soils ->> 'ef3_prp_so')::numeric else (v_soils ->> 'ef3_prp_cpp')::numeric end;
            v_value := v_n * v_factor * k_n2o;
            v_n2o := v_n2o + v_value;
            v_prp_n := v_prp_n + v_n;
            v_lines := v_lines || jsonb_build_object('source', 'pasture_n2o', 'gas', 'N2O', 'category', v_category,
                'kg', round(v_value, 3), 'values', jsonb_build_object('heads', v_heads, 'n_rate', v_rate, 'mass', v_mass,
                    'nex', round(v_nex, 3), 'ef3_prp', v_factor));
        else
            -- N2O, manure management (direct): N × Nex × EF3(system) × 44/28
            v_factor := (p_factors -> 'ef3' ->> v_system)::numeric;
            if v_factor > 0 then
                v_value := v_n * v_factor * k_n2o;
                v_n2o := v_n2o + v_value;
                v_lines := v_lines || jsonb_build_object('source', 'manure_n2o', 'gas', 'N2O', 'category', v_category,
                    'kg', round(v_value, 3), 'values', jsonb_build_object('heads', v_heads, 'n_rate', v_rate, 'mass', v_mass,
                        'nex', round(v_nex, 3), 'ef3', v_factor, 'system', v_system));
            end if;

            -- N2O, manure management (indirect, volatilisation): N × Nex × FracGasMS × EF4 × 44/28
            v_frac := (p_factors -> 'frac_gas_ms' -> private.manure_group(v_category) ->> v_system)::numeric;
            if v_frac is null then
                v_warnings := v_warnings || ('no_frac_gas:' || v_category || ':' || v_system);
            elsif v_frac > 0 then
                v_value := v_n * v_frac * (v_soils ->> 'ef4')::numeric * k_n2o;
                v_n2o := v_n2o + v_value;
                v_lines := v_lines || jsonb_build_object('source', 'manure_n2o_indirect', 'gas', 'N2O', 'category', v_category,
                    'kg', round(v_value, 3), 'values', jsonb_build_object('heads', v_heads, 'nex', round(v_nex, 3),
                        'frac_gas_ms', v_frac, 'ef4', (v_soils ->> 'ef4')::numeric, 'system', v_system));
            end if;
        end if;
    end loop;

    -- N2O, pasture nitrogen (indirect): volatilisation and leaching
    if v_prp_n > 0 then
        v_value := v_prp_n * (v_soils ->> 'frac_gasm')::numeric * (v_soils ->> 'ef4')::numeric * k_n2o;
        v_n2o := v_n2o + v_value;
        v_lines := v_lines || jsonb_build_object('source', 'pasture_volatilisation', 'gas', 'N2O', 'kg', round(v_value, 3),
            'values', jsonb_build_object('n_kg', round(v_prp_n, 2), 'frac_gasm', (v_soils ->> 'frac_gasm')::numeric,
                'ef4', (v_soils ->> 'ef4')::numeric));
        if v_wet then
            v_value := v_prp_n * (v_soils ->> 'frac_leach')::numeric * (v_soils ->> 'ef5')::numeric * k_n2o;
            v_n2o := v_n2o + v_value;
            v_lines := v_lines || jsonb_build_object('source', 'pasture_leaching', 'gas', 'N2O', 'kg', round(v_value, 3),
                'values', jsonb_build_object('n_kg', round(v_prp_n, 2), 'frac_leach', (v_soils ->> 'frac_leach')::numeric,
                    'ef5', (v_soils ->> 'ef5')::numeric));
        end if;
    end if;

    -- N2O, nitrogen applied to soils: synthetic (F_SN) and organic (F_ON)
    for v_fuel, v_n, v_frac in
        select 'fertilizer', coalesce((v_in ->> 'synthetic_n_kg')::numeric, 0), (v_soils ->> 'frac_gasf')::numeric
        union all
        select 'organic', coalesce((v_in ->> 'organic_n_kg')::numeric, 0), (v_soils ->> 'frac_gasm')::numeric
    loop
        continue when v_n <= 0;
        v_value := v_n * (v_soils ->> 'ef1')::numeric * k_n2o;
        v_n2o := v_n2o + v_value;
        v_lines := v_lines || jsonb_build_object('source', v_fuel || '_direct', 'gas', 'N2O', 'kg', round(v_value, 3),
            'values', jsonb_build_object('n_kg', v_n, 'ef1', (v_soils ->> 'ef1')::numeric));

        v_value := v_n * v_frac * (v_soils ->> 'ef4')::numeric * k_n2o;
        v_n2o := v_n2o + v_value;
        v_lines := v_lines || jsonb_build_object('source', v_fuel || '_volatilisation', 'gas', 'N2O', 'kg', round(v_value, 3),
            'values', jsonb_build_object('n_kg', v_n, 'frac_gas', v_frac, 'ef4', (v_soils ->> 'ef4')::numeric));

        if v_wet then
            v_value := v_n * (v_soils ->> 'frac_leach')::numeric * (v_soils ->> 'ef5')::numeric * k_n2o;
            v_n2o := v_n2o + v_value;
            v_lines := v_lines || jsonb_build_object('source', v_fuel || '_leaching', 'gas', 'N2O', 'kg', round(v_value, 3),
                'values', jsonb_build_object('n_kg', v_n, 'frac_leach', (v_soils ->> 'frac_leach')::numeric,
                    'ef5', (v_soils ->> 'ef5')::numeric));
        end if;
    end loop;

    -- CO2, liming: (limestone × 0.12 + dolomite × 0.13) × 44/12, tonnes to kg
    if coalesce((v_in ->> 'limestone_t')::numeric, 0) + coalesce((v_in ->> 'dolomite_t')::numeric, 0) > 0 then
        v_value := (coalesce((v_in ->> 'limestone_t')::numeric, 0) * (p_factors -> 'liming' ->> 'limestone')::numeric
                  + coalesce((v_in ->> 'dolomite_t')::numeric, 0) * (p_factors -> 'liming' ->> 'dolomite')::numeric)
                  * k_co2 * 1000;
        v_co2 := v_co2 + v_value;
        v_lines := v_lines || jsonb_build_object('source', 'liming', 'gas', 'CO2', 'kg', round(v_value, 3),
            'values', jsonb_build_object('limestone_t', coalesce((v_in ->> 'limestone_t')::numeric, 0),
                'dolomite_t', coalesce((v_in ->> 'dolomite_t')::numeric, 0),
                'ef_limestone', (p_factors -> 'liming' ->> 'limestone')::numeric,
                'ef_dolomite', (p_factors -> 'liming' ->> 'dolomite')::numeric));
    end if;

    -- CO2, urea: urea × 0.20 × 44/12, tonnes to kg
    if coalesce((v_in ->> 'urea_t')::numeric, 0) > 0 then
        v_value := (v_in ->> 'urea_t')::numeric * (p_factors ->> 'urea')::numeric * k_co2 * 1000;
        v_co2 := v_co2 + v_value;
        v_lines := v_lines || jsonb_build_object('source', 'urea', 'gas', 'CO2', 'kg', round(v_value, 3),
            'values', jsonb_build_object('urea_t', (v_in ->> 'urea_t')::numeric, 'ef', (p_factors ->> 'urea')::numeric));
    end if;

    -- CO2, fuel: litres × kg CO2 per litre
    foreach v_fuel in array array['diesel', 'gasoline', 'propane'] loop
        v_n := coalesce((v_in ->> (v_fuel || '_l'))::numeric, 0);
        continue when v_n <= 0;
        v_factor := (p_factors -> 'fuels' ->> v_fuel)::numeric;
        v_value := v_n * v_factor;
        v_co2 := v_co2 + v_value;
        v_lines := v_lines || jsonb_build_object('source', 'fuel', 'gas', 'CO2', 'category', v_fuel, 'kg', round(v_value, 3),
            'values', jsonb_build_object('litres', v_n, 'ef', v_factor));
    end loop;

    return jsonb_build_object(
        'lines', v_lines,
        'totals', jsonb_build_object('CH4', round(v_ch4, 3), 'N2O', round(v_n2o, 3), 'CO2', round(v_co2, 3)),
        'co2e', jsonb_build_object(
            'CH4', round(v_ch4 * p_gwp.ch4, 3),
            'N2O', round(v_n2o * p_gwp.n2o, 3),
            'CO2', round(v_co2, 3),
            'total', round(v_ch4 * p_gwp.ch4 + v_n2o * p_gwp.n2o + v_co2, 3)
        ),
        'gwp', jsonb_build_object('code', p_gwp.code, 'ch4', p_gwp.ch4, 'n2o', p_gwp.n2o),
        'temperature_c', v_temperature,
        'temperature_given', (p_inputs ->> 'temperature_c') is not null,
        'climate_band', v_band,
        'wet_climate', v_wet,
        'warnings', to_jsonb(v_warnings)
    );
end
$$;

-- The quick calculator: compute without saving anything.
create function public.preview_emission_estimate(p_inputs jsonb, p_gwp_set_code text default 'AR6') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    v_gwp public.gwp_sets;
    v_factors jsonb;
begin
    if auth.uid() is null then
        raise exception 'sign in first' using errcode = '42501';
    end if;
    if jsonb_array_length(coalesce(p_inputs -> 'livestock', '[]'::jsonb)) > 100 then
        raise exception 'too many livestock rows' using errcode = '22023';
    end if;
    select * into v_gwp from public.gwp_sets where code = p_gwp_set_code;
    if not found then
        raise exception 'unknown GWP set: %', p_gwp_set_code using errcode = '22023';
    end if;
    select factors into v_factors from public.emission_factor_sets where is_default;
    return private.compute_farm_emissions(p_inputs, v_factors, v_gwp);
end
$$;

-- Saved estimates now cover the whole farm (method 2). Earlier estimates keep
-- their method and stay readable.
drop function public.create_emission_estimate(uuid, integer, text, text);

create function public.create_emission_estimate(
    p_farm_id uuid,
    p_year integer,
    p_gwp_set_code text default 'AR6',
    p_notes text default null
) returns public.emission_estimates
language plpgsql security definer set search_path = '' as $$
declare
    v_farm public.farms;
    v_factor_set public.emission_factor_sets;
    v_gwp public.gwp_sets;
    v_inputs jsonb;
    v_result jsonb;
    v_previous_id uuid;
    v_estimate public.emission_estimates;
begin
    select * into v_farm from public.farms where id = p_farm_id;
    if not found or not private.can_write_producer(v_farm.organization_id, v_farm.producer_id) then
        raise exception 'farm not found or not allowed' using errcode = '42501';
    end if;

    select * into v_gwp from public.gwp_sets where code = p_gwp_set_code;
    if not found then
        raise exception 'unknown GWP set: %', p_gwp_set_code using errcode = '22023';
    end if;
    select * into v_factor_set from public.emission_factor_sets where is_default;

    v_inputs := jsonb_build_object(
        'year', p_year,
        'temperature_c', v_farm.average_temperature_c,
        'wet_climate', v_farm.wet_climate,
        'livestock', coalesce((
            select jsonb_agg(jsonb_build_object('category', li.category_code, 'head_count', li.head_count,
                                                'manure_system', li.manure_system) order by c.sort_order)
            from public.livestock_inventories li
            join public.livestock_categories c on c.code = li.category_code
            where li.farm_id = p_farm_id and li.year = p_year and li.head_count > 0
        ), '[]'::jsonb),
        'inputs', coalesce((
            select to_jsonb(fi) - array['id', 'organization_id', 'producer_id', 'farm_id', 'year', 'notes',
                                        'created_by', 'created_at', 'updated_at']
            from public.farm_inputs fi where fi.farm_id = p_farm_id and fi.year = p_year
        ), '{}'::jsonb)
    );

    if jsonb_array_length(v_inputs -> 'livestock') = 0 and v_inputs -> 'inputs' = '{}'::jsonb then
        raise exception 'nothing recorded for this farm in %', p_year using errcode = '22023';
    end if;

    v_result := private.compute_farm_emissions(v_inputs, v_factor_set.factors, v_gwp);

    select e.id into v_previous_id
    from public.emission_estimates e
    where e.farm_id = p_farm_id and e.year = p_year
    order by e.created_at desc
    limit 1;

    insert into public.emission_estimates (
        farm_id, year, method_code, method_version, factor_set_id, gwp_set_code,
        inputs, results, warnings, ch4_kg, n2o_kg, co2_kg, co2e_kg, supersedes_id, notes
    ) values (
        p_farm_id, p_year, 'ipcc2006_tier1_farm', 2, v_factor_set.id, v_gwp.code,
        v_inputs, v_result,
        array(select jsonb_array_elements_text(v_result -> 'warnings')),
        (v_result -> 'totals' ->> 'CH4')::numeric,
        (v_result -> 'totals' ->> 'N2O')::numeric,
        (v_result -> 'totals' ->> 'CO2')::numeric,
        (v_result -> 'co2e' ->> 'total')::numeric,
        v_previous_id,
        nullif(btrim(p_notes), '')
    )
    returning * into v_estimate;

    return v_estimate;
end
$$;

grant execute on function
    public.create_emission_estimate(uuid, integer, text, text),
    public.preview_emission_estimate(jsonb, text)
to authenticated;
