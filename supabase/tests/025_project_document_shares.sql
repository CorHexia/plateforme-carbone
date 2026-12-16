-- A project's documents shared with the project's partners (20261129020000):
-- who may receive one, who reads the shares, the partner's portal and files,
-- links changed afterwards, the default for new documents and the upload
-- switch. Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'     then 'a0000000-0000-4000-8000-000000000001'
        when 'manager'   then 'a0000000-0000-4000-8000-000000000002'
        when 'advisor'   then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'    then 'a0000000-0000-4000-8000-000000000004'
        when 'puser'     then 'a0000000-0000-4000-8000-000000000005'
        when 'quser'     then 'a0000000-0000-4000-8000-000000000006'
        when 'vuser'     then 'a0000000-0000-4000-8000-000000000007'
        when 'outsider'  then 'a0000000-0000-4000-8000-000000000008'
        when 'org_a'     then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'     then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'        then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'        then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'        then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'        then 'd0000000-0000-4000-8000-000000000002'
        when 'P'         then 'e1000000-0000-4000-8000-000000000001'
        when 'Q'         then 'e1000000-0000-4000-8000-000000000002'
        when 'V'         then 'e1000000-0000-4000-8000-000000000003'
        when 'R'         then 'e1000000-0000-4000-8000-000000000004'
        when 'B'         then 'e1000000-0000-4000-8000-000000000009'
        when 'X'         then 'e2000000-0000-4000-8000-000000000001'
        when 'Y'         then 'e2000000-0000-4000-8000-000000000002'
        when 'Z'         then 'e2000000-0000-4000-8000-000000000003'
        when 'dProj'     then 'f0000000-0000-4000-8000-000000000001'
        when 'dHidden'   then 'f0000000-0000-4000-8000-000000000002'
        when 'dY'        then 'f0000000-0000-4000-8000-000000000003'
        when 'dLink'     then 'f0000000-0000-4000-8000-000000000004'
        when 'dDefault'  then 'f0000000-0000-4000-8000-000000000005'
        when 'dCancel'   then 'f0000000-0000-4000-8000-000000000006'
        when 'dKeep'     then 'f0000000-0000-4000-8000-000000000007'
        when 'dUnion'    then 'f0000000-0000-4000-8000-000000000008'
        when 'dUpload'   then 'f0000000-0000-4000-8000-000000000009'
    end::uuid
$$;

-- A password-and-code (aal2) token of a live session, as the second-factor rule
-- (20261126120000) requires: the session row is the user's own id.
create function test.become(p_name text) returns void
language plpgsql security definer as $$
begin
    if exists (select 1 from auth.users u where u.id = test.id(p_name)) then
        insert into auth.sessions (id, user_id, created_at) values (test.id(p_name), test.id(p_name), now())
        on conflict (id) do nothing;
    end if;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal2', 'session_id', test.id(p_name))::text,
        true
    );
end
$$;

-- A file of the organization's folder, put in place as Storage would after an upload.
create function test.org_file(p_document text, p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/documents/' || test.id(p_document)::text || '/' || p_file
$$;
create function test.put_file(p_path text) returns void
language sql security definer as $$
    insert into storage.objects (bucket_id, name, metadata) values ('private', p_path, '{"size": 10, "mimetype": "application/pdf"}')
$$;

-- A project's document, uploaded by the current user.
create function test.add_document(p_document text, p_project text, p_share boolean default null) returns void
language plpgsql as $$
begin
    perform test.put_file(test.org_file(p_document, 'rapport.pdf'));
    insert into public.documents (id, project_id, category, title, file_path, file_name, share_on_upload)
    values (test.id(p_document), test.id(p_project), 'report', 'Rapport ' || p_document, test.org_file(p_document, 'rapport.pdf'),
            'rapport.pdf', p_share);
end
$$;

-- Owner rights: what the current user may not see.
create function test.shared_with(p_document text) returns uuid[]
language sql stable security definer as $$
    select coalesce(array_agg(partner_id order by partner_id), '{}') from public.document_shares where document_id = test.id(p_document)
$$;
create function test.share_producer(p_document text, p_partner text) returns uuid
language sql stable security definer as $$
    select producer_id from public.document_shares where document_id = test.id(p_document) and partner_id = test.id(p_partner)
$$;
create function test.shares_withdrawn(p_document text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log
    where table_name = 'document_shares' and action = 'delete' and old_data ->> 'document_id' = test.id(p_document)::text
$$;
create function test.notes(p_user text) returns jsonb
language sql stable security definer as $$
    select coalesce(jsonb_agg(n.data || jsonb_build_object('link', n.link) order by n.created_at), '[]'::jsonb)
    from public.notifications n where n.user_id = test.id(p_user) and n.kind = 'document_shared'
$$;

create function test.ids(p_names text[]) returns uuid[]
language sql immutable as $$
    select coalesce(array_agg(test.id(name) order by test.id(name)), '{}') from unnest(p_names) as name
$$;
-- The documents of a portal, and one of them.
create function test.portal_documents(p_portal jsonb) returns uuid[]
language sql immutable as $$
    select coalesce(array_agg((item ->> 'id')::uuid order by (item ->> 'id')::uuid), '{}')
    from jsonb_array_elements(p_portal -> 'documents') as item
$$;
create function test.portal_document(p_portal jsonb, p_document text) returns jsonb
language sql immutable as $$
    select item from jsonb_array_elements(p_portal -> 'documents') as item where (item ->> 'id')::uuid = test.id(p_document)
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures: project X (partners P and Q) enrolls f1 of p1; project Y (partner V) enrolls
-- f2 of p2; project Z, cancelled (partner R), enrolls f2 too. Each partner has one user.
-- Nothing is shared by default.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'puser', 'quser', 'vuser', 'outsider']) as u (name);
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name) values
    (test.id('P'), test.id('org_a'), 'Laiterie P'),
    (test.id('Q'), test.id('org_a'), 'Fonds Q'),
    (test.id('V'), test.id('org_a'), 'Coopérative V'),
    (test.id('R'), test.id('org_a'), 'Ministère R'),
    (test.id('B'), test.id('org_b'), 'Partenaire B');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P')),
    (test.id('org_a'), test.id('quser'), 'partner', test.id('Q')),
    (test.id('org_a'), test.id('vuser'), 'partner', test.id('V'));
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Lachance'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.farms (id, producer_id, name) values (test.id('f1'), test.id('p1'), 'Ferme Lachance'), (test.id('f2'), test.id('p2'), 'Ferme Roy');
insert into public.projects (id, organization_id, name, status) values
    (test.id('X'), test.id('org_a'), 'Lait bas carbone', 'active'),
    (test.id('Y'), test.id('org_a'), 'Projet Roy', 'active'),
    (test.id('Z'), test.id('org_a'), 'Projet annulé', 'cancelled');
insert into public.project_partners (project_id, partner_id) values
    (test.id('X'), test.id('P')), (test.id('X'), test.id('Q')), (test.id('Y'), test.id('V')), (test.id('Z'), test.id('R'));
insert into public.project_farms (project_id, farm_id) values (test.id('X'), test.id('f1')), (test.id('Y'), test.id('f2')), (test.id('Z'), test.id('f2'));

-- Shared with its project's partners, and no one else ----------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_share public.document_shares;
begin
    perform test.add_document('dProj', 'X');
    perform test.add_document('dHidden', 'X');
    perform test.add_document('dY', 'Y');
    assert test.shared_with('dProj') = '{}', 'nothing is shared by default';

    insert into public.document_shares (document_id, partner_id) values (test.id('dProj'), test.id('P')) returning * into v_share;
    assert v_share.organization_id = test.id('org_a') and v_share.producer_id is null and v_share.created_by = test.id('manager'),
        'a project''s document is shared without a producer, in its organization, in the name of who shared it';

    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dProj'), test.id('V'));
        raise exception 'a project''s document was shared with a partner of another project';
    exception when check_violation then null;
    end;
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dProj'), test.id('B'));
        raise exception 'a project''s document was shared with another organization''s partner';
    exception when check_violation then null;
    end;
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dProj'), test.id('P'));
        raise exception 'a project''s document was shared twice with the same partner';
    exception when unique_violation then null;
    end;

    insert into public.document_shares (document_id, partner_id) values (test.id('dProj'), test.id('Q'));
    insert into public.document_shares (document_id, partner_id) values (test.id('dY'), test.id('V'));
    assert test.shared_with('dProj') = test.ids(array['P', 'Q']), 'with both partners of its project';
end
$$;
reset role;

do $$
begin
    assert (select count(*) from public.audit_log
            where table_name = 'document_shares' and action = 'insert' and new_data ->> 'document_id' = test.id('dProj')::text
              and producer_id is null and organization_id = test.id('org_a')) = 2,
        'each share is in the organization''s history';
    assert jsonb_array_length(test.notes('puser')) = 1
       and test.notes('puser') @> jsonb_build_array(jsonb_build_object(
               'title', 'Rapport dProj', 'count', 1, 'link', '/documents?document=' || test.id('dProj'))),
        'the partner''s users are told, with a link to the document';
    assert jsonb_array_length(test.notes('quser')) = 1, 'the other partner''s users too';
    assert jsonb_array_length(test.notes('vuser')) = 1, 'and V''s, for its own project''s document';
end
$$;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dHidden'), test.id('P'));
        raise exception 'an advisor shared a project''s document';
    exception when insufficient_privilege then null;
    end;
    assert (select count(*) from public.document_shares where document_id = test.id('dProj')) = 2,
        'whoever reads the organization reads the shares of its documents without a producer';
    delete from public.document_shares where document_id = test.id('dProj');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'and withdraws none';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.document_shares where document_id in (test.id('dProj'), test.id('dY'))) = 3, 'a viewer reads them';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.document_shares) = 0, 'another organization reads none';
end
$$;
reset role;
do $$ begin raise notice 'ok: a project''s document is shared with its project''s partners only, and the team reads the shares'; end $$;

-- In the partner's portal, with its files -------------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
    v_document jsonb;
begin
    assert test.portal_documents(v_portal) = array[test.id('dProj')], 'the project''s document shared with their partner, only that one';
    v_document := test.portal_document(v_portal, 'dProj');
    assert v_document ->> 'project_id' = test.id('X')::text, 'with its project';
    assert v_document -> 'producer_id' = 'null'::jsonb and v_document -> 'farm_id' = 'null'::jsonb, 'and no producer or farm';
    assert v_document ? 'shared_at' and v_document ->> 'file_path' = test.org_file('dProj', 'rapport.pdf'), 'its file and when it was shared';

    assert authz.can_read_project_object(test.org_file('dProj', 'rapport.pdf')), 'the shared file, in the organization''s folder';
    assert authz.can_read_project_object(test.org_file('dProj', 'v-1234/rapport-v2.pdf')), 'and its versions';
    assert not authz.can_read_project_object(test.org_file('dHidden', 'rapport.pdf')), 'not a document of the project that was not shared';
    assert not authz.can_read_project_object(test.org_file('dY', 'rapport.pdf')), 'nor another project''s';
    assert not authz.can_read_project_object(test.id('org_b')::text || '/documents/' || test.id('dProj')::text || '/rapport.pdf'),
        'nor a path naming another organization';
    assert not authz.can_read_project_object(test.id('org_a')::text || '/documents/not-a-document/rapport.pdf'), 'nor a path that names no document';
    assert (select count(*) from public.document_shares) = 0, 'the shares themselves stay the team''s';
    assert (select count(*) from public.documents) = 0, 'and so do the documents';
end
$$;
reset role;

do $$ begin perform test.become('vuser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert test.portal_documents(v_portal) = array[test.id('dY')], 'another partner sees its own project''s document';
    assert not authz.can_read_project_object(test.org_file('dProj', 'rapport.pdf')), 'and not the files of a project it is not in';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    assert test.portal_documents(public.partner_portal(test.id('P'))) = array[test.id('dProj')], 'the preview shows it too';
end
$$;
reset role;
do $$ begin raise notice 'ok: a partner user sees the project''s documents shared with them, and reads their files'; end $$;

-- Links changed afterwards: the shares the new links do not allow are withdrawn --------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    -- Project X and producer p1 (no farm): P may receive it through the project, and through f1.
    perform test.put_file(test.org_file('dLink', 'entente.pdf'));
    insert into public.documents (id, project_id, producer_id, category, title, file_path, file_name)
    values (test.id('dLink'), test.id('X'), test.id('p1'), 'contract', 'Entente', test.org_file('dLink', 'entente.pdf'), 'entente.pdf');
    insert into public.document_shares (document_id, partner_id) values (test.id('dLink'), test.id('P'));
    assert test.share_producer('dLink', 'P') = test.id('p1'), 'the share names the document''s producer';

    update public.documents set producer_id = null where id = test.id('dLink');
    assert test.shared_with('dLink') = array[test.id('P')], 'without its producer, still X''s document: P keeps it';
    assert test.share_producer('dLink', 'P') is null, 'and the share no longer names a producer';

    update public.documents set producer_id = test.id('p2'), farm_id = test.id('f2') where id = test.id('dLink');
    assert test.shared_with('dLink') = array[test.id('P')], 'given another farm, still X''s: kept';
    assert test.share_producer('dLink', 'P') = test.id('p2'), 'the share follows the document''s producer';

    -- Through f2: Y's partner, and Z's although Z is cancelled (by hand only).
    insert into public.document_shares (document_id, partner_id) values (test.id('dLink'), test.id('V')), (test.id('dLink'), test.id('R'));
    assert test.shared_with('dLink') = test.ids(array['P', 'V', 'R']), 'shared through its project and through its farm';

    update public.documents set project_id = test.id('Y') where id = test.id('dLink');
    assert test.shared_with('dLink') = test.ids(array['V', 'R']), 'moved to project Y: X''s partner P loses it, f2''s keep it';
    assert test.shares_withdrawn('dLink') = 1, 'the withdrawal is in the history';

    update public.documents set producer_id = null, farm_id = null where id = test.id('dLink');
    assert test.shared_with('dLink') = array[test.id('V')], 'without its farm: Y''s partner only';

    update public.documents set project_id = null where id = test.id('dLink');
    assert test.shared_with('dLink') = '{}', 'no project nor producer: the organization''s own, shared with no one';
    assert test.shares_withdrawn('dLink') = 3, 'each withdrawal is in the history';

    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dLink'), test.id('P'));
        raise exception 'a document without a project or a producer was shared';
    exception when check_violation then null;
    end;
end
$$;
reset role;
do $$ begin raise notice 'ok: a document moved keeps the shares its new links allow, and its shares follow its producer'; end $$;

-- New documents: the organization's default and the upload switch -------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$ begin update public.organizations set document_sharing = 'all' where id = test.id('org_a'); end $$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    perform test.add_document('dDefault', 'X');
    assert test.shared_with('dDefault') = test.ids(array['P', 'Q']), 'shared by default with every partner of its project';
    perform test.add_document('dCancel', 'Z');
    assert test.shared_with('dCancel') = '{}', 'not when its project is cancelled';
    perform test.add_document('dKeep', 'X', false);
    assert test.shared_with('dKeep') = '{}', 'nor when the uploader keeps it for the team';

    perform test.put_file(test.org_file('dUnion', 'plan.pdf'));
    insert into public.documents (id, project_id, farm_id, category, title, file_path, file_name)
    values (test.id('dUnion'), test.id('X'), test.id('f2'), 'report', 'Plan', test.org_file('dUnion', 'plan.pdf'), 'plan.pdf');
    assert test.shared_with('dUnion') = test.ids(array['P', 'Q', 'V']),
        'a project''s document about a farm: its project''s partners and those of the farm''s running projects';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_document jsonb := test.portal_document(public.partner_portal(), 'dUnion');
begin
    assert v_document ->> 'project_id' = test.id('X')::text, 'shared through project X, it shows with X';
    assert v_document -> 'farm_id' = 'null'::jsonb and v_document -> 'producer_id' = 'null'::jsonb,
        'without naming a farm outside the portal, nor its producer';
end
$$;
reset role;

do $$ begin perform test.become('vuser'); end $$;
set local role authenticated;
do $$
declare
    v_document jsonb := test.portal_document(public.partner_portal(), 'dUnion');
begin
    assert v_document ->> 'farm_id' = test.id('f2')::text and v_document ->> 'producer_id' = test.id('p2')::text,
        'shared through the farm, it shows with the farm and its producer';
    assert v_document -> 'project_id' = 'null'::jsonb, 'and not with a project the partner is not in';
end
$$;
reset role;

do $$
begin
    assert test.notes('puser') @> jsonb_build_array(jsonb_build_object('link', '/documents?document=' || test.id('dDefault')))
       and test.notes('puser') @> jsonb_build_array(jsonb_build_object('link', '/documents?document=' || test.id('dUnion')))
       and not test.notes('puser') @> jsonb_build_array(jsonb_build_object('link', '/documents?document=' || test.id('dKeep'))),
        'shared by default, the partner''s users are told';
end
$$;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$ begin update public.organizations set document_sharing = 'none' where id = test.id('org_a'); end $$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    perform test.add_document('dUpload', 'X', true);
    assert test.shared_with('dUpload') = test.ids(array['P', 'Q']), 'shared at upload by whoever may share it, whatever the default';
end
$$;
reset role;
do $$ begin raise notice 'ok: the default for new documents and the upload switch share a project''s document with its partners'; end $$;

-- A partner that leaves the project; a document deleted --------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$ begin delete from public.project_partners where project_id = test.id('X') and partner_id = test.id('Q'); end $$;
reset role;

do $$ begin perform test.become('quser'); end $$;
set local role authenticated;
do $$
begin
    assert test.portal_documents(public.partner_portal()) = '{}', 'out of the project, the partner no longer sees its documents';
    assert not authz.can_read_project_object(test.org_file('dProj', 'rapport.pdf')), 'nor their files';
    assert test.shared_with('dProj') = test.ids(array['P', 'Q']), 'the share stays, for the team to withdraw';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$ begin delete from public.documents where id = test.id('dProj'); end $$;
reset role;

do $$
begin
    assert test.shared_with('dProj') = '{}', 'a deleted document takes its shares along';
    raise notice 'ok: a partner out of the project no longer sees its documents; a deleted document takes its shares along';
end
$$;

-- The shape the app relies on ----------------------------------------------------------------------

do $$
begin
    assert (select count(*) from pg_constraint
            where conrelid = 'public.document_shares'::regclass and contype = 'f' and confrelid = 'public.documents'::regclass) = 1,
        'one link from a share to its document (the API''s embeds stay unambiguous)';
    assert (select array_length(conkey, 1) from pg_constraint where conname = 'document_shares_document_id_fkey') = 1, 'by its id';
    assert not has_function_privilege('authenticated', 'private.document_share_partners(uuid, uuid, uuid, uuid, boolean)', 'execute'),
        'the rule is the database''s own';
    raise notice 'ok: the link from a share to its document, and the rule kept to the database';
end
$$;

rollback;
