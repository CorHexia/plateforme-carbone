-- The partner portal: what public.partner_portal() hands a partner user (and
-- nothing the team keeps for itself), documents shared with a partner, the
-- notifications that tell its users, and the previews of those who manage
-- partners. Throwaway fixtures in one transaction that rolls back at the end.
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
        when 'adv'      then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'   then 'a0000000-0000-4000-8000-000000000004'
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'puser'    then 'a0000000-0000-4000-8000-000000000007'
        when 'puser2'   then 'a0000000-0000-4000-8000-000000000008'
        when 'quser'    then 'a0000000-0000-4000-8000-000000000009'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'       then 'c0000000-0000-4000-8000-000000000002'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f1b'      then 'd0000000-0000-4000-8000-000000000011'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'P'        then 'e1000000-0000-4000-8000-000000000001'
        when 'Q'        then 'e1000000-0000-4000-8000-000000000002'
        when 'R'        then 'e1000000-0000-4000-8000-000000000003'
        when 'B'        then 'e1000000-0000-4000-8000-000000000009'
        when 'X'        then 'e2000000-0000-4000-8000-000000000001'
        when 'Y'        then 'e2000000-0000-4000-8000-000000000002'
        when 'fpX'      then 'e3000000-0000-4000-8000-000000000001'
        when 'fpFree'   then 'e3000000-0000-4000-8000-000000000002'
        when 'fpY'      then 'e3000000-0000-4000-8000-000000000003'
        when 'dFarm'    then 'e4000000-0000-4000-8000-000000000001'
        when 'dOther'   then 'e4000000-0000-4000-8000-000000000002'
        when 'dOwn'     then 'e4000000-0000-4000-8000-000000000003'
        when 'dY'       then 'e4000000-0000-4000-8000-000000000004'
        when 'eP'       then 'e5000000-0000-4000-8000-000000000001'
        when 'eP2'      then 'e5000000-0000-4000-8000-000000000002'
        when 'eQ'       then 'e5000000-0000-4000-8000-000000000003'
        when 'eTeam'    then 'e5000000-0000-4000-8000-000000000004'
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

create function test.practice(p_code text) returns uuid
language sql stable security definer as $$
    select id from public.practices where organization_id = test.id('org_a') and code = p_code
$$;

create function test.file(p_producer text, p_document text, p_name text) returns text
language sql immutable as $$
    select test.id('org_a')::text || '/producers/' || test.id(p_producer)::text || '/' || test.id(p_document)::text || '/' || p_name
$$;

-- The ids of a list in the portal.
create function test.ids(p_portal jsonb, p_list text) returns uuid[]
language sql immutable as $$
    select coalesce(array_agg((item ->> 'id')::uuid order by item ->> 'id'), '{}')
    from jsonb_array_elements(p_portal -> p_list) as item
$$;

create function test.sorted(p_ids uuid[]) returns uuid[]
language sql immutable as $$
    select coalesce(array_agg(id order by id::text), '{}') from unnest(p_ids) as id
$$;

-- A user's notifications of a kind, read with owner rights.
create function test.notes(p_user text, p_kind text) returns jsonb
language sql stable security definer as $$
    select coalesce(jsonb_agg(n.data || jsonb_build_object('link', n.link) order by n.created_at), '[]'::jsonb)
    from public.notifications n where n.user_id = test.id(p_user) and n.kind = p_kind
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------
-- Project X: partners P (two users) and Q (one user), farm f1 of p1 (p1's
-- other farm, f1b, is not enrolled). Project Y: partners Q and R, farm f2 of
-- p2. The team writes notes everywhere a partner must not read them.

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['admin', 'manager', 'adv', 'viewer', 'outsider', 'puser', 'puser2', 'quser']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');

insert into public.partners (id, organization_id, name, notes, contact_email, business_number) values
    (test.id('P'), test.id('org_a'), 'Laiterie P', 'Note interne sur P', 'secret-p@example.com', 'NEQ-P'),
    (test.id('Q'), test.id('org_a'), 'Fonds Q', 'Note interne sur Q', 'secret-q@example.com', 'NEQ-Q'),
    (test.id('R'), test.id('org_a'), 'Ministère R', null, null, null),
    (test.id('B'), test.id('org_b'), 'Partenaire B', null, null, null);

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('manager'), 'manager'),
    (test.id('org_a'), test.id('adv'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('outsider'), 'admin');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P')),
    (test.id('org_a'), test.id('puser2'), 'partner', test.id('P')),
    (test.id('org_a'), test.id('quser'), 'partner', test.id('Q'));

insert into public.producers (id, organization_id, kind, first_name, last_name, email, phone, address_line1, notes) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test', 'daniel@example.com', '418-555-0101', '12 rang Secret', 'Note interne producteur'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy', null, null, null, null);
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('adv'));
insert into public.farms (id, producer_id, name, city, region, address_line1, latitude, longitude, notes, production_types, total_area_ha) values
    (test.id('f1'), test.id('p1'), 'Ferme Test', 'Saint-Hyacinthe', 'Montérégie', '12 rang Secret', 45.6, -72.9, 'Note interne ferme',
     array['dairy'], 120),
    (test.id('f1b'), test.id('p1'), 'Ferme Test, site 2', 'Sorel', 'Montérégie', null, null, null, null, array['crops'], 40),
    (test.id('f2'), test.id('p2'), 'Ferme Roy', 'Rimouski', 'Bas-Saint-Laurent', null, null, null, null, array['beef'], 80);

insert into public.projects (id, organization_id, name, code, description, notes, start_date, end_date, adoption_incentive) values
    (test.id('X'), test.id('org_a'), 'Projet X', 'PX', 'Description publique de X', 'Note interne sur X', '2027-01-01', '2031-12-31', 1000),
    (test.id('Y'), test.id('org_a'), 'Projet Y', 'PY', null, null, '2027-01-01', '2029-12-31', null);
insert into public.project_partners (project_id, partner_id, roles) values
    (test.id('X'), test.id('P'), array['processor']), (test.id('X'), test.id('Q'), array['funder']),
    (test.id('Y'), test.id('Q'), array['funder']), (test.id('Y'), test.id('R'), '{}');
insert into public.project_farms (project_id, farm_id, enrolled_on, notes) values
    (test.id('X'), test.id('f1'), '2026-12-01', 'Note interne inscription'),
    (test.id('Y'), test.id('f2'), '2026-12-01', null);

insert into public.farm_practices (id, farm_id, practice_id, project_id, estimated_reduction_t, duration_years, fields, cost_level, subsidy) values
    (test.id('fpX'), test.id('f1'), test.practice('A1'), test.id('X'), 50, 5, 'Champs secrets 3 et 4', 'high', 'yes'),
    (test.id('fpFree'), test.id('f1'), test.practice('V6'), null, 10, 2, null, null, null),
    (test.id('fpY'), test.id('f2'), test.practice('A3'), test.id('Y'), 25, 4, null, null, null);
insert into public.farm_practice_years (farm_practice_id, year, reduction_t, advisor_verified, notes) values
    (test.id('fpX'), 2027, 50, 'yes', 'Note interne année'),
    (test.id('fpFree'), 2027, 10, 'yes', null),
    (test.id('fpY'), 2027, 25, 'yes', null);
insert into public.farm_practice_notes (farm_practice_id, body) values (test.id('fpX'), 'Note interne pratique');
insert into public.farm_carbon_assessments (farm_id, kind, year, total_t_co2e, notes) values
    (test.id('f1'), 'reference', 2026, 1791, 'Note interne bilan'),
    (test.id('f1b'), 'reference', 2026, 300, null),
    (test.id('f2'), 'reference', 2026, 900, null);

insert into storage.objects (bucket_id, name, metadata) values
    ('private', test.file('p1', 'dFarm', 'etable.jpg'), '{"size": 1000, "mimetype": "image/jpeg"}'),
    ('private', test.file('p1', 'dOther', 'site2.pdf'), '{"size": 1000, "mimetype": "application/pdf"}'),
    ('private', test.file('p1', 'dOwn', 'contrat.pdf'), '{"size": 1000, "mimetype": "application/pdf"}'),
    ('private', test.file('p2', 'dY', 'roy.pdf'), '{"size": 1000, "mimetype": "application/pdf"}');
insert into public.documents (id, producer_id, farm_id, title, category, file_path, file_name) values
    (test.id('dFarm'), test.id('p1'), test.id('f1'), 'L''étable', 'photo', test.file('p1', 'dFarm', 'etable.jpg'), 'etable.jpg'),
    (test.id('dOther'), test.id('p1'), test.id('f1b'), 'Plan du site 2', 'other', test.file('p1', 'dOther', 'site2.pdf'), 'site2.pdf'),
    (test.id('dOwn'), test.id('p1'), null, 'Contrat', 'contract', test.file('p1', 'dOwn', 'contrat.pdf'), 'contrat.pdf'),
    (test.id('dY'), test.id('p2'), test.id('f2'), 'Rapport Roy', 'report', test.file('p2', 'dY', 'roy.pdf'), 'roy.pdf');

insert into public.calendar_events (id, organization_id, title, starts_at, ends_at, farm_id, producer_id, description) values
    (test.id('eP'), test.id('org_a'), 'Visite avec P', now() + interval '2 days', now() + interval '2 days 1 hour', test.id('f1'), test.id('p1'), 'Ordre du jour'),
    (test.id('eP2'), test.id('org_a'), 'Revue avec le 2e utilisateur', now() + interval '3 days', now() + interval '3 days 1 hour', test.id('f1b'), test.id('p1'), null),
    (test.id('eQ'), test.id('org_a'), 'Comité du fonds', now() + interval '4 days', now() + interval '4 days 1 hour', null, null, null),
    (test.id('eTeam'), test.id('org_a'), 'Réunion d''équipe', now() + interval '1 day', now() + interval '1 day 1 hour', null, null, null);
insert into public.calendar_event_members (event_id, user_id) values
    (test.id('eP'), test.id('admin')), (test.id('eP'), test.id('puser')),
    (test.id('eP2'), test.id('puser2')),
    (test.id('eQ'), test.id('quser')),
    (test.id('eTeam'), test.id('admin'));

-- A partner user's portal -------------------------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
    v_project jsonb;
begin
    assert not (v_portal ->> 'preview')::boolean, 'their own portal';
    assert v_portal -> 'partner' ->> 'name' = 'Laiterie P' and v_portal -> 'organization' ->> 'name' = 'Test org A',
        'their partner, and who runs the program';
    assert v_portal -> 'users' = 'null'::jsonb, 'no list of users outside a preview';

    assert test.ids(v_portal, 'projects') = array[test.id('X')], 'only their partner''s project';
    v_project := v_portal -> 'projects' -> 0;
    assert v_project ->> 'description' = 'Description publique de X', 'with its description';
    assert not v_project ? 'notes', 'not the team''s notes on it';
    assert v_project -> 'roles' = '["processor"]'::jsonb, 'their own roles in it';
    assert (select array_agg(item ->> 'partner_id' order by position)
            from jsonb_array_elements(v_project -> 'partners') with ordinality as entry (item, position))
        = array[test.id('P')::text, test.id('Q')::text], 'its partners, theirs first';
    assert (v_project -> 'partners' -> 1 -> 'partner') ?& array['id', 'name', 'logo_path', 'partner_types', 'website']
       and not (v_project -> 'partners' -> 1 -> 'partner') ? 'notes', 'a co-partner by name and logo, without the team''s notes';
    assert jsonb_array_length(v_project -> 'farms') = 1 and v_project -> 'farms' -> 0 ->> 'farm_id' = test.id('f1')::text,
        'the enrolled farm';
    assert not (v_project -> 'farms' -> 0) ? 'notes', 'without the enrollment''s notes';

    assert test.ids(v_portal, 'farms') = array[test.id('f1')], 'only the enrolled farm, not the producer''s other one';
    assert (select array_agg(key order by key) from jsonb_object_keys(v_portal -> 'farms' -> 0) as key)
        = array['city', 'country_code', 'decarbonization_plan', 'id', 'name', 'organization_id', 'producer_id', 'production_types',
                'reduction_practices', 'region', 'total_area_ha'],
        'the farm''s name, place and productions only (no address, point or notes)';
    assert test.ids(v_portal, 'producers') = array[test.id('p1')], 'its producer';
    assert (select array_agg(key order by key) from jsonb_object_keys(v_portal -> 'producers' -> 0) as key)
        = array['avatar_path', 'display_name', 'id', 'organization_id'], 'by name and picture only';

    assert test.ids(v_portal, 'practices') = array[test.id('fpX')], 'only the practices filed under their project';
    assert not (v_portal -> 'practices' -> 0) ?| array['fields', 'cost_level', 'subsidy'], 'not the team''s own assessment';
    assert v_portal -> 'practices' -> 0 -> 'practice' ->> 'code' = 'A1', 'the practice named from the catalogue';
    assert jsonb_array_length(v_portal -> 'practices' -> 0 -> 'years') = 1
       and not (v_portal -> 'practices' -> 0 -> 'years' -> 0) ? 'notes', 'its yearly follow-up, without notes';
    assert (select array_agg((item ->> 'farm_id')::uuid) from jsonb_array_elements(v_portal -> 'assessments') as item) = array[test.id('f1')]
       and not (v_portal -> 'assessments' -> 0) ? 'notes', 'the enrolled farm''s assessment, without notes';

    assert jsonb_array_length(v_portal -> 'documents') = 0, 'no document until one is shared';
    assert test.ids(v_portal, 'events') = array[test.id('eP')], 'the meetings they are invited to, not their colleague''s';
    assert v_portal -> 'events' -> 0 ->> 'farm_name' = 'Ferme Test' and v_portal -> 'events' -> 0 ->> 'producer_name' = 'Daniel Test',
        'with its farm and producer';
    assert (select array_agg(item ->> 'name' order by item ->> 'name') from jsonb_array_elements(v_portal -> 'events' -> 0 -> 'participants') as item)
        = array['Admin', 'Puser'], 'and who takes part';

    assert position('interne' in v_portal::text) = 0, 'no note of the team anywhere';
    assert position('secret' in lower(v_portal::text)) = 0, 'no address, field, contact or e-mail of the team''s files';
    assert position('418-555' in v_portal::text) = 0 and position('NEQ' in v_portal::text) = 0, 'no phone, no business number';

    begin
        perform public.partner_portal(test.id('Q'));
        raise exception 'a partner user opened another partner''s portal';
    exception when insufficient_privilege then null;
    end;
    assert test.ids(public.partner_portal(test.id('P')), 'projects') = array[test.id('X')], 'naming their own partner is the same';
    raise notice 'ok: a partner user''s portal holds their projects, farms and meetings, none of the team''s notes';
end
$$;
reset role;

do $$ begin perform test.become('puser2'); end $$;
set local role authenticated;
do $$
begin
    assert test.ids(public.partner_portal(), 'events') = array[test.id('eP2')], 'each user their own invitations';
    assert public.partner_portal() -> 'events' -> 0 ->> 'farm_name' is null and public.partner_portal() -> 'events' -> 0 ->> 'producer_id' = test.id('p1')::text,
        'a farm outside the portal is not named, the producer in it is';
    raise notice 'ok: each partner user sees the meetings they are invited to';
end
$$;
reset role;

-- Sharing documents ------------------------------------------------------------------------------------

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dFarm'), test.id('P'));
        raise exception 'an advisor shared a document with a partner';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: only those who manage partners share documents';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dFarm'), test.id('P'));
        raise exception 'a viewer shared a document';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.partner_portal(test.id('P'));
        raise exception 'a viewer opened a partner''s portal';
    exception when insufficient_privilege then null;
    end;
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_share public.document_shares;
begin
    insert into public.document_shares (document_id, partner_id) values (test.id('dFarm'), test.id('P')) returning * into v_share;
    assert v_share.organization_id = test.id('org_a') and v_share.producer_id = test.id('p1') and v_share.created_by = test.id('admin'),
        'a share takes its organization and producer from the document, and who shared it';

    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dOther'), test.id('P'));
        raise exception 'a document of a farm outside the partner''s projects was shared';
    exception when check_violation then null;
    end;
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dY'), test.id('P'));
        raise exception 'another project''s document was shared';
    exception when check_violation then null;
    end;
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dFarm'), test.id('R'));
        raise exception 'a document was shared with a partner of another project';
    exception when check_violation then null;
    end;
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dFarm'), test.id('B'));
        raise exception 'a document was shared with another organization''s partner';
    exception when check_violation then null;
    end;
    begin
        insert into public.document_shares (document_id, partner_id) values (test.id('dFarm'), test.id('P'));
        raise exception 'a document was shared twice with the same partner';
    exception when unique_violation then null;
    end;

    -- The producer's own document (no farm): their farm f1 is in project X.
    insert into public.document_shares (document_id, partner_id) values (test.id('dOwn'), test.id('P'));
    -- Two at once with Q: one notification.
    insert into public.document_shares (document_id, partner_id) values (test.id('dFarm'), test.id('Q')), (test.id('dOwn'), test.id('Q'));
    assert (select count(*) from public.audit_log where table_name = 'document_shares' and action = 'insert' and producer_id = test.id('p1')) = 4,
        'each share is in the producer''s history';
    raise notice 'ok: a document is shared only with a partner of a project of its farm or producer';
end
$$;
reset role;

do $$
begin
    assert jsonb_array_length(test.notes('puser', 'document_shared')) = 2 and jsonb_array_length(test.notes('puser2', 'document_shared')) = 2,
        'every user of the partner is told, once per share';
    assert test.notes('puser', 'document_shared')
           @> jsonb_build_array(jsonb_build_object('title', 'L''étable', 'count', 1, 'link', '/documents?document=' || test.id('dFarm'))),
        'with the document''s title and a link to it';
    assert jsonb_array_length(test.notes('quser', 'document_shared')) = 1
       and (test.notes('quser', 'document_shared') -> 0 ->> 'count')::int = 2
       and test.notes('quser', 'document_shared') -> 0 ->> 'link' = '/documents',
        'documents shared together make one notification';
    assert jsonb_array_length(test.notes('admin', 'document_shared')) = 0, 'not who shared them';
    raise notice 'ok: sharing tells the partner''s users';
end
$$;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert test.ids(v_portal, 'documents') = test.sorted(array[test.id('dFarm'), test.id('dOwn')]), 'the documents shared with their partner';
    assert (select bool_and(item ? 'shared_at' and item ? 'file_path') from jsonb_array_elements(v_portal -> 'documents') as item),
        'with their file and when they were shared';
    assert authz.can_read_project_object(test.file('p1', 'dFarm', 'etable.jpg')), 'the shared file';
    assert authz.can_read_project_object(test.file('p1', 'dFarm', 'v-1234/etable-2.jpg')), 'and its versions';
    assert not authz.can_read_project_object(test.file('p1', 'dOther', 'site2.pdf')), 'not a document that was not shared';
    assert not authz.can_read_project_object(test.file('p2', 'dY', 'roy.pdf')), 'nor another project''s';
    assert (select count(*) from public.document_shares) = 0, 'the shares themselves stay the team''s';
    assert (select count(*) from public.documents) = 0, 'and so do the documents';
    raise notice 'ok: a partner user sees the documents shared with them, and only those';
end
$$;
reset role;

-- Who reads the shares -----------------------------------------------------------------------------

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.document_shares) = 4, 'an advisor sees the shares of their producer''s documents';
    delete from public.document_shares where document_id = test.id('dOwn');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'and withdraws none';
end
$$;
reset role;

-- A preview, by those who manage partners -------------------------------------------------------------

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal(test.id('P'));
begin
    assert (v_portal ->> 'preview')::boolean, 'a preview';
    assert test.ids(v_portal, 'projects') = array[test.id('X')] and test.ids(v_portal, 'farms') = array[test.id('f1')],
        'the same projects and farms as the partner''s users';
    assert test.ids(v_portal, 'documents') = test.sorted(array[test.id('dFarm'), test.id('dOwn')]), 'the same documents';
    assert test.ids(v_portal, 'events') = test.sorted(array[test.id('eP'), test.id('eP2')]), 'the meetings of all its users';
    assert (select array_agg(item ->> 'name' order by item ->> 'name') from jsonb_array_elements(v_portal -> 'users') as item)
        = array['Puser', 'Puser2'], 'and who its users are';
    assert test.ids(public.partner_portal(test.id('R')), 'documents') = '{}', 'another partner''s preview has its own';
    raise notice 'ok: a manager sees a partner''s portal as its users do';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    begin
        perform public.partner_portal(test.id('P'));
        raise exception 'another organization''s admin opened the portal';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.partner_portal();
        raise exception 'a user who represents no partner opened a portal';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: no portal for another organization, nor without a partner';
end
$$;
reset role;

-- The portal follows the projects --------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    -- f1b joins project X, f1 leaves it: the farm's photo leaves the portal, the producer's own document stays.
    insert into public.project_farms (project_id, farm_id) values (test.id('X'), test.id('f1b'));
    delete from public.project_farms where project_id = test.id('X') and farm_id = test.id('f1');
    -- P joins project Y.
    insert into public.project_partners (project_id, partner_id) values (test.id('Y'), test.id('P'));
end
$$;
reset role;

do $$
begin
    assert (select count(*) from public.document_shares where partner_id = test.id('P')) = 2, 'shares stay as they were';
    assert test.notes('puser', 'project_joined')
           @> jsonb_build_array(jsonb_build_object('project_name', 'Projet Y', 'by', 'Admin', 'link', '/projects/' || test.id('Y')))
       and test.notes('puser2', 'project_joined') @> jsonb_build_array(jsonb_build_object('project_name', 'Projet Y', 'by', 'Admin')),
        'joining a project tells the partner''s users';
    assert not test.notes('quser', 'project_joined') @> jsonb_build_array(jsonb_build_object('by', 'Admin')), 'not the other partners''';
end
$$;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_portal jsonb := public.partner_portal();
begin
    assert test.ids(v_portal, 'projects') = test.sorted(array[test.id('X'), test.id('Y')]), 'the new project';
    assert test.ids(v_portal, 'farms') = test.sorted(array[test.id('f1b'), test.id('f2')]), 'its farm, and the one that joined X';
    assert test.ids(v_portal, 'documents') = array[test.id('dOwn')], 'a farm that left takes its shared documents out of the portal';
    assert not authz.can_read_project_object(test.file('p1', 'dFarm', 'etable.jpg')), 'and their files';
    assert test.ids(v_portal, 'practices') = test.sorted(array[test.id('fpY')]), 'the practices of their projects'' farms';
    raise notice 'ok: the portal follows the projects, the farms and the shares';
end
$$;
reset role;

-- A document deleted takes its shares along ------------------------------------------------------------

delete from public.documents where id = test.id('dOwn');
do $$
begin
    assert (select count(*) from public.document_shares where document_id = test.id('dOwn')) = 0, 'its shares are gone';
    raise notice 'ok: a deleted document is no longer shared';
end
$$;

rollback;
