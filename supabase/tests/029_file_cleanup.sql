-- Files: none goes while a document needs it, none stays once its owner is gone
-- (migration 20261130140200).
--
-- Pinned here:
--   * a file that a document or one of its versions points at (its thumbnail
--     too) cannot be deleted from Storage, by anyone; a file nothing points at
--     (an upload that never became a version) can, as before;
--   * once the version's row, or the document's, is deleted, its files go;
--   * a producer whose farm has a meeting can be deleted; the meeting goes on
--     without them;
--   * the files of a deleted producer can be read and removed by those who
--     write every producer of the organization, not by an advisor, a viewer or
--     another organization's admin;
--   * a document that followed its farm to another producer keeps its file,
--     although the folder's first owner is gone;
--   * a deleted partner's logo can be removed by those who manage partners;
--   * a producer's picture is still replaced and removed as before.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a2900000-0000-4000-8000-000000000001'
        when 'adv'      then 'a2900000-0000-4000-8000-000000000002'
        when 'viewer'   then 'a2900000-0000-4000-8000-000000000003'
        when 'outsider' then 'a2900000-0000-4000-8000-000000000004'
        when 'org_a'    then 'b2900000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b2900000-0000-4000-8000-000000000002'
        when 'p1'       then 'c2900000-0000-4000-8000-000000000001'
        when 'p2'       then 'c2900000-0000-4000-8000-000000000002'
        when 'p3'       then 'c2900000-0000-4000-8000-000000000003'
        when 'f1'       then 'd2900000-0000-4000-8000-000000000001'
        when 'f2'       then 'd2900000-0000-4000-8000-000000000002'
        when 'P'        then 'e1290000-0000-4000-8000-000000000001'
        when 'd1'       then 'e4290000-0000-4000-8000-000000000001'
        when 'd2'       then 'e4290000-0000-4000-8000-000000000002'
        when 'd3'       then 'e4290000-0000-4000-8000-000000000003'
        when 'ev2'      then 'e5290000-0000-4000-8000-000000000001'
    end::uuid
$$;

-- Storage's own guard against deleting its rows by hand is lifted for this transaction,
-- as the Storage service does for its own deletions: the rules under test are the policies.
create function test.become(p_name text) returns void
language plpgsql security definer as $$
begin
    insert into auth.sessions (id, user_id, created_at) values (test.id(p_name), test.id(p_name), now())
    on conflict (id) do nothing;
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal2', 'session_id', test.id(p_name))::text,
        true
    );
    perform set_config('storage.allow_delete_query', 'true', true);
end
$$;

create function test.path(p_name text) returns text
language sql immutable as $$
    select test.id('org_a')::text || case p_name
        when 'd1v1'    then '/producers/' || test.id('p1') || '/' || test.id('d1') || '/preuve.pdf'
        when 'd1thumb' then '/producers/' || test.id('p1') || '/' || test.id('d1') || '/preuve.thumb.jpg'
        when 'd1v2'    then '/producers/' || test.id('p1') || '/' || test.id('d1') || '/preuve-2.pdf'
        when 'd1loose' then '/producers/' || test.id('p1') || '/' || test.id('d1') || '/brouillon.pdf'
        when 'av1'     then '/producers/' || test.id('p1') || '/avatar/photo.jpg'
        when 'd2'      then '/producers/' || test.id('p2') || '/' || test.id('d2') || '/contrat.pdf'
        when 'av2'     then '/producers/' || test.id('p2') || '/avatar/photo.jpg'
        when 'd3'      then '/producers/' || test.id('p3') || '/' || test.id('d3') || '/analyse.pdf'
        when 'logoP'   then '/partners/' || test.id('P') || '/logo/p.png'
    end
$$;

-- Deletes the named test files as the caller: how many Storage let go.
create function test.remove(variadic p_names text[]) returns integer
language plpgsql as $$
declare
    v_removed integer;
begin
    with gone as (
        delete from storage.objects o
        where o.bucket_id = 'private' and o.name in (select test.path(n) from unnest(p_names) n)
        returning 1
    )
    select count(*) into v_removed from gone;
    return v_removed;
end
$$;

-- The named test files the caller can open.
create function test.opens(variadic p_names text[]) returns integer
language sql stable as $$
    select count(*)::integer from storage.objects o
    where o.bucket_id = 'private' and o.name in (select test.path(n) from unnest(p_names) n)
$$;

create function test.peek(p_query text) returns text
language plpgsql security definer as $$
declare
    v_result text;
begin
    execute p_query into v_result;
    return v_result;
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['admin', 'adv', 'viewer', 'outsider']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('adv'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Un'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Deux'),
    (test.id('p3'), test.id('org_a'), 'individual', 'Anne', 'Trois');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('adv'));
insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Ferme Un'), (test.id('f2'), test.id('p2'), 'Ferme Deux');

insert into storage.objects (bucket_id, name, metadata)
select 'private', test.path(f.name), '{"size": 10, "mimetype": "application/pdf"}'
from unnest(array['d1v1', 'd1thumb', 'd1v2', 'd1loose', 'av1', 'd2', 'av2', 'd3', 'logoP']) as f (name);

insert into public.documents (id, producer_id, farm_id, title, category, file_path, thumbnail_path, file_name) values
    (test.id('d1'), test.id('p1'), test.id('f1'), 'Preuve Un', 'proof', test.path('d1v1'), test.path('d1thumb'), 'preuve.pdf');
insert into public.documents (id, producer_id, farm_id, title, category, file_path, file_name) values
    (test.id('d2'), test.id('p2'), test.id('f2'), 'Contrat Deux', 'contract', test.path('d2'), 'contrat.pdf'),
    (test.id('d3'), test.id('p3'), null, 'Analyse Trois', 'lab_analysis', test.path('d3'), 'analyse.pdf');
update public.producers set avatar_path = test.path('av1') where id = test.id('p1');
update public.producers set avatar_path = test.path('av2') where id = test.id('p2');
update public.partners set logo_path = test.path('logoP') where id = test.id('P');

-- A meeting at producer p2's farm.
insert into public.calendar_events (id, organization_id, title, starts_at, ends_at, farm_id, producer_id) values
    (test.id('ev2'), test.id('org_a'), 'Visite chez Deux', now() + interval '2 days', now() + interval '2 days 1 hour', test.id('f2'), test.id('p2'));

-- A file in use stays ---------------------------------------------------------------------------

-- The advisor of producer p1 adds a second version, keeping the first.
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    perform public.add_document_version(test.id('d1'), test.path('d1v2'), null, 'preuve-2.pdf', null, null, 'corrigée');

    assert test.remove('d1v2') = 0, 'the current version''s file was deleted';
    assert test.remove('d1v1') = 0, 'an older version''s file was deleted';
    assert test.remove('d1thumb') = 0, 'a version''s thumbnail was deleted';
    assert test.opens('d1v1', 'd1thumb', 'd1v2', 'd1loose') = 4, 'the files are all still there';
    -- An upload that never became a version: nothing points at it.
    assert test.remove('d1loose') = 1, 'a file nothing points at could not be removed';
    raise notice 'ok: a file a document or one of its versions points at cannot be deleted; a loose upload can';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert test.remove('d1v1', 'd1thumb', 'd1v2', 'd2', 'd3') = 0, 'an admin deleted files in use';
    raise notice 'ok: not even an admin deletes a file in use';
end
$$;
reset role;

-- Rows first, then their files ---------------------------------------------------------------------

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_version uuid := (select id from public.document_versions where document_id = test.id('d1') and version_number = 1);
begin
    perform public.delete_document_version(v_version);
    assert test.remove('d1v1', 'd1thumb') = 2, 'the deleted version''s files did not go';
    assert test.remove('d1v2') = 0, 'the remaining version''s file went too';

    delete from public.documents where id = test.id('d1');
    assert test.remove('d1v2') = 1, 'the deleted document''s file did not go';
    raise notice 'ok: once a version''s row or a document''s is deleted, its files can be removed';
end
$$;
reset role;

-- A producer's picture: replaced and removed as before (the app's own order is its business).
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    assert test.remove('av1') = 1, 'a producer''s picture could not be removed';
    raise notice 'ok: a producer''s picture is still removed by those who write the producer';
end
$$;
reset role;

-- A producer is deleted ------------------------------------------------------------------------------

-- Document d3 followed its farm to producer p2... here simply moved to producer p1: it outlives p3.
update public.documents set producer_id = test.id('p1') where id = test.id('d3');

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    -- p2 has a farm with a meeting: this used to fail with "farm not in this organization".
    delete from public.producers where id in (test.id('p2'), test.id('p3'));
    assert (select count(*) from public.producers where organization_id = test.id('org_a')) = 1, 'the producers were not deleted';
    assert (select producer_id is null and farm_id is null from public.calendar_events where id = test.id('ev2')),
        'the meeting did not go on without its farm and producer';
    assert (select count(*) from public.documents where id = test.id('d3')) = 1, 'the document that moved on was deleted';
    raise notice 'ok: a producer whose farm has a meeting is deleted, and the meeting goes on without them';
end
$$;
reset role;

-- Who can reach the leftovers (d2 and av2: the folder of producer p2, who is gone).
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    assert test.opens('d2', 'av2') = 0 and test.remove('d2', 'av2') = 0, 'an advisor reached a deleted producer''s files';
end
$$;
reset role;
do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert test.opens('d2', 'av2') = 0 and test.remove('d2', 'av2') = 0, 'a viewer reached a deleted producer''s files';
end
$$;
reset role;
do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert test.opens('d2', 'av2', 'd3', 'logoP') = 0 and test.remove('d2', 'av2', 'd3', 'logoP') = 0,
        'another organization''s admin reached these files';
    raise notice 'ok: an advisor, a viewer and another organization''s admin reach none of a deleted producer''s files';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    -- Still held by a document (now producer p1's), although its folder's owner is gone.
    assert test.opens('d3') = 1, 'the document that moved on lost its file';
    assert test.remove('d3') = 0, 'a file in use was removed as a leftover';

    assert test.opens('d2', 'av2') = 2, 'the admin cannot see the leftovers';
    assert test.remove('d2', 'av2') = 2, 'the admin could not remove the leftovers';
    assert test.peek(format('select count(*) from storage.objects where name like %L', test.id('org_a') || '/producers/' || test.id('p2') || '/%')) = '0',
        'files of the deleted producer are still stored';
    raise notice 'ok: those who write every producer remove a deleted producer''s files; a file a document still holds stays';
end
$$;
reset role;

-- A partner is deleted --------------------------------------------------------------------------------

delete from public.partners where id = test.id('P');

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    assert test.opens('logoP') = 0 and test.remove('logoP') = 0, 'an advisor reached a deleted partner''s logo';
end
$$;
reset role;
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert test.remove('logoP') = 1, 'the deleted partner''s logo could not be removed';
    raise notice 'ok: a deleted partner''s logo is removed by those who manage partners, and only by them';
end
$$;
reset role;

rollback;
