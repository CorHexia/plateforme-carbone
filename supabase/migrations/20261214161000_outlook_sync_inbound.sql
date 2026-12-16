-- Outlook calendar sync, stage 2: edits made in Outlook come back to the platform.
-- The design: docs/outlook-sync.md (sections 5 and 13). Stage 1: 20261214160000_outlook_sync.sql.
--
-- The function outlook-sync now also reads each linked calendar every five minutes (Graph's
-- calendarView delta, from where it stopped last time). For each copy changed there, it merges
-- field by field (title; the times; location and description with "full details") against the
-- values both sides last agreed on, kept with the copy (private.outlook_copies.snapshot):
--   * changed in Outlook only: the platform takes the Outlook value;
--   * changed on both sides: the platform keeps its own value, the Outlook one is written to the
--     history and the person is told (outlook_conflict);
--   * the person may not change this meeting (a viewer, someone neither taking part nor its creator
--     without calendar.manage): nothing changes, the copy is put back, the person is told
--     (outlook_refused).
-- public.outlook_worker_apply does this in one transaction, as the person: their id is the current
-- user, so authz.can_edit_event decides exactly as on the platform, and the history names them,
-- marked as coming from Outlook.
--
-- A copy deleted in Outlook is "withdrawn": the meeting stays on the platform and is not sent again
-- to that calendar, until the person puts the withdrawn copies back (public.outlook_restore_withdrawn).
--
-- Checked by supabase/tests/040_outlook_sync.sql.

-- What both sides last agreed on, and copies withdrawn in Outlook ---------------------------------------

alter table private.outlook_copies
    -- The values sent or agreed last (title, all_day, start, end and, with full details, location and
    -- description), in the function's own form (supabase/functions/_shared/outlook.ts, shapeOf).
    add column snapshot jsonb,
    -- Deleted in Outlook by the person: kept so it is not made again.
    add column withdrawn_at timestamptz;

-- Where each linked calendar was last read: Graph's deltaLink, for the window it was opened on.
create table private.outlook_delta (
    link_id uuid primary key references public.outlook_links (id) on delete cascade,
    delta_link text,
    window_start timestamptz,
    window_end timestamptz,
    next_poll_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

grant select, insert, update, delete on private.outlook_delta to service_role;

-- Another Microsoft account on the same link: its calendar is read from the start.
create function private.outlook_on_link_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    delete from private.outlook_delta where link_id = new.id;
    return null;
end
$$;

create trigger outlook_links_account after update of account_email on public.outlook_links
    for each row when (lower(old.account_email) is distinct from lower(new.account_email))
    execute function private.outlook_on_link_account();

revoke execute on function private.outlook_on_link_account() from public, anon, authenticated;

-- What the function needs to apply an edit as the person: the meeting's rules and the history.
grant usage on schema authz to service_role;
grant execute on function authz.can_edit_event(uuid) to service_role;
grant update (title, starts_at, ends_at, all_day, location, description) on public.calendar_events to service_role;
grant insert on public.audit_log to service_role;

-- What a copy should be --------------------------------------------------------------------------------
-- As in stage 1, and now also: the meeting and the agreed values even when nothing is to be sent
-- (an edit read in Outlook is merged against them); a withdrawn copy is left alone, and forgotten
-- once the meeting no longer goes to that calendar.

create or replace function public.outlook_worker_plan(p_link_id uuid, p_event_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
    v_settings private.outlook_settings;
    v_link public.outlook_links;
    v_copy private.outlook_copies;
    v_event public.calendar_events;
    v_payload jsonb;
    v_hash text;
begin
    select * into v_settings from private.outlook_settings;
    select * into v_link from public.outlook_links where id = p_link_id;
    if v_link.id is null then
        return jsonb_build_object('action', 'none');
    end if;
    select * into v_copy from private.outlook_copies where link_id = p_link_id and event_id = p_event_id;
    select * into v_event from public.calendar_events where id = p_event_id;

    if v_settings.enabled and v_link.status = 'active' and v_event.id is not null
       and v_event.organization_id = v_link.organization_id
       and private.outlook_may_link(v_link.user_id, v_link.organization_id)
       and v_event.status <> 'cancelled'
       and not (v_event.event_type = any (v_link.excluded_types))
       and (exists (select 1 from public.calendar_event_members m where m.event_id = v_event.id and m.user_id = v_link.user_id)
            or (v_event.created_by = v_link.user_id
                and not exists (select 1 from public.calendar_event_members m where m.event_id = v_event.id)))
       and (v_copy.link_id is not null
            or (v_event.ends_at >= now() - make_interval(days => v_settings.window_past_days)
                and v_event.starts_at <= now() + make_interval(days => v_settings.window_future_days))) then
        if v_copy.withdrawn_at is not null then
            return jsonb_build_object('action', 'none', 'withdrawn', true);
        end if;
        v_payload := jsonb_build_object(
            'id', v_event.id,
            'title', v_event.title,
            'starts_at', v_event.starts_at,
            'ends_at', v_event.ends_at,
            'all_day', v_event.all_day,
            'event_type', v_event.event_type,
            'details', v_settings.details,
            'time_zone', v_settings.time_zone
        );
        if v_settings.details = 'full' then
            v_payload := v_payload || jsonb_build_object(
                'type_name', (select t.name from public.event_types t where t.organization_id = v_event.organization_id and t.code = v_event.event_type),
                'status', v_event.status,
                'location', v_event.location,
                'description', v_event.description,
                'producer', (select p.display_name from public.producers p where p.id = v_event.producer_id),
                'farm', (select f.name from public.farms f where f.id = v_event.farm_id)
            );
        end if;
        v_hash := md5(v_payload::text);
        return jsonb_build_object(
            'action', case when v_copy.synced_hash = v_hash then 'none' else 'upsert' end,
            'outlook_id', v_copy.outlook_id,
            'event', v_payload,
            'hash', v_hash,
            -- For the merge: the meeting as it is now (an edit applied only if it has not changed
            -- since), the copy's last change key, the agreed values and what was sent.
            'updated_at', v_event.updated_at,
            'change_key', v_copy.change_key,
            'snapshot', v_copy.snapshot,
            'synced_hash', v_copy.synced_hash
        );
    end if;

    if v_copy.link_id is not null then
        if v_copy.withdrawn_at is not null then
            -- Nothing in Outlook to remove: the person deleted it there already.
            return jsonb_build_object('action', 'forget');
        end if;
        return jsonb_build_object('action', 'delete', 'outlook_id', v_copy.outlook_id);
    end if;
    return jsonb_build_object('action', 'none');
end
$$;

-- A job done, now with the values sent (the copy's agreed values from then on).
drop function public.outlook_worker_done(uuid, uuid, bigint, text, text, text);
create function public.outlook_worker_done(
    p_link_id uuid, p_event_id uuid, p_generation bigint, p_outlook_id text default null, p_change_key text default null,
    p_hash text default null, p_snapshot jsonb default null
) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
    if not exists (select 1 from public.outlook_links l where l.id = p_link_id) then
        return;
    end if;
    if p_outlook_id is null then
        delete from private.outlook_copies where link_id = p_link_id and event_id = p_event_id;
    else
        insert into private.outlook_copies (link_id, event_id, outlook_id, change_key, synced_hash, snapshot)
        values (p_link_id, p_event_id, p_outlook_id, p_change_key, p_hash, p_snapshot)
        on conflict (link_id, event_id) do update
            set outlook_id = excluded.outlook_id, change_key = excluded.change_key, synced_hash = excluded.synced_hash,
                snapshot = coalesce(excluded.snapshot, private.outlook_copies.snapshot), synced_at = now(), withdrawn_at = null;
    end if;
    delete from private.outlook_outbox where link_id = p_link_id and event_id = p_event_id and generation = p_generation;
    update public.outlook_links set last_sync_at = now(), last_error = null where id = p_link_id;
end
$$;

-- The copies of one link, for reading its calendar: Outlook's id → the meeting, the last change key.
create function public.outlook_worker_copies(p_link_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object(
        'event_id', c.event_id, 'outlook_id', c.outlook_id, 'change_key', c.change_key, 'withdrawn', c.withdrawn_at is not null
    )), '[]'::jsonb)
    from private.outlook_copies c
    where c.link_id = p_link_id
$$;

-- A copy deleted in Outlook by the person: withdrawn (the meeting itself stays). With a job's
-- generation, the job leaves the queue too.
create function public.outlook_worker_withdrawn(p_link_id uuid, p_event_id uuid, p_generation bigint default null) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
    update private.outlook_copies set withdrawn_at = now()
    where link_id = p_link_id and event_id = p_event_id and withdrawn_at is null;
    if p_generation is not null then
        delete from private.outlook_outbox where link_id = p_link_id and event_id = p_event_id and generation = p_generation;
    end if;
    update public.outlook_links set last_sync_at = now() where id = p_link_id;
end
$$;

-- A calendar read: where to go on from next time, and when (five minutes). With p_error, the reading
-- failed: the place is kept, the person sees why.
create function public.outlook_worker_polled(
    p_link_id uuid, p_delta_link text, p_window_start timestamptz, p_window_end timestamptz, p_error text default null
) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
    if not exists (select 1 from public.outlook_links l where l.id = p_link_id) then
        return;
    end if;
    if p_error is null then
        insert into private.outlook_delta (link_id, delta_link, window_start, window_end, next_poll_at)
        values (p_link_id, p_delta_link, p_window_start, p_window_end, now() + interval '5 minutes')
        on conflict (link_id) do update
            set delta_link = excluded.delta_link, window_start = excluded.window_start, window_end = excluded.window_end,
                next_poll_at = excluded.next_poll_at, updated_at = now();
        update public.outlook_links set last_sync_at = now(), last_error = null where id = p_link_id;
    else
        insert into private.outlook_delta (link_id, next_poll_at) values (p_link_id, now() + interval '5 minutes')
        on conflict (link_id) do update set next_poll_at = excluded.next_poll_at, updated_at = now();
        update public.outlook_links set last_error = left(p_error, 500) where id = p_link_id;
    end if;
end
$$;

-- An edit read in Outlook, merged by the function, applied as the person.
--   p_updated_at  the meeting's updated_at the merge was made against: changed since → 'retry';
--   p_changes     the values the platform takes ({title, starts_at, ends_at, all_day, location,
--                 description}, any of them; empty: nothing to take);
--   p_lost        the Outlook values that lost to a platform change (field → value; empty: none);
--   p_snapshot    the values agreed from now on; p_change_key, the copy's change key in Outlook;
--   p_push        Outlook does not show the result: the copy is sent again.
-- Answers 'applied', 'refused', 'kept' (nothing taken), 'retry', or 'gone' (the copy or the meeting
-- no longer goes to that calendar: its job will see to it).
create function public.outlook_worker_apply(
    p_link_id uuid, p_event_id uuid, p_updated_at timestamptz, p_change_key text,
    p_changes jsonb, p_lost jsonb, p_snapshot jsonb, p_push boolean
) returns text
language plpgsql volatile security invoker set search_path = '' as $$
declare
    v_link public.outlook_links;
    v_event public.calendar_events;
    v_after public.calendar_events;
    v_outcome text := 'kept';
    v_changed text[];
    v_old jsonb;
    v_new jsonb;
begin
    select * into v_link from public.outlook_links where id = p_link_id;
    if v_link.id is null or v_link.status <> 'active' then
        return 'gone';
    end if;
    select * into v_event from public.calendar_events where id = p_event_id for update;
    if v_event.id is null or not exists (
        select 1 from private.outlook_copies c where c.link_id = p_link_id and c.event_id = p_event_id and c.withdrawn_at is null
    ) then
        return 'gone';
    end if;
    if v_event.updated_at is distinct from p_updated_at then
        return 'retry';
    end if;
    p_changes := coalesce(p_changes, '{}'::jsonb);
    p_lost := coalesce(p_lost, '{}'::jsonb);

    -- From here on the person is the current user: the meeting's rules and the history apply to them.
    perform set_config('request.jwt.claims', jsonb_build_object(
        'sub', v_link.user_id, 'role', 'service_role', 'email', (select p.email from public.profiles p where p.id = v_link.user_id))::text, true);

    if p_changes <> '{}'::jsonb then
        if v_event.organization_id = v_link.organization_id
           and private.outlook_may_link(v_link.user_id, v_link.organization_id)
           and authz.can_edit_event(p_event_id) then
            update public.calendar_events set
                title = case when p_changes ? 'title' and btrim(p_changes ->> 'title') <> '' then left(btrim(p_changes ->> 'title'), 200) else title end,
                all_day = case when p_changes ? 'all_day' then (p_changes ->> 'all_day')::boolean else all_day end,
                starts_at = case when p_changes ? 'starts_at' then (p_changes ->> 'starts_at')::timestamptz else starts_at end,
                ends_at = case when p_changes ? 'ends_at' then (p_changes ->> 'ends_at')::timestamptz else ends_at end,
                location = case when p_changes ? 'location' then nullif(left(btrim(p_changes ->> 'location'), 300), '') else location end,
                description = case when p_changes ? 'description' then nullif(left(btrim(p_changes ->> 'description'), 5000), '') else description end
            where id = p_event_id
            returning * into v_after;
            v_outcome := 'applied';
        else
            v_outcome := 'refused';
        end if;
    end if;

    -- The history: what changed (as the person, from Outlook), or what Outlook asked for in vain.
    if v_outcome = 'applied' then
        select coalesce(array_agg(n.key order by n.key), '{}') into v_changed
        from jsonb_each(to_jsonb(v_after)) as n
        where n.key <> 'updated_at' and n.value is distinct from to_jsonb(v_event) -> n.key;
    end if;
    if cardinality(v_changed) > 0 or v_outcome = 'refused' or p_lost <> '{}'::jsonb then
        select coalesce(jsonb_object_agg(f, to_jsonb(v_event) -> f), '{}') into v_old
        from unnest(coalesce(v_changed, '{}') || array(select jsonb_object_keys(p_lost || case when v_outcome = 'refused' then p_changes else '{}' end))) as f;
        v_new := jsonb_build_object('origin', 'outlook', 'outcome', v_outcome);
        if cardinality(v_changed) > 0 then
            v_new := v_new || (select jsonb_object_agg(f, to_jsonb(v_after) -> f) from unnest(v_changed) as f);
        end if;
        if v_outcome = 'refused' then
            v_new := v_new || jsonb_build_object('outlook_refused', p_changes);
        end if;
        if p_lost <> '{}'::jsonb then
            v_new := v_new || jsonb_build_object('outlook_lost', p_lost);
        end if;
        insert into public.audit_log (organization_id, table_name, record_id, action, changed_fields, old_data, new_data, actor_id, actor_email)
        values (v_event.organization_id, 'calendar_events', p_event_id, 'update', coalesce(v_changed, '{}'), v_old, v_new,
                v_link.user_id, (select p.email from public.profiles p where p.id = v_link.user_id));
    end if;

    -- The copy: its change key; the agreed values unless the edit was refused (the copy goes back to
    -- them); sent again when Outlook does not show the result.
    update private.outlook_copies
    set change_key = p_change_key,
        snapshot = case when v_outcome = 'refused' then snapshot else p_snapshot end,
        synced_hash = case when p_push or v_outcome = 'refused' then '' else synced_hash end
    where link_id = p_link_id and event_id = p_event_id;
    if p_push or v_outcome = 'refused' then
        insert into private.outlook_outbox (link_id, event_id) values (p_link_id, p_event_id)
        on conflict (link_id, event_id) do update
            set generation = excluded.generation, due_at = now(), attempts = 0, last_error = null;
    end if;

    if v_outcome = 'refused' then
        insert into public.notifications (user_id, organization_id, kind, data, link)
        values (v_link.user_id, v_link.organization_id, 'outlook_refused', jsonb_build_object('title', v_event.title),
                '/calendar?event=' || p_event_id);
    elsif p_lost <> '{}'::jsonb then
        insert into public.notifications (user_id, organization_id, kind, data, link)
        values (v_link.user_id, v_link.organization_id, 'outlook_conflict',
                jsonb_build_object('title', coalesce(v_after.title, v_event.title), 'fields', (select jsonb_agg(k order by k) from jsonb_object_keys(p_lost) k)),
                '/calendar?event=' || p_event_id);
    end if;
    update public.outlook_links set last_sync_at = now(), last_error = null where id = p_link_id;
    return v_outcome;
end
$$;

-- Leases the links with due work, as in stage 1, and now also those whose calendar is due to be read
-- (an active link holding copies, every five minutes): 'poll' says where to read from.
create or replace function public.outlook_worker_claim(p_links integer default 5, p_jobs integer default 100) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
    v_settings private.outlook_settings;
    v_result jsonb;
begin
    select * into v_settings from private.outlook_settings;
    if not v_settings.enabled then
        return '[]'::jsonb;
    end if;
    with due as (
        select t.link_id,
               (l.status = 'active'
                and exists (select 1 from private.outlook_copies c where c.link_id = l.id and c.withdrawn_at is null)
                and coalesce((select d.next_poll_at from private.outlook_delta d where d.link_id = l.id), '-infinity') <= now()) as poll
        from private.outlook_tokens t
        join public.outlook_links l on l.id = t.link_id
        where l.status in ('active', 'closing') and t.leased_until < now()
    ), candidates as (
        select t.link_id, due.poll
        from private.outlook_tokens t
        join due on due.link_id = t.link_id
        where due.poll or exists (select 1 from private.outlook_outbox o where o.link_id = t.link_id and o.due_at <= now())
        order by t.leased_until
        limit greatest(p_links, 1)
        for update of t skip locked
    ), leased as (
        update private.outlook_tokens t
        set leased_until = now() + interval '2 minutes'
        from candidates c
        where t.link_id = c.link_id
        returning t.link_id, t.sealed, c.poll
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'link_id', l.id,
        'user_id', l.user_id,
        'status', l.status,
        'sealed', leased.sealed,
        'poll', case when leased.poll then (
            select case when d.delta_link is not null
                        then jsonb_build_object('delta_link', d.delta_link, 'window_start', d.window_start, 'window_end', d.window_end)
                        else jsonb_build_object('delta_link', null,
                                                'window_start', date_trunc('day', now()) - make_interval(days => v_settings.window_past_days),
                                                'window_end', date_trunc('day', now()) + make_interval(days => v_settings.window_future_days + 1)) end
            from (select 1) one left join private.outlook_delta d on d.link_id = l.id
        ) end,
        'jobs', (
            select coalesce(jsonb_agg(jsonb_build_object('event_id', o.event_id, 'generation', o.generation)), '[]'::jsonb)
            from (
                select o.event_id, o.generation
                from private.outlook_outbox o
                where o.link_id = l.id and o.due_at <= now()
                order by o.due_at
                limit greatest(p_jobs, 1)
            ) o
        )
    )), '[]'::jsonb)
    into v_result
    from leased
    join public.outlook_links l on l.id = leased.link_id;
    return v_result;
end
$$;

revoke execute on function public.outlook_worker_done(uuid, uuid, bigint, text, text, text, jsonb), public.outlook_worker_copies(uuid),
    public.outlook_worker_withdrawn(uuid, uuid, bigint), public.outlook_worker_polled(uuid, text, timestamptz, timestamptz, text),
    public.outlook_worker_apply(uuid, uuid, timestamptz, text, jsonb, jsonb, jsonb, boolean)
from public, anon, authenticated;
grant execute on function public.outlook_worker_done(uuid, uuid, bigint, text, text, text, jsonb), public.outlook_worker_copies(uuid),
    public.outlook_worker_withdrawn(uuid, uuid, bigint), public.outlook_worker_polled(uuid, text, timestamptz, timestamptz, text),
    public.outlook_worker_apply(uuid, uuid, timestamptz, text, jsonb, jsonb, jsonb, boolean)
to service_role;

-- What the person sees and does -------------------------------------------------------------------------

-- As in stage 1, with the copies withdrawn in Outlook counted apart.
create or replace function privileged.outlook_my_link() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    v_organization_id uuid;
    v_link public.outlook_links;
begin
    perform private.require_mfa();
    select m.organization_id into v_organization_id
    from public.memberships m
    where m.user_id = auth.uid() and m.status = 'active' and private.outlook_may_link(m.user_id, m.organization_id)
    order by m.created_at
    limit 1;
    select * into v_link from public.outlook_links where user_id = auth.uid();
    return jsonb_build_object(
        'enabled', (select s.enabled from private.outlook_settings s),
        'details', (select s.details from private.outlook_settings s),
        'allowed', v_organization_id is not null,
        'link', case when v_link.id is null then null else jsonb_build_object(
            'id', v_link.id,
            'status', v_link.status,
            'account_email', v_link.account_email,
            'excluded_types', to_jsonb(v_link.excluded_types),
            'last_sync_at', v_link.last_sync_at,
            'last_error', v_link.last_error,
            'created_at', v_link.created_at,
            'copies', (select count(*) from private.outlook_copies c where c.link_id = v_link.id and c.withdrawn_at is null),
            'withdrawn', (select count(*) from private.outlook_copies c where c.link_id = v_link.id and c.withdrawn_at is not null),
            'pending', (select count(*) from private.outlook_outbox o where o.link_id = v_link.id)
        ) end
    );
end
$$;

-- The copies the person deleted in Outlook are made again (those still meant for their calendar).
create function privileged.outlook_restore_withdrawn() returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_link public.outlook_links;
    v_count integer;
begin
    perform private.require_mfa();
    select * into v_link from public.outlook_links where user_id = auth.uid() for update;
    if v_link.id is null then
        raise exception 'OUTLOOK_NOT_LINKED' using errcode = 'P0002';
    end if;
    delete from private.outlook_copies where link_id = v_link.id and withdrawn_at is not null;
    get diagnostics v_count = row_count;
    if v_count > 0 then
        perform private.outlook_enqueue_link(v_link.id);
    end if;
    return v_count;
end
$$;

revoke execute on function privileged.outlook_restore_withdrawn() from public, anon;
grant execute on function privileged.outlook_restore_withdrawn() to authenticated;

create function public.outlook_restore_withdrawn() returns integer
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.outlook_restore_withdrawn();
end;

revoke execute on function public.outlook_restore_withdrawn() from public, anon;
grant execute on function public.outlook_restore_withdrawn() to authenticated;

-- The clock ---------------------------------------------------------------------------------------------

-- Every minute, as in stage 1; the function is also woken when a calendar is due to be read.
create or replace function private.outlook_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
    delete from private.outlook_auth_states where expires_at < now();
    delete from public.outlook_links l
    where l.status = 'closing'
      and not exists (select 1 from private.outlook_copies c where c.link_id = l.id)
      and not exists (select 1 from private.outlook_outbox o where o.link_id = l.id);
    if (select s.enabled from private.outlook_settings s) and (
        exists (
            select 1 from private.outlook_outbox o join public.outlook_links l on l.id = o.link_id
            where o.due_at <= now() and l.status in ('active', 'closing')
        )
        or exists (
            select 1 from public.outlook_links l
            left join private.outlook_delta d on d.link_id = l.id
            where l.status = 'active' and coalesce(d.next_poll_at, '-infinity') <= now()
              and exists (select 1 from private.outlook_copies c where c.link_id = l.id and c.withdrawn_at is null)
        )
    ) then
        perform private.outlook_wake();
    end if;
end
$$;

-- Each night, as in stage 1; and each calendar is read again from the start, on a window moved to today.
create or replace function private.outlook_nightly() returns void
language plpgsql security definer set search_path = '' as $$
begin
    perform private.outlook_enqueue_link(l.id) from public.outlook_links l where l.status = 'active';
    update private.outlook_delta set delta_link = null, updated_at = now() where delta_link is not null;
end
$$;

-- The notifications "your Outlook edit was undone" and "… lost to a platform change" ----------------------

do $$
declare
    v_kinds text[];
begin
    -- The kinds, whether the rule lists them one by one (ARRAY['a'::text, …]) or as one array
    -- literal ('{a,b}'::text[], as 20261214160000 writes it).
    select array_agg(distinct k order by k) into v_kinds
    from pg_constraint c,
         regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m,
         unnest(string_to_array(btrim(m[1], '{}'), ',')) as k
    where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check';
    if v_kinds is null then
        raise exception 'notifications_kind_check was not found';
    end if;
    if not 'outlook_refused' = any (v_kinds) then
        v_kinds := v_kinds || 'outlook_refused'::text;
    end if;
    if not 'outlook_conflict' = any (v_kinds) then
        v_kinds := v_kinds || 'outlook_conflict'::text;
    end if;
    alter table public.notifications drop constraint notifications_kind_check;
    execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', v_kinds);
end
$$;
