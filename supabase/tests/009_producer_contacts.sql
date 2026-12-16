-- A producer's contact people: one primary at most, a share only for an owner,
-- the producer's access rules, the history, the search. Throwaway fixtures in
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
        when 'adv'     then 'a0000000-0000-4000-8000-000000000002'
        when 'adv2'    then 'a0000000-0000-4000-8000-000000000003'
        when 'viewer'  then 'a0000000-0000-4000-8000-000000000004'
        when 'puser'   then 'a0000000-0000-4000-8000-000000000007'
        when 'org_a'   then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'   then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'      then 'c0000000-0000-4000-8000-000000000001'
        when 'p2'      then 'c0000000-0000-4000-8000-000000000002'
        when 'pB'      then 'c0000000-0000-4000-8000-000000000009'
        when 'P'       then 'e1000000-0000-4000-8000-000000000001'
        when 'X'       then 'e2000000-0000-4000-8000-000000000001'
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

create function test.contact(p_name text) returns uuid
language sql stable security definer as $$
    select id from public.producer_contacts where full_name = p_name
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -------------------------------------------------------
-- p1 (a partnership) is assigned to adv and enrolled in project X of partner P.
-- p2 is nobody's in particular. pB belongs to another organization.

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'adv', 'adv2', 'viewer', 'puser']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A'), (test.id('org_b'), 'Test org B');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('adv'), 'advisor'),
    (test.id('org_a'), test.id('adv2'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));

insert into public.producers (id, organization_id, kind, first_name, last_name, legal_name) values
    (test.id('p1'), test.id('org_a'), 'company', null, null, 'Ferme Tremblay SENC'),
    (test.id('p2'), test.id('org_a'), 'individual', 'Luc', 'Roy', null),
    (test.id('pB'), test.id('org_b'), 'individual', 'Autre', 'Organisation', null);
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('adv'));

insert into public.projects (id, organization_id, name) values (test.id('X'), test.id('org_a'), 'Projet X');
insert into public.project_partners (project_id, partner_id) values (test.id('X'), test.id('P'));
-- Projects enroll farms: p1 takes part through one of its farms.
with farm as (insert into public.farms (producer_id, name) values (test.id('p1'), 'Ferme Tremblay') returning id)
insert into public.project_farms (project_id, farm_id) select test.id('X'), id from farm;

do $$
begin
    assert not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'producers' and column_name = 'contact_name'
    ), 'the single contact name is gone';
    raise notice 'ok: producers.contact_name replaced by the contacts list';
end
$$;

-- An admin adds the partners of the farm ------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_row public.producer_contacts;
begin
    insert into public.producer_contacts (producer_id, full_name, role, ownership_share, email, phone, is_primary)
    values (test.id('p1'), 'Marc Tremblay', 'owner', 60, 'marc@tremblay.example', '450 555-0101', true)
    returning * into v_row;
    assert v_row.organization_id = test.id('org_a'), 'the organization comes from the producer';
    assert v_row.created_by = test.id('admin'), 'the author is recorded';

    insert into public.producer_contacts (producer_id, full_name, role, ownership_share, is_primary)
    values (test.id('p1'), 'Julie Tremblay', 'owner', 40, true);
    assert (select array_agg(id) from public.producer_contacts where producer_id = test.id('p1') and is_primary)
        = array[test.contact('Julie Tremblay')], 'a new primary contact takes the mark off the previous one';

    update public.producer_contacts set is_primary = true where id = test.contact('Marc Tremblay');
    assert (select array_agg(id) from public.producer_contacts where producer_id = test.id('p1') and is_primary)
        = array[test.contact('Marc Tremblay')], 'and so does marking an existing contact primary';

    update public.producer_contacts set is_primary = false where id = test.contact('Marc Tremblay');
    assert not exists (select 1 from public.producer_contacts where producer_id = test.id('p1') and is_primary),
        'a producer may have no primary contact';

    insert into public.producer_contacts (producer_id, full_name, role, is_primary) values (test.id('p2'), 'Ana Roy', 'family', true);
    assert (select count(*) from public.producer_contacts where is_primary) = 1, 'the primary mark is per producer';

    begin
        insert into public.producer_contacts (producer_id, full_name, role, ownership_share) values (test.id('p1'), 'Paul', 'accountant', 10);
        raise exception 'a share was given to a non-owner';
    exception when check_violation then null;
    end;
    begin
        update public.producer_contacts set role = 'manager' where id = test.contact('Julie Tremblay');
        raise exception 'an owner with a share became a manager';
    exception when check_violation then null;
    end;
    begin
        insert into public.producer_contacts (producer_id, full_name, role, ownership_share) values (test.id('p1'), 'Paul', 'owner', 120);
        raise exception 'a share above 100 %% was accepted';
    exception when check_violation then null;
    end;
    begin
        insert into public.producer_contacts (producer_id, full_name, role) values (test.id('p1'), 'Paul', 'boss');
        raise exception 'an unknown role was accepted';
    exception when check_violation then null;
    end;
    begin
        insert into public.producer_contacts (producer_id, full_name) values (test.id('p1'), '   ');
        raise exception 'a blank name was accepted';
    exception when check_violation then null;
    end;
    begin
        insert into public.producer_contacts (producer_id, full_name, email) values (test.id('p1'), 'Paul', 'not an e-mail');
        raise exception 'a malformed e-mail was accepted';
    exception when check_violation then null;
    end;

    begin
        insert into public.producer_contacts (producer_id, full_name) values (test.id('pB'), 'Intrus');
        raise exception 'a contact was filed under another organization''s producer';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.producer_contacts (organization_id, producer_id, full_name) values (test.id('org_b'), test.id('p1'), 'Intrus');
        raise exception 'the organization was client-writable';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.producer_contacts (id, producer_id, full_name) values (gen_random_uuid(), test.id('p1'), 'Paul');
        raise exception 'the id was client-writable';
    exception when insufficient_privilege then null;
    end;
    begin
        update public.producer_contacts set producer_id = test.id('p2') where id = test.contact('Julie Tremblay');
        raise exception 'a contact moved to another producer';
    exception when insufficient_privilege then null;
    end;

    assert (select count(*) from public.audit_log where table_name = 'producer_contacts' and producer_id = test.id('p1')) >= 4,
        'the changes show in the producer''s history';
    assert exists (
        select 1 from public.audit_log
        where table_name = 'producer_contacts' and record_id = test.contact('Marc Tremblay') and action = 'update' and changed_fields = array['is_primary']
    ), 'losing the primary mark is recorded as such';

    raise notice 'ok: contacts keep one primary, a share for owners only, and their organization';
end
$$;
reset role;

-- The search finds a producer by its contacts --------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert (select array_agg(r ->> 'id') from public.search_producers('julie') r) = array[test.id('p1')::text],
        'by a contact''s name';
    assert (select array_agg(r ->> 'id') from public.search_producers('tremblay marc') r) = array[test.id('p1')::text],
        'words in any order';
    assert (select array_agg(r ->> 'id') from public.search_producers('4505550101') r) = array[test.id('p1')::text],
        'by a contact''s phone typed as digits';
    assert (select array_agg(r ->> 'id') from public.search_producers('marc@tremblay') r) = array[test.id('p1')::text],
        'by a contact''s e-mail';
    assert (select count(*) from public.search_producers('')) = 2, 'one row per producer, whatever its contacts';
    raise notice 'ok: the search finds producers by their contacts';
end
$$;
reset role;

-- Advisors: their producers' contacts, no one else's ---------------------------------------

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.producer_contacts) = 2, 'the assigned advisor sees the contacts of their producer';
    insert into public.producer_contacts (producer_id, full_name, role) values (test.id('p1'), 'Paul Gagnon', 'accountant');
    update public.producer_contacts set phone = '450 555-0199' where id = test.contact('Julie Tremblay');
    get diagnostics v_rows = row_count;
    assert v_rows = 1, 'and edits them';
    begin
        insert into public.producer_contacts (producer_id, full_name) values (test.id('p2'), 'Intrus');
        raise exception 'an advisor added a contact to a producer not assigned to them';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: an advisor manages the contacts of their producers';
end
$$;
reset role;

do $$ begin perform test.become('adv2'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.producer_contacts) = 0, 'another advisor sees none';
    delete from public.producer_contacts where id = test.contact('Marc Tremblay');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'and deletes none';
    raise notice 'ok: other advisors see no contact';
end
$$;
reset role;

-- Viewers read, partner users read none, neither writes -----------------------------------------

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.producer_contacts) = 4, 'a viewer reads every contact of the organization';
    update public.producer_contacts set full_name = 'x' where id = test.contact('Marc Tremblay');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a viewer edits none';
    begin
        insert into public.producer_contacts (producer_id, full_name) values (test.id('p1'), 'Intrus');
        raise exception 'a viewer added a contact';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: a viewer reads contacts and changes nothing';
end
$$;
reset role;

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert (select count(*) from public.producer_contacts) = 0,
        'a partner user reads no contact, not even of their project''s producer (the portal names the producer only)';
    delete from public.producer_contacts where id = test.contact('Marc Tremblay');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'and deletes none';
    begin
        insert into public.producer_contacts (producer_id, full_name) values (test.id('p1'), 'Intrus');
        raise exception 'a partner user added a contact';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: a partner user reads no contact and changes nothing';
end
$$;
reset role;

-- Deleting a producer deletes its contacts -------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    delete from public.producers where id = test.id('p2');
    assert (select count(*) from public.producer_contacts) = 3, 'the producer''s contacts went with it';
    raise notice 'ok: contacts go with their producer';
end
$$;
reset role;

rollback;
