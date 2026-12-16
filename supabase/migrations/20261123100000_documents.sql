-- Documents: files about a producer (contracts, invoices, analyses, photos…),
-- optionally tied to one of its farms.
--
-- A file lives in the private Storage bucket under
--   <organization_id>/producers/<producer_id>/<document_id>/<file name>
-- and its row describes it. The app uploads the file first, then inserts the
-- row with the same id; the insert checks that the file is really there and
-- takes its size and type from Storage, not from the client. A file never
-- changes: a new version is a new document.
--
-- document_date is the date of the document itself (received, issued, or the
-- day a photo was taken). created_at is when it was uploaded.

create table public.documents (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    farm_id uuid references public.farms (id) on delete set null,
    category text not null default 'other' check (category in (
        'contract', 'invoice', 'certificate', 'lab_analysis', 'fertilization_plan', 'report', 'photo', 'other'
    )),
    title text not null check (length(btrim(title)) between 1 and 200),
    description text check (description is null or length(description) <= 5000),
    document_date date,
    file_path text not null unique,
    thumbnail_path text unique,
    file_name text not null check (length(file_name) between 1 and 255),
    mime_type text,
    file_kind text generated always as (
        case
            when mime_type like 'image/%' then 'image'
            when mime_type = 'application/pdf' then 'pdf'
            when mime_type in (
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'application/vnd.ms-excel',
                'application/vnd.oasis.opendocument.spreadsheet',
                'text/csv'
            ) then 'spreadsheet'
            else 'other'
        end
    ) stored,
    size_bytes bigint,
    image_width integer check (image_width > 0),
    image_height integer check (image_height > 0),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index documents_producer_idx on public.documents (producer_id, document_date desc);
create index documents_org_idx on public.documents (organization_id, created_at desc);
create index documents_farm_idx on public.documents (farm_id) where farm_id is not null;

create function private.prepare_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
    v_metadata jsonb;
begin
    select p.organization_id into new.organization_id
    from public.producers p where p.id = new.producer_id;
    if new.organization_id is null then
        raise exception 'producer % does not exist', new.producer_id using errcode = '23503';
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

create trigger documents_prepare before insert or update of producer_id, farm_id on public.documents
    for each row execute function private.prepare_document();
create trigger documents_stamp before insert on public.documents
    for each row execute function private.stamp_created_by();
create trigger documents_touch before update on public.documents
    for each row execute function private.touch_updated_at();
create trigger documents_audit after insert or update or delete on public.documents
    for each row execute function private.audit_row_change();

-- Access to the rows ----------------------------------------------------------------

alter table public.documents enable row level security;

create policy documents_select on public.documents for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy documents_insert on public.documents for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy documents_update on public.documents for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy documents_delete on public.documents for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

grant select, delete on public.documents to authenticated;
grant insert (
    id, producer_id, farm_id, category, title, description, document_date,
    file_path, thumbnail_path, file_name, mime_type, image_width, image_height
) on public.documents to authenticated;
grant update (farm_id, category, title, description, document_date) on public.documents to authenticated;

-- Access to the files ---------------------------------------------------------------
-- The same rule as the rows, decided from the object's path: whoever may read
-- (write) the producer named in the path may read (upload, delete) the file.
-- The organization in the path must be the producer's own.

create function authz.can_access_producer_object(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_producer_id uuid;
    v_organization_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) < 5 or v_parts[2] <> 'producers' then
        return false;
    end if;

    begin
        v_producer_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;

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

revoke execute on function authz.can_access_producer_object(text, boolean) from public, anon;
grant execute on function authz.can_access_producer_object(text, boolean) to authenticated;

create policy "Producer files: read" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_access_producer_object(name, false));
create policy "Producer files: upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'private' and authz.can_access_producer_object(name, true));
create policy "Producer files: delete" on storage.objects for delete to authenticated
    using (bucket_id = 'private' and authz.can_access_producer_object(name, true));

-- The overview counts documents too ---------------------------------------------

create or replace function public.dashboard_summary() returns jsonb
language sql stable security invoker set search_path = '' as $$
    with latest_year as (
        select max(year) as year from public.livestock_inventories
    ),
    latest_estimates as (
        select distinct on (e.farm_id) e.farm_id, e.ch4_kg, e.co2e_kg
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
                'co2e_kg', coalesce(sum(le.co2e_kg), 0)
            )
            from latest_estimates as le
        ),
        'recent_producers', (
            select coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb)
            from (
                select id, display_name, kind, status, created_at
                from public.producers
                order by created_at desc
                limit 5
            ) as r
        )
    )
$$;
