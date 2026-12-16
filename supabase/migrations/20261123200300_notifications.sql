-- Notifications behind the bell. Each belongs to one user, who alone can read,
-- mark or delete it. Triggers write them; nobody inserts by hand. The app
-- renders the text from `kind` and `data`, so it follows the user's language.

create table public.notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    organization_id uuid references public.organizations (id) on delete cascade,
    kind text not null check (kind in ('assigned_producer', 'event_invitation', 'document_added', 'welcome')),
    data jsonb not null default '{}'::jsonb,
    link text,
    read_at timestamptz,
    created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);

create function private.actor_name() returns text
language sql stable security definer set search_path = '' as $$
    select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.id = auth.uid()
$$;

create function private.notify(p_user_id uuid, p_organization_id uuid, p_kind text, p_data jsonb, p_link text) returns void
language sql security definer set search_path = '' as $$
    -- Nobody is told about what they did themselves.
    insert into public.notifications (user_id, organization_id, kind, data, link)
    select p_user_id, p_organization_id, p_kind, p_data || jsonb_build_object('by', private.actor_name()), p_link
    where p_user_id is distinct from auth.uid()
$$;

create function private.notify_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    perform private.notify(new.user_id, new.organization_id, 'assigned_producer',
        jsonb_build_object('producer_id', new.producer_id,
                           'producer_name', (select display_name from public.producers where id = new.producer_id)),
        '/producers/' || new.producer_id || '/show');
    return null;
end
$$;

create trigger producer_assignments_notify after insert on public.producer_assignments
    for each row execute function private.notify_assignment();

create function private.notify_event_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_event public.calendar_events;
begin
    select * into v_event from public.calendar_events where id = new.event_id;
    perform private.notify(new.user_id, new.organization_id, 'event_invitation',
        jsonb_build_object('event_id', v_event.id, 'title', v_event.title, 'event_type', v_event.event_type,
                           'starts_at', v_event.starts_at),
        '/calendar?event=' || v_event.id);
    return null;
end
$$;

create trigger calendar_event_members_notify after insert on public.calendar_event_members
    for each row execute function private.notify_event_member();

-- A new document tells the advisors who follow that producer.
create function private.notify_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_assignment record;
    v_name text;
begin
    select display_name into v_name from public.producers where id = new.producer_id;
    for v_assignment in select user_id from public.producer_assignments where producer_id = new.producer_id loop
        perform private.notify(v_assignment.user_id, new.organization_id, 'document_added',
            jsonb_build_object('document_id', new.id, 'title', new.title, 'producer_id', new.producer_id,
                               'producer_name', v_name),
            '/documents/' || new.id || '/show');
    end loop;
    return null;
end
$$;

create trigger documents_notify after insert on public.documents
    for each row execute function private.notify_document();

create function private.notify_welcome() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    perform private.notify(new.user_id, new.organization_id, 'welcome',
        jsonb_build_object('organization_name', (select name from public.organizations where id = new.organization_id)),
        '/');
    return null;
end
$$;

create trigger memberships_welcome after insert on public.memberships
    for each row execute function private.notify_welcome();

create function public.mark_all_notifications_read() returns void
language sql security invoker set search_path = '' as $$
    update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null
$$;

alter table public.notifications enable row level security;

create policy notifications_select on public.notifications for select to authenticated
    using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
    using (user_id = (select auth.uid()));

grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;
