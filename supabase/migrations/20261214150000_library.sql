-- Bibliothèque (library): the team's references, readings, documents and links.
--
-- An entry is one of three kinds:
--   link       a web address, with a title, a description and tags;
--   reference  a title with its authors, year and source, and notes (a paper, a standard, a book),
--              and a web address when there is one;
--   document   an uploaded file, or a link to a file kept elsewhere (a web address).
-- Whatever its kind, an entry has a title, a description and free tags. The kind never changes.
--
-- Nothing is fetched from a linked site: the database only keeps the address, and refuses
-- one that is not http or https (a "javascript:" address would run in the page that shows it).
--
-- Who sees and changes what:
--   reads    every member of the team (organization.read: admin, manager, advisor, viewer;
--            not partner users) reads the shared entries, and the author alone reads a personal one.
--   adds     library.write (admin, manager, advisor).
--   changes  the author changes and deletes their own entries; library.manage (admin, manager)
--            changes and deletes every shared entry. A personal entry is the author's alone:
--            nobody else reads, changes or deletes it, administrators included. Only its author
--            makes it personal or shared again. Personal entries go with the account they belong to.
--
-- An uploaded file is an ordinary document (public.documents: private bucket, versions, previews)
-- tied to its entry by documents.library_entry_id, with no producer, project, partner or external
-- party. The file follows its entry: the same readers, the same writers, the same title and
-- description. It is the organization's own document, filed under <org>/documents/<document>/,
-- and it is never shared with partners. A personal entry's file is as private as the entry:
-- its row, its versions and its files, and the history (public.audit_log, which administrators
-- read) leaves a personal entry and its files' versions out.
--
-- Deleting an entry deletes its file (rows). The files in Storage are removed by the app after
-- the rows, as for any document.

-- 1. Who may use it --------------------------------------------------------------------------------------

insert into public.role_permissions (role, permission) values
    ('admin', 'library.write'),
    ('manager', 'library.write'),
    ('advisor', 'library.write'),
    ('admin', 'library.manage'),
    ('manager', 'library.manage');

-- 2. The entries -----------------------------------------------------------------------------------------

create table public.library_entries (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    kind text not null check (kind in ('link', 'reference', 'document')),
    title text not null check (length(btrim(title)) between 1 and 200),
    description text check (description is null or length(description) <= 5000),
    -- Lower case, one space between words, no duplicate; at most 20 of 40 characters (private.prepare_library_entry).
    tags text[] not null default '{}',
    -- The tags as one text, for the quick search; kept by the database.
    tags_text text not null default '',
    -- A web address: http or https only, no spaces. A reference may have none, a document is a file or an address.
    url text check (url is null or (length(url) <= 2000
        and url ~* '^https?://[^[:space:][:cntrl:]/?#]+([/?#][^[:space:][:cntrl:]]*)?$')),
    -- A reference's own details.
    authors text check (authors is null or length(authors) <= 1000),
    publication_year integer check (publication_year is null or publication_year between 1000 and 2200),
    source text check (source is null or length(source) <= 500),
    notes text check (notes is null or length(notes) <= 10000),
    visibility text not null default 'team' check (visibility in ('team', 'private')),
    -- Who a personal entry belongs to; kept by the database. It goes with the account.
    private_to uuid references auth.users (id) on delete cascade,
    created_by uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint library_entries_link_needs_url check (kind <> 'link' or url is not null),
    constraint library_entries_reference_details check (
        kind = 'reference' or (authors is null and publication_year is null and source is null and notes is null)),
    constraint library_entries_private_owner check ((visibility = 'private') = (private_to is not null))
);

-- The author's name next to an entry: PostgREST embeds their profile through this key.
alter table public.library_entries
    add constraint library_entries_author_fkey foreign key (created_by) references public.profiles (id) on delete set null;

create index library_entries_org_idx on public.library_entries (organization_id, created_at desc);
create index library_entries_tags_idx on public.library_entries using gin (tags);
create index library_entries_private_idx on public.library_entries (private_to) where private_to is not null;

comment on table public.library_entries is
    'The team''s library (Bibliothèque): links, references and documents. An uploaded file is a documents row tied by documents.library_entry_id.';
comment on column public.library_entries.private_to is
    'The user a personal entry belongs to, and who alone reads it. Null for an entry shared with the team. Follows visibility.';
comment on column public.library_entries.url is
    'A web address (http or https). Shown as text and opened in a new tab; never fetched.';

-- An entry's file is a document (4): its column is added here, since the functions below read it.

alter table public.documents add column library_entry_id uuid;
alter table public.documents
    add constraint documents_library_entry_id_fkey foreign key (library_entry_id) references public.library_entries (id) on delete cascade,
    add constraint documents_library_entry_alone check (
        library_entry_id is null
        or (producer_id is null and farm_id is null and farm_practice_id is null and project_id is null
            and partner_id is null and external_party_id is null));
-- One file (and its versions) per entry. A plain unique index (the many nulls do not clash), so the API reads an
-- entry's file as one-to-one.
create unique index documents_library_entry_key on public.documents (library_entry_id);

comment on column public.documents.library_entry_id is
    'The library entry this file belongs to (Bibliothèque). Such a document has no other link, is never shared with partners, and follows its entry''s rules.';

-- Set when the file is added, never changed.
grant insert (library_entry_id) on public.documents to authenticated;

-- Tags as the app writes them: trimmed, lower case, one space between words, no duplicate, in order.
create function private.clean_tags(p_tags text[]) returns text[]
language sql immutable set search_path = '' as $$
    select coalesce(array_agg(t.tag order by t.first_position), '{}')
    from (
        select lower(regexp_replace(btrim(x.tag), '\s+', ' ', 'g')) as tag, min(x.pos) as first_position
        from unnest(coalesce(p_tags, '{}')) with ordinality as x (tag, pos)
        where btrim(x.tag) <> ''
        group by 1
    ) t
$$;

create function private.prepare_library_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    new.title := btrim(new.title);
    new.description := nullif(btrim(new.description), '');
    new.url := nullif(btrim(new.url), '');
    new.authors := nullif(btrim(new.authors), '');
    new.source := nullif(btrim(new.source), '');
    new.notes := nullif(btrim(new.notes), '');

    new.tags := private.clean_tags(new.tags);
    if cardinality(new.tags) > 20 or exists (select 1 from unnest(new.tags) as t (tag) where length(t.tag) > 40) then
        raise exception 'an entry has at most 20 tags of 40 characters' using errcode = '23514';
    end if;
    new.tags_text := array_to_string(new.tags, ' ');

    if tg_op = 'UPDATE' then
        -- What an entry is, and whose it is, never changes.
        new.organization_id := old.organization_id;
        if new.kind <> old.kind then
            raise exception 'the kind of an entry never changes' using errcode = '23514';
        end if;
        -- Only the author makes an entry personal or shared again: a manager editing a colleague's
        -- entry must not take it away from the team (nor could they read it back).
        if new.visibility is distinct from old.visibility and old.created_by is distinct from auth.uid() then
            raise exception 'only the author of an entry makes it personal or shared again' using errcode = '42501';
        end if;
    end if;

    -- A personal entry belongs to the user who made it so, and keeps belonging to them.
    if new.visibility <> 'private' then
        new.private_to := null;
    elsif tg_op = 'UPDATE' then
        new.private_to := coalesce(old.private_to, auth.uid());
    else
        new.private_to := auth.uid();
    end if;

    -- A document is an uploaded file or a link to a file, not both.
    if tg_op = 'UPDATE' and new.kind = 'document' and new.url is not null
       and exists (select 1 from public.documents d where d.library_entry_id = new.id) then
        raise exception 'a document is either an uploaded file or a link to a file' using errcode = '23514';
    end if;
    return new;
end
$$;

create trigger library_entries_prepare before insert or update on public.library_entries
    for each row execute function private.prepare_library_entry();
create trigger library_entries_stamp before insert on public.library_entries
    for each row execute function private.stamp_created_by();
create trigger library_entries_touch before update on public.library_entries
    for each row execute function private.touch_updated_at();

-- The file's own title and description are the entry's.
create function private.library_entry_sync_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    update public.documents d set title = new.title, description = new.description
    where d.library_entry_id = new.id and (d.title is distinct from new.title or d.description is distinct from new.description);
    return null;
end
$$;

create trigger library_entries_sync_file after update of title, description on public.library_entries
    for each row execute function private.library_entry_sync_file();

-- The file goes with its entry (its document row, and with it the versions, see 4).
create function private.library_entry_files_go() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    delete from public.documents d where d.library_entry_id = old.id;
    return old;
end
$$;

create trigger library_entries_files_go before delete on public.library_entries
    for each row execute function private.library_entry_files_go();

revoke execute on function private.clean_tags(text[]), private.prepare_library_entry(),
    private.library_entry_sync_file(), private.library_entry_files_go() from public, anon, authenticated;

-- 3. Who reads and changes an entry ---------------------------------------------------------------------
-- The same rules, for the entry and for its file (documents and Storage ask these two).

create function authz.can_read_library_entry(p_entry_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select coalesce((
        select e.organization_id = any (authz.orgs_with('organization.read'))
               and (e.private_to is null or e.private_to = auth.uid())
        from public.library_entries e
        where e.id = p_entry_id
    ), false)
$$;

create function authz.can_write_library_entry(p_entry_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select coalesce((
        select (e.created_by = auth.uid() and e.organization_id = any (authz.orgs_with('library.write')))
               or (e.private_to is null and e.organization_id = any (authz.orgs_with('library.manage')))
        from public.library_entries e
        where e.id = p_entry_id
    ), false)
$$;

-- A document's file: a library file follows its entry, any other document its own rules (20261128233000).
create function authz.can_read_library_document(p_document_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select coalesce((
        select authz.can_read_library_entry(d.library_entry_id)
        from public.documents d
        where d.id = p_document_id and d.library_entry_id is not null
    ), true)
$$;

create function authz.can_write_document(
    p_library_entry_id uuid, p_organization_id uuid, p_producer_id uuid, p_project_id uuid, p_partner_id uuid
) returns boolean
language sql stable set search_path = '' as $$
    select case when p_library_entry_id is not null
        then authz.can_write_library_entry(p_library_entry_id)
        else authz.can_write_document(p_organization_id, p_producer_id, p_project_id, p_partner_id)
    end
$$;

revoke execute on function authz.can_read_library_entry(uuid), authz.can_write_library_entry(uuid),
    authz.can_read_library_document(uuid), authz.can_write_document(uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function authz.can_read_library_entry(uuid), authz.can_write_library_entry(uuid),
    authz.can_read_library_document(uuid), authz.can_write_document(uuid, uuid, uuid, uuid, uuid) to authenticated;

alter table public.library_entries enable row level security;

create policy library_entries_select on public.library_entries for select to authenticated using (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    and (private_to is null or private_to = (select auth.uid()))
);
create policy library_entries_insert on public.library_entries for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('library.write'))::uuid[])
);
create policy library_entries_update on public.library_entries for update to authenticated using (
    (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('library.write'))::uuid[]))
    or (private_to is null and organization_id = any ((select authz.orgs_with('library.manage'))::uuid[]))
) with check (
    (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('library.write'))::uuid[]))
    or (private_to is null and organization_id = any ((select authz.orgs_with('library.manage'))::uuid[]))
);
create policy library_entries_delete on public.library_entries for delete to authenticated using (
    (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('library.write'))::uuid[]))
    or (private_to is null and organization_id = any ((select authz.orgs_with('library.manage'))::uuid[]))
);

-- The id (the app may choose it), the kind and the organization are set at creation; the author and the owner by the database.
grant select, delete on public.library_entries to authenticated;
grant insert (id, organization_id, kind, title, description, tags, url, authors, publication_year, source, notes, visibility)
    on public.library_entries to authenticated;
grant update (title, description, tags, url, authors, publication_year, source, notes, visibility)
    on public.library_entries to authenticated;

create trigger library_entries_audit after insert or update or delete on public.library_entries
    for each row execute function private.audit_row_change();

select private.require_mfa_on('public.library_entries');

-- 4. An entry's file: a document ----------------------------------------------------------------------------

create function private.prepare_library_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_entry public.library_entries;
begin
    if tg_op = 'UPDATE' then
        if new.library_entry_id is distinct from old.library_entry_id then
            raise exception 'a file stays with its library entry' using errcode = '23514';
        end if;
        return new;
    end if;
    if new.library_entry_id is null then
        return new;
    end if;

    select * into v_entry from public.library_entries e where e.id = new.library_entry_id;
    if not found then
        raise exception 'library entry % does not exist', new.library_entry_id using errcode = '23503';
    end if;
    if v_entry.kind <> 'document' then
        raise exception 'only a document of the library holds a file' using errcode = '23514';
    end if;
    if v_entry.url is not null then
        raise exception 'a document is either an uploaded file or a link to a file' using errcode = '23514';
    end if;
    if new.organization_id is distinct from v_entry.organization_id then
        raise exception 'a file and its library entry belong to one organization' using errcode = '23514';
    end if;
    -- The file is described by its entry.
    new.title := v_entry.title;
    new.description := v_entry.description;
    return new;
end
$$;

-- A library file's versions go before its document does, while the document is still there to say whose
-- they are: the history (see 7) tells a personal file's versions by their document. (A cascade would
-- delete them after it.)
create function private.library_document_versions_go() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    delete from public.document_versions v where v.document_id = old.id;
    return old;
end
$$;

create trigger documents_library_versions_go before delete on public.documents
    for each row when (old.library_entry_id is not null) execute function private.library_document_versions_go();

revoke execute on function private.prepare_library_document(), private.library_document_versions_go() from public, anon, authenticated;

-- After documents_prepare (20261128233000), which has already settled the organization.
create trigger documents_prepare_library before insert or update of library_entry_id on public.documents
    for each row execute function private.prepare_library_document();

-- The policies of 20261128233000 let those who write every producer's documents (and, for a project's or
-- a partner's, those who manage them) write a document without a producer. Restrictive rules narrow that
-- for a library file, which follows its entry; one more rule lets a library writer add and change theirs.
create policy documents_library_read on public.documents as restrictive for select to authenticated
    using (library_entry_id is null or authz.can_read_library_entry(library_entry_id));
create policy documents_library_insert_only on public.documents as restrictive for insert to authenticated
    with check (library_entry_id is null or authz.can_write_library_entry(library_entry_id));
create policy documents_library_update_only on public.documents as restrictive for update to authenticated
    using (library_entry_id is null or authz.can_write_library_entry(library_entry_id))
    with check (library_entry_id is null or authz.can_write_library_entry(library_entry_id));
create policy documents_library_delete_only on public.documents as restrictive for delete to authenticated
    using (library_entry_id is null or authz.can_write_library_entry(library_entry_id));

create policy documents_library_insert on public.documents for insert to authenticated
    with check (library_entry_id is not null and authz.can_write_library_entry(library_entry_id));
create policy documents_library_update on public.documents for update to authenticated
    using (library_entry_id is not null and authz.can_write_library_entry(library_entry_id))
    with check (library_entry_id is not null and authz.can_write_library_entry(library_entry_id));
create policy documents_library_delete on public.documents for delete to authenticated
    using (library_entry_id is not null and authz.can_write_library_entry(library_entry_id));

-- 5. A file's versions ------------------------------------------------------------------------------------------

create policy document_versions_library_read on public.document_versions as restrictive for select to authenticated
    using (authz.can_read_library_document(document_id));

-- Adding and deleting a version: patched where the functions stand (their latest bodies are in
-- 20261128233000), so whatever else they hold is kept. A library file asks its entry's rules.
do $$
declare
    v_function regprocedure;
    v_definition text;
    v_patched text;
    v_anchor constant text := 'authz.can_write_document(v_document.organization_id, v_document.producer_id,';
begin
    foreach v_function in array array[
        'privileged.add_document_version(uuid, text, text, text, integer, integer, text, boolean)'::regprocedure,
        'privileged.delete_document_version(uuid)'::regprocedure
    ] loop
        v_definition := pg_get_functiondef(v_function);
        v_patched := replace(v_definition, v_anchor,
            'authz.can_write_document(v_document.library_entry_id, v_document.organization_id, v_document.producer_id,');
        if v_patched = v_definition then
            raise exception '%: the document check was not found', v_function;
        end if;
        execute v_patched;
    end loop;
end
$$;

-- 6. Files in Storage ----------------------------------------------------------------------------------------------
-- <org>/documents/<document>/…, the organization's folder (20261128233000). Before its row exists a file
-- is checked by role: library writers may put files there. Once the row exists, a library file asks its
-- entry; the existing rules (can_access_document_object) still allow the managers, so the restrictive rule
-- below is what keeps a personal file from them.

create function authz.can_use_library_object(p_name text, p_write boolean) returns boolean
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

    select d.library_entry_id into v_document
    from public.documents d
    where d.id = v_document_id and d.organization_id = v_organization_id;
    if found then
        if v_document.library_entry_id is null then
            return false;
        end if;
        return case when p_write then authz.can_write_library_entry(v_document.library_entry_id)
                    else authz.can_read_library_entry(v_document.library_entry_id) end;
    end if;
    -- Not recorded yet (the file goes up first), or already gone: those who write the library.
    return v_organization_id = any (authz.orgs_with('library.write'));
end
$$;

-- For the restrictive rule: anything that is not a library file is not its business.
create function authz.library_object_allowed(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_document_id uuid;
    v_entry_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) < 4 or v_parts[2] <> 'documents' then
        return true;
    end if;
    begin
        v_document_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return true;
    end;
    select d.library_entry_id into v_entry_id
    from public.documents d
    where d.id = v_document_id and d.organization_id::text = v_parts[1];
    if not found or v_entry_id is null then
        return true;
    end if;
    return case when p_write then authz.can_write_library_entry(v_entry_id) else authz.can_read_library_entry(v_entry_id) end;
end
$$;

revoke execute on function authz.can_use_library_object(text, boolean), authz.library_object_allowed(text, boolean) from public, anon;
grant execute on function authz.can_use_library_object(text, boolean), authz.library_object_allowed(text, boolean) to authenticated;

create policy "Library files: read" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_use_library_object(name, false));
create policy "Library files: upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'private' and authz.can_use_library_object(name, true));
create policy "Library files: delete" on storage.objects for delete to authenticated
    using (bucket_id = 'private' and authz.can_use_library_object(name, true));

create policy "Library files: follow their entry (read)" on storage.objects as restrictive for select to authenticated
    using (bucket_id is distinct from 'private' or authz.library_object_allowed(name, false));
create policy "Library files: follow their entry (upload)" on storage.objects as restrictive for insert to authenticated
    with check (bucket_id is distinct from 'private' or authz.library_object_allowed(name, true));
create policy "Library files: follow their entry (delete)" on storage.objects as restrictive for delete to authenticated
    using (bucket_id is distinct from 'private' or authz.library_object_allowed(name, true));

-- 7. The history leaves personal entries out ------------------------------------------------------------------------------
-- public.audit_log is read by administrators (audit.read_all): a personal entry and its file's versions are
-- not recorded there; an entry that turns personal or shared again is left out too, for the old or the new
-- data would show what the team never saw. A library file's own row (documents) is never recorded: its
-- entry carries the history, and the row's events are written after the fact (an account deleted: the
-- file's creator is emptied while its entry goes), when the entry can no longer say whose it was. The
-- decision is taken from the row itself, or from the document that still holds the version.

create function private.is_personal_library_row(p_table text, p_new jsonb, p_old jsonb) returns boolean
language sql stable set search_path = '' as $$
    select case p_table
        when 'library_entries' then
            coalesce((p_new ->> 'private_to') is not null or (p_old ->> 'private_to') is not null, false)
        when 'documents' then
            coalesce(coalesce(p_new, p_old) ->> 'library_entry_id', '') <> ''
        when 'document_versions' then exists (
            select 1
            from public.documents d
            join public.library_entries e on e.id = d.library_entry_id
            where d.id = (coalesce(p_new, p_old) ->> 'document_id')::uuid and e.private_to is not null)
        else false
    end
$$;

revoke execute on function private.is_personal_library_row(text, jsonb, jsonb) from public, anon, authenticated;

-- Patched where it stands (it changes often: 20261122233300, 20261125100000), so a copy here would
-- quietly undo a newer version.
do $$
declare
    v_definition text := pg_get_functiondef('private.audit_row_change()'::regprocedure);
    v_anchor constant text := 'v_row := coalesce(v_new, v_old);';
    v_patched text;
begin
    v_patched := replace(v_definition, v_anchor, v_anchor || $new$

    -- A personal library entry's files are their author's alone, and a library file's row is its entry's to record (20261214150000).
    if private.is_personal_library_row(tg_table_name, v_new, v_old) then
        return null;
    end if;$new$);
    if v_patched = v_definition then
        raise exception 'audit_row_change: the start of its body was not found';
    end if;
    execute v_patched;
end
$$;
