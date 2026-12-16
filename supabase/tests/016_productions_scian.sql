-- A farm's productions follow SCIAN / NAICS Canada 2022 (20261126190000): the
-- new codes are accepted, the retired ones stay valid on the farms that have
-- them, anything else is refused. (How the migration converted "mixed" and
-- "other" from each farm's livestock is checked when it is applied over data.)
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'org_a' then 'b0000000-0000-4000-8000-000000000001'
        when 'p1'    then 'c0000000-0000-4000-8000-000000000001'
        when 'f1'    then 'd0000000-0000-4000-8000-000000000001'
    end::uuid
$$;

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.producers (id, organization_id, kind, first_name, last_name)
values (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Test');

do $$
begin
    insert into public.farms (id, producer_id, name, production_types)
    values (test.id('f1'), test.id('p1'), 'Érablière Test', array['maple', 'dairy', 'other_animals', 'vegetables', 'fruits', 'greenhouse', 'other_crops']);
    assert (select production_types from public.farms where id = test.id('f1')) @> array['maple'],
        'the SCIAN-aligned codes are accepted, maple syrup (111994) included';

    update public.farms set production_types = array['horticulture', 'mixed', 'other'] where id = test.id('f1');
    assert (select cardinality(production_types) from public.farms where id = test.id('f1')) = 3,
        'the retired codes stay valid on the farms that have them';

    begin
        update public.farms set production_types = array['vineyard'] where id = test.id('f1');
        raise exception 'an unknown production was accepted';
    exception when check_violation then null;
    end;

    assert col_description('public.farms'::regclass,
        (select attnum from pg_attribute where attrelid = 'public.farms'::regclass and attname = 'production_types')) like '%SCIAN%',
        'the column says where its codes come from';
    raise notice 'ok: productions follow SCIAN, retired codes stay where they are';
end
$$;

rollback;
