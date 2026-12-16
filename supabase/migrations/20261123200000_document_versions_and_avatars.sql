-- Document versions and producer pictures.
--
-- A document keeps every version of its file in public.document_versions;
-- the documents row mirrors the current one (version_number tells which), so
-- lists and thumbnails need no join. Uploading a new version goes through
-- add_document_version(), which can keep or drop the previous file. Versions
-- are never edited; an old one can be deleted, the current one cannot.
--
-- A producer can have a profile picture, stored like their documents:
--   <organization_id>/producers/<producer_id>/avatar/<file>

-- Versions ----------------------------------------------------------------------------

alter table public.documents add column version_number integer not null default 1 check (version_number >= 1);

create table public.document_versions (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    document_id uuid not null references public.documents (id) on delete cascade,
    version_number integer not null check (version_number >= 1),
    file_path text not null unique,
    thumbnail_path text unique,
    file_name text not null check (length(file_name) between 1 and 255),
    mime_type text,
    size_bytes bigint,
    image_width integer check (image_width > 0),
    image_height integer check (image_height > 0),
    note text check (note is null or length(note) <= 2000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    unique (document_id, version_number)
);

create index document_versions_document_idx on public.document_versions (document_id, version_number desc);

-- The first version is the file the document was created with.
create function private.record_first_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    insert into public.document_versions (
        organization_id, producer_id, document_id, version_number, file_path, thumbnail_path,
        file_name, mime_type, size_bytes, image_width, image_height, created_by, created_at
    ) values (
        new.organization_id, new.producer_id, new.id, 1, new.file_path, new.thumbnail_path,
        new.file_name, new.mime_type, new.size_bytes, new.image_width, new.image_height, new.created_by, new.created_at
    );
    return null;
end
$$;

create trigger documents_first_version after insert on public.documents
    for each row execute function private.record_first_version();

insert into public.document_versions (
    organization_id, producer_id, document_id, version_number, file_path, thumbnail_path,
    file_name, mime_type, size_bytes, image_width, image_height, created_by, created_at
)
select organization_id, producer_id, id, 1, file_path, thumbnail_path,
       file_name, mime_type, size_bytes, image_width, image_height, created_by, created_at
from public.documents;

create function private.can_write_producer(p_organization_id uuid, p_producer_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select p_organization_id = any (authz.orgs_with('producers.write_all'))
        or p_producer_id = any (authz.assigned_producers('producers.write_assigned'))
$$;

-- Makes an uploaded file the document's current version. The file must sit in
-- the document's folder and exist in Storage; its size and type come from
-- Storage. With p_keep_previous false, the previous version's row is removed
-- and its paths are returned so the app can delete the files.
create function public.add_document_version(
    p_document_id uuid,
    p_file_path text,
    p_thumbnail_path text,
    p_file_name text,
    p_image_width integer,
    p_image_height integer,
    p_note text,
    p_keep_previous boolean default true
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    v_document public.documents;
    v_folder text;
    v_metadata jsonb;
    v_next integer;
    v_previous public.document_versions;
begin
    select * into v_document from public.documents where id = p_document_id for update;
    if not found or not private.can_write_producer(v_document.organization_id, v_document.producer_id) then
        raise exception 'document not found or not allowed' using errcode = '42501';
    end if;

    v_folder := v_document.organization_id::text || '/producers/' || v_document.producer_id::text || '/' || v_document.id::text || '/';
    if left(p_file_path, length(v_folder)) <> v_folder
       or (p_thumbnail_path is not null and left(p_thumbnail_path, length(v_folder)) <> v_folder) then
        raise exception 'files must be stored under %', v_folder using errcode = '23514';
    end if;

    select o.metadata into v_metadata from storage.objects o where o.bucket_id = 'private' and o.name = p_file_path;
    if not found then
        raise exception 'the file % has not been uploaded', p_file_path using errcode = '23503';
    end if;

    select * into v_previous from public.document_versions
    where document_id = v_document.id and version_number = v_document.version_number;

    select coalesce(max(version_number), 0) + 1 into v_next from public.document_versions where document_id = v_document.id;

    insert into public.document_versions (
        organization_id, producer_id, document_id, version_number, file_path, thumbnail_path,
        file_name, mime_type, size_bytes, image_width, image_height, note, created_by
    ) values (
        v_document.organization_id, v_document.producer_id, v_document.id, v_next, p_file_path, p_thumbnail_path,
        left(p_file_name, 255), nullif(v_metadata ->> 'mimetype', ''), (v_metadata ->> 'size')::bigint,
        p_image_width, p_image_height, nullif(btrim(p_note), ''), auth.uid()
    );

    update public.documents set
        file_path = p_file_path,
        thumbnail_path = p_thumbnail_path,
        file_name = left(p_file_name, 255),
        mime_type = nullif(v_metadata ->> 'mimetype', ''),
        size_bytes = (v_metadata ->> 'size')::bigint,
        image_width = p_image_width,
        image_height = p_image_height,
        version_number = v_next
    where id = v_document.id;

    if not p_keep_previous and v_previous.id is not null then
        delete from public.document_versions where id = v_previous.id;
        return jsonb_build_object(
            'version_number', v_next,
            'removed_paths', jsonb_build_array(v_previous.file_path) ||
                case when v_previous.thumbnail_path is null then '[]'::jsonb
                     else jsonb_build_array(v_previous.thumbnail_path) end
        );
    end if;

    return jsonb_build_object('version_number', v_next, 'removed_paths', '[]'::jsonb);
end
$$;

-- Deletes an old version; returns its paths so the app can delete the files.
create function public.delete_document_version(p_version_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    v_version public.document_versions;
    v_current integer;
begin
    select * into v_version from public.document_versions where id = p_version_id;
    if not found or not private.can_write_producer(v_version.organization_id, v_version.producer_id) then
        raise exception 'version not found or not allowed' using errcode = '42501';
    end if;
    select version_number into v_current from public.documents where id = v_version.document_id;
    if v_version.version_number = v_current then
        raise exception 'the current version cannot be deleted' using errcode = '23514';
    end if;

    delete from public.document_versions where id = v_version.id;
    return jsonb_build_array(v_version.file_path) ||
        case when v_version.thumbnail_path is null then '[]'::jsonb else jsonb_build_array(v_version.thumbnail_path) end;
end
$$;

create trigger document_versions_audit after insert or delete on public.document_versions
    for each row execute function private.audit_row_change();

alter table public.document_versions enable row level security;

create policy document_versions_select on public.document_versions for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);

grant select on public.document_versions to authenticated;
grant execute on function
    public.add_document_version(uuid, text, text, text, integer, integer, text, boolean),
    public.delete_document_version(uuid)
to authenticated;

-- Producer pictures --------------------------------------------------------------------

alter table public.producers add column avatar_path text;

create function private.check_producer_avatar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
begin
    if new.avatar_path is null or new.avatar_path is not distinct from old.avatar_path then
        return new;
    end if;
    v_folder := new.organization_id::text || '/producers/' || new.id::text || '/avatar/';
    if left(new.avatar_path, length(v_folder)) <> v_folder then
        raise exception 'the picture must be stored under %', v_folder using errcode = '23514';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'private' and o.name = new.avatar_path) then
        raise exception 'the picture % has not been uploaded', new.avatar_path using errcode = '23503';
    end if;
    return new;
end
$$;

create trigger producers_avatar before update of avatar_path on public.producers
    for each row execute function private.check_producer_avatar();

grant update (avatar_path) on public.producers to authenticated;
