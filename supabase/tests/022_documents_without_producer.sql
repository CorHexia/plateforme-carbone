-- Documents that are not a producer's (20261128233000): a project's, a partner's,
-- the organization's. Who reads and writes them, their folder, their versions,
-- and a document moved between producers or out of them (versions, shares and
-- file access follow the row).
-- Throwaway fixtures in one transaction that rolls back at the end.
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
        when 'outsider'  then 'a0000000-0000-4000-8000-000000000006'
        when 'org_a'     then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'     then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'        then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'        then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'        then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'        then 'd0000000-0000-4000-8000-000000000002'
        when 'P'         then 'e1000000-0000-4000-8000-000000000001'
        when 'V'         then 'e1000000-0000-4000-8000-000000000002'
        when 'X'         then 'e2000000-0000-4000-8000-000000000001'
        when 'Y'         then 'e2000000-0000-4000-8000-000000000002'
        when 'dProj'     then 'f0000000-0000-4000-8000-000000000001'
        when 'dOrg'      then 'f0000000-0000-4000-8000-000000000002'
        when 'dPartner'  then 'f0000000-0000-4000-8000-000000000003'
        when 'dMove'     then 'f0000000-0000-4000-8000-000000000004'
        when 'dFarm'     then 'f0000000-0000-4000-8000-000000000005'
        when 'dY'        then 'f0000000-0000-4000-8000-000000000006'
        when 'dNew'      then 'f0000000-0000-4000-8000-000000000007'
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

-- Paths of the organization's folder and of a producer's.
create function test.org_file(p_document text, p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/documents/' || test.id(p_document)::text || '/' || p_file
$$;
create function test.producer_file(p_producer text, p_document text, p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/producers/' || test.id(p_producer)::text || '/' || test.id(p_document)::text || '/' || p_file
$$;

-- A file put in place, as Storage would after an upload.
create function test.put_file(p_path text) returns void
language sql security definer as $$
    insert into storage.objects (bucket_id, name, metadata) values ('private', p_path, '{"size": 10, "mimetype": "application/pdf"}')
$$;

-- Owner rights: what the current user may not see.
create function test.shared_with(p_document uuid) returns uuid[]
language sql stable security definer as $$
    select coalesce(array_agg(partner_id order by partner_id), '{}') from public.document_shares where document_id = p_document
$$;
create function test.version_producers(p_document uuid) returns uuid[]
language sql stable security definer as $$
    select array_agg(distinct coalesce(producer_id, '00000000-0000-0000-0000-000000000000'))
    from public.document_versions where document_id = p_document
$$;
create function test.versions(p_document uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.document_versions where document_id = p_document
$$;
create function test.document(p_document uuid) returns public.documents
language sql stable security definer as $$
    select * from public.documents where id = p_document
$$;
create function test.audited(p_table text, p_record uuid, p_action text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log where table_name = p_table and record_id = p_record and action = p_action
$$;

create function test.shares_withdrawn(p_document uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log
    where table_name = 'document_shares' and action = 'delete' and old_data ->> 'document_id' = p_document::text
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures: project X (partner P) enrolls f1 of p1; project Y (partner V) enrolls f2 of p2.
-- The advisor follows p1 only. Organization A shares new documents with partners by default.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'puser', 'outsider']) as u (name);
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
update public.organizations set document_sharing = 'all' where id = test.id('org_a');
insert into public.partners (id, organization_id, name) values
    (test.id('P'), test.id('org_a'), 'Laiterie P'),
    (test.id('V'), test.id('org_a'), 'Vérif Carbone');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Lachance'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name) values (test.id('f1'), test.id('p1'), 'Ferme Lachance'), (test.id('f2'), test.id('p2'), 'Ferme Roy');
insert into public.projects (id, organization_id, name) values (test.id('X'), test.id('org_a'), 'Lait bas carbone'), (test.id('Y'), test.id('org_a'), 'Projet Roy');
insert into public.project_partners (project_id, partner_id) values (test.id('X'), test.id('P')), (test.id('Y'), test.id('V'));
insert into public.project_farms (project_id, farm_id) values (test.id('X'), test.id('f1')), (test.id('Y'), test.id('f2'));

-- A project's document --------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_document public.documents;
begin
    assert authz.can_access_document_object(test.org_file('dProj', 'rapport.pdf'), true),
        'those who manage projects upload into the organization''s folder';
    perform test.put_file(test.org_file('dProj', 'rapport.pdf'));
    insert into public.documents (id, project_id, category, title, file_path, file_name)
    values (test.id('dProj'), test.id('X'), 'report', 'Rapport de vérification 2027', test.org_file('dProj', 'rapport.pdf'), 'rapport.pdf')
    returning * into v_document;

    assert v_document.organization_id = test.id('org_a'), 'the organization comes from the project';
    assert v_document.producer_id is null and v_document.farm_id is null, 'no producer, no farm';
    assert v_document.size_bytes = 10 and v_document.mime_type = 'application/pdf', 'size and type come from Storage';
    assert test.versions(test.id('dProj')) = 1 and test.version_producers(test.id('dProj')) = array['00000000-0000-0000-0000-000000000000'::uuid],
        'its first version, without a producer';
    assert (select count(*) from public.document_versions where document_id = test.id('dProj')) = 1, 'the manager reads it';
    assert test.shared_with(test.id('dProj')) = array[test.id('P')], 'shared by default with its project''s partner (20261129020000)';
    assert test.audited('documents', test.id('dProj'), 'insert') = 1, 'in the history';

    begin
        perform test.put_file(test.producer_file('p1', 'dNew', 'x.pdf'));
        insert into public.documents (id, project_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('X'), 'Mauvais dossier', test.producer_file('p1', 'dNew', 'x.pdf'), 'x.pdf');
        raise exception 'a project''s document was filed in a producer''s folder';
    exception when check_violation then null;
    end;

    begin
        insert into public.documents (id, project_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('X'), 'Jamais envoyé', test.org_file('dNew', 'absent.pdf'), 'absent.pdf');
        raise exception 'a document without its file was accepted';
    exception when foreign_key_violation then null;
    end;
end
$$;
reset role;
do $$ begin raise notice 'ok: a project''s document, in the organization''s folder, with its first version and its history'; end $$;

-- An unlinked document, a partner's, one organization ---------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_document public.documents;
begin
    perform test.put_file(test.org_file('dOrg', 'note.pdf'));
    insert into public.documents (id, organization_id, title, file_path, file_name)
    values (test.id('dOrg'), test.id('org_a'), 'Note interne', test.org_file('dOrg', 'note.pdf'), 'note.pdf')
    returning * into v_document;
    assert v_document.organization_id = test.id('org_a') and v_document.producer_id is null
       and v_document.project_id is null and v_document.partner_id is null, 'a document of the organization alone';

    perform test.put_file(test.org_file('dPartner', 'entente.pdf'));
    insert into public.documents (id, partner_id, category, title, file_path, file_name)
    values (test.id('dPartner'), test.id('V'), 'contract', 'Entente de vérification', test.org_file('dPartner', 'entente.pdf'), 'entente.pdf')
    returning * into v_document;
    assert v_document.organization_id = test.id('org_a'), 'the organization comes from the partner';
    assert test.shared_with(test.id('dPartner')) = '{}', 'about a partner is not shared with it';

    begin
        perform test.put_file(test.org_file('dNew', 'y.pdf'));
        insert into public.documents (id, title, file_path, file_name)
        values (test.id('dNew'), 'Sans rien', test.org_file('dNew', 'y.pdf'), 'y.pdf');
        raise exception 'a document without link nor organization was accepted';
    exception when not_null_violation then null;
    end;

    begin
        insert into public.documents (id, organization_id, project_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('org_b'), test.id('X'), 'Deux organisations', test.org_file('dNew', 'y.pdf'), 'y.pdf');
        raise exception 'a document was linked across organizations';
    exception when check_violation then null;
    end;

    begin
        insert into public.documents (id, producer_id, project_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('p1'), '00000000-0000-4000-8000-0000000000ff', 'Projet inconnu', test.org_file('dNew', 'y.pdf'), 'y.pdf');
        raise exception 'a document was linked to a project that does not exist';
    exception when foreign_key_violation then null;
    end;
end
$$;
reset role;
do $$ begin raise notice 'ok: a document of the organization alone, or about a partner; links in one organization'; end $$;

-- Who reads them, who writes them -------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_count integer;
begin
    assert (select count(*) from public.documents where id in (test.id('dProj'), test.id('dOrg'), test.id('dPartner'))) = 3,
        'whoever reads the organization reads its documents without a producer';
    assert (select count(*) from public.document_versions where document_id = test.id('dProj')) = 1, 'and their versions';
    assert authz.can_access_document_object(test.org_file('dProj', 'rapport.pdf'), false), 'and their files';
    assert not authz.can_access_document_object(test.org_file('dProj', 'rapport.pdf'), true), 'without changing them';
    assert not authz.can_access_document_object(test.org_file('dNew', 'x.pdf'), true), 'nor uploading into the organization''s folder';

    begin
        perform test.put_file(test.org_file('dNew', 'x.pdf'));
        insert into public.documents (id, project_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('X'), 'Pas permis', test.org_file('dNew', 'x.pdf'), 'x.pdf');
        raise exception 'an advisor added a project''s document';
    exception when insufficient_privilege then null;
    end;

    update public.documents set title = 'Renommé' where id in (test.id('dProj'), test.id('dOrg'), test.id('dPartner'));
    get diagnostics v_count = row_count;
    assert v_count = 0, 'an advisor changes none of them';
    delete from public.documents where id in (test.id('dProj'), test.id('dOrg'), test.id('dPartner'));
    get diagnostics v_count = row_count;
    assert v_count = 0, 'nor deletes them';

    perform test.put_file(test.org_file('dProj', 'v-adv/x.pdf'));
    begin
        perform public.add_document_version(test.id('dProj'), test.org_file('dProj', 'v-adv/x.pdf'), null, 'x.pdf', null, null, null, true);
        raise exception 'an advisor added a version to a project''s document';
    exception when insufficient_privilege then null;
    end;
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.documents where id in (test.id('dProj'), test.id('dOrg'), test.id('dPartner'))) = 3, 'a viewer reads them';
    assert authz.can_access_document_object(test.org_file('dOrg', 'note.pdf'), false), 'and their files';
    assert not authz.can_access_document_object(test.org_file('dOrg', 'note.pdf'), true), 'a viewer changes no file';
    assert not authz.can_access_document_object(test.org_file('dNew', 'z.pdf'), true), 'nor uploads one';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.documents) = 0, 'a partner user reads no document directly';
    assert not authz.can_access_document_object(test.org_file('dPartner', 'entente.pdf'), false), 'not even the one about their partner';
    assert not authz.can_read_project_object(test.org_file('dOrg', 'note.pdf')), 'nor the organization''s own';
    assert authz.can_read_project_object(test.org_file('dProj', 'rapport.pdf')), 'only the file of the project''s document shared with them';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.documents) = 0, 'another organization sees none of them';
    assert not authz.can_access_document_object(test.org_file('dProj', 'rapport.pdf'), false), 'nor their files';
    assert not authz.can_access_document_object(test.org_file('dNew', 'x.pdf'), true), 'nor uploads into this organization''s folder';
    -- A file in place, so that only RLS can refuse the row.
    perform test.put_file(test.org_file('dNew', 'x.pdf'));
    begin
        insert into public.documents (id, project_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('X'), 'Intrus', test.org_file('dNew', 'x.pdf'), 'x.pdf');
        raise exception 'another organization''s admin added a document to the project';
    exception when insufficient_privilege then null;
    end;
end
$$;
reset role;
do $$ begin raise notice 'ok: the organization reads them; those who manage write them; a partner sees only what is shared with it, other organizations nothing'; end $$;

-- A farm brings its producer; links change afterwards -------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_document public.documents;
begin
    perform test.put_file(test.producer_file('p1', 'dFarm', 'etable.pdf'));
    insert into public.documents (id, farm_id, title, file_path, file_name)
    values (test.id('dFarm'), test.id('f1'), 'Plan de l''étable', test.producer_file('p1', 'dFarm', 'etable.pdf'), 'etable.pdf')
    returning * into v_document;
    assert v_document.producer_id = test.id('p1') and v_document.organization_id = test.id('org_a'), 'the farm brings its producer';
    assert test.shared_with(test.id('dFarm')) = array[test.id('P')], 'shared by default, as before';

    begin
        perform test.put_file(test.producer_file('p1', 'dNew', 'w.pdf'));
        insert into public.documents (id, producer_id, farm_id, title, file_path, file_name)
        values (test.id('dNew'), test.id('p1'), test.id('f2'), 'Autre ferme', test.producer_file('p1', 'dNew', 'w.pdf'), 'w.pdf');
        raise exception 'a document was tied to another producer''s farm';
    exception when check_violation then null;
    end;

    update public.documents set project_id = test.id('X') where id = test.id('dFarm');
    assert (select project_id from public.documents where id = test.id('dFarm')) = test.id('X'), 'the advisor links their producer''s document to a project';

    begin
        update public.documents set producer_id = null, farm_id = null where id = test.id('dFarm');
        raise exception 'an advisor took a document out of their producer';
    exception when insufficient_privilege then null;
    end;
    assert test.shared_with(test.id('dFarm')) = array[test.id('P')], 'the refused change withdrew no share';
end
$$;
reset role;
do $$ begin raise notice 'ok: a farm brings its producer; an advisor links but cannot take a document out of their producer'; end $$;

-- Moved between producers and out of them: versions, shares and files follow --------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    perform test.put_file(test.producer_file('p1', 'dMove', 'analyse.pdf'));
    insert into public.documents (id, producer_id, farm_id, category, title, file_path, file_name)
    values (test.id('dMove'), test.id('p1'), test.id('f1'), 'lab_analysis', 'Analyse de sol', test.producer_file('p1', 'dMove', 'analyse.pdf'), 'analyse.pdf');
    assert test.shared_with(test.id('dMove')) = array[test.id('P')], 'shared with P, whose project enrolls f1';
    assert authz.can_access_producer_object(test.producer_file('p1', 'dMove', 'analyse.pdf'), true), 'the advisor''s file';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    update public.documents set farm_id = null where id = test.id('dMove');
    assert test.shared_with(test.id('dMove')) = array[test.id('P')], 'without its farm it is still p1''s, and p1 is still in X: kept';

    update public.documents set producer_id = test.id('p2') where id = test.id('dMove');
    assert test.shared_with(test.id('dMove')) = '{}', 'moved to p2, whom P has nothing to do with: withdrawn';
    assert test.version_producers(test.id('dMove')) = array[test.id('p2')], 'its versions follow it';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    assert not exists (select 1 from public.documents where id = test.id('dMove')), 'the advisor no longer sees it';
    assert not authz.can_access_producer_object(test.producer_file('p1', 'dMove', 'analyse.pdf'), false),
        'nor its file, though it stays in p1''s folder: the row decides';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    update public.documents set producer_id = test.id('p1') where id = test.id('dMove');
    insert into public.document_shares (document_id, partner_id) values (test.id('dMove'), test.id('P'));
    assert test.shared_with(test.id('dMove')) = array[test.id('P')], 'back with p1, shared again';

    -- Into project Y, whose partner is V: P has nothing to do with it any more.
    update public.documents set producer_id = null, project_id = test.id('Y') where id = test.id('dMove');
    assert test.shared_with(test.id('dMove')) = '{}', 'out of the producers, in a project P is not in: its share is withdrawn';
    assert test.version_producers(test.id('dMove')) = array['00000000-0000-0000-0000-000000000000'::uuid], 'and its versions have no producer';
    assert test.shares_withdrawn(test.id('dMove')) = 2, 'each withdrawal is in the history';

    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dMove'), test.id('P'));
        raise exception 'a document was shared with a partner outside its project';
    exception when check_violation then null;
    end;
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_count integer;
begin
    assert exists (select 1 from public.documents where id = test.id('dMove')), 'without a producer, the organization reads it';
    assert authz.can_access_producer_object(test.producer_file('p1', 'dMove', 'analyse.pdf'), false), 'and its file, where it was uploaded';
    assert not authz.can_access_producer_object(test.producer_file('p1', 'dMove', 'analyse.pdf'), true), 'which the advisor no longer changes';
    update public.documents set producer_id = test.id('p1') where id = test.id('dMove');
    get diagnostics v_count = row_count;
    assert v_count = 0, 'nor brings back to their producer';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    update public.documents set producer_id = test.id('p2') where id = test.id('dMove');
    assert test.version_producers(test.id('dMove')) = array[test.id('p2')], 'given a producer again, its versions follow';
end
$$;
reset role;
do $$ begin raise notice 'ok: moved between producers and out of them, its versions, shares and file access follow the row'; end $$;

-- New versions, in the document's folder ------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
    v_first uuid;
begin
    perform test.put_file(test.org_file('dProj', 'v-1/rapport-v2.pdf'));
    v_result := public.add_document_version(test.id('dProj'), test.org_file('dProj', 'v-1/rapport-v2.pdf'), null, 'rapport-v2.pdf', null, null, 'Corrigé', true);
    assert (v_result ->> 'version_number')::integer = 2, 'a second version';
    assert (select file_path from public.documents where id = test.id('dProj')) = test.org_file('dProj', 'v-1/rapport-v2.pdf'), 'now current';
    assert test.version_producers(test.id('dProj')) = array['00000000-0000-0000-0000-000000000000'::uuid], 'without a producer either';

    perform test.put_file(test.org_file('dOrg', 'v-x/intrus.pdf'));
    begin
        perform public.add_document_version(test.id('dProj'), test.org_file('dOrg', 'v-x/intrus.pdf'), null, 'intrus.pdf', null, null, null, true);
        raise exception 'a version was taken from another document''s folder';
    exception when check_violation then null;
    end;

    -- dMove is p2's now, its files in p1's folder: its current folder, its producer's, the organization's.
    perform test.put_file(test.producer_file('p1', 'dMove', 'v-2/a.pdf'));
    perform public.add_document_version(test.id('dMove'), test.producer_file('p1', 'dMove', 'v-2/a.pdf'), null, 'a.pdf', null, null, null, true);
    perform test.put_file(test.producer_file('p2', 'dMove', 'v-3/b.pdf'));
    perform public.add_document_version(test.id('dMove'), test.producer_file('p2', 'dMove', 'v-3/b.pdf'), null, 'b.pdf', null, null, null, true);
    perform test.put_file(test.org_file('dMove', 'v-4/c.pdf'));
    perform public.add_document_version(test.id('dMove'), test.org_file('dMove', 'v-4/c.pdf'), null, 'c.pdf', null, null, null, true);
    assert test.versions(test.id('dMove')) = 4 and test.version_producers(test.id('dMove')) = array[test.id('p2')], 'three new versions, all p2''s';
    perform test.put_file(test.producer_file('p1', 'dFarm', 'v-9/d.pdf'));
    begin
        perform public.add_document_version(test.id('dMove'), test.producer_file('p1', 'dFarm', 'v-9/d.pdf'), null, 'd.pdf', null, null, null, true);
        raise exception 'a version was taken from another document''s folder';
    exception when check_violation then null;
    end;

    select id into v_first from public.document_versions where document_id = test.id('dProj') and version_number = 1;
    assert public.delete_document_version(v_first) = jsonb_build_array(test.org_file('dProj', 'rapport.pdf')), 'an old version goes, its file listed';
    begin
        perform public.delete_document_version((select id from public.document_versions where document_id = test.id('dProj') and version_number = 2));
        raise exception 'the current version was deleted';
    exception when check_violation then null;
    end;
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.delete_document_version((select id from public.document_versions where document_id = test.id('dMove') and version_number = 1));
        raise exception 'an advisor deleted a version of a document they do not see';
    exception when insufficient_privilege then null;
    end;
end
$$;
reset role;
do $$ begin raise notice 'ok: versions of any document, in that document''s folder only'; end $$;

-- A deleted project or partner leaves its documents to the organization ---------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    perform test.put_file(test.org_file('dY', 'plan.pdf'));
    insert into public.documents (id, project_id, title, file_path, file_name)
    values (test.id('dY'), test.id('Y'), 'Plan de la démarche', test.org_file('dY', 'plan.pdf'), 'plan.pdf');
    delete from public.projects where id = test.id('Y');
    assert (select project_id from public.documents where id = test.id('dY')) is null, 'the project gone, the document stays';
    assert authz.can_access_document_object(test.org_file('dY', 'plan.pdf'), true), 'with its file';

    delete from public.partners where id = test.id('V');
    assert (select partner_id from public.documents where id = test.id('dPartner')) is null, 'the partner gone, its document stays';

    delete from public.documents where id = test.id('dOrg');
    assert test.versions(test.id('dOrg')) = 0, 'a document without a producer goes with its versions';
end
$$;
reset role;
do $$ begin raise notice 'ok: a deleted project or partner leaves its documents; a deleted document takes its versions'; end $$;

-- The shape the app relies on ----------------------------------------------------------------------

do $$
begin
    assert (select count(*) from pg_constraint
            where conrelid = 'public.document_versions'::regclass and contype = 'f' and confrelid = 'public.documents'::regclass) = 1,
        'one link from a version to its document (the API''s embeds stay unambiguous)';
    assert (select array_length(conkey, 1) from pg_constraint where conname = 'document_versions_document_id_fkey') = 1, 'by its id';
    assert exists (select 1 from pg_constraint where conname = 'documents_project_id_fkey' and confrelid = 'public.projects'::regclass);
    assert exists (select 1 from pg_constraint where conname = 'documents_partner_id_fkey' and confrelid = 'public.partners'::regclass);
    assert has_column_privilege('authenticated', 'public.documents', 'project_id', 'insert')
       and has_column_privilege('authenticated', 'public.documents', 'organization_id', 'insert')
       and has_column_privilege('authenticated', 'public.documents', 'partner_id', 'update')
       and has_column_privilege('authenticated', 'public.documents', 'producer_id', 'update'), 'the columns the app sends';
    assert not has_column_privilege('authenticated', 'public.documents', 'organization_id', 'update'), 'the organization never changes';
    assert exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'Organization files: upload'), 'the organization''s folder';
    raise notice 'ok: the links, the grants and the files'' rules the app relies on';
end
$$;

rollback;
