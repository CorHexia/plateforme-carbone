-- A partner can hold several roles in a project.
--
-- A dairy co-funds the incentives and buys the milk; a public fund finances
-- the project as a government body. project_partners.role (one code, or none)
-- becomes project_partners.roles: a list of the same codes as
-- partners.partner_types. An empty list means "no specific role".
--
-- The column changes type in place: its grants stay, and the change does not
-- show up in the history as an edit of every row.

alter table public.project_partners drop constraint project_partners_role_check;

alter table public.project_partners
    alter column role type text[] using (case when role is null then '{}'::text[] else array[role] end),
    alter column role set default '{}',
    alter column role set not null;

alter table public.project_partners rename column role to roles;

alter table public.project_partners add constraint project_partners_roles_check check (roles <@ array[
    'funder', 'auditor', 'advisory', 'cooperative', 'processor', 'government', 'research', 'other'
]::text[]);

grant insert (roles), update (roles) on public.project_partners to authenticated;

-- Creating a project: each partner comes with its list of roles.
--   p_partners: [{partner_id, roles: ['funder', 'processor']}]
create or replace function public.create_project(p_project jsonb, p_partners jsonb, p_producers jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
    v_project_id uuid;
begin
    if jsonb_typeof(p_partners) is distinct from 'array' or jsonb_array_length(p_partners) = 0 then
        raise exception 'a project needs at least one partner' using errcode = '23514';
    end if;
    if jsonb_typeof(p_producers) is distinct from 'array' or jsonb_array_length(p_producers) = 0 then
        raise exception 'a project needs at least one producer' using errcode = '23514';
    end if;

    insert into public.projects (
        organization_id, name, code, status, description, start_date, end_date,
        reference_year, adoption_incentive, performance_incentive, notes
    )
    select r.organization_id, r.name, nullif(btrim(r.code), ''), coalesce(r.status, 'planned'),
           nullif(btrim(r.description), ''), r.start_date, r.end_date,
           r.reference_year, r.adoption_incentive, r.performance_incentive, nullif(btrim(r.notes), '')
    from jsonb_populate_record(null::public.projects, p_project) as r
    returning id into v_project_id;

    insert into public.project_partners (project_id, partner_id, roles)
    select distinct on (r.partner_id) v_project_id, r.partner_id, coalesce(r.roles, '{}')
    from jsonb_to_recordset(p_partners) as r (partner_id uuid, roles text[]);

    insert into public.project_producers (project_id, producer_id, enrolled_on)
    select distinct on (r.producer_id) v_project_id, r.producer_id, r.enrolled_on
    from jsonb_to_recordset(p_producers) as r (producer_id uuid, enrolled_on date);

    return v_project_id;
end
$$;
