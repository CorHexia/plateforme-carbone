-- Projects enroll farms, and a farm can change hands.
--
-- The program measures farms: each one has its reference carbon assessment,
-- its practices, its reductions and its incentives, and the workbook gives
-- each farm a row. A project now enrolls farms (public.project_farms) instead
-- of producers: a producer takes part through their farms, and the app picks
-- the farms producer by producer. Each existing enrollment becomes one per
-- farm the producer has today, as the app counted them. A project needs at
-- least one farm.
--
-- A farm can be handed over to another producer (a sale, the next
-- generation, an incorporation, a lease, or a correction of who runs it).
-- public.transfer_farm records the handover in public.farm_transfers (when,
-- from whom, to whom, why) and moves the farm with everything filed under
-- it: herd, inputs, estimates, carbon assessments, practices with their
-- yearly follow-up and notes, documents with their versions, and its project
-- enrollments. The projects keep the farm and its history; the handover
-- shows who ran it when. Meetings at the farm from the handover date on go to
-- the new producer; earlier ones stay with the producer who was met. The
-- latest handover can be undone (public.undo_farm_transfer).
--
-- How the data follows: every table filed under a farm now references it by
-- (farm_id, producer_id) with ON UPDATE CASCADE, so changing the farm's
-- producer carries over in the same statement, and no row can name another
-- producer than its farm's. A document's versions follow the document the
-- same way. Files stay where they were uploaded: access to a document's
-- files now follows the document rather than the producer in their path.

-- 1. Rows filed under a farm follow its producer ------------------------------------------------

alter table public.farms add constraint farms_id_producer_id_key unique (id, producer_id);
alter table public.documents add constraint documents_id_producer_id_key unique (id, producer_id);

alter table public.livestock_inventories
    drop constraint livestock_inventories_farm_id_fkey,
    add constraint livestock_inventories_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade;
alter table public.farm_inputs
    drop constraint farm_inputs_farm_id_fkey,
    add constraint farm_inputs_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade;
alter table public.emission_estimates
    drop constraint emission_estimates_farm_id_fkey,
    add constraint emission_estimates_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade;
alter table public.farm_carbon_assessments
    drop constraint farm_carbon_assessments_farm_id_fkey,
    add constraint farm_carbon_assessments_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade;
alter table public.farm_practices
    drop constraint farm_practices_farm_id_fkey,
    add constraint farm_practices_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade;
alter table public.farm_practice_years
    drop constraint farm_practice_years_farm_id_fkey,
    add constraint farm_practice_years_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade;
alter table public.farm_practice_notes
    drop constraint farm_practice_notes_farm_id_fkey,
    add constraint farm_practice_notes_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade;
-- A document without a farm is the producer's own and stays with them.
alter table public.documents
    drop constraint documents_farm_id_fkey,
    add constraint documents_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete set null (farm_id);
alter table public.document_versions
    drop constraint document_versions_document_id_fkey,
    add constraint document_versions_document_id_fkey foreign key (document_id, producer_id)
        references public.documents (id, producer_id) on update cascade on delete cascade;

create index farm_practice_notes_farm_idx on public.farm_practice_notes (farm_id);

-- The database's own changes to a document (its farm handed over or deleted,
-- its practice deleted) arrive through those keys and need no check; the
-- rest is unchanged.
create or replace function private.prepare_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
    v_metadata jsonb;
    v_practice_farm_id uuid;
begin
    if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
        return new;
    end if;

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

-- A document's files follow the document: once its farm changed hands they
-- belong to the new producer, though they stay in the folder they were
-- uploaded to. A file for a document not created yet goes by its path.
create or replace function authz.can_access_producer_object(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_producer_id uuid;
    v_document_producer_id uuid;
    v_organization_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) < 5 or v_parts[2] <> 'producers' then
        return false;
    end if;

    begin
        v_producer_id := v_parts[3]::uuid;
        if v_parts[4] <> 'avatar' then
            select d.producer_id into v_document_producer_id
            from public.documents d
            where d.id = v_parts[4]::uuid and d.organization_id::text = v_parts[1];
        end if;
    exception when invalid_text_representation then
        return false;
    end;
    v_producer_id := coalesce(v_document_producer_id, v_producer_id);

    select organization_id into v_organization_id from public.producers where id = v_producer_id;
    if v_organization_id is null or v_parts[1] <> v_organization_id::text then
        return false;
    end if;

    if p_write then
        return v_organization_id = any (authz.orgs_with('producers.write_all'))
            or v_producer_id = any (authz.assigned_producers('producers.write_assigned'));
    end if;
    return v_organization_id = any (authz.orgs_with('producers.read_all'))
        or v_producer_id = any (authz.assigned_producers('producers.read_assigned'));
end
$$;

-- 2. Projects enroll farms ------------------------------------------------------------------------

create table public.project_farms (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    farm_id uuid not null,
    -- The farm's producer, kept in step with the farm: who takes part, and who sees the enrollment.
    producer_id uuid not null references public.producers (id) on delete cascade,
    status text not null default 'enrolled' check (status in ('enrolled', 'withdrawn', 'completed')),
    enrolled_on date,
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, farm_id),
    constraint project_farms_farm_id_fkey foreign key (farm_id, producer_id)
        references public.farms (id, producer_id) on update cascade on delete cascade
);

create index project_farms_farm_idx on public.project_farms (farm_id);
create index project_farms_producer_idx on public.project_farms (producer_id);

-- Each producer's enrollment becomes one per farm they have, with its status, date and notes.
insert into public.project_farms (
    organization_id, project_id, farm_id, producer_id, status, enrolled_on, notes, created_by, created_at, updated_at
)
select pp.organization_id, pp.project_id, f.id, f.producer_id, pp.status, pp.enrolled_on, pp.notes,
       pp.created_by, pp.created_at, pp.updated_at
from public.project_producers pp
join public.farms f on f.producer_id = pp.producer_id;

-- The farm's organization and producer, and only a farm of the project's organization.
create function private.prepare_project_farm() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_project_organization_id uuid;
begin
    select p.organization_id into v_project_organization_id from public.projects p where p.id = new.project_id;
    if v_project_organization_id is null then
        raise exception 'project % does not exist', new.project_id using errcode = '23503';
    end if;
    select f.organization_id, f.producer_id into new.organization_id, new.producer_id
    from public.farms f where f.id = new.farm_id;
    if new.producer_id is null then
        raise exception 'farm % does not exist', new.farm_id using errcode = '23503';
    end if;
    if new.organization_id <> v_project_organization_id then
        raise exception 'farm not in this organization' using errcode = '23514';
    end if;
    return new;
end
$$;

-- Triggers once the existing enrollments are in: copying them is not a change to record.
create trigger project_farms_prepare before insert or update of project_id, farm_id on public.project_farms
    for each row execute function private.prepare_project_farm();
create trigger project_farms_stamp before insert on public.project_farms
    for each row execute function private.stamp_created_by();
create trigger project_farms_touch before update on public.project_farms
    for each row execute function private.touch_updated_at();
create trigger project_farms_audit after insert or update or delete on public.project_farms
    for each row execute function private.audit_row_change();

-- A practice under a project belongs to a farm enrolled in it; when the farm
-- leaves the project, the practice stays, without project.
alter table public.farm_practices
    drop constraint farm_practices_project_id_producer_id_fkey,
    add constraint farm_practices_project_id_farm_id_fkey foreign key (project_id, farm_id)
        references public.project_farms (project_id, farm_id) on delete set null (project_id);

-- At least one partner and one farm.
create or replace function private.check_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if not exists (select 1 from public.projects where id = new.id) then
        return null;  -- created and deleted in the same transaction
    end if;
    if not exists (select 1 from public.project_partners where project_id = new.id) then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if not exists (select 1 from public.project_farms where project_id = new.id) then
        raise exception 'a project needs at least one farm' using errcode = '23514';
    end if;
    return null;
end
$$;

create or replace function private.keep_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if pg_trigger_depth() > 1 then
        return old;
    end if;
    if tg_table_name = 'project_partners' then
        if not exists (select 1 from public.project_partners where project_id = old.project_id and id <> old.id) then
            raise exception 'a project needs at least one partner' using errcode = '23514';
        end if;
    elsif not exists (select 1 from public.project_farms where project_id = old.project_id and id <> old.id) then
        raise exception 'a project needs at least one farm' using errcode = '23514';
    end if;
    return old;
end
$$;

create trigger project_farms_keep_one before delete on public.project_farms
    for each row execute function private.keep_project_members();

-- Creating a project with its partners and farms, in one call. Runs as the
-- caller: RLS and the column grants decide, as for any insert.
--   p_project:  {organization_id, name, code, status, description, start_date,
--                end_date, reference_year, adoption_incentive, performance_incentive, notes}
--   p_partners: [{partner_id, roles: ['funder', 'processor']}]
--   p_farms:    [{farm_id, enrolled_on}]
drop function public.create_project(jsonb, jsonb, jsonb);
create function public.create_project(p_project jsonb, p_partners jsonb, p_farms jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
    v_project_id uuid;
begin
    if jsonb_typeof(p_partners) is distinct from 'array' or jsonb_array_length(p_partners) = 0 then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if jsonb_typeof(p_farms) is distinct from 'array' or jsonb_array_length(p_farms) = 0 then
        raise exception 'a project needs at least one farm' using errcode = '23514';
    end if;

    insert into public.projects (
        organization_id, name, code, status, description, start_date, end_date,
        reference_year, adoption_incentive, performance_incentive, notes
    )
    select r.organization_id, r.name, nullif(btrim(r.code), ''), coalesce(r.status, 'planned'),
           nullif(btrim(r.description), ''), r.start_date, r.end_date,
           r.reference_year, r.adoption_incentive, r.performance_incentive, nullif(btrim(r.notes), '')
    from jsonb_populate_record(null::public.projects, p_project) as r
    returning id into v_project_id;

    insert into public.project_partners (project_id, partner_id, roles)
    select distinct on (r.partner_id) v_project_id, r.partner_id, coalesce(r.roles, '{}')
    from jsonb_to_recordset(p_partners) as r (partner_id uuid, roles text[]);

    insert into public.project_farms (project_id, farm_id, enrolled_on)
    select distinct on (r.farm_id) v_project_id, r.farm_id, r.enrolled_on
    from jsonb_to_recordset(p_farms) as r (farm_id uuid, enrolled_on date);

    return v_project_id;
end
$$;

revoke execute on function public.create_project(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.create_project(jsonb, jsonb, jsonb) to authenticated;

-- Who sees the enrollments: the producers' own rule (an advisor, those of
-- their producers); managers enroll and withdraw farms.
alter table public.project_farms enable row level security;

create policy project_farms_select on public.project_farms for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy project_farms_insert on public.project_farms for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy project_farms_update on public.project_farms for update to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    with check (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));
create policy project_farms_delete on public.project_farms for delete to authenticated
    using (organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]));

grant select, delete on public.project_farms to authenticated;
grant insert (project_id, farm_id, status, enrolled_on, notes) on public.project_farms to authenticated;
grant update (status, enrolled_on, notes) on public.project_farms to authenticated;

-- Partner users: the farms enrolled in their projects (no longer every farm
-- of the producers taking part), their producers and carbon assessments.
create or replace function authz.partner_producers() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct pf.producer_id), '{}')
    from public.project_farms pf
    where pf.project_id = any (authz.partner_projects())
$$;

create function authz.partner_farms() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct pf.farm_id), '{}')
    from public.project_farms pf
    where pf.project_id = any (authz.partner_projects())
$$;

revoke execute on function authz.partner_farms() from public, anon;
grant execute on function authz.partner_farms() to authenticated;

create policy project_farms_select_partner on public.project_farms for select to authenticated
    using (project_id = any ((select authz.partner_projects())::uuid[]));

drop policy farms_select_partner on public.farms;
create policy farms_select_partner on public.farms for select to authenticated
    using (id = any ((select authz.partner_farms())::uuid[]));

drop policy farm_carbon_assessments_select_partner on public.farm_carbon_assessments;
create policy farm_carbon_assessments_select_partner on public.farm_carbon_assessments for select to authenticated
    using (farm_id = any ((select authz.partner_farms())::uuid[]));

-- A partner user's files: the pictures of their projects' producers, and the
-- files (every version) of the documents tied to their projects' practices,
-- wherever those were first filed (a farm may have changed hands since).
create or replace function authz.can_read_project_object(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_producer_id uuid;
    v_document_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) < 5 or v_parts[2] <> 'producers' then
        return false;
    end if;

    begin
        v_producer_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;

    if v_parts[4] = 'avatar' then
        return v_producer_id = any (authz.partner_producers())
            and exists (select 1 from public.producers p where p.id = v_producer_id and p.organization_id::text = v_parts[1]);
    end if;

    begin
        v_document_id := v_parts[4]::uuid;
    exception when invalid_text_representation then
        return false;
    end;
    return exists (
        select 1 from public.documents d
        where d.id = v_document_id and d.organization_id::text = v_parts[1]
          and d.farm_practice_id = any (authz.partner_practices())
    );
end
$$;

drop table public.project_producers;

-- 3. Handovers --------------------------------------------------------------------------------------

create table public.farm_transfers (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    farm_id uuid not null references public.farms (id) on delete cascade,
    -- The farm's 1st, 2nd… handover: each starts from the producer the previous one handed it to.
    seq integer not null check (seq >= 1),
    from_producer_id uuid references public.producers (id) on delete set null,
    to_producer_id uuid references public.producers (id) on delete set null,
    -- The names at the time, so the history still reads once a producer is gone
    -- or the farm is out of the reader's sight.
    farm_name text not null,
    from_name text not null,
    to_name text not null,
    transferred_on date not null,
    reason text check (reason in ('sale', 'succession', 'incorporation', 'lease', 'correction', 'other')),
    notes text check (notes is null or length(notes) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (farm_id, seq)
);

create index farm_transfers_from_idx on public.farm_transfers (from_producer_id) where from_producer_id is not null;
create index farm_transfers_to_idx on public.farm_transfers (to_producer_id) where to_producer_id is not null;

comment on column public.farm_transfers.reason is
    'sale, succession (the next generation), incorporation (or another reorganization), lease, correction (the farm was filed under the wrong producer), other.';

-- Handovers follow one another in time, and none is dated in the future (a day
-- of margin for time zones).
create function private.check_farm_transfer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_previous date;
    v_next date;
begin
    if new.transferred_on > current_date + 1 then
        raise exception 'a handover cannot be dated in the future' using errcode = '22023';
    end if;
    select max(t.transferred_on) filter (where t.seq < new.seq), min(t.transferred_on) filter (where t.seq > new.seq)
    into v_previous, v_next
    from public.farm_transfers t
    where t.farm_id = new.farm_id and t.id <> new.id;
    if new.transferred_on < v_previous or new.transferred_on > v_next then
        raise exception 'handovers must follow one another in time' using errcode = '22023';
    end if;
    return new;
end
$$;

create trigger farm_transfers_check before insert or update of transferred_on on public.farm_transfers
    for each row execute function private.check_farm_transfer();
create trigger farm_transfers_stamp before insert on public.farm_transfers
    for each row execute function private.stamp_created_by();
create trigger farm_transfers_touch before update on public.farm_transfers
    for each row execute function private.touch_updated_at();
create trigger farm_transfers_audit after insert or update or delete on public.farm_transfers
    for each row execute function private.audit_row_change();

-- Who sees a handover: whoever sees either producer, and the partner users of
-- the farm's projects. Its date, reason and notes can be corrected by whoever
-- may change both producers' data; it is created and undone only through the
-- functions below.
alter table public.farm_transfers enable row level security;

create policy farm_transfers_select on public.farm_transfers for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or from_producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
    or to_producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy farm_transfers_select_partner on public.farm_transfers for select to authenticated
    using (farm_id = any ((select authz.partner_farms())::uuid[]));
create policy farm_transfers_update on public.farm_transfers for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or (from_producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
        and to_producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[]))
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or (from_producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
        and to_producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[]))
);

grant select on public.farm_transfers to authenticated;
grant update (transferred_on, reason, notes) on public.farm_transfers to authenticated;

-- The history: a handover is in both producers' history; the rows that only
-- followed their farm (or lost a producer who was deleted) are not recorded
-- one by one, the handover says it all.
create or replace function private.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_old jsonb;
    v_new jsonb;
    v_row jsonb;
    v_changed text[];
    v_producers uuid[];
begin
    if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
    if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
    v_row := coalesce(v_new, v_old);

    if tg_op = 'UPDATE' then
        select coalesce(array_agg(n.key order by n.key), '{}') into v_changed
        from jsonb_each(v_new) as n
        where n.key <> 'updated_at' and n.value is distinct from v_old -> n.key;

        if cardinality(v_changed) = 0 then
            return null;  -- nothing but updated_at changed
        end if;
        if v_changed <@ array['producer_id', 'from_producer_id', 'to_producer_id'] then
            return null;  -- moved with its farm, or its producer was deleted
        end if;
    end if;

    v_producers := case tg_table_name
        when 'producers' then array[(v_row ->> 'id')::uuid]
        when 'farm_transfers' then array[(v_row ->> 'from_producer_id')::uuid, (v_row ->> 'to_producer_id')::uuid]
        else array[(v_row ->> 'producer_id')::uuid]
    end;

    insert into public.audit_log (
        organization_id, producer_id, table_name, record_id, action,
        changed_fields, old_data, new_data, actor_id, actor_email
    )
    select
        case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
             else (v_row ->> 'organization_id')::uuid end,
        p.producer_id,
        tg_table_name,
        (v_row ->> 'id')::uuid,
        lower(tg_op),
        v_changed,
        v_old,
        v_new,
        auth.uid(),
        nullif(auth.jwt() ->> 'email', '')
    from unnest(coalesce(nullif(array_remove(v_producers, null), '{}'), array[null::uuid])) as p (producer_id);
    return null;
end
$$;

-- Hands a farm over to another producer. Whoever may change both producers'
-- data may do it. The handover is recorded, then the farm moves, and with it
-- everything filed under it (the keys of section 1) and its enrollments.
create function public.transfer_farm(
    p_farm_id uuid,
    p_producer_id uuid,
    p_transferred_on date,
    p_reason text default null,
    p_notes text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    v_farm public.farms;
    v_to public.producers;
    v_from_name text;
    v_transfer_id uuid;
begin
    select * into v_farm from public.farms where id = p_farm_id for update;
    if not found or not private.can_write_producer(v_farm.organization_id, v_farm.producer_id) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    select * into v_to from public.producers where id = p_producer_id;
    if not found or v_to.organization_id <> v_farm.organization_id then
        raise exception 'producer not in this organization' using errcode = '23514';
    end if;
    if not private.can_write_producer(v_to.organization_id, v_to.id) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    if v_to.id = v_farm.producer_id then
        raise exception 'the farm already belongs to this producer' using errcode = '22023';
    end if;
    if p_transferred_on is null then
        raise exception 'a handover needs its date' using errcode = '22023';
    end if;

    select p.display_name into v_from_name from public.producers p where p.id = v_farm.producer_id;

    insert into public.farm_transfers (
        organization_id, farm_id, seq, from_producer_id, to_producer_id,
        farm_name, from_name, to_name, transferred_on, reason, notes
    ) values (
        v_farm.organization_id, v_farm.id,
        coalesce((select max(t.seq) from public.farm_transfers t where t.farm_id = v_farm.id), 0) + 1,
        v_farm.producer_id, v_to.id,
        v_farm.name, coalesce(v_from_name, ''), coalesce(v_to.display_name, ''),
        p_transferred_on, nullif(btrim(p_reason), ''), nullif(btrim(p_notes), '')
    )
    returning id into v_transfer_id;

    update public.farms set producer_id = v_to.id where id = v_farm.id;

    update public.calendar_events set producer_id = v_to.id
    where farm_id = v_farm.id and producer_id = v_farm.producer_id and starts_at >= p_transferred_on;

    return v_transfer_id;
end
$$;

-- Undoes a farm's latest handover (one recorded by mistake): the farm and its
-- data go back to the producer who handed it over, its meetings too, and the
-- handover leaves the farm's list (the change history keeps the trace).
create function public.undo_farm_transfer(p_transfer_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_transfer public.farm_transfers;
    v_farm public.farms;
begin
    select * into v_transfer from public.farm_transfers where id = p_transfer_id;
    if found then
        select * into v_farm from public.farms where id = v_transfer.farm_id for update;
    end if;
    if v_farm.id is null
       or not private.can_write_producer(v_farm.organization_id, v_farm.producer_id)
       or (v_transfer.from_producer_id is not null
           and not private.can_write_producer(v_farm.organization_id, v_transfer.from_producer_id)) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    if exists (select 1 from public.farm_transfers t where t.farm_id = v_farm.id and t.seq > v_transfer.seq)
       or v_farm.producer_id is distinct from v_transfer.to_producer_id then
        raise exception 'only the latest handover can be undone' using errcode = '22023';
    end if;
    if v_transfer.from_producer_id is null then
        raise exception 'the producer who handed the farm over no longer exists' using errcode = '22023';
    end if;

    update public.farms set producer_id = v_transfer.from_producer_id where id = v_farm.id;

    update public.calendar_events set producer_id = v_transfer.from_producer_id
    where farm_id = v_farm.id and producer_id = v_transfer.to_producer_id and starts_at >= v_transfer.transferred_on;

    delete from public.farm_transfers where id = v_transfer.id;
end
$$;

revoke execute on function public.transfer_farm(uuid, uuid, date, text, text), public.undo_farm_transfer(uuid) from public, anon;
grant execute on function public.transfer_farm(uuid, uuid, date, text, text), public.undo_farm_transfer(uuid) to authenticated;

revoke execute on all functions in schema private from public, anon;
