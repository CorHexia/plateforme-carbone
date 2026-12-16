-- What happens to a new document: the organization's default.
--
--   none (as so far): a new document is shared with no partner until someone
--        who manages partners shares it;
--   all:  a new document is shared at once with every partner of the projects
--        its farm takes part in (a producer's own document: the projects of
--        any of its farms), and their users are told. A cancelled project, or
--        one the farm withdrew from, does not count (a share by hand still can).
--
-- Admins choose it (organizations.document_sharing). Whoever uploads can keep
-- one document out of an "all" default (documents.share_on_upload = false);
-- those who manage partners can share one at upload under a "none" default
-- (true). Without a choice, the default applies. It applies to the documents
-- added from then on; those already there keep their shares.

alter table public.organizations
    add column document_sharing text not null default 'none' check (document_sharing in ('none', 'all'));

comment on column public.organizations.document_sharing is
    'New documents: shared with no partner until someone shares them (none), or at once with every partner of their projects (all).';

grant update (document_sharing) on public.organizations to authenticated;

alter table public.documents add column share_on_upload boolean;

comment on column public.documents.share_on_upload is
    'The uploader''s choice when the document was added (null: the organization''s default). The shares themselves are in document_shares.';

grant insert (share_on_upload) on public.documents to authenticated;

create function private.share_new_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_default text;
    v_share boolean;
begin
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

create trigger documents_share after insert on public.documents
    for each row execute function private.share_new_document();
