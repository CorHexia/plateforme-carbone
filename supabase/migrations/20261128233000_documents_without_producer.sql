-- Documents that are not a producer's: a project's, a partner's, the organization's.
--
-- Until now every document belonged to a producer (and maybe to one of its
-- farms or practices). A document can now be about a project (a third-party
-- verification report, the program's own papers), about a partner (an
-- agreement), about a producer, or about the organization alone, and its links
-- can be changed after it was added. A document may carry several links (a
-- producer and a project), all in its own organization, which never changes.
--
--   documents.producer_id  optional now. A farm implies its producer, a practice its farm.
--   documents.project_id   new, optional. Deleting the project leaves the document to the organization.
--   documents.partner_id   new, optional. "About this partner", not a share: partners still see
--                          only what document_shares gives them.
--
-- Who reads and writes a document:
--   with a producer:    as before (producers.read_all / write_all, or the producer assigned).
--   without a producer: whoever reads the organization (organization.read) reads it; it is
--                       written with producers.write_all, or with projects.manage when it is a
--                       project's, or with partners.manage when it is a partner's.
--
-- Files: a producer's document is uploaded under <org>/producers/<producer>/<document>/,
-- any other under <org>/documents/<document>/, and a new version goes in a v-<id>/
-- folder inside its document's folder. Once the row exists, access to the files
-- follows the row wherever they were uploaded: a document whose producer changed or
-- was removed keeps its files in place, and its readers are the row's.
--
-- Versions and shares follow the document's producer. A user's change of producer
-- or farm withdraws the shares the new links no longer allow (a farm handed over
-- keeps them, as before); a document without a producer is not shared, since a
-- share names the producer.

-- 1. The links ----------------------------------------------------------------------------------

alter table public.documents
    alter column producer_id drop not null,
    add column project_id uuid,
    add column partner_id uuid;

alter table public.documents
    add constraint documents_project_id_fkey foreign key (project_id) references public.projects (id) on delete set null,
    add constraint documents_partner_id_fkey foreign key (partner_id) references public.partners (id) on delete set null,
    add constraint documents_farm_needs_producer check (farm_id is null or producer_id is not null);

create index documents_project_idx on public.documents (project_id, created_at desc) where project_id is not null;
create index documents_partner_idx on public.documents (partner_id) where partner_id is not null;

comment on column public.documents.producer_id is
    'The producer the document is about, if any. Set from the farm when only a farm is given.';
comment on column public.documents.project_id is
    'The project the document is about, if any (a verification report, an agreement). Null again when the project is deleted.';
comment on column public.documents.partner_id is
    'The partner the document is about, if any. Not a share: partners see only the documents shared with them (document_shares).';

-- 2. Versions follow their document --------------------------------------------------------------
-- The versions' link to their document no longer goes through the producer, which a
-- document may not have; their producer is kept equal to the document's by a trigger.

alter table public.document_versions alter column producer_id drop not null;
alter table public.document_versions drop constraint document_versions_document_id_fkey;
alter table public.document_versions
    add constraint document_versions_document_id_fkey foreign key (document_id) references public.documents (id) on delete cascade;

create function private.versions_follow_document() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    update public.document_versions set producer_id = new.producer_id
    where document_id = new.id and producer_id is distinct from new.producer_id;
    return null;
end
$$;

-- Also on a farm handed over (the change arrives through the farm's cascade).
create trigger documents_versions_follow after update of producer_id on public.documents
    for each row when (old.producer_id is distinct from new.producer_id)
    execute function private.versions_follow_document();

-- 3. Who may read and write a document -----------------------------------------------------------

create function authz.can_read_document(p_organization_id uuid, p_producer_id uuid) returns boolean
language sql stable set search_path = '' as $$
    select coalesce(case
        when p_producer_id is null then p_organization_id = any (authz.orgs_with('organization.read'))
        else p_organization_id = any (authz.orgs_with('producers.read_all'))
            or p_producer_id = any (authz.assigned_producers('producers.read_assigned'))
    end, false)
$$;

create function authz.can_write_document(p_organization_id uuid, p_producer_id uuid, p_project_id uuid, p_partner_id uuid)
returns boolean
language sql stable set search_path = '' as $$
    select coalesce(
        p_organization_id = any (authz.orgs_with('producers.write_all'))
        or p_producer_id = any (authz.assigned_producers('producers.write_assigned'))
        or (p_producer_id is null and p_project_id is not null and p_organization_id = any (authz.orgs_with('projects.manage')))
        or (p_producer_id is null and p_partner_id is not null and p_organization_id = any (authz.orgs_with('partners.manage'))),
        false)
$$;

revoke execute on function authz.can_read_document(uuid, uuid), authz.can_write_document(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function authz.can_read_document(uuid, uuid), authz.can_write_document(uuid, uuid, uuid, uuid) to authenticated;

-- The same rules, written out so each permission list is read once per query.
drop policy documents_select on public.documents;
drop policy documents_insert on public.documents;
drop policy documents_update on public.documents;
drop policy documents_delete on public.documents;

create policy documents_select on public.documents for select to authenticated using (
    case when producer_id is null
        then organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
        else organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
            or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
    end
);
create policy documents_insert on public.documents for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
    or (producer_id is null and project_id is not null and organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    or (producer_id is null and partner_id is not null and organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]))
);
create policy documents_update on public.documents for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
    or (producer_id is null and project_id is not null and organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    or (producer_id is null and partner_id is not null and organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]))
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
    or (producer_id is null and project_id is not null and organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    or (producer_id is null and partner_id is not null and organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]))
);
create policy documents_delete on public.documents for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
    or (producer_id is null and project_id is not null and organization_id = any ((select authz.orgs_with('projects.manage'))::uuid[]))
    or (producer_id is null and partner_id is not null and organization_id = any ((select authz.orgs_with('partners.manage'))::uuid[]))
);

drop policy document_versions_select on public.document_versions;
create policy document_versions_select on public.document_versions for select to authenticated using (
    case when producer_id is null
        then organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
        else organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
            or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
    end
);

-- Links are added on upload and can be changed afterwards; the organization is
-- given only for a document without any link.
grant insert (organization_id, project_id, partner_id) on public.documents to authenticated;
grant update (producer_id, project_id, partner_id) on public.documents to authenticated;

-- 4. A document's folder ---------------------------------------------------------------------------
-- The folder a path is in, when it is one of the document's: the organization's
-- folder for it, its producer's, or the one its current file is in (a farm handed
-- over, or a producer changed, leaves the files where they were uploaded).

create function private.document_folder(
    p_path text,
    p_organization_id uuid,
    p_producer_id uuid,
    p_document_id uuid,
    p_current_path text default null
) returns text
language sql immutable set search_path = '' as $$
    select allowed.folder
    from (values
        (p_organization_id::text || '/documents/' || p_document_id::text || '/'),
        (case when p_producer_id is not null
              then p_organization_id::text || '/producers/' || p_producer_id::text || '/' || p_document_id::text || '/' end),
        (case when strpos(p_current_path, '/' || p_document_id::text || '/') > 0
              then left(p_current_path, strpos(p_current_path, '/' || p_document_id::text || '/') + length(p_document_id::text) + 1) end)
    ) as allowed (folder)
    where allowed.folder is not null and left(p_path, length(allowed.folder)) = allowed.folder
    limit 1
$$;

-- 5. Checking a document's links ---------------------------------------------------------------------

create or replace function private.prepare_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_folder text;
    v_metadata jsonb;
    v_practice record;
    v_farm_producer_id uuid;
    v_organization_id uuid;
    v_link_organization_id uuid;
begin
    -- The database's own changes to a document (its farm handed over or deleted, a
    -- linked project or partner deleted) are not checked again.
    if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
        return new;
    end if;

    -- A document about a practice belongs to that practice's farm, a farm's to its producer.
    if new.farm_practice_id is not null then
        select fp.farm_id, fp.producer_id into v_practice
        from public.farm_practices fp where fp.id = new.farm_practice_id;
        if not found then
            raise exception 'practice % does not exist', new.farm_practice_id using errcode = '23503';
        end if;
        if new.producer_id is not null and new.producer_id <> v_practice.producer_id then
            raise exception 'this practice does not belong to the producer' using errcode = '23514';
        end if;
        new.farm_id := v_practice.farm_id;
        new.producer_id := v_practice.producer_id;
    end if;

    if new.farm_id is not null then
        select f.producer_id into v_farm_producer_id from public.farms f where f.id = new.farm_id;
        if not found then
            raise exception 'farm % does not exist', new.farm_id using errcode = '23503';
        end if;
        if new.producer_id is null then
            new.producer_id := v_farm_producer_id;
        elsif new.producer_id <> v_farm_producer_id then
            raise exception 'this farm does not belong to the producer' using errcode = '23514';
        end if;
    end if;

    -- One organization: the document's own (given only when it has no link), which never changes.
    if tg_op = 'UPDATE' then
        new.organization_id := old.organization_id;
    end if;
    v_organization_id := new.organization_id;

    if new.producer_id is not null then
        select p.organization_id into v_link_organization_id from public.producers p where p.id = new.producer_id;
        if not found then
            raise exception 'producer % does not exist', new.producer_id using errcode = '23503';
        end if;
        if v_organization_id is not null and v_organization_id <> v_link_organization_id then
            raise exception 'a document and what it is linked to belong to one organization' using errcode = '23514';
        end if;
        v_organization_id := v_link_organization_id;
    end if;
    if new.project_id is not null then
        select p.organization_id into v_link_organization_id from public.projects p where p.id = new.project_id;
        if not found then
            raise exception 'project % does not exist', new.project_id using errcode = '23503';
        end if;
        if v_organization_id is not null and v_organization_id <> v_link_organization_id then
            raise exception 'a document and what it is linked to belong to one organization' using errcode = '23514';
        end if;
        v_organization_id := v_link_organization_id;
    end if;
    if new.partner_id is not null then
        select p.organization_id into v_link_organization_id from public.partners p where p.id = new.partner_id;
        if not found then
            raise exception 'partner % does not exist', new.partner_id using errcode = '23503';
        end if;
        if v_organization_id is not null and v_organization_id <> v_link_organization_id then
            raise exception 'a document and what it is linked to belong to one organization' using errcode = '23514';
        end if;
        v_organization_id := v_link_organization_id;
    end if;
    if v_organization_id is null then
        raise exception 'a document without a producer, project or partner needs its organization' using errcode = '23502';
    end if;
    new.organization_id := v_organization_id;

    if tg_op = 'INSERT' then
        v_folder := private.document_folder(new.file_path, new.organization_id, new.producer_id, new.id);
        if v_folder is null
           or (new.thumbnail_path is not null and left(new.thumbnail_path, length(v_folder)) <> v_folder) then
            raise exception 'files must be stored under %',
                coalesce(new.organization_id::text || '/producers/' || new.producer_id::text || '/' || new.id::text || '/',
                         new.organization_id::text || '/documents/' || new.id::text || '/')
                using errcode = '23514';
        end if;

        select o.metadata into v_metadata
        from storage.objects o
        where o.bucket_id = 'private' and o.name = new.file_path;
        if not found then
            raise exception 'the file % has not been uploaded', new.file_path using errcode = '23503';
        end if;
        new.size_bytes := (v_metadata ->> 'size')::bigint;
        new.mime_type := coalesce(nullif(v_metadata ->> 'mimetype', ''), new.mime_type);
    elsif new.producer_id is distinct from old.producer_id or new.farm_id is distinct from old.farm_id then
        -- A user moved the document: the partners its new place does not concern lose it
        -- (all of them when it has no producer left, since a share names the producer).
        delete from public.document_shares s
        where s.document_id = new.id
          and (new.producer_id is null or not exists (
              select 1
              from public.project_partners pp
              join public.project_farms pf on pf.project_id = pp.project_id
              where pp.partner_id = s.partner_id
                and pp.organization_id = new.organization_id
                and (pf.farm_id = new.farm_id or (new.farm_id is null and pf.producer_id = new.producer_id))
          ));
    end if;
    return new;
end
$$;

drop trigger documents_prepare on public.documents;
create trigger documents_prepare before insert or update of producer_id, farm_id, farm_practice_id, project_id, partner_id
    on public.documents for each row execute function private.prepare_document();

-- A document without a producer is not shared, whatever the organization's default.
create or replace function private.share_new_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_default text;
    v_share boolean;
begin
    if new.producer_id is null then
        return null;
    end if;
    select o.document_sharing into v_default from public.organizations o where o.id = new.organization_id;
    v_share := case
        when new.share_on_upload is false then false
        -- Sharing beyond the default takes the right to share.
        when new.share_on_upload is true then v_default = 'all' or new.organization_id = any (authz.orgs_with('partners.manage'))
        else v_default = 'all'
    end;
    if v_share then
        -- One statement: the partners' users get one notification each.
        insert into public.document_shares (document_id, partner_id)
        select distinct new.id, pp.partner_id
        from public.project_farms pf
        join public.projects p on p.id = pf.project_id and p.status <> 'cancelled'
        join public.project_partners pp on pp.project_id = pf.project_id
        where pf.organization_id = new.organization_id
          and pf.status <> 'withdrawn'
          and (pf.farm_id = new.farm_id or (new.farm_id is null and pf.producer_id = new.producer_id));
    end if;
    return null;
end
$$;

-- 6. Versions of any document ------------------------------------------------------------------------

create or replace function privileged.add_document_version(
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
    perform private.require_mfa();
    select * into v_document from public.documents where id = p_document_id for update;
    if not found or not authz.can_write_document(v_document.organization_id, v_document.producer_id,
                                                 v_document.project_id, v_document.partner_id) then
        raise exception 'document not found or not allowed' using errcode = '42501';
    end if;

    v_folder := private.document_folder(p_file_path, v_document.organization_id, v_document.producer_id,
                                        v_document.id, v_document.file_path);
    if v_folder is null
       or (p_thumbnail_path is not null and left(p_thumbnail_path, length(v_folder)) <> v_folder) then
        raise exception 'files must be stored in the document''s folder' using errcode = '23514';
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

create or replace function privileged.delete_document_version(p_version_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    v_version public.document_versions;
    v_document public.documents;
begin
    perform private.require_mfa();
    select * into v_version from public.document_versions where id = p_version_id;
    if found then
        select * into v_document from public.documents where id = v_version.document_id;
    end if;
    if v_document.id is null or not authz.can_write_document(v_document.organization_id, v_document.producer_id,
                                                             v_document.project_id, v_document.partner_id) then
        raise exception 'version not found or not allowed' using errcode = '42501';
    end if;
    if v_version.version_number = v_document.version_number then
        raise exception 'the current version cannot be deleted' using errcode = '23514';
    end if;

    delete from public.document_versions where id = v_version.id;
    return jsonb_build_array(v_version.file_path) ||
        case when v_version.thumbnail_path is null then '[]'::jsonb else jsonb_build_array(v_version.thumbnail_path) end;
end
$$;

-- 7. Files follow their document ------------------------------------------------------------------
-- In a producer's folder: once the document exists, its row decides, whatever
-- producer the path names; a picture, or a file whose row is not written yet,
-- goes by the producer in the path, as before.

create or replace function authz.can_access_producer_object(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_producer_id uuid;
    v_document record;
    v_organization_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) < 5 or v_parts[2] <> 'producers' then
        return false;
    end if;

    begin
        v_producer_id := v_parts[3]::uuid;
        if v_parts[4] <> 'avatar' then
            select d.organization_id, d.producer_id, d.project_id, d.partner_id into v_document
            from public.documents d
            where d.id = v_parts[4]::uuid and d.organization_id::text = v_parts[1];
            if found then
                return case when p_write
                    then authz.can_write_document(v_document.organization_id, v_document.producer_id,
                                                  v_document.project_id, v_document.partner_id)
                    else authz.can_read_document(v_document.organization_id, v_document.producer_id)
                end;
            end if;
        end if;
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

-- In the organization's folder, <org>/documents/<document>/…: the row decides once it
-- exists; before, those who may add a document without a producer.
create function authz.can_access_document_object(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_organization_id uuid;
    v_document_id uuid;
    v_document record;
begin
    if coalesce(array_length(v_parts, 1), 0) < 4 or v_parts[2] <> 'documents' then
        return false;
    end if;

    begin
        v_organization_id := v_parts[1]::uuid;
        v_document_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;

    select d.organization_id, d.producer_id, d.project_id, d.partner_id into v_document
    from public.documents d
    where d.id = v_document_id and d.organization_id = v_organization_id;
    if found then
        return case when p_write
            then authz.can_write_document(v_document.organization_id, v_document.producer_id,
                                          v_document.project_id, v_document.partner_id)
            else authz.can_read_document(v_document.organization_id, v_document.producer_id)
        end;
    end if;

    return v_organization_id = any (authz.orgs_with('producers.write_all'))
        or v_organization_id = any (authz.orgs_with('projects.manage'))
        or v_organization_id = any (authz.orgs_with('partners.manage'));
end
$$;

revoke execute on function authz.can_access_document_object(text, boolean) from public, anon;
grant execute on function authz.can_access_document_object(text, boolean) to authenticated;

create policy "Organization files: read" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_access_document_object(name, false));
create policy "Organization files: upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'private' and authz.can_access_document_object(name, true));
create policy "Organization files: delete" on storage.objects for delete to authenticated
    using (bucket_id = 'private' and authz.can_access_document_object(name, true));
