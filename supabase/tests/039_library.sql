-- Bibliothèque (20261214150000): the team's links, references and documents.
-- Who reads and changes an entry (the team, the author, library.manage), personal entries and
-- their files (a colleague, an administrator, the history, Storage), the addresses it accepts,
-- an entry's file as a document (versions, folder, never shared), and what goes with an
-- account. Throwaway fixtures in one transaction that rolls back at the end. It builds two organizations
-- to prove that one never reaches the other's library, so it lifts the one-organization rule (20261214100000)
-- for its own transaction.
begin;
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select md5('library-test:' || p_name)::uuid
$$;

-- A password-and-code (aal2) token of a live session, as the second-factor rule requires.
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

-- The same user after the password alone: no code yet.
create function test.become_password_only(p_name text) returns void
language plpgsql security definer as $$
begin
    insert into auth.sessions (id, user_id, created_at) values (test.id(p_name), test.id(p_name), now())
    on conflict (id) do nothing;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal1', 'session_id', test.id(p_name))::text,
        true
    );
end
$$;

-- The error a statement raises ('' when it raises none), run with the caller's rights.
create function test.refusal(p_statement text) returns text
language plpgsql as $$
begin
    execute p_statement;
    return '';
exception when others then
    return sqlstate || ' ' || sqlerrm;
end
$$;

-- The organization's folder for a document, and a file put in place as Storage would after an upload.
create function test.org_file(p_document text, p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/documents/' || test.id(p_document)::text || '/' || p_file
$$;
create function test.put_file(p_path text) returns void
language sql security definer as $$
    insert into storage.objects (bucket_id, name, metadata) values ('private', p_path, '{"size": 10, "mimetype": "application/pdf"}')
$$;

-- Owner rights: what the current user may not see.
create function test.audited(p_table text, p_record uuid, p_action text) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log where table_name = p_table and record_id = p_record and action = p_action
$$;
-- Every history line about a document and its versions.
create function test.file_history(p_document uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.audit_log
    where (table_name = 'documents' and record_id = p_document)
       or (table_name = 'document_versions' and coalesce(new_data, old_data) ->> 'document_id' = p_document::text)
$$;
create function test.versions(p_document uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.document_versions where document_id = p_document
$$;
create function test.document(p_document uuid) returns public.documents
language sql stable security definer as $$
    select * from public.documents where id = p_document
$$;
create function test.entry(p_entry uuid) returns public.library_entries
language sql stable security definer as $$
    select * from public.library_entries where id = p_entry
$$;
create function test.shares(p_document uuid) returns integer
language sql stable security definer as $$
    select count(*)::integer from public.document_shares where document_id = p_document
$$;
create function test.object_count(p_path text) returns integer
language sql stable security definer as $$
    select count(*)::integer from storage.objects where bucket_id = 'private' and name = p_path
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -------------------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'advisor2', 'viewer', 'puser', 'outsider']) as u (name);
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('advisor2'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Lachance');

-- Who may do what ----------------------------------------------------------------------------------------------------

do $$
begin
    assert (select string_agg(role, ' ' order by role) from public.role_permissions where permission = 'library.write')
        = 'admin advisor manager', 'administrators, managers and advisors add to the library';
    assert (select string_agg(role, ' ' order by role) from public.role_permissions where permission = 'library.manage')
        = 'admin manager', 'administrators and managers change every shared entry';
    raise notice 'ok: library.write for admin, manager and advisor; library.manage for admin and manager';
end
$$;

-- Adding: a link, a reference, a document that is a link to a file --------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_entry public.library_entries;
    v_refusal text;
begin
    insert into public.library_entries (id, organization_id, kind, title, description, tags, url)
    values (test.id('eLink'), test.id('org_a'), 'link', '  GIEC : lignes directrices  ', 'Facteurs d’émission par défaut',
            array['Climat', ' climat ', 'sol   carbone', '', 'CLIMAT'], 'https://www.ipcc-nggip.iges.or.jp/public/2006gl/')
    returning * into v_entry;
    assert v_entry.title = 'GIEC : lignes directrices', 'the title is trimmed';
    assert v_entry.tags = array['climat', 'sol carbone'], 'tags: lower case, one space, no duplicate, in order: ' || v_entry.tags::text;
    assert v_entry.tags_text = 'climat sol carbone', 'and written out for the quick search';
    assert v_entry.created_by = test.id('advisor') and v_entry.organization_id = test.id('org_a'), 'the author is stamped';
    assert v_entry.visibility = 'team' and v_entry.private_to is null, 'shared with the team unless said otherwise';

    insert into public.library_entries (id, organization_id, kind, title, tags, authors, publication_year, source, notes)
    values (test.id('eRef'), test.id('org_a'), 'reference', 'Gestion du fumier et émissions de N2O', array['fumier'],
            'Chadwick, D. ; Sommer, S.', 2011, 'Animal Feed Science and Technology', 'Chapitre 3 : le compostage.');
    insert into public.library_entries (id, organization_id, kind, title, url)
    values (test.id('eDocLink'), test.id('org_a'), 'document', 'Norme ISO 14064-1', 'HTTPS://Exemple.org/iso14064.pdf');
    insert into public.library_entries (id, organization_id, kind, title, url)
    values (test.id('eQuery'), test.id('org_a'), 'link', 'Une adresse avec requête', 'https://exemple.org/a/b?c=d&e=f#g');

    assert (select count(*) from public.library_entries) = 4, 'the author reads what they added';

    -- What an entry cannot be.
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title) values (%L, ''link'', ''Sans adresse'')', test.id('org_a')));
    assert v_refusal like '23514%', 'a link needs an address: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, authors) values (%L, ''link'', ''Auteurs'', ''Moi'')', test.id('org_a')));
    assert v_refusal like '23514%', 'authors, year, source and notes are a reference''s: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title) values (%L, ''note'', ''Autre genre'')', test.id('org_a')));
    assert v_refusal like '23514%', 'three kinds only: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title) values (%L, ''reference'', ''   '')', test.id('org_a')));
    assert v_refusal like '23514%', 'a title is needed: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, publication_year) values (%L, ''reference'', ''Année'', 99)', test.id('org_a')));
    assert v_refusal like '23514%', 'a year is a year: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, tags) values (%L, ''reference'', ''Étiquettes'', %L)',
        test.id('org_a'), (select array_agg('t' || n) from generate_series(1, 21) as n)));
    assert v_refusal like '23514%', 'at most 20 tags: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, tags) values (%L, ''reference'', ''Étiquette'', array[%L])',
        test.id('org_a'), repeat('x', 41)));
    assert v_refusal like '23514%', 'a tag of at most 40 characters: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, visibility) values (%L, ''reference'', ''Visibilité'', ''public'')', test.id('org_a')));
    assert v_refusal like '23514%', 'shared or personal, nothing else: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, created_by) values (%L, ''reference'', ''Faux auteur'', %L)',
        test.id('org_a'), test.id('manager')));
    assert v_refusal like '42501%', 'the author cannot be chosen: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title) values (%L, ''reference'', ''Autre organisation'')', test.id('org_b')));
    assert v_refusal like '42501%', 'not in another organization: ' || v_refusal;
    raise notice 'ok: an advisor adds a link, a reference and a link to a file; tags cleaned; the entries refuse what is not an entry';
end
$$;
reset role;

-- The addresses an entry accepts: http and https only, a host, no spaces --------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_address text;
    v_refusal text;
begin
    foreach v_address in array array[
        'javascript:alert(1)', 'JavaScript:alert(document.cookie)', 'data:text/html;base64,PHNjcmlwdD4=', 'file:///etc/passwd',
        'ftp://exemple.org/x', '//exemple.org/x', 'exemple.org/x', 'https://', 'https:///x', 'http://', 'https://exemple.org/a b',
        E'https://exemple.org/a\nb', E'https://exemple.org/\tx', ' ', 'https://exemple.org/' || repeat('x', 2000)
    ] loop
        -- (a blank address is no address: a link then lacks one)
        v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, url) values (%L, ''link'', ''Adresse'', %L)',
            test.id('org_a'), v_address));
        assert v_refusal like '23514%', format('refused: %L → %s', left(v_address, 40), v_refusal);
    end loop;
    foreach v_address in array array[
        'https://exemple.org', 'http://exemple.org/', 'https://exemple.org:8080/a/b.pdf', 'https://usager@exemple.org/x'
    ] loop
        v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, url) values (%L, ''link'', ''Adresse'', %L)',
            test.id('org_a'), v_address));
        assert v_refusal = '', format('accepted: %L → %s', v_address, v_refusal);
    end loop;
    -- Accents in a path are fine.
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, url) values (%L, ''link'', ''Accents'', %L)',
        test.id('org_a'), 'https://exemple.org/dossier/été.pdf'));
    assert v_refusal = '', 'accents in a path: ' || v_refusal;
    delete from public.library_entries where title in ('Adresse', 'Accents');
    raise notice 'ok: only http and https addresses with a host; no javascript:, data:, file:, ftp:, spaces or line breaks';
end
$$;
reset role;

-- Who reads ---------------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    assert (select count(*) from public.library_entries where id in (test.id('eLink'), test.id('eRef'), test.id('eDocLink'), test.id('eQuery'))) = 4,
        'a viewer reads the shared entries';
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, url) values (%L, ''link'', ''Lecteur'', ''https://exemple.org'')', test.id('org_a')));
    assert v_refusal like '42501%', 'but adds none: ' || v_refusal;
    update public.library_entries set title = 'Lecteur' where id = test.id('eLink');
    assert (test.entry(test.id('eLink'))).title = 'GIEC : lignes directrices', 'and changes none';
    raise notice 'ok: a viewer reads the library and changes nothing';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.library_entries) = 0, 'a partner user reads no entry';
    assert test.refusal(format('insert into public.library_entries (organization_id, kind, title, url) values (%L, ''link'', ''Partenaire'', ''https://exemple.org'')', test.id('org_a'))) like '42501%',
        'and adds none';
    raise notice 'ok: a partner user has no access to the library';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.library_entries) = 0, 'another organization reads nothing';
    insert into public.library_entries (id, organization_id, kind, title, url)
    values (test.id('eOther'), test.id('org_b'), 'link', 'De l’autre organisation', 'https://exemple.org');
    assert (select count(*) from public.library_entries) = 1, 'it has its own';
    update public.library_entries set title = 'Piraté' where id = test.id('eLink');
    delete from public.library_entries where id = test.id('eLink');
    raise notice 'ok: one organization never reaches another''s library';
end
$$;
reset role;
do $$ begin assert (test.entry(test.id('eLink'))).title = 'GIEC : lignes directrices', 'the other organization changed nothing'; end $$;

do $$
declare
    v_refusal text;
begin
    set local role anon;
    v_refusal := test.refusal('select count(*) from public.library_entries');
    assert v_refusal like '42501%', 'anon: ' || v_refusal;
    reset role;
    raise notice 'ok: nothing for anon';
end
$$;

do $$ begin perform test.become_password_only('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    assert (select count(*) from public.library_entries) = 0, 'a password-only session reads nothing';
    v_refusal := test.refusal(format('insert into public.library_entries (organization_id, kind, title, url) values (%L, ''link'', ''Sans code'', ''https://exemple.org'')', test.id('org_a')));
    assert v_refusal like '42501%', 'and adds nothing: ' || v_refusal;
    raise notice 'ok: the second-factor rule covers the library';
end
$$;
reset role;

-- Who changes ------------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor2'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.library_entries) = 4, 'a colleague reads the shared entries';
    update public.library_entries set title = 'Du collègue' where id = test.id('eLink');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a colleague advisor changes nothing of another''s';
    delete from public.library_entries where id = test.id('eLink');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'and deletes nothing of another''s';
    insert into public.library_entries (id, organization_id, kind, title, url)
    values (test.id('eMine2'), test.id('org_a'), 'link', 'Du collègue', 'https://exemple.org/collegue');
    update public.library_entries set description = 'Ma description' where id = test.id('eMine2');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'their own they change';
    raise notice 'ok: an advisor changes and deletes their own entries, not a colleague''s';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_entry public.library_entries;
    v_refusal text;
begin
    update public.library_entries set title = 'GIEC : lignes directrices (2006)', tags = array['Climat', 'GES'] where id = test.id('eLink')
    returning * into v_entry;
    assert v_entry.title = 'GIEC : lignes directrices (2006)' and v_entry.tags = array['climat', 'ges'] and v_entry.tags_text = 'climat ges',
        'a manager changes a colleague''s shared entry, tags and their text follow';
    assert v_entry.created_by = test.id('advisor'), 'its author stays';

    v_refusal := test.refusal(format('update public.library_entries set kind = ''reference'' where id = %L', test.id('eLink')));
    assert v_refusal like '42501%', 'the kind is not for clients to change: ' || v_refusal;
    v_refusal := test.refusal(format('update public.library_entries set visibility = ''private'' where id = %L', test.id('eLink')));
    assert v_refusal like '42501%' and v_refusal like '%only the author%', 'nor the visibility of a colleague''s entry: ' || v_refusal;
    v_refusal := test.refusal(format('update public.library_entries set private_to = %L where id = %L', test.id('manager'), test.id('eLink')));
    assert v_refusal like '42501%', 'nor its owner: ' || v_refusal;

    delete from public.library_entries where id = test.id('eQuery');
    assert not exists (select 1 from public.library_entries where id = test.id('eQuery')), 'a manager deletes a colleague''s shared entry';
    raise notice 'ok: a manager changes and deletes shared entries; the kind, the owner and others'' visibility are not theirs to change';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    update public.library_entries set description = 'Revu par l’administrateur' where id = test.id('eRef');
    assert (test.entry(test.id('eRef'))).description = 'Revu par l’administrateur', 'an administrator changes a shared entry';
    delete from public.library_entries where id = test.id('eMine2');
    assert not exists (select 1 from public.library_entries where id = test.id('eMine2')), 'and deletes one';
    raise notice 'ok: an administrator changes and deletes shared entries';
end
$$;
reset role;

do $$
begin
    assert test.audited('library_entries', test.id('eLink'), 'insert') = 1 and test.audited('library_entries', test.id('eLink'), 'update') = 1,
        'a shared entry is in the history: added, changed';
    assert test.audited('library_entries', test.id('eQuery'), 'delete') = 1, 'and deleted';
    assert (select actor_id from public.audit_log where table_name = 'library_entries' and record_id = test.id('eLink') and action = 'update')
        = test.id('manager'), 'by whom';
    raise notice 'ok: shared entries are in the history';
end
$$;

-- The kind never changes, even for the owner of the table
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('update public.library_entries set kind = ''reference'' where id = %L', test.id('eLink')));
    assert v_refusal like '23514%', 'the kind of an entry never changes: ' || v_refusal;
    update public.library_entries set organization_id = test.id('org_b') where id = test.id('eLink');
    assert (test.entry(test.id('eLink'))).organization_id = test.id('org_a'), 'nor its organization';
    raise notice 'ok: an entry keeps its kind and its organization';
end
$$;

-- Personal entries ----------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_entry public.library_entries;
begin
    insert into public.library_entries (id, organization_id, kind, title, description, url, visibility)
    values (test.id('ePrivLink'), test.id('org_a'), 'link', 'Ma lecture du soir', 'Pour moi seul', 'https://exemple.org/lecture', 'private')
    returning * into v_entry;
    assert v_entry.visibility = 'private' and v_entry.private_to = test.id('advisor'), 'a personal entry belongs to its author';

    -- A shared entry turns personal, and shared again.
    update public.library_entries set visibility = 'private' where id = test.id('eRef') returning * into v_entry;
    assert v_entry.private_to = test.id('advisor') and v_entry.created_by = test.id('advisor'), 'the author makes their entry personal';
    assert (select count(*) from public.library_entries) = 4, 'the author reads theirs: 2 shared + 2 personal';
    raise notice 'ok: an advisor keeps personal entries';
end
$$;
reset role;

do $$
declare
    v_who text;
begin
    foreach v_who in array array['manager', 'admin', 'viewer', 'advisor2'] loop
        perform test.become(v_who);
        set local role authenticated;
        assert not exists (select 1 from public.library_entries where id in (test.id('ePrivLink'), test.id('eRef'))), format('%s reads no personal entry', v_who);
        assert (select count(*) from public.library_entries) = 2, format('%s reads only the 2 shared entries left (%s)', v_who, (select count(*) from public.library_entries));
        reset role;
    end loop;
    raise notice 'ok: a personal entry is read by its author alone, administrators included';
end
$$;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    update public.library_entries set title = 'Piraté' where id in (test.id('ePrivLink'), test.id('eRef'));
    delete from public.library_entries where id in (test.id('ePrivLink'), test.id('eRef'));
    raise notice 'ok: nobody else changes or deletes a personal entry';
end
$$;
reset role;
do $$
begin
    assert (test.entry(test.id('ePrivLink'))).title = 'Ma lecture du soir' and (test.entry(test.id('eRef'))).id is not null,
        'an administrator''s change and deletion reached neither of them';
end
$$;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    -- A manager editing a shared entry cannot make it personal (they could not read it back, and the team would lose it).
    v_refusal := test.refusal(format('update public.library_entries set visibility = ''private'' where id = %L', test.id('eLink')));
    assert v_refusal like '42501%', v_refusal;
    raise notice 'ok: only the author makes an entry personal';
end
$$;
reset role;

-- The history does not hold personal entries
do $$
begin
    assert test.audited('library_entries', test.id('ePrivLink'), 'insert') = 0, 'a personal entry added is not in the history';
    assert test.audited('library_entries', test.id('eRef'), 'insert') = 1 and test.audited('library_entries', test.id('eRef'), 'update') = 1,
        'one that turned personal leaves no new line (the new data would show what the team never saw), its past (added, changed) stays';
    raise notice 'ok: the history leaves personal entries out';
end
$$;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_entry public.library_entries;
begin
    update public.library_entries set visibility = 'team', description = 'Redevenue partagée' where id = test.id('eRef') returning * into v_entry;
    assert v_entry.private_to is null, 'shared again: no owner';
    raise notice 'ok: shared again';
end
$$;
reset role;
do $$
begin
    assert test.audited('library_entries', test.id('eRef'), 'update') = 1, 'and that change is not recorded either (its old data was personal)';
end
$$;
do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    assert exists (select 1 from public.library_entries where id = test.id('eRef') and description = 'Redevenue partagée'), 'the team reads it again';
    raise notice 'ok: the team reads an entry that was made shared again';
end
$$;
reset role;

-- An entry's file -----------------------------------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_document public.documents;
    v_refusal text;
begin
    insert into public.library_entries (id, organization_id, kind, title, description, tags)
    values (test.id('eFile'), test.id('org_a'), 'document', 'Rapport sur les sols', 'Mesures 2026', array['sol']);

    -- The file goes up first, into the organization's folder, by a library writer.
    insert into storage.objects (bucket_id, name, metadata)
    values ('private', test.org_file('dFile', 'rapport.pdf'), '{"size": 10, "mimetype": "application/pdf"}');

    insert into public.documents (id, organization_id, library_entry_id, category, title, description, file_path, file_name)
    values (test.id('dFile'), test.id('org_a'), test.id('eFile'), 'other', 'Un autre titre', 'Une autre description',
            test.org_file('dFile', 'rapport.pdf'), 'rapport.pdf')
    returning * into v_document;
    assert v_document.title = 'Rapport sur les sols' and v_document.description = 'Mesures 2026', 'the file takes its entry''s title and description';
    assert v_document.producer_id is null and v_document.project_id is null and v_document.partner_id is null
       and v_document.external_party_id is null and v_document.farm_id is null, 'a document of the organization alone';
    assert v_document.size_bytes = 10 and v_document.mime_type = 'application/pdf', 'size and type come from Storage';
    assert test.versions(test.id('dFile')) = 1, 'with its first version';
    assert test.shares(test.id('dFile')) = 0, 'shared with nobody';

    -- What a file cannot be.
    insert into public.library_entries (id, organization_id, kind, title, url) values (test.id('eNotAFile'), test.id('org_a'), 'link', 'Une adresse', 'https://exemple.org/x');
    insert into storage.objects (bucket_id, name, metadata)
    values ('private', test.org_file('dNo', 'x.pdf'), '{"size": 10, "mimetype": "application/pdf"}');
    v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name) values (%L, %L, %L, ''x'', %L, ''x.pdf'')',
        test.id('dNo'), test.id('org_a'), test.id('eNotAFile'), test.org_file('dNo', 'x.pdf')));
    assert v_refusal like '23514%', 'only a document entry holds a file: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name) values (%L, %L, %L, ''x'', %L, ''x.pdf'')',
        test.id('dNo'), test.id('org_a'), test.id('eDocLink'), test.org_file('dNo', 'x.pdf')));
    assert v_refusal like '23514%', 'a link to a file holds no uploaded file: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name) values (%L, %L, %L, ''x'', %L, ''x.pdf'')',
        test.id('dNo'), test.id('org_a'), test.id('eFile'), test.org_file('dNo', 'x.pdf')));
    assert v_refusal like '23505%', 'one file per entry: ' || v_refusal;
    -- An entry still without a file, so that nothing else stands in the way.
    insert into public.library_entries (id, organization_id, kind, title) values (test.id('eAlone'), test.id('org_a'), 'document', 'Sans fichier encore');
    v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name) values (%L, %L, %L, ''x'', %L, ''x.pdf'')',
        test.id('dNo'), test.id('org_b'), test.id('eAlone'), test.org_file('dNo', 'x.pdf')));
    assert v_refusal like '23514%', 'not under another organization: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, producer_id, title, file_path, file_name) values (%L, %L, %L, %L, ''x'', %L, ''x.pdf'')',
        test.id('dNo'), test.id('org_a'), test.id('eAlone'), test.id('p1'), test.org_file('dNo', 'x.pdf')));
    assert v_refusal like '23514%' and v_refusal like '%documents_library_entry_alone%', 'a library file has no other link: ' || v_refusal;
    v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name) values (%L, %L, %L, ''x'', %L, ''x.pdf'')',
        test.id('dNo'), test.id('org_a'), '00000000-0000-4000-8000-0000000000ff', test.org_file('dNo', 'x.pdf')));
    assert v_refusal <> '', 'an entry that does not exist: ' || v_refusal;
    v_refusal := test.refusal(format('update public.documents set library_entry_id = null where id = %L', test.id('dFile')));
    assert v_refusal like '42501%', 'a file is not moved out of its entry: ' || v_refusal;
    raise notice 'ok: an advisor adds a file to their document entry; it follows the entry; it is nothing else''s';
end
$$;
reset role;

-- An uploaded file ties to one kind of entry: a link to a file cannot also hold one, and the reverse
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('update public.library_entries set url = %L where id = %L', 'https://exemple.org/aussi.pdf', test.id('eFile')));
    assert v_refusal like '23514%', 'an address cannot be added to an entry that holds a file: ' || v_refusal;
    raise notice 'ok: a document is a file or a link to a file, not both';
end
$$;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.documents where id = test.id('dFile')) = 1, 'a viewer reads the file''s document';
    assert (select count(*) from public.document_versions where document_id = test.id('dFile')) = 1, 'and its versions';
    assert (select count(*) from storage.objects where name = test.org_file('dFile', 'rapport.pdf')) = 1, 'and the file';
    update public.documents set description = 'Lecteur' where id = test.id('dFile');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'changes nothing';
    assert test.refusal(format('insert into storage.objects (bucket_id, name, metadata) values (''private'', %L, ''{"size": 10}'')', test.org_file('dViewer', 'x.pdf'))) like '42501%',
        'and uploads nothing to the organization''s folder';
    raise notice 'ok: a viewer reads a library file, changes and uploads nothing';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.documents where id = test.id('dFile')) = 0, 'a partner user does not see it';
    assert (select count(*) from public.document_versions where document_id = test.id('dFile')) = 0, 'nor its versions';
    assert (select count(*) from storage.objects where name = test.org_file('dFile', 'rapport.pdf')) = 0, 'nor the file';
    raise notice 'ok: a partner user reaches no library file';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    assert (select count(*) from public.documents where id = test.id('dFile')) = 1, 'a manager reads the file''s document';
    -- The entry's title is the file's.
    update public.library_entries set title = 'Rapport sur les sols (2026)', description = 'Mesures 2026, révisées' where id = test.id('eFile');
    assert (test.document(test.id('dFile'))).title = 'Rapport sur les sols (2026)' and (test.document(test.id('dFile'))).description = 'Mesures 2026, révisées',
        'its title and description follow the entry';
    -- Never shared with partners, whatever the manager wants.
    v_refusal := test.refusal(format('insert into public.document_shares (document_id, partner_id) values (%L, %L)', test.id('dFile'), test.id('P')));
    assert v_refusal <> '', 'not shared with a partner: ' || v_refusal;
    assert test.shares(test.id('dFile')) = 0, 'nothing shared';
    raise notice 'ok: the file''s title follows its entry; a library file is never shared with a partner';
end
$$;
reset role;

-- Versions: the author and library.manage add them; a colleague advisor does not
do $$ begin perform test.put_file(test.org_file('dFile', 'v-2/rapport-v2.pdf')); perform test.put_file(test.org_file('dFile', 'v-3/rapport-v3.pdf')); perform test.put_file(test.org_file('dFile', 'v-4/rapport-v4.pdf')); end $$;
do $$ begin perform test.become('advisor2'); end $$;
set local role authenticated;
do $$
declare
    v_refusal text;
begin
    v_refusal := test.refusal(format('select public.add_document_version(%L, %L, null, ''rapport-v2.pdf'', null, null, null, true)', test.id('dFile'), test.org_file('dFile', 'v-2/rapport-v2.pdf')));
    assert v_refusal like '42501%', 'a colleague advisor adds no version: ' || v_refusal;
    assert test.refusal(format('update public.documents set title = ''Autre'' where id = %L', test.id('dFile'))) = '', 'their update reaches no row';
    assert (test.document(test.id('dFile'))).title = 'Rapport sur les sols (2026)', 'and changes nothing';
    assert test.refusal(format('insert into storage.objects (bucket_id, name, metadata) values (''private'', %L, ''{"size": 10}'')', test.org_file('dFile', 'v-9/intrus.pdf'))) like '42501%',
        'nor puts a file in the folder of a colleague''s entry';
    raise notice 'ok: a colleague advisor adds no version and no file to another''s entry';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
    v_version uuid;
begin
    v_result := public.add_document_version(test.id('dFile'), test.org_file('dFile', 'v-2/rapport-v2.pdf'), null, 'rapport-v2.pdf', null, null, 'Corrigé', true);
    assert (v_result ->> 'version_number')::integer = 2, 'the author adds a version';
    select id into v_version from public.document_versions where document_id = test.id('dFile') and version_number = 1;
    perform public.delete_document_version(v_version);
    assert test.versions(test.id('dFile')) = 1, 'and deletes an older one';
    raise notice 'ok: the author adds and deletes versions of their file';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
begin
    v_result := public.add_document_version(test.id('dFile'), test.org_file('dFile', 'v-3/rapport-v3.pdf'), null, 'rapport-v3.pdf', null, null, null, true);
    assert (v_result ->> 'version_number')::integer = 3, 'a manager adds a version to a shared entry''s file';
    raise notice 'ok: library.manage adds versions to shared entries'' files';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal(format('select public.add_document_version(%L, %L, null, ''rapport-v4.pdf'', null, null, null, true)', test.id('dFile'), test.org_file('dFile', 'v-4/rapport-v4.pdf'))) like '42501%',
        'a viewer adds no version';
    raise notice 'ok: a viewer adds no version';
end
$$;
reset role;

-- Without library.manage, writing every producer's documents does not open a library file ------------------------------------------------

delete from public.role_permissions where role = 'manager' and permission = 'library.manage';
do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
    v_refusal text;
begin
    update public.documents set description = 'Sans droit' where id = test.id('dFile');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'the file is a colleague''s alone';
    update public.library_entries set title = 'Sans droit' where id = test.id('eFile');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'the entry is a colleague''s alone';
    delete from public.documents where id = test.id('dFile');
    delete from public.library_entries where id = test.id('eFile');
    v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name) values (%L, %L, %L, ''x'', %L, ''x.pdf'')',
        test.id('dNo'), test.id('org_a'), test.id('eAlone'), test.org_file('dNo', 'x.pdf')));
    assert v_refusal like '42501%', 'nor a file added to it: ' || v_refusal;
    v_refusal := test.refusal(format('select public.add_document_version(%L, %L, null, ''rapport-v4.pdf'', null, null, null, true)', test.id('dFile'), test.org_file('dFile', 'v-4/rapport-v4.pdf')));
    assert v_refusal like '42501%', 'nor a version: ' || v_refusal;
    raise notice 'ok: those who write every producer''s documents but lack library.manage change no colleague''s entry or file';
end
$$;
reset role;
do $$
begin
    assert exists (select 1 from public.documents where id = test.id('dFile') and description is distinct from 'Sans droit'), 'the file''s row is unchanged';
    assert (test.entry(test.id('eFile'))).title = 'Rapport sur les sols (2026)', 'and its entry';
end
$$;
insert into public.role_permissions (role, permission) values ('manager', 'library.manage');

-- A personal entry's file ----------------------------------------------------------------------------------------------------------------

do $$ begin perform test.put_file(test.org_file('dPriv', 'v-2/brouillon-v2.pdf')); end $$;
do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_document public.documents;
begin
    insert into public.library_entries (id, organization_id, kind, title, visibility)
    values (test.id('ePrivFile'), test.id('org_a'), 'document', 'Mon brouillon', 'private');
    insert into storage.objects (bucket_id, name, metadata)
    values ('private', test.org_file('dPriv', 'brouillon.pdf'), '{"size": 10, "mimetype": "application/pdf"}');
    insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name)
    values (test.id('dPriv'), test.id('org_a'), test.id('ePrivFile'), 'x', test.org_file('dPriv', 'brouillon.pdf'), 'brouillon.pdf')
    returning * into v_document;
    assert v_document.title = 'Mon brouillon', 'a personal file';
    assert (select count(*) from public.document_versions where document_id = test.id('dPriv')) = 1, 'the author reads its version';
    assert (select count(*) from storage.objects where name = test.org_file('dPriv', 'brouillon.pdf')) = 1, 'and the file';
    assert authz.can_use_library_object(test.org_file('dPriv', 'brouillon.pdf'), false) and authz.can_use_library_object(test.org_file('dPriv', 'brouillon.pdf'), true),
        'and may change it';
    perform public.add_document_version(test.id('dPriv'), test.org_file('dPriv', 'v-2/brouillon-v2.pdf'), null, 'brouillon-v2.pdf', null, null, null, true);
    assert (select count(*) from public.document_versions where document_id = test.id('dPriv')) = 2, 'with a second version';
    raise notice 'ok: the author of a personal entry holds its file and its versions';
end
$$;
reset role;

-- A personal entry still without its file, and the file waiting in Storage
do $$ begin perform test.put_file(test.org_file('dPrivEmpty', 'x.pdf')); end $$;
do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
insert into public.library_entries (id, organization_id, kind, title, visibility) values (test.id('ePrivEmpty'), test.id('org_a'), 'document', 'Personnelle, sans fichier', 'private');
reset role;

do $$
declare
    v_who text;
    v_refusal text;
begin
    foreach v_who in array array['manager', 'admin', 'viewer', 'advisor2'] loop
        perform test.become(v_who);
        set local role authenticated;
        assert (select count(*) from public.documents where id = test.id('dPriv')) = 0, format('%s does not see a personal file''s document', v_who);
        assert (select count(*) from public.document_versions where document_id = test.id('dPriv')) = 0, format('%s does not see its versions', v_who);
        assert (select count(*) from storage.objects where name = test.org_file('dPriv', 'brouillon.pdf')) = 0, format('%s does not see the file', v_who);
        assert not authz.can_use_library_object(test.org_file('dPriv', 'brouillon.pdf'), false), format('%s may not read it', v_who);
        assert authz.library_object_allowed(test.org_file('dPriv', 'brouillon.pdf'), false) = false, format('the restrictive rule closes it to %s', v_who);
        update public.documents set title = 'Piraté' where id = test.id('dPriv');
        delete from public.documents where id = test.id('dPriv');
        v_refusal := test.refusal(format('select public.add_document_version(%L, %L, null, ''v2.pdf'', null, null, null, true)', test.id('dPriv'), test.org_file('dPriv', 'v-2/brouillon-v2.pdf')));
        assert v_refusal like '42501%', format('%s adds no version to it: %s', v_who, v_refusal);
        v_refusal := test.refusal(format('insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name) values (%L, %L, %L, ''x'', %L, ''x.pdf'')',
            test.id('dPrivEmpty'), test.id('org_a'), test.id('ePrivEmpty'), test.org_file('dPrivEmpty', 'x.pdf')));
        assert v_refusal like '42501%', format('%s attaches no file to it: %s', v_who, v_refusal);
        reset role;
    end loop;
    assert (test.document(test.id('dPriv'))).title = 'Mon brouillon', 'nothing was changed';
    assert test.versions(test.id('dPriv')) = 2, 'nor added';
    raise notice 'ok: a personal entry''s file, its versions and its Storage object are the author''s alone, managers and administrators included';
end
$$;

-- Not even the history
do $$
begin
    assert test.file_history(test.id('dPriv')) = 0, 'a personal file, its version and the entry leave no history line (' || test.file_history(test.id('dPriv')) || ')';
    assert (select count(*) from public.audit_log where table_name = 'document_versions' and coalesce(new_data, old_data) ->> 'document_id' = test.id('dFile')::text) >= 3,
        'a shared entry''s file versions are in the history';
    assert test.audited('documents', test.id('dFile'), 'insert') = 0, 'a library file''s own row is not (its entry carries the history)';
    raise notice 'ok: the history leaves a personal entry''s files out, and keeps the team''s versions';
end
$$;

-- Deleting an entry deletes its file; the files in Storage go after.
-- Real Storage refuses a plain DELETE from SQL (storage.protect_delete): its own switch, local to this transaction (as 029 does).
do $$
begin
    perform test.become('advisor');
    perform set_config('storage.allow_delete_query', 'true', true);
end
$$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    -- A file that a document holds cannot be deleted from Storage (20261130140200).
    delete from storage.objects where name = test.org_file('dPriv', 'brouillon.pdf');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a file in use stays';

    delete from public.library_entries where id = test.id('ePrivFile');
    assert not exists (select 1 from public.documents where id = test.id('dPriv')), 'the entry''s deletion deletes its document';
    assert test.versions(test.id('dPriv')) = 0, 'and its versions';
    delete from storage.objects where name like test.id('org_a')::text || '/documents/' || test.id('dPriv')::text || '/%';
    get diagnostics v_rows = row_count;
    assert v_rows = 2, 'the author removes its files afterwards: ' || v_rows;
    raise notice 'ok: deleting an entry deletes its file; the author removes the files from Storage';
end
$$;
reset role;
do $$
begin
    assert test.file_history(test.id('dPriv')) = 0, 'and that deletion is not recorded either';
    assert test.object_count(test.org_file('dPriv', 'brouillon.pdf')) = 0, 'files gone';
end
$$;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    delete from public.library_entries where id = test.id('eFile');
    assert test.versions(test.id('dFile')) = 0 and not exists (select 1 from public.documents where id = test.id('dFile')), 'a manager deletes a shared entry with its file';
    raise notice 'ok: a manager deletes a shared entry and its file';
end
$$;
reset role;
do $$
begin
    assert test.audited('library_entries', test.id('eFile'), 'delete') = 1, 'the deletion of a shared entry is in the history';
end
$$;

-- The documents' own rules are untouched --------------------------------------------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_document public.documents;
begin
    perform test.put_file(test.org_file('dOrg', 'note.pdf'));
    insert into public.documents (id, organization_id, title, file_path, file_name)
    values (test.id('dOrg'), test.id('org_a'), 'Note interne', test.org_file('dOrg', 'note.pdf'), 'note.pdf')
    returning * into v_document;
    assert v_document.library_entry_id is null, 'a document of the organization is not a library file';
    assert (select count(*) from public.documents where id = test.id('dOrg')) = 1, 'and a manager reads and writes it as before';
    raise notice 'ok: documents of the organization are as before';
end
$$;
reset role;
do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.documents set title = 'Piraté' where id = test.id('dOrg');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an advisor still changes no document of the organization';
    assert test.refusal(format('insert into storage.objects (bucket_id, name, metadata) values (''private'', %L, ''{"size": 10}'')', test.id('org_a')::text || '/documents/' || test.id('dOrg')::text || '/intrus.pdf')) like '42501%',
        'nor puts a file in its folder';
    raise notice 'ok: library writers gain nothing on the other documents';
end
$$;
reset role;

-- An account goes: its personal entries and their files go, the shared ones stay ----------------------------------------------------

do $$ begin perform test.become('advisor2'); end $$;
set local role authenticated;
do $$
begin
    insert into public.library_entries (id, organization_id, kind, title, url) values (test.id('eA2Team'), test.id('org_a'), 'link', 'Partagée de A2', 'https://exemple.org/a2');
    insert into public.library_entries (id, organization_id, kind, title, visibility) values (test.id('eA2Priv'), test.id('org_a'), 'document', 'Personnelle de A2', 'private');
    insert into storage.objects (bucket_id, name, metadata) values ('private', test.org_file('dA2', 'a2.pdf'), '{"size": 10, "mimetype": "application/pdf"}');
    insert into public.documents (id, organization_id, library_entry_id, title, file_path, file_name)
    values (test.id('dA2'), test.id('org_a'), test.id('eA2Priv'), 'x', test.org_file('dA2', 'a2.pdf'), 'a2.pdf');
end
$$;
reset role;
delete from auth.users where id = test.id('advisor2');
do $$
begin
    assert exists (select 1 from public.library_entries where id = test.id('eA2Team') and created_by is null), 'a shared entry stays, without its author';
    assert not exists (select 1 from public.library_entries where id = test.id('eA2Priv')), 'a personal entry goes with its account';
    assert not exists (select 1 from public.documents where id = test.id('dA2')) and test.versions(test.id('dA2')) = 0, 'and its file''s rows';
    assert test.file_history(test.id('dA2')) = 0, 'unrecorded';
    raise notice 'ok: an account''s personal entries go with it, the shared ones stay';
end
$$;

-- The catalogue ------------------------------------------------------------------------------------------------------------------------------

do $$
declare
    v_found text;
begin
    assert (select relrowsecurity from pg_class where oid = 'public.library_entries'::regclass), 'row-level security on';
    assert not has_table_privilege('anon', 'public.library_entries', 'select'), 'nothing for anon';
    assert exists (select 1 from pg_policy p where p.polrelid = 'public.library_entries'::regclass and not p.polpermissive
                   and pg_get_expr(p.polqual, p.polrelid) like '%session_ok()%'), 'the second-factor rule';
    assert exists (select 1 from pg_trigger t where t.tgrelid = 'public.library_entries'::regclass and t.tgname = 'library_entries_audit'), 'the history trigger';
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    where p.pronamespace in ('authz'::regnamespace, 'private'::regnamespace)
      and (p.proname like '%library%' or p.proname = 'clean_tags')
      and has_function_privilege('anon', p.oid, 'execute');
    assert v_found is null, 'anon runs none of the library functions: ' || coalesce(v_found, '');
    raise notice 'ok: row-level security, nothing for anon, the second factor, the history trigger';
end
$$;

rollback;
