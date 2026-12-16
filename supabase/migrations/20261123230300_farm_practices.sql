-- The reduction practices of a farm: which practice of the catalogue, under
-- which project, how far along it is, and what it is expected to save. These
-- are the columns of the program's "Pratiques de réduction" sheet:
--
--   planned / actual year of implementation, duration, fields and area,
--   estimated yearly reduction (t CO2e and %), follow-up and support, cost,
--   subsidy, eligibility for the performance incentive;
--   then, year by year, the reduction actually observed (t CO2e and %),
--   whether the proof was received, whether an advisor verified it, and
--   whether the farm is eligible for that year's adoption incentive.
--
-- Each practice has a thread of notes and its own documents (the producer's
-- documents, with versions, tied to the practice). Who may read or change
-- them follows the producer, like the rest of a farm's data.

-- Practices of a farm ------------------------------------------------------------------

create table public.farm_practices (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid not null references public.farms (id) on delete cascade,
    -- A practice in use cannot leave the catalogue; it can be archived.
    practice_id uuid not null references public.practices (id) on delete restrict,
    project_id uuid references public.projects (id) on delete set null,
    status text not null default 'planned'
        check (status in ('planned', 'in_progress', 'implemented', 'verified', 'abandoned')),
    planned_year integer check (planned_year between 1990 and 2100),
    implemented_year integer check (implemented_year between 1990 and 2100),
    duration_years integer check (duration_years between 1 and 50),
    fields text check (fields is null or length(fields) <= 500),
    area_ha numeric(12, 2) check (area_ha >= 0),
    -- Estimated yearly reduction, and over the whole duration.
    estimated_reduction_t numeric(12, 3) check (estimated_reduction_t >= 0),
    estimated_reduction_pct numeric(6, 2) check (estimated_reduction_pct between 0 and 100),
    estimated_total_t numeric generated always as (estimated_reduction_t * duration_years) stored,
    follow_up text check (follow_up in ('yes', 'no', 'pending')),
    cost_level text check (cost_level in ('low', 'medium', 'high')),
    subsidy text check (subsidy in ('yes', 'no', 'pending')),
    performance_eligible text check (performance_eligible in ('yes', 'no', 'pending')),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique nulls not distinct (farm_id, practice_id, project_id),
    -- A practice under a project belongs to a producer enrolled in it; when
    -- the producer leaves the project, the practice stays, without project.
    foreign key (project_id, producer_id) references public.project_producers (project_id, producer_id)
        on delete set null (project_id)
);

create index farm_practices_farm_idx on public.farm_practices (farm_id);
create index farm_practices_producer_idx on public.farm_practices (producer_id);
create index farm_practices_project_idx on public.farm_practices (project_id) where project_id is not null;
create index farm_practices_practice_idx on public.farm_practices (practice_id);

-- Runs after the inherit trigger (triggers fire in name order).
create function private.check_farm_practice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if tg_op = 'INSERT' or new.practice_id is distinct from old.practice_id then
        if not exists (
            select 1 from public.practices p
            where p.id = new.practice_id and p.organization_id = new.organization_id and p.active
        ) then
            raise exception 'this practice is not offered by the organization' using errcode = '23514';
        end if;
    end if;
    return new;
end
$$;

create trigger farm_practices_inherit before insert or update of farm_id on public.farm_practices
    for each row execute function private.inherit_from_farm();
create trigger farm_practices_validate before insert or update of farm_id, practice_id on public.farm_practices
    for each row execute function private.check_farm_practice();
create trigger farm_practices_stamp before insert on public.farm_practices
    for each row execute function private.stamp_created_by();
create trigger farm_practices_touch before update on public.farm_practices
    for each row execute function private.touch_updated_at();
create trigger farm_practices_audit after insert or update or delete on public.farm_practices
    for each row execute function private.audit_row_change();

-- Children of a farm practice take its organization, producer and farm.
create function private.inherit_from_farm_practice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select fp.organization_id, fp.producer_id, fp.farm_id into new.organization_id, new.producer_id, new.farm_id
    from public.farm_practices fp where fp.id = new.farm_practice_id;
    if new.farm_id is null then
        raise exception 'farm practice % does not exist', new.farm_practice_id using errcode = '23503';
    end if;
    return new;
end
$$;

-- Year-by-year follow-up ------------------------------------------------------------------

create table public.farm_practice_years (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid not null references public.farms (id) on delete cascade,
    farm_practice_id uuid not null references public.farm_practices (id) on delete cascade,
    year integer not null check (year between 1990 and 2100),
    -- Observed reduction; negative when emissions went up.
    reduction_t numeric(12, 3),
    reduction_pct numeric(6, 2) check (reduction_pct between -100 and 100),
    proof_received text check (proof_received in ('yes', 'no', 'pending')),
    advisor_verified text check (advisor_verified in ('yes', 'no', 'pending')),
    adoption_eligible text check (adoption_eligible in ('yes', 'no', 'pending', 'na')),
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (farm_practice_id, year)
);

create index farm_practice_years_producer_idx on public.farm_practice_years (producer_id);
create index farm_practice_years_farm_idx on public.farm_practice_years (farm_id, year);

create trigger farm_practice_years_inherit before insert or update of farm_practice_id on public.farm_practice_years
    for each row execute function private.inherit_from_farm_practice();
create trigger farm_practice_years_stamp before insert on public.farm_practice_years
    for each row execute function private.stamp_created_by();
create trigger farm_practice_years_touch before update on public.farm_practice_years
    for each row execute function private.touch_updated_at();
create trigger farm_practice_years_audit after insert or update or delete on public.farm_practice_years
    for each row execute function private.audit_row_change();

-- Notes ------------------------------------------------------------------------------
-- A thread per practice. Anyone who may write the producer's data adds one;
-- its author changes or deletes it, and so do admins and managers.

create table public.farm_practice_notes (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid not null references public.farms (id) on delete cascade,
    farm_practice_id uuid not null references public.farm_practices (id) on delete cascade,
    body text not null check (length(btrim(body)) between 1 and 5000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index farm_practice_notes_practice_idx on public.farm_practice_notes (farm_practice_id, created_at desc);
create index farm_practice_notes_producer_idx on public.farm_practice_notes (producer_id);

-- Names next to notes: PostgREST embeds the author's profile through this key.
alter table public.farm_practice_notes
    add constraint farm_practice_notes_author_fkey
    foreign key (created_by) references public.profiles (id) on delete set null;

create trigger farm_practice_notes_inherit before insert or update of farm_practice_id on public.farm_practice_notes
    for each row execute function private.inherit_from_farm_practice();
create trigger farm_practice_notes_stamp before insert on public.farm_practice_notes
    for each row execute function private.stamp_created_by();
create trigger farm_practice_notes_touch before update on public.farm_practice_notes
    for each row execute function private.touch_updated_at();
create trigger farm_practice_notes_audit after insert or update or delete on public.farm_practice_notes
    for each row execute function private.audit_row_change();

-- Documents of a practice --------------------------------------------------------------
-- A document can be about one practice of a farm (an invoice, a proof, a
-- report). It stays in the producer's documents, with its versions; deleting
-- the practice keeps the document, as deleting a farm does.

alter table public.documents
    add column farm_practice_id uuid references public.farm_practices (id) on delete set null;

create index documents_farm_practice_idx on public.documents (farm_practice_id) where farm_practice_id is not null;

create or replace function private.prepare_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
    v_metadata jsonb;
    v_practice_farm_id uuid;
begin
    select p.organization_id into new.organization_id
    from public.producers p where p.id = new.producer_id;
    if new.organization_id is null then
        raise exception 'producer % does not exist', new.producer_id using errcode = '23503';
    end if;

    -- A document about a practice belongs to that practice's farm.
    if new.farm_practice_id is not null then
        select fp.farm_id into v_practice_farm_id
        from public.farm_practices fp
        where fp.id = new.farm_practice_id and fp.producer_id = new.producer_id;
        if v_practice_farm_id is null then
            raise exception 'this practice does not belong to the producer' using errcode = '23514';
        end if;
        new.farm_id := v_practice_farm_id;
    end if;

    if new.farm_id is not null and not exists (
        select 1 from public.farms f where f.id = new.farm_id and f.producer_id = new.producer_id
    ) then
        raise exception 'this farm does not belong to the producer' using errcode = '23514';
    end if;

    if tg_op = 'INSERT' then
        v_folder := new.organization_id::text || '/producers/' || new.producer_id::text || '/' || new.id::text || '/';
        if left(new.file_path, length(v_folder)) <> v_folder
           or (new.thumbnail_path is not null and left(new.thumbnail_path, length(v_folder)) <> v_folder) then
            raise exception 'files must be stored under %', v_folder using errcode = '23514';
        end if;

        select o.metadata into v_metadata
        from storage.objects o
        where o.bucket_id = 'private' and o.name = new.file_path;
        if not found then
            raise exception 'the file % has not been uploaded', new.file_path using errcode = '23503';
        end if;
        new.size_bytes := (v_metadata ->> 'size')::bigint;
        new.mime_type := coalesce(nullif(v_metadata ->> 'mimetype', ''), new.mime_type);
    end if;
    return new;
end
$$;

drop trigger documents_prepare on public.documents;
create trigger documents_prepare before insert or update of producer_id, farm_id, farm_practice_id on public.documents
    for each row execute function private.prepare_document();

grant insert (farm_practice_id) on public.documents to authenticated;
grant update (farm_practice_id) on public.documents to authenticated;

-- Access ------------------------------------------------------------------------------

alter table public.farm_practices enable row level security;
alter table public.farm_practice_years enable row level security;
alter table public.farm_practice_notes enable row level security;

create policy farm_practices_select on public.farm_practices for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy farm_practices_insert on public.farm_practices for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_practices_update on public.farm_practices for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_practices_delete on public.farm_practices for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

create policy farm_practice_years_select on public.farm_practice_years for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy farm_practice_years_insert on public.farm_practice_years for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_practice_years_update on public.farm_practice_years for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_practice_years_delete on public.farm_practice_years for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

create policy farm_practice_notes_select on public.farm_practice_notes for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy farm_practice_notes_insert on public.farm_practice_notes for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy farm_practice_notes_update on public.farm_practice_notes for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or (created_by = (select auth.uid())
        and producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[]))
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or (created_by = (select auth.uid())
        and producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[]))
);
create policy farm_practice_notes_delete on public.farm_practice_notes for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or (created_by = (select auth.uid())
        and producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[]))
);

grant select, delete on public.farm_practices to authenticated;
grant insert (
    farm_id, practice_id, project_id, status, planned_year, implemented_year, duration_years, fields, area_ha,
    estimated_reduction_t, estimated_reduction_pct, follow_up, cost_level, subsidy, performance_eligible
) on public.farm_practices to authenticated;
grant update (
    practice_id, project_id, status, planned_year, implemented_year, duration_years, fields, area_ha,
    estimated_reduction_t, estimated_reduction_pct, follow_up, cost_level, subsidy, performance_eligible
) on public.farm_practices to authenticated;

grant select, delete on public.farm_practice_years to authenticated;
grant insert (
    farm_practice_id, year, reduction_t, reduction_pct, proof_received, advisor_verified, adoption_eligible, notes
) on public.farm_practice_years to authenticated;
grant update (
    year, reduction_t, reduction_pct, proof_received, advisor_verified, adoption_eligible, notes
) on public.farm_practice_years to authenticated;

grant select, delete on public.farm_practice_notes to authenticated;
grant insert (farm_practice_id, body) on public.farm_practice_notes to authenticated;
grant update (body) on public.farm_practice_notes to authenticated;
