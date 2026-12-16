-- The producer search behind the palette: what it matches, in which order, and
-- that RLS still decides who finds what. Rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a0000000-0000-4000-8000-000000000001'
        when 'advisor'  then 'a0000000-0000-4000-8000-000000000003'
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'helene'   then 'c0000000-0000-4000-8000-000000000001'
        when 'lavoie'   then 'c0000000-0000-4000-8000-000000000002'
        when 'marc'     then 'c0000000-0000-4000-8000-000000000003'
        when 'rachel'   then 'c0000000-0000-4000-8000-000000000004'
        when 'luc'      then 'c0000000-0000-4000-8000-000000000005'
        when 'bio'      then 'c0000000-0000-4000-8000-000000000006'
        when 'other'    then 'c0000000-0000-4000-8000-000000000009'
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

-- The ids found, best first.
create function test.found(p_search text, p_status text default null, p_ids uuid[] default null) returns uuid[]
language sql as $$
    select coalesce(array_agg((r ->> 'id')::uuid order by n), '{}')
    from public.search_producers(p_search, p_status, p_ids) with ordinality as t (r, n)
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures ----------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'advisor', 'outsider']) as u (name);

insert into public.organizations (id, name) values
    (test.id('org_a'), 'Test org A'),
    (test.id('org_b'), 'Test org B');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('advisor'), 'advisor'),
    (test.id('org_b'), test.id('outsider'), 'admin');

insert into public.producers (id, organization_id, kind, first_name, last_name, status, reference, phone, city, postal_code)
values (test.id('helene'), test.id('org_a'), 'individual', 'Hélène', 'Bélanger', 'active', 'DEMO-01',
        '450 555-0123', 'Saint-Hyacinthe', 'J2S 7B8');
insert into public.producers (id, organization_id, kind, legal_name, trade_name, status, email, city)
values (test.id('lavoie'), test.id('org_a'), 'company', 'Ferme Lavoie et fils inc.', 'Érablière Lavoie', 'prospect',
        'info@lavoie.example', 'Granby');
insert into public.producers (id, organization_id, kind, first_name, last_name, status)
values (test.id('marc'), test.id('org_a'), 'individual', 'Marc', 'Hélie', 'active'),
       (test.id('rachel'), test.id('org_a'), 'individual', 'Rachel', 'Côté', 'paused'),
       (test.id('luc'), test.id('org_a'), 'individual', 'Luc', 'Martin', 'prospect');
insert into public.producers (id, organization_id, kind, legal_name, status)
values (test.id('bio'), test.id('org_a'), 'company', 'Bio 100% inc.', 'active');
insert into public.producers (id, organization_id, kind, first_name, last_name)
values (test.id('other'), test.id('org_b'), 'individual', 'Hélène', 'Autre');

insert into public.farms (producer_id, name, city) values
    (test.id('helene'), 'Ferme des Érables', 'Saint-Pie'),
    (test.id('helene'), 'Bergerie du Rang 4', null),
    (test.id('luc'), 'Domaine Helvetia', 'Sutton'),
    (test.id('other'), 'Ferme Autre', null);

insert into public.producer_assignments (producer_id, user_id)
values (test.id('helene'), test.id('advisor'));

-- Matching ------------------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_row jsonb;
begin
    assert test.found('helene') = array[test.id('helene')], 'accents and case are ignored';
    assert test.found('BELANGER hél') = array[test.id('helene')], 'every word, in any order';
    assert test.found('helene granby') = '{}', 'every word must match';
    assert test.found('erabliere') = array[test.id('lavoie')], 'trade name';
    assert test.found('lavoie et fils') = array[test.id('lavoie')], 'legal name';
    assert test.found('erables') = array[test.id('helene')], 'a farm name finds its producer';
    assert test.found('saint-pie') = array[test.id('helene')], 'so does a farm town';
    assert test.found('4505550123') = array[test.id('helene')], 'phone as bare digits';
    assert test.found('555-0123') = array[test.id('helene')], 'phone as written';
    assert test.found('j2s7b8') = array[test.id('helene')], 'postal code without its space';
    assert test.found('demo-01') = array[test.id('helene')], 'reference';
    assert test.found('info@lavoie') = array[test.id('lavoie')], 'e-mail';
    assert test.found('%') = array[test.id('bio')], 'a typed % is a percent sign, not a wildcard';
    assert test.found('_') = '{}', 'a typed _ is an underscore, not a wildcard';
    assert cardinality(test.found('')) = 6, 'nothing typed: every producer of the organization';
    assert cardinality(test.found('   ')) = 6, 'only spaces: the same';

    select r into v_row from public.search_producers('erables') as r;
    assert jsonb_array_length(v_row -> 'farms') = 2, 'the producer comes with its farms';
    assert v_row -> 'farms' -> 0 ->> 'name' = 'Bergerie du Rang 4', 'farms in alphabetical order';
    assert v_row ->> 'display_name' = 'Hélène Bélanger' and v_row ->> 'phone' = '450 555-0123', 'what a result row shows';

    raise notice 'ok: names, farms, phone, postal code, reference and e-mail match, accents ignored';
end
$$;

-- Order, filters, paging -------------------------------------------------------------

do $$
begin
    -- Hélène starts with "hel", Hélie has a word that does, Rachel contains it,
    -- Luc is found through his farm.
    assert test.found('hel') = array[test.id('helene'), test.id('marc'), test.id('rachel'), test.id('luc')],
        format('best matches first, got %s', test.found('hel'));
    assert test.found('', 'prospect') = array[test.id('lavoie'), test.id('luc')], 'status filter';
    assert test.found('hel', 'active') = array[test.id('helene'), test.id('marc')], 'status filter with words';
    assert test.found('', null, array[test.id('luc'), test.id('other')]) = array[test.id('luc')],
        'p_ids returns only the producers the caller may see';

    -- Bio 100 %, Érablière Lavoie, Hélène Bélanger, Luc Martin...: accents do not push a name to the end.
    assert (select array_agg((r ->> 'id')::uuid) from public.search_producers('', null, null, 2, 0) as r)
         = array[test.id('bio'), test.id('lavoie')], 'first page, alphabetical without accents';
    assert (select array_agg((r ->> 'id')::uuid) from public.search_producers('', null, null, 2, 2) as r)
         = array[test.id('helene'), test.id('luc')], 'second page';
    assert (select count(*) from public.search_producers('', null, null, 1000, 0)) = 6, 'a page is at most 100';

    raise notice 'ok: best matches first, status filter, ids, paging';
end
$$;
reset role;

-- Who finds what ------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    assert test.found('') = array[test.id('helene')], 'an advisor finds only the producers assigned to them';
    assert test.found('lavoie') = '{}', 'and nothing about the others';
    assert test.found('helvetia') = '{}', 'not even through their farms';
    raise notice 'ok: advisors find their producers only';
end
$$;
reset role;

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
begin
    assert test.found('helene') = array[test.id('other')], 'organizations are isolated';
    raise notice 'ok: organizations are isolated';
end
$$;
reset role;

set local role anon;
do $$
begin
    begin
        perform public.search_producers('a');
        raise exception 'anon searched producers';
    exception when insufficient_privilege then null;
    end;
    raise notice 'ok: anon cannot search';
end
$$;
reset role;

rollback;
