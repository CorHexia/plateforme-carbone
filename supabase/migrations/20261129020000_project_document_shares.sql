-- A project's documents shared with the project's partners.
--
-- Until now a share named the document's producer: only a producer's documents
-- (and its farms') could be shared, with the partners of the projects its farm
-- takes part in. Since 20261128233000 a document can belong to a project alone
-- (a third-party verification report, an agreement, the program's own papers).
-- Such a document can now be shared with the partners of its project.
--
-- Who may receive a document (private.document_share_partners):
--   * the partners of its project (documents.project_id);
--   * the partners of the projects its farm takes part in; for a producer's own
--     document (no farm), of the projects any of the producer's farms takes part in.
-- "Share with all", the organization's default for new documents and the upload
-- switch follow the same rule, over running projects only (not cancelled, the
-- farm not withdrawn), as before.
--
-- A share of a document without a producer has no producer either:
-- document_shares.producer_id may be null, the share is linked to its document
-- alone, and its producer is kept equal to the document's by a trigger, as the
-- versions' are. The team reads such a share as it reads the document: whoever
-- reads the organization.
--
-- A user's change of a document's project, producer or farm withdraws the shares
-- its new links no longer allow. A partner user sees a shared document while it
-- belongs to one of their projects, or to a farm (a producer) taking part in one,
-- and reads its files wherever they were uploaded, <org>/documents/<document>/
-- included.

-- 1. A share without a producer -------------------------------------------------------------------

alter table public.document_shares alter column producer_id drop not null;
alter table public.document_shares drop constraint document_shares_document_id_fkey;
alter table public.document_shares
    add constraint document_shares_document_id_fkey foreign key (document_id) references public.documents (id) on delete cascade;

comment on table public.document_shares is
    'A document the partner''s users see in their portal, while it belongs to one of the partner''s projects or its farm (one of its producer''s farms) takes part in one.';
comment on column public.document_shares.producer_id is
    'The document''s producer, kept equal to it (null when the document has none): the share shows in that producer''s history and is read by the producer''s rules.';

create function private.shares_follow_document() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    update public.document_shares set producer_id = new.producer_id
    where document_id = new.id and producer_id is distinct from new.producer_id;
    return null;
end
$$;

-- Also on a farm handed over (the change arrives through the farm's cascade).
create trigger documents_shares_follow after update of producer_id on public.documents
    for each row when (old.producer_id is distinct from new.producer_id)
    execute function private.shares_follow_document();

-- Read like their document: with a producer, by the producer's rules; without, by the organization.
drop policy document_shares_select on public.document_shares;
create policy document_shares_select on public.document_shares for select to authenticated using (
    case when producer_id is null
        then organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
        else organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
            or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
    end
);

-- 2. Who may receive a document ---------------------------------------------------------------------
-- With p_running, only running projects and enrollments: those "share with all"
-- and the organization's default count.

create function private.document_share_partners(
    p_organization_id uuid,
    p_producer_id uuid,
    p_farm_id uuid,
    p_project_id uuid,
    p_running boolean default false
) returns uuid[]
language sql stable set search_path = '' as $$
    select coalesce(array_agg(distinct partners.partner_id), '{}')
    from (
        -- Its project's partners.
        select pp.partner_id
        from public.project_partners pp
        join public.projects p on p.id = pp.project_id
        where pp.project_id = p_project_id
          and pp.organization_id = p_organization_id
          and (not p_running or p.status <> 'cancelled')
        union all
        -- The partners of the projects its farm (its producer's farms) takes part in.
        select pp.partner_id
        from public.project_farms pf
        join public.projects p on p.id = pf.project_id
        join public.project_partners pp on pp.project_id = pf.project_id
        where p_producer_id is not null
          and pf.organization_id = p_organization_id
          and (pf.farm_id = p_farm_id or (p_farm_id is null and pf.producer_id = p_producer_id))
          and (not p_running or (p.status <> 'cancelled' and pf.status <> 'withdrawn'))
    ) as partners
$$;

revoke execute on function private.document_share_partners(uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;

create or replace function private.prepare_document_share() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_document record;
begin
    select d.organization_id, d.producer_id, d.farm_id, d.project_id into v_document
    from public.documents d where d.id = new.document_id;
    if not found then
        raise exception 'document % does not exist', new.document_id using errcode = '23503';
    end if;
    new.organization_id := v_document.organization_id;
    new.producer_id := v_document.producer_id;

    if not new.partner_id = any (private.document_share_partners(
        v_document.organization_id, v_document.producer_id, v_document.farm_id, v_document.project_id
    )) then
        raise exception 'this partner takes part in no project of the document or of its farm' using errcode = '23514';
    end if;
    return new;
end
$$;

-- New documents: the organization's default, or the uploader's choice.
create or replace function private.share_new_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_default text;
    v_share boolean;
begin
    if new.producer_id is null and new.project_id is null then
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
        select new.id, partner_id
        from unnest(private.document_share_partners(new.organization_id, new.producer_id, new.farm_id, new.project_id, true))
            as partner_id;
    end if;
    return null;
end
$$;

-- 3. A document moved: the shares its new links do not allow are withdrawn ---------------------------
-- private.prepare_document is patched where it stands (its latest body is in
-- 20261128235000_external_parties), so whatever else it holds is kept. It now
-- also looks at a change of project, and keeps the shares the new links allow:
-- a project's document that loses its producer keeps its project's partners.

do $$
declare
    v_definition text := pg_get_functiondef('private.prepare_document()'::regprocedure);
    v_patched text;
begin
    v_patched := replace(
        v_definition,
        $old$    elsif new.producer_id is distinct from old.producer_id or new.farm_id is distinct from old.farm_id then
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
    end if;$old$,
        $new$    elsif new.producer_id is distinct from old.producer_id or new.farm_id is distinct from old.farm_id
          or new.project_id is distinct from old.project_id then
        -- A user moved the document: the partners its new links do not concern lose it.
        delete from public.document_shares s
        where s.document_id = new.id
          and not s.partner_id = any (private.document_share_partners(
              new.organization_id, new.producer_id, new.farm_id, new.project_id));
    end if;$new$
    );
    if v_patched = v_definition then
        raise exception 'prepare_document: the withdrawal of shares was not found';
    end if;
    execute v_patched;
end
$$;

-- 4. What a partner user sees ---------------------------------------------------------------------------

-- The documents shared with their partner, while those are in the portal.
create or replace function authz.partner_documents() returns uuid[]
language sql stable security definer set search_path = '' as $$
    select coalesce(array_agg(distinct d.id), '{}')
    from public.memberships m
    join public.role_permissions rp on rp.role = m.role and rp.permission = 'projects.read_partner'
    join public.document_shares s on s.partner_id = m.partner_id
    join public.documents d on d.id = s.document_id
    where m.user_id = auth.uid() and m.status = 'active'
      and (d.farm_id = any (authz.partner_farms())
           or (d.farm_id is null and d.producer_id = any (authz.partner_producers()))
           or d.project_id = any (authz.partner_projects()))
$$;

-- Their files: the pictures of the producers in their portal, and every file
-- (every version) of the documents shared with their partner, in a producer's
-- folder or in the organization's (<org>/documents/<document>/…).
create or replace function authz.can_read_project_object(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
    v_parts text[] := string_to_array(p_name, '/');
    v_producer_id uuid;
    v_document_id uuid;
begin
    if coalesce(array_length(v_parts, 1), 0) >= 4 and v_parts[2] = 'documents' then
        begin
            v_document_id := v_parts[3]::uuid;
        exception when invalid_text_representation then
            return false;
        end;
        return v_document_id = any (authz.partner_documents())
            and exists (select 1 from public.documents d where d.id = v_document_id and d.organization_id::text = v_parts[1]);
    end if;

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
    -- Wherever the file was first filed: a farm may have changed hands since.
    return v_document_id = any (authz.partner_documents())
        and exists (select 1 from public.documents d where d.id = v_document_id and d.organization_id::text = v_parts[1]);
end
$$;

-- The portal's documents: also those of the partner's projects, with their
-- project. A document's producer, farm and project are named only when they
-- are in the portal (a document about a farm outside it names neither the farm
-- nor its producer). privileged.partner_portal is patched where it stands, so
-- whatever else it holds is kept (20261129001000 patches it the same way).
do $$
declare
    v_definition text := pg_get_functiondef('privileged.partner_portal(uuid)'::regprocedure);
    v_patched text;
begin
    v_patched := replace(
        v_definition,
        $old$'id', d.id, 'organization_id', d.organization_id, 'producer_id', d.producer_id, 'farm_id', d.farm_id,$old$,
        $new$'id', d.id, 'organization_id', d.organization_id,
                'producer_id', case when d.producer_id = any (v_producers) and (d.farm_id is null or d.farm_id = any (v_farms))
                                    then d.producer_id end,
                'farm_id', case when d.farm_id = any (v_farms) then d.farm_id end,
                'project_id', case when d.project_id = any (v_projects) then d.project_id end,$new$
    );
    if v_patched = v_definition then
        raise exception 'partner_portal: the documents'' columns were not found';
    end if;
    v_definition := v_patched;
    v_patched := replace(
        v_definition,
        $old$and (d.farm_id = any (v_farms) or (d.farm_id is null and d.producer_id = any (v_producers)))$old$,
        $new$and (d.farm_id = any (v_farms) or (d.farm_id is null and d.producer_id = any (v_producers))
                   or d.project_id = any (v_projects))$new$
    );
    if v_patched = v_definition then
        raise exception 'partner_portal: the documents'' filter was not found';
    end if;
    execute v_patched;
end
$$;
