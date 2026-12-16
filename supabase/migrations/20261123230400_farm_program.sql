-- The decarbonization program's view of a farm: the columns of the
-- program's dashboard sheet ("Tableau de bord").
--
--   Coop, client type, the coop's expert advisors (agronomy, crops, dairy),
--   whether the farm has a decarbonization plan and reduction practices
--   ("Pratiques de réduction": yes, no or pending; the farm's practices are
--   followed once it is yes or pending);
--   the reference carbon assessment, then one assessment per project year:
--   year of data collection, t CO2e, kg CO2e per kg of milk, GHG report.
--
-- Assessments are typed in from the GHG reports; they are not the app's own
-- estimates, which stay in emission_estimates.

alter table public.farms
    add column cooperative text check (cooperative is null or length(cooperative) <= 200),
    add column client_type text check (client_type is null or length(client_type) <= 50),
    add column expert_agro text check (expert_agro is null or length(expert_agro) <= 200),
    add column expert_crops text check (expert_crops is null or length(expert_crops) <= 200),
    add column expert_dairy text check (expert_dairy is null or length(expert_dairy) <= 200),
    add column decarbonization_plan text check (decarbonization_plan in ('yes', 'no', 'pending')),
    add column reduction_practices text check (reduction_practices in ('yes', 'no', 'pending'));

comment on column public.farms.client_type is
    'The farm''s relationship with the organization (member, client, prospect…), as a code.';
comment on column public.farms.reduction_practices is
    'Whether the farm adopts reduction practices (yes, no, pending); its practices are followed in farm_practices.';

grant insert (cooperative, client_type, expert_agro, expert_crops, expert_dairy, decarbonization_plan, reduction_practices)
    on public.farms to authenticated;
grant update (cooperative, client_type, expert_agro, expert_crops, expert_dairy, decarbonization_plan, reduction_practices)
    on public.farms to authenticated;

-- Carbon assessments --------------------------------------------------------------------

create table public.farm_carbon_assessments (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid not null references public.farms (id) on delete cascade,
    -- reference: the starting point the reductions are measured against;
    -- follow_up: one per project year.
    kind text not null check (kind in ('reference', 'follow_up')),
    year integer not null check (year between 1990 and 2100),
    collection_year integer check (collection_year between 1990 and 2100),
    total_t_co2e numeric(14, 3) check (total_t_co2e >= 0),
    intensity_kg_per_kg_milk numeric(10, 4) check (intensity_kg_per_kg_milk >= 0),
    report_status text check (report_status in ('yes', 'no', 'pending')),
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (farm_id, kind, year)
);

create index farm_carbon_assessments_producer_idx on public.farm_carbon_assessments (producer_id);

create trigger farm_carbon_assessments_inherit before insert or update of farm_id on public.farm_carbon_assessments
    for each row execute function private.inherit_from_farm();
create trigger farm_carbon_assessments_stamp before insert on public.farm_carbon_assessments
    for each row execute function private.stamp_created_by();
create trigger farm_carbon_assessments_touch before update on public.farm_carbon_assessments
    for each row execute function private.touch_updated_at();
create trigger farm_carbon_assessments_audit after insert or update or delete on public.farm_carbon_assessments
    for each row execute function private.audit_row_change();

alter table public.farm_carbon_assessments enable row level security;

create policy farm_carbon_assessments_select on public.farm_carbon_assessments for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy farm_carbon_assessments_insert on public.farm_carbon_assessments for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_carbon_assessments_update on public.farm_carbon_assessments for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_carbon_assessments_delete on public.farm_carbon_assessments for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

grant select, delete on public.farm_carbon_assessments to authenticated;
grant insert (farm_id, kind, year, collection_year, total_t_co2e, intensity_kg_per_kg_milk, report_status, notes)
    on public.farm_carbon_assessments to authenticated;
grant update (kind, year, collection_year, total_t_co2e, intensity_kg_per_kg_milk, report_status, notes)
    on public.farm_carbon_assessments to authenticated;
