-- Team calendar: meetings with producers and clients, farm visits, data
-- collection, report reviews, training, time off…
--
-- Every member of the organization sees its calendar (it is how the team
-- knows who is where). Admins, managers and advisors create events; an event
-- can be changed by whoever created it, by its participants, or by anyone with
-- calendar.manage (admins and managers). Viewers only read.

insert into public.role_permissions (role, permission) values
    ('admin', 'calendar.write'),
    ('admin', 'calendar.manage'),
    ('manager', 'calendar.write'),
    ('manager', 'calendar.manage'),
    ('advisor', 'calendar.write');

create table public.calendar_events (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    title text not null check (length(btrim(title)) between 1 and 200),
    event_type text not null default 'producer_meeting' check (event_type in (
        'producer_meeting', 'client_meeting', 'farm_visit', 'data_collection', 'report_review',
        'training', 'internal', 'out_of_office', 'other'
    )),
    status text not null default 'scheduled' check (status in ('scheduled', 'confirmed', 'completed', 'cancelled')),
    starts_at timestamptz not null,
    ends_at timestamptz not null,
    all_day boolean not null default false,
    producer_id uuid references public.producers (id) on delete set null,
    farm_id uuid references public.farms (id) on delete set null,
    location text check (location is null or length(location) <= 300),
    description text check (description is null or length(description) <= 5000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (ends_at >= starts_at)
);

create index calendar_events_org_start_idx on public.calendar_events (organization_id, starts_at);
create index calendar_events_producer_idx on public.calendar_events (producer_id) where producer_id is not null;

create table public.calendar_event_members (
    event_id uuid not null references public.calendar_events (id) on delete cascade,
    user_id uuid not null references public.profiles (id) on delete cascade,
    organization_id uuid not null references public.organizations (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (event_id, user_id)
);

create index calendar_event_members_user_idx on public.calendar_event_members (user_id);

-- A linked producer or farm must belong to the event's organization.
create function private.check_calendar_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if new.producer_id is not null and not exists (
        select 1 from public.producers p where p.id = new.producer_id and p.organization_id = new.organization_id
    ) then
        raise exception 'producer not in this organization' using errcode = '23514';
    end if;
    if new.farm_id is not null then
        if not exists (select 1 from public.farms f where f.id = new.farm_id and f.organization_id = new.organization_id) then
            raise exception 'farm not in this organization' using errcode = '23514';
        end if;
        if new.producer_id is null then
            select f.producer_id into new.producer_id from public.farms f where f.id = new.farm_id;
        end if;
    end if;
    return new;
end
$$;

create trigger calendar_events_check before insert or update on public.calendar_events
    for each row execute function private.check_calendar_event();
create trigger calendar_events_stamp before insert on public.calendar_events
    for each row execute function private.stamp_created_by();
create trigger calendar_events_touch before update on public.calendar_events
    for each row execute function private.touch_updated_at();

create function private.prepare_event_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    select e.organization_id into new.organization_id from public.calendar_events e where e.id = new.event_id;
    if not exists (
        select 1 from public.memberships m
        where m.organization_id = new.organization_id and m.user_id = new.user_id and m.status = 'active'
    ) then
        raise exception 'participants must be active members of the organization' using errcode = '23514';
    end if;
    return new;
end
$$;

create trigger calendar_event_members_prepare before insert on public.calendar_event_members
    for each row execute function private.prepare_event_member();

create function authz.can_edit_event(p_event_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.calendar_events e
        where e.id = p_event_id
          and (
              e.organization_id = any (authz.orgs_with('calendar.manage'))
              or (e.organization_id = any (authz.orgs_with('calendar.write'))
                  and (e.created_by = auth.uid()
                       or exists (select 1 from public.calendar_event_members m
                                  where m.event_id = e.id and m.user_id = auth.uid())))
          )
    )
$$;

alter table public.calendar_events enable row level security;
alter table public.calendar_event_members enable row level security;

create policy calendar_events_select on public.calendar_events for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy calendar_events_insert on public.calendar_events for insert to authenticated
    with check (organization_id = any ((select authz.orgs_with('calendar.write'))::uuid[]));
create policy calendar_events_update on public.calendar_events for update to authenticated
    using (authz.can_edit_event(id))
    with check (organization_id = any ((select authz.orgs_with('calendar.write'))::uuid[]));
create policy calendar_events_delete on public.calendar_events for delete to authenticated
    using (authz.can_edit_event(id));

create policy calendar_event_members_select on public.calendar_event_members for select to authenticated
    using (organization_id = any ((select authz.member_orgs())::uuid[]));
create policy calendar_event_members_insert on public.calendar_event_members for insert to authenticated
    with check (authz.can_edit_event(event_id));
create policy calendar_event_members_delete on public.calendar_event_members for delete to authenticated
    using (authz.can_edit_event(event_id));

grant select, delete on public.calendar_events to authenticated;
grant insert (organization_id, title, event_type, status, starts_at, ends_at, all_day, producer_id, farm_id, location, description)
    on public.calendar_events to authenticated;
grant update (title, event_type, status, starts_at, ends_at, all_day, producer_id, farm_id, location, description)
    on public.calendar_events to authenticated;
grant select, delete on public.calendar_event_members to authenticated;
grant insert (event_id, user_id) on public.calendar_event_members to authenticated;
grant execute on function authz.can_edit_event(uuid) to authenticated;
