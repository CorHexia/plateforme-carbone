-- An estimate can also be typed in: a result the organization already has (another
-- tool, an advisor, a report), saved as it is. Nothing is calculated for it, so it has
-- no factor set and no GWP set. The calculation (public.create_emission_estimate) stays
-- as it was: a farm's estimates now come from one or the other.
--
-- Same rules for both: whoever may write the farm's data adds one, nobody changes or
-- deletes one, and a new estimate for the same year replaces the previous one.

alter table public.emission_estimates
    add column entry_mode text not null default 'calculated' check (entry_mode in ('calculated', 'entered')),
    -- Where a typed-in result comes from ("Holos 4", "Rapport GES 2025"…), in the person's words.
    add column origin text check (origin is null or length(origin) <= 200),
    alter column factor_set_id drop not null,
    alter column gwp_set_code drop not null,
    add constraint emission_estimates_calculated_check
        check (entry_mode = 'entered' or (factor_set_id is not null and gwp_set_code is not null)),
    add constraint emission_estimates_entered_check
        check (entry_mode = 'calculated' or (ch4_kg >= 0 and n2o_kg >= 0 and co2_kg >= 0 and co2e_kg >= 0));

comment on column public.emission_estimates.entry_mode is
    'calculated: the result of the engine (inputs, results, factor set and GWP set say how). '
    'entered: a result typed in as it is; the total is given, each gas only when the person has it (0 otherwise).';

-- The only way to type one in. The total comes in tonnes of CO2e, as people read and
-- write it; the table keeps kilograms, as for the calculated ones.
create function privileged.create_entered_estimate(
    p_farm_id uuid,
    p_year integer,
    p_co2e_t numeric,
    p_ch4_kg numeric default null,
    p_n2o_kg numeric default null,
    p_co2_kg numeric default null,
    p_origin text default null,
    p_notes text default null
) returns public.emission_estimates
language plpgsql security definer set search_path = '' as $$
declare
    v_farm public.farms;
    v_previous_id uuid;
    v_estimate public.emission_estimates;
begin
    perform private.require_mfa();

    select * into v_farm from public.farms where id = p_farm_id;
    if not found or not private.can_write_producer(v_farm.organization_id, v_farm.producer_id) then
        raise exception 'farm not found or not allowed' using errcode = '42501';
    end if;

    if p_year is null or p_year not between 1990 and 2100 then
        raise exception 'the year of an estimate is between 1990 and 2100' using errcode = '22023';
    end if;
    if p_co2e_t is null then
        raise exception 'an entered estimate needs its total' using errcode = '22023';
    end if;
    if least(p_co2e_t, coalesce(p_ch4_kg, 0), coalesce(p_n2o_kg, 0), coalesce(p_co2_kg, 0)) < 0 then
        raise exception 'the amounts of an estimate cannot be negative' using errcode = '22023';
    end if;

    -- The year's current estimate: the one no other has replaced yet.
    select e.id into v_previous_id
    from public.emission_estimates e
    where e.farm_id = p_farm_id and e.year = p_year
      and not exists (select 1 from public.emission_estimates n where n.supersedes_id = e.id)
    order by e.created_at desc
    limit 1;

    insert into public.emission_estimates (
        farm_id, year, entry_mode, method_code, method_version, inputs, results,
        ch4_kg, n2o_kg, co2_kg, co2e_kg, supersedes_id, origin, notes
    ) values (
        p_farm_id, p_year, 'entered', 'entered', 0, '{}'::jsonb, '{}'::jsonb,
        round(coalesce(p_ch4_kg, 0), 3),
        round(coalesce(p_n2o_kg, 0), 3),
        round(coalesce(p_co2_kg, 0), 3),
        round(p_co2e_t * 1000, 3),
        v_previous_id,
        nullif(btrim(p_origin), ''),
        nullif(btrim(p_notes), '')
    )
    returning * into v_estimate;

    return v_estimate;
end
$$;

revoke execute on function privileged.create_entered_estimate(uuid, integer, numeric, numeric, numeric, numeric, text, text) from public, anon;
grant execute on function privileged.create_entered_estimate(uuid, integer, numeric, numeric, numeric, numeric, text, text) to authenticated, service_role;

-- Its door: what the app calls, with the caller's rights.
create function public.create_entered_estimate(
    p_farm_id uuid,
    p_year integer,
    p_co2e_t numeric,
    p_ch4_kg numeric default null,
    p_n2o_kg numeric default null,
    p_co2_kg numeric default null,
    p_origin text default null,
    p_notes text default null
) returns public.emission_estimates
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.create_entered_estimate(p_farm_id, p_year, p_co2e_t, p_ch4_kg, p_n2o_kg, p_co2_kg, p_origin, p_notes);
end;

revoke execute on function public.create_entered_estimate(uuid, integer, numeric, numeric, numeric, numeric, text, text) from public, anon;
grant execute on function public.create_entered_estimate(uuid, integer, numeric, numeric, numeric, numeric, text, text) to authenticated, service_role;
