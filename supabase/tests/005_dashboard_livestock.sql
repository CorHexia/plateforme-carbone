-- The overview's livestock card: each farm counts with its own latest year, so
-- one farm entering a new year does not hide the others. Rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a0000000-0000-4000-8000-000000000001'
        when 'outsider' then 'a0000000-0000-4000-8000-000000000005'
        when 'org_a'    then 'b0000000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b0000000-0000-4000-8000-000000000002'
        when 'p1'       then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'       then 'd0000000-0000-4000-8000-000000000001'
        when 'f2'       then 'd0000000-0000-4000-8000-000000000002'
        when 'f3'       then 'd0000000-0000-4000-8000-000000000003'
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

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner, so RLS does not apply) -------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', '{}', now(), now()
from unnest(array['admin', 'outsider']) as u (name);

insert into public.organizations (id, name) values
    (test.id('org_a'), 'Test org A'),
    (test.id('org_b'), 'Test org B');

insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_b'), test.id('outsider'), 'admin');

insert into public.producers (id, organization_id, kind, first_name, last_name, status)
values (test.id('p1'), test.id('org_a'), 'individual', 'Jeanne', 'Tremblay', 'active');

insert into public.farms (id, producer_id, name) values
    (test.id('f1'), test.id('p1'), 'Already on 2026'),
    (test.id('f2'), test.id('p1'), 'Still on 2025'),
    (test.id('f3'), test.id('p1'), 'Last seen in 2024');

insert into public.livestock_inventories (farm_id, year, category_code, head_count) values
    (test.id('f1'), 2025, 'dairy_cattle', 100),
    (test.id('f1'), 2025, 'other_cattle', 50),
    (test.id('f1'), 2026, 'dairy_cattle', 110),
    (test.id('f2'), 2024, 'sheep', 30),
    (test.id('f2'), 2025, 'sheep', 40),
    (test.id('f3'), 2024, 'swine', 300);

-- Each farm's latest year --------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_summary jsonb := public.dashboard_summary();
begin
    assert (v_summary ->> 'livestock_year')::int = 2026, 'the title ends with the most recent year';
    assert (v_summary ->> 'livestock_year_from')::int = 2024, 'and starts with the oldest farm''s latest year';
    assert v_summary -> 'livestock_by_category' = '{"dairy_cattle": 110, "sheep": 40, "swine": 300}'::jsonb,
        format('each farm counts once, with its latest year: %s', v_summary -> 'livestock_by_category');
    raise notice 'ok: livestock card adds up each farm''s latest year';
end
$$;
reset role;

-- Another organization sees none of it -----------------------------------------------

do $$ begin perform test.become('outsider'); end $$;
set local role authenticated;
do $$
declare
    v_summary jsonb := public.dashboard_summary();
begin
    assert v_summary -> 'livestock_year' = 'null'::jsonb, 'no livestock year for another organization';
    assert v_summary -> 'livestock_by_category' = '{}'::jsonb, 'no livestock for another organization';
    raise notice 'ok: livestock card follows RLS';
end
$$;
reset role;

rollback;
