-- The program's rules, so the sheet fills itself where it can.
--
-- 1. What a practice applies to (herd, fields, manure, energy, other): the
--    sheet's "Champs" and "Superficie" columns only mean something for
--    practices done in the fields; for the others they read "NA".
-- 2. Document categories for the program's own papers: the GHG report, the
--    decarbonization plan, and the proofs of adoption.
-- 3. Eligibility for the adoption incentive is no longer typed: it follows
--    from the year's proof and verification. "NA" before the practice is in
--    place; "yes" once the proof is in and an advisor verified it; "no" if
--    either is no; "pending" otherwise. Changing when the practice was put in
--    place recomputes its years.
-- 4. Progress follows the facts: an actual implementation year means the
--    practice is implemented, and an advisor's verification means it is
--    verified (never moving an abandoned practice, never moving backwards).

-- 1. Scope of a practice -------------------------------------------------------------------

alter table public.practices
    add column scope text not null default 'herd' check (scope in ('herd', 'fields', 'manure', 'energy', 'other'));

update public.practices set scope = 'manure' where code = 'V6';

grant insert (scope) on public.practices to authenticated;
grant update (scope) on public.practices to authenticated;

drop function private.default_practices();
create function private.default_practices()
returns table (code text, name text, description text, color text, sort_order integer, scope text)
language sql immutable set search_path = '' as $$
    values
        ('A1', 'Optimiser la ration',
         'Ajuster la ration (qualité des fourrages, concentrés, équilibre énergie et protéines) pour mieux nourrir le troupeau : la digestion produit moins de méthane par litre de lait.',
         '#2f6b3a', 10, 'herd'),
        ('A2', 'Ajouter des lipides dans la ration (+A1)',
         'Ajouter des matières grasses (graines oléagineuses, huiles) à une ration déjà optimisée (A1) : les lipides freinent la fermentation qui produit le méthane dans le rumen.',
         '#8a5a0b', 20, 'herd'),
        ('A3', 'Améliorer la santé et le bien-être des animaux',
         'Prévenir les maladies (mammites, boiteries) et réduire le stress : des vaches en santé produisent plus longtemps, donc moins d’émissions par litre de lait.',
         '#a63d62', 30, 'herd'),
        ('A4', 'Viser un âge au premier vêlage de 24 mois ou moins',
         'Faire vêler les génisses plus jeunes : moins d’animaux non productifs à nourrir et à loger, donc moins d’émissions pour le même troupeau laitier.',
         '#2c5f96', 40, 'herd'),
        ('A6', 'Augmenter le taux de reproduction',
         'Mieux détecter les chaleurs et réussir les saillies : moins de jours ouverts et moins d’animaux de remplacement pour la même production.',
         '#5845b3', 50, 'herd'),
        ('A7', 'Augmenter le nombre de traites',
         'Passer à trois traites par jour (ou au robot) : chaque vache produit plus de lait, ce qui répartit ses émissions sur plus de litres.',
         '#22706a', 60, 'herd'),
        ('A8', 'Ajouter le Bovaer (3-NOP) à la ration',
         'Additif alimentaire (3-nitrooxypropanol) qui bloque une enzyme de la production de méthane dans le rumen ; servi chaque jour avec la ration.',
         '#3f6183', 70, 'herd'),
        ('V6', 'Vider fréquemment la fosse',
         'Vider la fosse à lisier plus souvent, surtout avant les chaleurs : moins de lisier stocké au chaud, donc moins de méthane dégagé.',
         '#9a4f1c', 80, 'manure')
$$;

create or replace function private.seed_default_practices() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    insert into public.practices (organization_id, code, name, description, color, sort_order, scope)
    select new.id, d.code, d.name, d.description, d.color, d.sort_order, d.scope
    from private.default_practices() as d
    on conflict (organization_id, code) do nothing;
    return null;
end
$$;

create or replace function public.restore_default_practices(p_organization_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
    v_added integer;
begin
    if not p_organization_id = any (authz.orgs_with('settings.manage')) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    insert into public.practices (organization_id, code, name, description, color, sort_order, scope)
    select p_organization_id, d.code, d.name, d.description, d.color, d.sort_order, d.scope
    from private.default_practices() as d
    on conflict (organization_id, code) do nothing;
    get diagnostics v_added = row_count;
    return v_added;
end
$$;

-- 2. The program's documents ---------------------------------------------------------------------

alter table public.documents drop constraint documents_category_check;
alter table public.documents add constraint documents_category_check check (category in (
    'contract', 'invoice', 'certificate', 'lab_analysis', 'fertilization_plan', 'report', 'photo', 'other',
    'ghg_report', 'decarbonization_plan', 'proof'
));

-- 3. Eligibility for the adoption incentive follows from proof and verification ------------------

create function private.derive_adoption_eligibility() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_implemented_year integer;
    v_status text;
begin
    select fp.implemented_year, fp.status into v_implemented_year, v_status
    from public.farm_practices fp where fp.id = new.farm_practice_id;

    new.adoption_eligible := case
        -- Not in place that year (or not yet at all): the incentive does not apply.
        when v_implemented_year is not null and new.year < v_implemented_year then 'na'
        when v_implemented_year is null and v_status not in ('implemented', 'verified') then 'na'
        when new.proof_received = 'yes' and new.advisor_verified = 'yes' then 'yes'
        when new.proof_received = 'no' or new.advisor_verified = 'no' then 'no'
        else 'pending'
    end;
    return new;
end
$$;

create trigger farm_practice_years_eligibility before insert or update on public.farm_practice_years
    for each row execute function private.derive_adoption_eligibility();

-- Typed by no one any more.
revoke insert (adoption_eligible), update (adoption_eligible) on public.farm_practice_years from authenticated;

-- When the practice's implementation year or progress changes, its years are recomputed.
create function private.refresh_practice_years() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    update public.farm_practice_years set year = year where farm_practice_id = new.id;
    return null;
end
$$;

create trigger farm_practices_refresh_years after update of implemented_year, status on public.farm_practices
    for each row
    when (old.implemented_year is distinct from new.implemented_year or old.status is distinct from new.status)
    execute function private.refresh_practice_years();

-- 4. Progress follows the facts ----------------------------------------------------------------------

-- An actual implementation year: the practice is in place.
create function private.promote_implemented_practice() returns trigger
language plpgsql set search_path = '' as $$
begin
    if new.implemented_year is not null and new.status in ('planned', 'in_progress') then
        new.status := 'implemented';
    end if;
    return new;
end
$$;

create trigger farm_practices_promote before insert or update of implemented_year, status on public.farm_practices
    for each row execute function private.promote_implemented_practice();

-- An advisor verified a year: the practice is verified.
create function private.promote_verified_practice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if new.advisor_verified = 'yes' then
        update public.farm_practices set status = 'verified'
        where id = new.farm_practice_id and status in ('planned', 'in_progress', 'implemented');
    end if;
    return null;
end
$$;

create trigger farm_practice_years_verify after insert or update of advisor_verified on public.farm_practice_years
    for each row execute function private.promote_verified_practice();

-- Existing rows follow the new rules.
update public.farm_practices set status = 'implemented'
where implemented_year is not null and status in ('planned', 'in_progress');
update public.farm_practice_years set year = year;

revoke execute on all functions in schema private from public, anon;
