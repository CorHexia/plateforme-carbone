-- Emission intensity: a farm's emissions per kg of what it produces.
--
--   dairy farm: kg CO2e per kg of corrected milk (lait corrigé pour le gras et
--               la protéine, LCGP; FPCM in English): the milk brought to 4 %
--               fat and 3.3 % protein, so that farms and years compare;
--   beef farm:  kg CO2e per kg of meat.
--
-- The total in t CO2e says how much a farm emits; the intensity says how well
-- it produces. A farm that grows can emit more in all while emitting less per
-- kg, and several practices (ration, health, age at first calving, milkings)
-- mostly raise production: the intensity shows what they bring.
--
-- * farm_carbon_assessments.intensity_kg_per_kg_meat, beside
--   intensity_kg_per_kg_milk (20261123230400): both are read from the GHG
--   report.
-- * farm_practices.estimated_reduction_kg_per_kg_milk and
--   estimated_reduction_kg_per_kg_meat: how much the practice should lower
--   each intensity, beside its estimated yearly reduction in t CO2e and %.
--   The app asks for the one the farm's productions call for (dairy: milk,
--   beef: meat) and suggests a value from the reference assessment.
-- * privileged.partner_portal hands both out with the practices and the
--   assessments, and each practice's farm now says what it produces. The
--   function is patched where it stands (as 20261129001000 does for a
--   project's first counted year), so the two migrations keep each other's
--   keys whichever is applied first.
--
-- Both are entered by the team; nothing is computed here. Checked by
-- supabase/tests/021_emission_intensity.sql.

alter table public.farm_carbon_assessments
    add column intensity_kg_per_kg_meat numeric(10, 4) check (intensity_kg_per_kg_meat >= 0);

comment on column public.farm_carbon_assessments.intensity_kg_per_kg_milk is
    'kg CO2e per kg of fat- and protein-corrected milk (LCGP / FPCM), from the GHG report.';
comment on column public.farm_carbon_assessments.intensity_kg_per_kg_meat is
    'kg CO2e per kg of meat, from the GHG report.';

grant insert (intensity_kg_per_kg_meat), update (intensity_kg_per_kg_meat)
    on public.farm_carbon_assessments to authenticated;

alter table public.farm_practices
    add column estimated_reduction_kg_per_kg_milk numeric(10, 4) check (estimated_reduction_kg_per_kg_milk >= 0),
    add column estimated_reduction_kg_per_kg_meat numeric(10, 4) check (estimated_reduction_kg_per_kg_meat >= 0);

comment on column public.farm_practices.estimated_reduction_kg_per_kg_milk is
    'How much the practice should lower the farm''s intensity, in kg CO2e per kg of corrected milk (LCGP / FPCM).';
comment on column public.farm_practices.estimated_reduction_kg_per_kg_meat is
    'How much the practice should lower the farm''s intensity, in kg CO2e per kg of meat.';

grant insert (estimated_reduction_kg_per_kg_milk, estimated_reduction_kg_per_kg_meat),
      update (estimated_reduction_kg_per_kg_milk, estimated_reduction_kg_per_kg_meat)
    on public.farm_practices to authenticated;

-- The partner portal --------------------------------------------------------------------------
-- Three additions to privileged.partner_portal, made in the function as it is:
-- a full rewrite from an older copy would drop what later migrations added.
do $$
declare
    v_definition text := pg_get_functiondef('privileged.partner_portal(uuid)'::regprocedure);
    v_patched text;
begin
    -- A practice: how much it should lower each intensity.
    v_patched := replace(
        v_definition,
        $a$'estimated_reduction_pct', fp.estimated_reduction_pct, 'estimated_total_t', fp.estimated_total_t,$a$,
        $a$'estimated_reduction_pct', fp.estimated_reduction_pct, 'estimated_total_t', fp.estimated_total_t,
                'estimated_reduction_kg_per_kg_milk', fp.estimated_reduction_kg_per_kg_milk,
                'estimated_reduction_kg_per_kg_meat', fp.estimated_reduction_kg_per_kg_meat,$a$
    );
    if v_patched = v_definition then
        raise exception 'partner_portal: the practice''s estimates were not found';
    end if;
    v_definition := v_patched;

    -- A practice's farm says what it produces (the one followed by the practice's years).
    v_patched := regexp_replace(
        v_definition,
        $a$'farm', jsonb_build_object\('id', f\.id, 'name', f\.name\),(\s+)'years', \($a$,
        $a$'farm', jsonb_build_object('id', f.id, 'name', f.name, 'production_types', to_jsonb(f.production_types)),\1'years', ($a$
    );
    if v_patched = v_definition then
        raise exception 'partner_portal: the practice''s farm was not found';
    end if;
    v_definition := v_patched;

    -- An assessment: the intensity per kg of meat beside the one per kg of milk.
    v_patched := replace(
        v_definition,
        $a$'intensity_kg_per_kg_milk', a.intensity_kg_per_kg_milk, 'report_status', a.report_status$a$,
        $a$'intensity_kg_per_kg_milk', a.intensity_kg_per_kg_milk, 'intensity_kg_per_kg_meat', a.intensity_kg_per_kg_meat,
                'report_status', a.report_status$a$
    );
    if v_patched = v_definition then
        raise exception 'partner_portal: the assessment''s intensity was not found';
    end if;
    execute v_patched;
end
$$;
