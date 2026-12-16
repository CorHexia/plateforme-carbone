-- Documents (rows and Storage paths) and colleague management, on throwaway
-- fixtures. Everything runs in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a0000000-0000-4000-8000-000000000001'
        when 'manager'  then 'a0000000-0000-4000-8000-000000000002'
        when 'advisor'  then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'   then 'a0000000-0000-4000-8000-000000000004'
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'shared'   then 'a0000000-0000-4000-8000-000000000006'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'd1'       then 'e0000000-0000-4000-8000-000000000001'
        when 'd2'       then 'e0000000-0000-4000-8000-000000000002'
    end::uuid
$$;

-- The Storage path of a document's file, as the app builds it.
create function test.path(p_producer text, p_document text, p_file text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/producers/' || test.id(p_producer)::text || '/'
           || test.id(p_document)::text || '/' || p_file
$$;

-- A password-and-code (aal2) token of a live session, as the second-factor rule
-- (20261126120000) requires: the session row is the user's own id.
create function test.become(p_user uuid) returns void
language plpgsql security definer as $$
begin
    if exists (select 1 from auth.users u where u.id = p_user) then
        insert into auth.sessions (id, user_id, created_at) values (p_user, p_user, now())
        on conflict (id) do nothing;
    end if;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', p_user, 'role', 'authenticated', 'email', 'tester@example.com',
                          'aal', 'aal2', 'session_id', p_user)::text,
        true
    );
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures ----------------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'advisor', 'viewer', 'outsider', 'shared']) as u (name);

insert into public.organizations (id, name) values
    (test.id('org_a'), 'Test org A'),
    (test.id('org_b'), 'Test org B');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin'),
    (test.id('org_a'), test.id('shared'), 'viewer'),
    (test.id('org_b'), test.id('shared'), 'viewer');

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Tremblay'),
    (test.id('f2'), test.id('p2'), 'Ferme Roy');

-- Stand-ins for uploaded files (the rows Storage would have written).
insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.path('p1', 'd1', 'analyse.pdf'), '{"size": 1234, "mimetype": "application/pdf"}'),
    ('private', test.path('p1', 'd1', 'thumb.jpg'), '{"size": 900, "mimetype": "image/jpeg"}'),
    ('private', test.path('p1', 'd2', 'photo.jpg'), '{"size": 480000, "mimetype": "image/jpeg"}'),
    ('private', test.path('p2', 'd2', 'contrat.pdf'), '{"size": 2000, "mimetype": "application/pdf"}');

-- Documents as the assigned advisor ----------------------------------------------------

do $$ begin perform test.become(test.id('advisor')); end $$;
set local role authenticated;
do $$
declare
    v_document public.documents;
begin
    -- The columns the app's upload sends (src/documents/upload.ts), year included.
    insert into public.documents (id, producer_id, farm_id, farm_practice_id, category, title, description, document_date, year,
                                  file_path, thumbnail_path, file_name, mime_type, image_width, image_height)
    values (test.id('d1'), test.id('p1'), test.id('f1'), null, 'lab_analysis', 'Analyse de sol 2025', null, '2025-09-14', 2025,
            test.path('p1', 'd1', 'analyse.pdf'), test.path('p1', 'd1', 'thumb.jpg'), 'analyse.pdf', 'text/plain', null, null)
    returning * into v_document;

    assert v_document.year = 2025, 'the upload files the document under a year';
    assert v_document.size_bytes = 1234, 'the size comes from Storage';
    assert v_document.mime_type = 'application/pdf', 'the type comes from Storage, not from the client';
    assert v_document.file_kind = 'pdf', 'file_kind is derived from the type';
    assert v_document.organization_id = test.id('org_a'), 'the organization comes from the producer';
    assert v_document.created_by = test.id('advisor'), 'the uploader is the author';

    begin
        insert into public.documents (id, producer_id, title, file_path, file_name)
        values (gen_random_uuid(), test.id('p1'), 'Wrong folder', test.path('p1', 'd2', 'photo.jpg'), 'photo.jpg');
        raise exception 'a document pointed at another document''s file';
    exception when check_violation then null;
    end;

    begin
        insert into public.documents (id, producer_id, title, file_path, file_name)
        values (test.id('d2'), test.id('p1'), 'Never uploaded', test.path('p1', 'd2', 'missing.pdf'), 'missing.pdf');
        raise exception 'a document without its file was accepted';
    exception when foreign_key_violation then null;
    end;

    begin
        insert into public.documents (id, producer_id, farm_id, title, file_path, file_name)
        values (test.id('d2'), test.id('p1'), test.id('f2'), 'Other farm', test.path('p1', 'd2', 'photo.jpg'), 'photo.jpg');
        raise exception 'a document was tied to another producer''s farm';
    exception when check_violation then null;
    end;

    -- A valid, uploaded file, so that only RLS can refuse it.
    begin
        insert into public.documents (id, producer_id, title, file_path, file_name)
        values (test.id('d2'), test.id('p2'), 'Not assigned', test.path('p2', 'd2', 'contrat.pdf'), 'contrat.pdf');
        raise exception 'the advisor filed a document for an unassigned producer';
    exception when insufficient_privilege then null;
    end;

    begin
        update public.documents set file_path = 'elsewhere' where id = test.id('d1');
        raise exception 'a document''s file was swapped';
    exception when insufficient_privilege then null;
    end;

    update public.documents set title = 'Analyse de sol (labo)', description = 'Reçue par courriel' where id = test.id('d1');

    -- The year a document is about is kept apart from its date, and only a real year.
    update public.documents set year = 2027 where id = test.id('d1');
    assert (select year from public.documents where id = test.id('d1')) = 2027, 'the advisor files the document under a year';
    assert (select document_date from public.documents where id = test.id('d1')) = '2025-09-14', 'its own date is unchanged';
    begin
        update public.documents set year = 20278 where id = test.id('d1');
        raise exception 'a mistyped year was accepted';
    exception when check_violation then null;
    end;

    assert authz.can_access_producer_object(test.path('p1', 'd1', 'analyse.pdf'), true), 'advisor may upload for p1';
    assert not authz.can_access_producer_object(test.path('p2', 'd9', 'x.pdf'), false), 'advisor may not read p2 files';

    assert exists (
        select 1 from public.audit_log
        where table_name = 'documents' and record_id = test.id('d1') and action = 'update'
          and changed_fields @> array['description', 'title'] and actor_id = test.id('advisor')
    ), 'the metadata change is in the history';

    raise notice 'ok: documents checked against Storage, scoped to the producer, files never swapped';
end
$$;
reset role;

-- Reading files by path ----------------------------------------------------------------

do $$ begin perform test.become(test.id('viewer')); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.documents) = 1, 'a viewer sees the organization''s documents';
    assert authz.can_access_producer_object(test.path('p1', 'd1', 'analyse.pdf'), false), 'a viewer may read the file';
    assert not authz.can_access_producer_object(test.path('p1', 'd1', 'analyse.pdf'), true), 'a viewer may not upload or delete';
    raise notice 'ok: viewer reads files, cannot change them';
end
$$;
reset role;

do $$ begin perform test.become(test.id('outsider')); end $$;
set local role authenticated;
do $$
begin
    assert (select count(*) from public.documents) = 0, 'another organization sees no document';
    assert not authz.can_access_producer_object(test.path('p1', 'd1', 'analyse.pdf'), false), 'nor its files';
    raise notice 'ok: files are isolated by organization';
end
$$;
reset role;

do $$ begin perform test.become(test.id('admin')); end $$;
set local role authenticated;
do $$
begin
    assert not authz.can_access_producer_object(
        test.id('org_b')::text || '/producers/' || test.id('p1')::text || '/x/y.pdf', false
    ), 'a path whose organization is not the producer''s is refused';
    assert not authz.can_access_producer_object('not/a/real/path', false), 'a malformed path is refused';
    assert not authz.can_access_producer_object(
        test.id('org_a')::text || '/producers/not-a-uuid/x/y.pdf', false
    ), 'a path without a producer id is refused';
    raise notice 'ok: crafted paths are refused';
end
$$;
reset role;

-- Colleagues ---------------------------------------------------------------------------

do $$ begin perform test.become(test.id('admin')); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
    v_user_id uuid;
begin
    v_result := public.add_member(test.id('org_a'), 'Nouvelle.Collegue@Example.com', 'Nouvelle Collègue', 'advisor', 'Temporaire-2026');
    v_user_id := (v_result ->> 'user_id')::uuid;
    assert (v_result ->> 'created')::boolean, 'a new e-mail creates an account';
    assert (select email from public.profiles where id = v_user_id) = 'nouvelle.collegue@example.com', 'the e-mail is stored in lower case';
    assert (select role from public.memberships where user_id = v_user_id) = 'advisor', 'the membership has the chosen role';

    v_result := public.add_member(test.id('org_a'), 'viewer@example.com', '', 'manager', '');
    assert not (v_result ->> 'created')::boolean, 'an existing account keeps its password';
    assert (select role from public.memberships where user_id = test.id('viewer') and organization_id = test.id('org_a')) = 'manager',
        'adding an existing member updates the role';

    begin
        perform public.add_member(test.id('org_a'), 'short@example.com', '', 'viewer', 'short');
        raise exception 'a short temporary password was accepted';
    exception when invalid_parameter_value then null;
    end;

    begin
        perform public.reset_member_password(test.id('org_a'), test.id('shared'), 'Temporaire-2027');
        raise exception 'an admin reset the password of an account that also belongs to another organization';
    exception when insufficient_privilege then null;
    end;

    perform public.reset_member_password(test.id('org_a'), test.id('manager'), 'Temporaire-2027');
    raise notice 'ok: admin adds colleagues and resets passwords within their organization';
end
$$;
reset role;

do $$ begin perform test.become(test.id('manager')); end $$;
set local role authenticated;
do $$
begin
    assert authz.must_change_password(), 'after a reset, the member must choose a new password';

    begin
        perform public.add_member(test.id('org_a'), 'someone@example.com', '', 'admin', 'Temporaire-2026');
        raise exception 'a manager added a colleague';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: only admins add colleagues';
end
$$;
reset role;

-- Choosing one's own password ends "must change".
update auth.users set encrypted_password = extensions.crypt('Mon-Choix-2026', extensions.gen_salt('bf', 4))
where id = test.id('manager');

do $$ begin perform test.become(test.id('manager')); end $$;
set local role authenticated;
do $$
begin
    assert not authz.must_change_password(), 'a password of one''s own ends "must change"';
    raise notice 'ok: must change password follows the actual password';
end
$$;
reset role;

rollback;
