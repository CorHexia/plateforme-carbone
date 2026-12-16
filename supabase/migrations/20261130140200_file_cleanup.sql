-- Files: none goes while a document needs it, none stays once its owner is gone.
--
-- Three things.
--
-- 1. Whoever may change a document could delete its file straight from Storage:
--    the document stayed listed without its file, and the history said nothing.
--    A file that a document or one of its versions points at can no longer be
--    deleted; it goes after its row, as the app already does (delete the
--    document or the version, then its files), and that deletion is in the
--    history.
--
-- 2. After a producer or a partner was deleted, their files stayed in Storage
--    for good: the rules that open a producer's folder (or a partner's logo)
--    start from the producer's (partner's) row, and it is gone. The app's own
--    clean-up, which runs right after the rows are deleted, was refused without
--    a word. Such leftovers can now be read and removed by those who manage the
--    organization's producers (partners), and by nobody else.
--
-- 3. Deleting a producer failed with "farm not in this organization" when a
--    meeting was tied to one of its farms: the meeting's own check ran again
--    while the database was detaching the meeting from the farm being deleted.

-- 1. A file in use stays ---------------------------------------------------------------------------

create function authz.file_in_use(p_name text) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (select 1 from public.documents d where d.file_path = p_name)
        or exists (select 1 from public.documents d where d.thumbnail_path = p_name)
        or exists (select 1 from public.document_versions v where v.file_path = p_name)
        or exists (select 1 from public.document_versions v where v.thumbnail_path = p_name)
$$;

revoke all on function authz.file_in_use(text) from public;
grant execute on function authz.file_in_use(text) to authenticated;

create policy "Private bucket: files in use stay" on storage.objects
    as restrictive for delete to authenticated
    using (bucket_id is distinct from 'private' or not authz.file_in_use(name));

-- 2. Leftovers of a deleted producer or partner -----------------------------------------------------

-- <organization>/producers/<producer>/… or <organization>/partners/<partner>/logo/…, when that
-- producer (partner) no longer exists. A file still held by a document is not a leftover: a
-- document filed under a producer's folder follows its farm when the farm changes hands, and
-- outlives that producer.
create function authz.can_remove_leftover_object(p_name text) returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_organization_id uuid;
    v_owner_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) < 5 or v_parts[2] not in ('producers', 'partners') then
        return false;
    end if;

    begin
        v_organization_id := v_parts[1]::uuid;
        v_owner_id := v_parts[3]::uuid;
    exception when invalid_text_representation then
        return false;
    end;

    if authz.file_in_use(p_name) then
        return false;
    end if;

    if v_parts[2] = 'producers' then
        return not exists (select 1 from public.producers p where p.id = v_owner_id)
           and v_organization_id = any (authz.orgs_with('producers.write_all'));
    end if;
    return not exists (select 1 from public.partners p where p.id = v_owner_id)
       and v_organization_id = any (authz.orgs_with('partners.manage'));
end
$$;

revoke all on function authz.can_remove_leftover_object(text) from public;
grant execute on function authz.can_remove_leftover_object(text) to authenticated;

-- Storage deletes what the caller can both read and delete: the two rules go together.
create policy "Leftover files: read" on storage.objects for select to authenticated
    using (bucket_id = 'private' and authz.can_remove_leftover_object(name));
create policy "Leftover files: delete" on storage.objects for delete to authenticated
    using (bucket_id = 'private' and authz.can_remove_leftover_object(name));

-- 3. Deleting a producer whose farm has a meeting ---------------------------------------------------

-- Patched where it stands: the database's own changes to a meeting (its farm or producer
-- deleted: the meeting goes on without them) are not checked again, as for documents.
do $$
declare
    v_definition text := pg_get_functiondef('private.check_calendar_event()'::regprocedure);
    v_anchor constant text := $a$begin
    if new.producer_id is not null and not exists ($a$;
    v_patched text;
begin
    v_patched := replace(v_definition, v_anchor, $a$begin
    -- The database's own changes to a meeting (its farm or its producer deleted: the meeting
    -- goes on without them) are not checked again.
    if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
        return new;
    end if;

    if new.producer_id is not null and not exists ($a$);
    if v_patched = v_definition then
        raise exception 'check_calendar_event: the start of its body was not found';
    end if;
    execute v_patched;
end
$$;
