-- A partner sees what is running.
--
-- Until now a partner kept everything about a farm after it had withdrawn
-- from the project, and about a project after it had been cancelled: the farm,
-- its producer's name, the assessments recorded afterwards, the shared files.
-- The rule from here: such a farm, and such a project, leave the partner's
-- portal and files. The team still sees them;
-- a completed project and a completed enrollment stay visible; and a farm that
-- withdrew from one project stays visible through another one it is still in.
-- (Automatic sharing at upload already followed this rule:
-- private.document_share_partners with p_running.)
--
-- Two places decide what a partner reaches: the authz.partner_* helpers (files,
-- shared documents, co-partners' logos) and privileged.partner_portal (the
-- portal's content, and the preview the team gets of it).

create or replace function authz.partner_projects() returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(distinct pp.project_id), '{}')
    from public.memberships m
    join public.role_permissions rp on rp.role = m.role and rp.permission = 'projects.read_partner'
    join public.project_partners pp on pp.partner_id = m.partner_id and pp.organization_id = m.organization_id
    join public.projects p on p.id = pp.project_id
    where m.user_id = auth.uid() and m.status = 'active'
      and p.status <> 'cancelled'
$$;

create or replace function authz.partner_farms() returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(distinct pf.farm_id), '{}')
    from public.project_farms pf
    where pf.project_id = any (authz.partner_projects())
      and pf.status <> 'withdrawn'
$$;

create or replace function authz.partner_producers() returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(distinct pf.producer_id), '{}')
    from public.project_farms pf
    where pf.project_id = any (authz.partner_projects())
      and pf.status <> 'withdrawn'
$$;

-- The portal, patched where it stands (what later migrations added to it stays).
-- Each piece must be found exactly once, or nothing is changed.
do $$
declare
    v_definition text := pg_get_functiondef('privileged.partner_portal(uuid)'::regprocedure);
    v_step record;
begin
    for v_step in
        select * from (values
            -- The partner's projects: not the cancelled ones.
            (1, 'its projects',
             $a$    select coalesce(array_agg(pp.project_id), '{}') into v_projects
    from public.project_partners pp where pp.partner_id = v_partner.id;$a$,
             $a$    -- What is running: not a cancelled project, nor a farm that withdrew from one.
    select coalesce(array_agg(pp.project_id), '{}') into v_projects
    from public.project_partners pp
    join public.projects p on p.id = pp.project_id
    where pp.partner_id = v_partner.id and p.status <> 'cancelled';$a$),
            -- Their farms and producers: not the enrollments that were withdrawn.
            (2, 'their farms',
             $a$    from public.project_farms pf where pf.project_id = any (v_projects);$a$,
             $a$    from public.project_farms pf where pf.project_id = any (v_projects) and pf.status <> 'withdrawn';$a$),
            -- The list of projects itself.
            (3, 'the list of projects',
             $a$            join public.project_partners mine on mine.project_id = p.id and mine.partner_id = v_partner.id$a$,
             $a$            join public.project_partners mine on mine.project_id = p.id and mine.partner_id = v_partner.id
            where p.id = any (v_projects)$a$),
            -- A project's own list of farms.
            (4, 'a project''s farms',
             $a$                    where pf.project_id = p.id$a$,
             $a$                    where pf.project_id = p.id and pf.status <> 'withdrawn'$a$),
            -- The practices followed in a project, for the farms still in it.
            (5, 'the practices',
             $a$            where fp.project_id = any (v_projects)$a$,
             $a$            where fp.project_id = any (v_projects)
              and exists (
                  select 1 from public.project_farms e
                  where e.project_id = fp.project_id and e.farm_id = fp.farm_id and e.status <> 'withdrawn'
              )$a$)
        ) as steps (n, what, old, new)
        order by n
    loop
        if (length(v_definition) - length(replace(v_definition, v_step.old, ''))) <> length(v_step.old) then
            raise exception 'partner_portal: % not found exactly once', v_step.what;
        end if;
        v_definition := replace(v_definition, v_step.old, v_step.new);
    end loop;
    execute v_definition;
end
$$;
