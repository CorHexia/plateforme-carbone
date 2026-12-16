-- The organization's default for new documents (organizations.document_sharing)
-- and the uploader's choice (documents.share_on_upload). Throwaway fixtures in
-- one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'   then 'a0000000-0000-4000-8000-000000000001'
        when 'manager' then 'a0000000-0000-4000-8000-000000000002'
        when 'adv'     then 'a0000000-0000-4000-8000-000000000003'
        when 'puser'   then 'a0000000-0000-4000-8000-000000000007'
        when 'org_a'   then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'      then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'      then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'      then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'      then 'd0000000-0000-4000-8000-000000000002'
        when 'P'       then 'e1000000-0000-4000-8000-000000000001'
        when 'Q'       then 'e1000000-0000-4000-8000-000000000002'
        when 'X'       then 'e2000000-0000-4000-8000-000000000001'
        when 'Z'       then 'e2000000-0000-4000-8000-000000000009'
        when 'R'       then 'e1000000-0000-4000-8000-000000000003'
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

-- A document of a producer (and farm), its file put in place first, as the app does.
create function test.upload(p_producer text, p_farm text, p_title text, p_share boolean default null) returns uuid
language plpgsql as $$
declare
    v_id uuid := gen_random_uuid();
    v_path text := test.id('org_a')::text || '/producers/' || test.id(p_producer)::text || '/' || v_id::text || '/f.pdf';
begin
    perform test.put_file(v_path);
    insert into public.documents (id, producer_id, farm_id, title, file_path, file_name, share_on_upload)
    values (v_id, test.id(p_producer), test.id(p_farm), p_title, v_path, 'f.pdf', p_share);
    return v_id;
end
$$;

create function test.put_file(p_path text) returns void
language sql security definer as $$
    insert into storage.objects (bucket_id, name, metadata) values ('private', p_path, '{"size": 10, "mimetype": "application/pdf"}')
$$;

create function test.shared_with(p_document uuid) returns uuid[]
language sql stable security definer as $$
    select coalesce(array_agg(partner_id order by partner_id), '{}') from public.document_shares where document_id = p_document
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures: project X (partners P and Q) enrolls f1 of p1; p2's farm f2 is in no project.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'manager', 'adv', 'puser']) as u (name);
insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.partners (id, organization_id, name) values
    (test.id('P'), test.id('org_a'), 'Laiterie P'), (test.id('Q'), test.id('org_a'), 'Fonds Q');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'), (test.id('org_a'), test.id('manager'), 'manager'), (test.id('org_a'), test.id('adv'), 'advisor');
insert into public.memberships (organization_id, user_id, role, partner_id) values (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test'), (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('adv')), (test.id('p2'), test.id('adv'));
insert into public.farms (id, producer_id, name) values (test.id('f1'), test.id('p1'), 'Ferme Test'), (test.id('f2'), test.id('p2'), 'Ferme Roy');
insert into public.projects (id, organization_id, name) values (test.id('X'), test.id('org_a'), 'Projet X');
insert into public.project_partners (project_id, partner_id) values (test.id('X'), test.id('P')), (test.id('X'), test.id('Q'));
insert into public.project_farms (project_id, farm_id) values (test.id('X'), test.id('f1'));
-- A cancelled project Z with partner R, which f1 also took part in: no default share for R.
insert into public.partners (id, organization_id, name) values (test.id('R'), test.id('org_a'), 'Conseils R');
insert into public.projects (id, organization_id, name, status) values (test.id('Z'), test.id('org_a'), 'Projet Z', 'cancelled');
insert into public.project_partners (project_id, partner_id) values (test.id('Z'), test.id('R'));
insert into public.project_farms (project_id, farm_id, status) values (test.id('Z'), test.id('f1'), 'withdrawn');

-- "none", the default: nothing is shared unless asked by someone who may ---------------------------

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_id uuid;
begin
    assert (select document_sharing from public.organizations where id = test.id('org_a')) = 'none', 'nothing is shared by default';
    v_id := test.upload('p1', 'f1', 'Note de visite');
    assert test.shared_with(v_id) = '{}', 'a new document stays the team''s';
    v_id := test.upload('p1', 'f1', 'Preuve', true);
    assert test.shared_with(v_id) = '{}', 'an advisor cannot share it at upload';
    update public.organizations set document_sharing = 'all' where id = test.id('org_a');
    assert (select document_sharing from public.organizations where id = test.id('org_a')) = 'none', 'nor change the default';
    raise notice 'ok: under "none", an advisor''s documents stay the team''s';
end
$$;
reset role;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_id uuid;
begin
    v_id := test.upload('p1', 'f1', 'Rapport GES', true);
    assert test.shared_with(v_id) = array[test.id('P'), test.id('Q')], 'a manager shares it at upload with every partner of its project';
    assert (select created_by from public.document_shares where document_id = v_id limit 1) = test.id('manager'), 'in their name';
    update public.organizations set document_sharing = 'all' where id = test.id('org_a');
    assert (select document_sharing from public.organizations where id = test.id('org_a')) = 'none', 'only admins change the default';
    raise notice 'ok: under "none", those who manage partners can share at upload';
end
$$;
reset role;

do $$
begin
    assert (select count(*) from public.notifications where user_id = test.id('puser') and kind = 'document_shared') = 1,
        'the partner''s user is told, once per document';
end
$$;

-- "all": every new document goes to the partners of its projects ------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    update public.organizations set document_sharing = 'all' where id = test.id('org_a');
    assert (select document_sharing from public.organizations where id = test.id('org_a')) = 'all', 'an admin changes the default';
    begin
        update public.organizations set document_sharing = 'some' where id = test.id('org_a');
        raise exception 'an unknown default was accepted';
    exception when check_violation then null;
    end;
end
$$;
reset role;

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_photo uuid := test.upload('p1', 'f1', 'Photo de l''étable');
    v_contract uuid := test.upload('p1', null, 'Contrat');
    v_note uuid := test.upload('p1', 'f1', 'Note interne', false);
    v_soil uuid := test.upload('p2', 'f2', 'Analyse de sol');
begin
    -- (Read in statements of their own: a statement does not see what its own call inserted.)
    assert test.shared_with(v_photo) = array[test.id('P'), test.id('Q')],
        'a new farm document is shared with every partner of its projects (not those of a cancelled one)';
    assert test.shared_with(v_contract) = array[test.id('P'), test.id('Q')], 'a producer''s own document with the partners of their farms'' projects';
    assert test.shared_with(v_note) = '{}', 'unless the uploader keeps it for the team';
    assert test.shared_with(v_soil) = '{}', 'a farm in no project has no one to share with';
    raise notice 'ok: under "all", new documents go to the partners of their projects, unless kept for the team';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_titles text[];
begin
    select array_agg(document ->> 'title' order by document ->> 'title') into v_titles
    from jsonb_array_elements(public.partner_portal() -> 'documents') as document;
    assert v_titles = array['Contrat', 'Photo de l''étable', 'Rapport GES'], 'the partner sees exactly those';
    raise notice 'ok: the partner''s portal shows the documents shared by default';
end
$$;
reset role;

rollback;
