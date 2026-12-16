-- The performance incentive is confirmed, farm by farm.
--
-- Until now nothing decided when a farm's performance incentive was due. Its
-- amount (the project's performance incentive × observed ÷ estimated reduction
-- of the farm's practices in the project, at most the whole incentive) was
-- recomputed from the follow-up each time it was shown, and counted in the
-- project's incentives from the first tonne entered.
--
-- It now takes a person: at the end of the project, whoever manages projects
-- looks at the calculation for a farm and confirms the amount, as calculated
-- or changed. Only a confirmed amount counts in what the project pays. The
-- confirmation is kept on the farm's enrollment (public.project_farms):
--   performance_amount       the amount confirmed; null = not confirmed
--   performance_note         a word about it (why it differs from the calculation…)
--   performance_confirmed_at, performance_confirmed_by
--                            when and who: filled here, never by the API
--   performance_calculated   what the formula gave at that moment, with its terms:
--   performance_full         the project's performance incentive,
--   performance_estimated_t  the farm's estimated reduction over the project,
--   performance_observed_t   and the reduction observed over the counted years
-- Another amount confirmed later takes a new picture of the calculation; an
-- emptied amount withdraws the confirmation. Follow-up entered afterwards
-- changes the calculation the app shows, never the confirmed amount.
--
-- 1. The columns, and what the API may write.
-- 2. The calculation, as the app does it (src/farmPractices/incentives.ts).
-- 3. The confirmation: who, when, and the calculation at that moment.
-- 4. The partner portal hands each practice's enrollment over, with it.

-- 1. The columns ----------------------------------------------------------------------------------

alter table public.project_farms
    add column performance_amount numeric(12, 2)
        constraint project_farms_performance_amount_check check (performance_amount >= 0),
    add column performance_note text
        constraint project_farms_performance_note_check check (performance_note is null or length(performance_note) <= 2000),
    add column performance_confirmed_at timestamptz,
    add column performance_confirmed_by uuid references auth.users (id) on delete set null,
    add column performance_calculated numeric(12, 2),
    add column performance_full numeric(12, 2),
    add column performance_estimated_t numeric,
    add column performance_observed_t numeric;

comment on column public.project_farms.performance_amount is
    'The farm''s performance incentive for the project, once confirmed (as calculated, or changed); null = not confirmed. Only a confirmed amount counts as paid.';
comment on column public.project_farms.performance_calculated is
    'What the formula gave when the amount was confirmed: performance_full × performance_observed_t ÷ performance_estimated_t, at most performance_full.';

-- Those who manage projects (the table's update rule) confirm, change and withdraw; the rest is filled below.
grant update (performance_amount, performance_note) on public.project_farms to authenticated;

-- 2. The calculation ------------------------------------------------------------------------------
-- The farm's practices in the project, all of them: the estimated reduction over
-- each practice's duration against the reduction observed in the years the
-- project counts (from its first counted year on), as a share of the project's
-- performance incentive, never less than nothing nor more than the whole of it.
create function private.performance_incentive(
    p_project_id uuid,
    p_farm_id uuid,
    out full_amount numeric,
    out estimated_t numeric,
    out observed_t numeric,
    out amount numeric
)
language sql stable set search_path = '' as $$
    select p.performance_incentive,
           t.estimated_t,
           t.observed_t,
           round(
               coalesce(p.performance_incentive, 0)
               * case when t.estimated_t > 0 then least(1, greatest(0, t.observed_t / t.estimated_t)) else 0 end,
               2
           )
    from public.projects p
    cross join lateral (
        select coalesce(sum(fp.estimated_total_t), 0) as estimated_t,
               coalesce(sum(followed.observed_t), 0) as observed_t
        from public.farm_practices fp
        left join lateral (
            select sum(y.reduction_t) as observed_t
            from public.farm_practice_years y
            where y.farm_practice_id = fp.id
              and y.year >= coalesce(private.project_first_year(p.incentives_start_year, p.start_date), y.year)
        ) as followed on true
        where fp.project_id = p.id and fp.farm_id = p_farm_id
    ) as t
    where p.id = p_project_id
$$;

revoke execute on function private.performance_incentive(uuid, uuid) from public, anon, authenticated;

-- 3. The confirmation -----------------------------------------------------------------------------

create function private.confirm_performance_incentive() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_calculation record;
begin
    new.performance_note := nullif(btrim(new.performance_note), '');

    -- Not confirmed (or withdrawn): nothing is kept about it.
    if new.performance_amount is null then
        new.performance_note := null;
        new.performance_confirmed_at := null;
        new.performance_confirmed_by := null;
        new.performance_calculated := null;
        new.performance_full := null;
        new.performance_estimated_t := null;
        new.performance_observed_t := null;
        return new;
    end if;

    -- The same amount (its note corrected): the confirmation stands as it was made.
    if new.performance_amount is not distinct from old.performance_amount then
        new.performance_confirmed_at := old.performance_confirmed_at;
        new.performance_confirmed_by := old.performance_confirmed_by;
        new.performance_calculated := old.performance_calculated;
        new.performance_full := old.performance_full;
        new.performance_estimated_t := old.performance_estimated_t;
        new.performance_observed_t := old.performance_observed_t;
        return new;
    end if;

    select * into v_calculation from private.performance_incentive(new.project_id, new.farm_id);
    if coalesce(v_calculation.full_amount, 0) <= 0 then
        raise exception 'the project has no performance incentive' using errcode = '23514';
    end if;
    if new.performance_amount > v_calculation.full_amount then
        raise exception 'performance amount above the project''s incentive' using errcode = '23514';
    end if;

    -- A psql session (no signed-in user) keeps the author it passes, as for created_by.
    new.performance_confirmed_at := now();
    new.performance_confirmed_by := coalesce(auth.uid(), new.performance_confirmed_by);
    new.performance_calculated := v_calculation.amount;
    new.performance_full := v_calculation.full_amount;
    new.performance_estimated_t := v_calculation.estimated_t;
    new.performance_observed_t := v_calculation.observed_t;
    return new;
end
$$;

create trigger project_farms_confirm_performance before update of performance_amount, performance_note on public.project_farms
    for each row execute function private.confirm_performance_incentive();

-- 4. The partner portal ---------------------------------------------------------------------------
-- Each practice comes with its farm's enrollment in the project: the confirmed
-- amount, when, and the calculation kept with it. Not the team's note, nor who
-- confirmed. privileged.partner_portal is patched where it stands, so whatever
-- else it holds is kept.
do $$
declare
    v_oid oid := 'privileged.partner_portal(uuid)'::regprocedure;
    v_definition text := pg_get_functiondef(v_oid);
    v_anchor constant text := $a$'years', ($a$;
begin
    if (length(v_definition) - length(replace(v_definition, v_anchor, ''))) / length(v_anchor) <> 1 then
        raise exception 'partner_portal: a practice''s years were not found exactly once';
    end if;
    execute replace(
        v_definition,
        v_anchor,
        $a$'enrollment', (
                    select jsonb_build_object(
                        'id', pf.id, 'status', pf.status,
                        'performance_amount', pf.performance_amount, 'performance_confirmed_at', pf.performance_confirmed_at,
                        'performance_calculated', pf.performance_calculated, 'performance_full', pf.performance_full,
                        'performance_estimated_t', pf.performance_estimated_t, 'performance_observed_t', pf.performance_observed_t)
                    from public.project_farms pf
                    where pf.project_id = fp.project_id and pf.farm_id = fp.farm_id
                ),
                'years', ($a$
    );
end
$$;
