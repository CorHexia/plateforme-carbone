-- Outlook calendar sync, stage 1: linking, platform → Outlook, unlinking, the console's switch.
-- The design, and what it changes for an organization's IT: docs/outlook-sync.md.
--
-- Each team member may link their own Outlook calendar once an operator has switched the feature
-- on (off by default). The meetings they take part in (or created with no participants) then get a
-- copy in their Outlook, kept up to date by the Edge Function outlook-sync, which alone talks to
-- Microsoft Graph. Nothing here reaches Microsoft: the database only keeps
--   * the switch and its settings (private.outlook_settings, changed from the console);
--   * one link per person (public.outlook_links: what the person sees of it);
--   * their Microsoft tokens, sealed by the functions with a key the database never holds
--     (private.outlook_tokens: no API role reads it, not even the person);
--   * which meeting has which copy in which Outlook (private.outlook_copies);
--   * what is left to do (private.outlook_outbox), filled by triggers on the calendar.
--
-- When a meeting, its participants or a link change, a trigger queues the (link, meeting) pairs to
-- look at again, and wakes the function through pg_net once per transaction. The function asks
-- the database what the copy should be (public.outlook_worker_plan), does it in Outlook, and says
-- so (outlook_worker_done). A job that fails waits longer each time. A pg_cron tick every minute
-- wakes the function while jobs are due, and each night every link is looked at again, so the
-- 12-month window moves forward and renamed producers or types reach the copies.
-- Where pg_cron or pg_net is missing (a bare PostgreSQL), nothing is scheduled or woken.
--
-- The function works with the service key: its database functions (public.outlook_worker_*) run
-- with the caller's rights and are granted to service_role only, which already reads everything.
-- The person's own calls (link, unlink) and the console's run with the owner's rights in
-- privileged, behind their doors in public, and check the second factor first, as every other.
--
-- Checked by supabase/tests/040_outlook_sync.sql.

-- The settings -----------------------------------------------------------------------------------

create table private.outlook_settings (
    singleton boolean primary key default true check (singleton),
    enabled boolean not null default false,
    -- full: title, times, location, description, type, producer, farm, status and a link back;
    -- few: the title, the times and the link only.
    details text not null default 'full' check (details in ('full', 'few')),
    -- The organization's time zone: all-day meetings are dates there. Graph is given its Windows name
    -- (supabase/functions/_shared/outlook.ts), hence this short list.
    time_zone text not null default 'America/Toronto' check (time_zone in (
        'America/St_Johns', 'America/Halifax', 'America/Moncton', 'America/Toronto', 'America/Winnipeg',
        'America/Regina', 'America/Edmonton', 'America/Vancouver', 'UTC'
    )),
    window_past_days integer not null default 30 check (window_past_days between 0 and 365),
    window_future_days integer not null default 365 check (window_future_days between 7 and 730),
    -- Where the database wakes the function, recorded by the functions themselves (their SUPABASE_URL),
    -- with the key the gateway may ask for; the token proves to the function that the call is ours.
    worker_url text,
    worker_auth text,
    worker_token text not null default encode(extensions.gen_random_bytes(32), 'hex'),
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users (id) on delete set null
);

comment on table private.outlook_settings is
    'Outlook sync: the switch (off by default), details sent, time zone, window. Changed from the operator console.';

insert into private.outlook_settings default values;

-- The links --------------------------------------------------------------------------------------

create table public.outlook_links (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    user_id uuid not null unique references public.profiles (id) on delete cascade,
    -- active; reconnect: Microsoft refused the token, nothing syncs until the person links again;
    -- closing: unlinking, the copies are being removed from Outlook, then the link goes.
    status text not null default 'active' check (status in ('active', 'reconnect', 'closing')),
    -- The calendar's owner, as Outlook names it.
    account_email text check (account_email is null or length(account_email) <= 320),
    -- Meeting types (event_types.code) the person keeps out of their Outlook.
    excluded_types text[] not null default '{}' check (cardinality(excluded_types) <= 100),
    last_sync_at timestamptz,
    last_error text check (last_error is null or length(last_error) <= 500),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index outlook_links_org_idx on public.outlook_links (organization_id);

create trigger outlook_links_touch before update on public.outlook_links
    for each row execute function private.touch_updated_at();
-- The history keeps what people decide (linking, status, types), not each sync's time.
create trigger outlook_links_audit after insert or delete or update of status, account_email, excluded_types on public.outlook_links
    for each row execute function private.audit_row_change();

alter table public.outlook_links enable row level security;

create policy outlook_links_select on public.outlook_links for select to authenticated
    using (user_id = (select auth.uid()));
create policy outlook_links_update on public.outlook_links for update to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

grant select on public.outlook_links to authenticated;
grant update (excluded_types) on public.outlook_links to authenticated;
grant select, insert, update, delete on public.outlook_links to service_role;

select private.require_mfa_on('public.outlook_links');

-- What only the functions see ------------------------------------------------------------------------

-- The tokens, sealed (AES-GCM) with OUTLOOK_TOKEN_KEY, a function secret the database never holds.
create table private.outlook_tokens (
    link_id uuid primary key references public.outlook_links (id) on delete cascade,
    sealed text not null,
    -- A run of the function holds the link until then, so two runs never refresh one token at once.
    leased_until timestamptz not null default '-infinity',
    updated_at timestamptz not null default now()
);

-- One row per meeting copied into one person's Outlook. No foreign key to the meeting: once it is
-- deleted, its copies must still be found to be deleted too.
create table private.outlook_copies (
    link_id uuid not null references public.outlook_links (id) on delete cascade,
    event_id uuid not null,
    outlook_id text not null,
    change_key text,
    -- What was sent (public.outlook_worker_plan): unchanged, nothing to send.
    synced_hash text not null,
    synced_at timestamptz not null default now(),
    primary key (link_id, event_id)
);

create index outlook_copies_event_idx on private.outlook_copies (event_id);

create sequence private.outlook_outbox_generation;

-- (link, meeting) pairs to look at again. A pair queued twice is one job; its generation tells the
-- function whether it was queued again while it worked on it.
create table private.outlook_outbox (
    link_id uuid not null references public.outlook_links (id) on delete cascade,
    event_id uuid not null,
    generation bigint not null default nextval('private.outlook_outbox_generation'),
    due_at timestamptz not null default now(),
    attempts integer not null default 0,
    last_error text,
    primary key (link_id, event_id)
);

create index outlook_outbox_due_idx on private.outlook_outbox (due_at);

-- A link being made: the state sent to Microsoft (its SHA-256 here) and the PKCE verifier, ten minutes.
create table private.outlook_auth_states (
    state_hash text primary key,
    user_id uuid not null references auth.users (id) on delete cascade,
    organization_id uuid not null references public.organizations (id) on delete cascade,
    code_verifier text not null,
    expires_at timestamptz not null default now() + interval '10 minutes'
);

grant usage on schema private to service_role;
grant select, update on private.outlook_settings to service_role;
grant select, insert, update, delete on private.outlook_tokens, private.outlook_copies, private.outlook_outbox to service_role;
grant usage on sequence private.outlook_outbox_generation to service_role;

-- Helpers ---------------------------------------------------------------------------------------

-- Who may link: an active member of the team (not a partner user), in that organization.
create function private.outlook_may_link(p_user_id uuid, p_organization_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select 1
        from public.memberships m
        join public.role_permissions rp on rp.role = m.role and rp.permission = 'organization.read'
        where m.user_id = p_user_id and m.organization_id = p_organization_id and m.status = 'active'
    )
$$;

-- Wakes the function, once per transaction, after it commits (pg_net sends then).
create function private.outlook_wake() returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_settings private.outlook_settings;
begin
    if coalesce(current_setting('outlook.woken', true), '') = 'on' then
        return;
    end if;
    select * into v_settings from private.outlook_settings;
    if not v_settings.enabled or v_settings.worker_url is null
       or to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
        return;
    end if;
    perform set_config('outlook.woken', 'on', true);
    -- The function answers once its run is over (45 seconds at most).
    execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 60000)'
    using v_settings.worker_url,
          jsonb_build_object('Content-Type', 'application/json', 'X-Outlook-Worker', v_settings.worker_token)
          || case when v_settings.worker_auth is null then '{}'::jsonb
                  else jsonb_build_object('Authorization', 'Bearer ' || v_settings.worker_auth, 'apikey', v_settings.worker_auth) end;
end
$$;

-- Queues one meeting for every active link it may concern: its participants', its creator's, and
-- every link that holds a copy of it (a participant removed, a meeting deleted).
create function private.outlook_enqueue_event(p_event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
    if not (select s.enabled from private.outlook_settings s) then
        return;
    end if;
    insert into private.outlook_outbox (link_id, event_id)
    select l.id, p_event_id
    from public.outlook_links l
    where l.status = 'active'
      and (l.user_id in (select m.user_id from public.calendar_event_members m where m.event_id = p_event_id)
           or l.user_id = (select e.created_by from public.calendar_events e where e.id = p_event_id)
           or exists (select 1 from private.outlook_copies c where c.link_id = l.id and c.event_id = p_event_id))
    on conflict (link_id, event_id) do update
        set generation = excluded.generation, due_at = now(), attempts = 0, last_error = null;
    if found then
        perform private.outlook_wake();
    end if;
end
$$;

-- Queues everything one link may have to change: the person's meetings in the window (while the
-- link is active) and every copy it holds.
create function private.outlook_enqueue_link(p_link_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_settings private.outlook_settings;
begin
    select * into v_settings from private.outlook_settings;
    if not v_settings.enabled then
        return;
    end if;
    insert into private.outlook_outbox (link_id, event_id)
    select p_link_id, e.id
    from public.outlook_links l
    join public.calendar_events e on e.organization_id = l.organization_id
    where l.id = p_link_id and l.status = 'active'
      and e.ends_at >= now() - make_interval(days => v_settings.window_past_days)
      and e.starts_at <= now() + make_interval(days => v_settings.window_future_days)
      and (exists (select 1 from public.calendar_event_members m where m.event_id = e.id and m.user_id = l.user_id)
           or (e.created_by = l.user_id and not exists (select 1 from public.calendar_event_members m where m.event_id = e.id)))
    union
    select c.link_id, c.event_id from private.outlook_copies c where c.link_id = p_link_id
    on conflict (link_id, event_id) do update
        set generation = excluded.generation, due_at = now(), attempts = 0, last_error = null;
    if found then
        perform private.outlook_wake();
    end if;
end
$$;

-- Unlinking: with a working token, the copies are removed first (the link closes, the function
-- removes them, then the link goes); otherwise the link goes at once and the copies stay.
create function private.outlook_close_link(p_link_id uuid, p_remove_copies boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
    v_link public.outlook_links;
begin
    select * into v_link from public.outlook_links where id = p_link_id for update;
    if not found then
        return false;
    end if;
    if p_remove_copies and v_link.status <> 'reconnect' and (select s.enabled from private.outlook_settings s)
       and exists (select 1 from private.outlook_copies c where c.link_id = p_link_id) then
        update public.outlook_links set status = 'closing' where id = p_link_id;
        perform private.outlook_enqueue_link(p_link_id);
        return true;
    end if;
    delete from public.outlook_links where id = p_link_id;
    return false;
end
$$;

revoke execute on function private.outlook_may_link(uuid, uuid), private.outlook_wake(), private.outlook_enqueue_event(uuid),
    private.outlook_enqueue_link(uuid), private.outlook_close_link(uuid, boolean)
from public, anon, authenticated;
grant execute on function private.outlook_may_link(uuid, uuid), private.outlook_enqueue_link(uuid) to service_role;
-- What the function reads to build a copy, and the notification it leaves.
grant select on public.calendar_events, public.calendar_event_members, public.event_types, public.producers, public.farms,
    public.profiles to service_role;
grant insert on public.notifications to service_role;

-- What fills the queue ------------------------------------------------------------------------------

create function private.outlook_on_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    perform private.outlook_enqueue_event(case when tg_op = 'DELETE' then old.id else new.id end);
    return null;
end
$$;

create trigger calendar_events_outlook after insert or update or delete on public.calendar_events
    for each row execute function private.outlook_on_event();

create function private.outlook_on_event_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    perform private.outlook_enqueue_event(case when tg_op = 'DELETE' then old.event_id else new.event_id end);
    return null;
end
$$;

create trigger calendar_event_members_outlook after insert or delete on public.calendar_event_members
    for each row execute function private.outlook_on_event_member();

-- Types kept out (or let back in): every meeting of the link is looked at again.
create function private.outlook_on_link_types() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    perform private.outlook_enqueue_link(new.id);
    return null;
end
$$;

create trigger outlook_links_types after update of excluded_types on public.outlook_links
    for each row when (old.excluded_types is distinct from new.excluded_types)
    execute function private.outlook_on_link_types();

-- A member who leaves the team (disabled, removed, made a partner user) loses their link; its copies
-- are removed from their Outlook while the token still works.
create function private.outlook_on_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_link public.outlook_links;
begin
    select * into v_link from public.outlook_links where user_id = old.user_id and organization_id = old.organization_id;
    if found and not private.outlook_may_link(old.user_id, old.organization_id) then
        perform private.outlook_close_link(v_link.id, true);
    end if;
    return null;
end
$$;

create trigger memberships_outlook after update of status, role or delete on public.memberships
    for each row execute function private.outlook_on_membership();

revoke execute on function private.outlook_on_event(), private.outlook_on_event_member(), private.outlook_on_link_types(),
    private.outlook_on_membership()
from public, anon, authenticated;

-- What the person does (privileged, behind doors in public) ----------------------------------------

-- The person's link, and whether they may make one.
create function privileged.outlook_my_link() returns jsonb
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
            'copies', (select count(*) from private.outlook_copies c where c.link_id = v_link.id),
            'pending', (select count(*) from private.outlook_outbox o where o.link_id = v_link.id)
        ) end
    );
end
$$;

-- Called by the function outlook-connect with the person's own token, before sending them to Microsoft.
create function privileged.outlook_begin_link(p_state_hash text, p_code_verifier text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_organization_id uuid;
begin
    perform private.require_mfa();
    if not (select s.enabled from private.outlook_settings s) then
        raise exception 'OUTLOOK_DISABLED' using errcode = '42501', hint = 'The Outlook sync is switched off in the console.';
    end if;
    select m.organization_id into v_organization_id
    from public.memberships m
    where m.user_id = auth.uid() and m.status = 'active' and private.outlook_may_link(m.user_id, m.organization_id)
    order by m.created_at
    limit 1;
    if v_organization_id is null then
        raise exception 'OUTLOOK_NOT_ALLOWED' using errcode = '42501', hint = 'Only members of the team link an Outlook calendar.';
    end if;
    if p_state_hash !~ '^[0-9a-f]{64}$' or p_code_verifier !~ '^[A-Za-z0-9._~-]{43,128}$' then
        raise exception 'invalid state' using errcode = '22023';
    end if;
    delete from private.outlook_auth_states where expires_at < now() or user_id = auth.uid();
    insert into private.outlook_auth_states (state_hash, user_id, organization_id, code_verifier)
    values (p_state_hash, auth.uid(), v_organization_id, p_code_verifier);
end
$$;

-- Called by outlook-connect when Microsoft sends the person back: the state must be theirs, fresh, and
-- is spent here. Returns what the function needs to finish.
create function privileged.outlook_finish_link(p_state_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_state private.outlook_auth_states;
begin
    perform private.require_mfa();
    delete from private.outlook_auth_states
    where state_hash = p_state_hash and user_id = auth.uid()
    returning * into v_state;
    if v_state.state_hash is null or v_state.expires_at < now() then
        raise exception 'OUTLOOK_STATE_INVALID' using errcode = '42501', hint = 'Start linking again from Paramètres.';
    end if;
    if not (select s.enabled from private.outlook_settings s) then
        raise exception 'OUTLOOK_DISABLED' using errcode = '42501', hint = 'The Outlook sync is switched off in the console.';
    end if;
    return jsonb_build_object('user_id', v_state.user_id, 'organization_id', v_state.organization_id, 'code_verifier', v_state.code_verifier);
end
$$;

-- The person unlinks. Returns whether the copies are being removed (the link closes) or the link is gone.
create function privileged.outlook_disconnect(p_remove_copies boolean default true) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_link_id uuid;
begin
    perform private.require_mfa();
    select l.id into v_link_id from public.outlook_links l where l.user_id = auth.uid();
    if v_link_id is null then
        raise exception 'OUTLOOK_NOT_LINKED' using errcode = 'P0002', hint = 'No Outlook calendar is linked to this account.';
    end if;
    return jsonb_build_object('closing', private.outlook_close_link(v_link_id, coalesce(p_remove_copies, true)));
end
$$;

-- What the console does --------------------------------------------------------------------------

create function private.outlook_settings_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'enabled', s.enabled,
        'details', s.details,
        'time_zone', s.time_zone,
        'window_past_days', s.window_past_days,
        'window_future_days', s.window_future_days,
        'worker_seen', s.worker_url is not null,
        'updated_at', s.updated_at,
        'links', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'user_id', l.user_id,
                'full_name', p.full_name,
                'email', p.email,
                'status', l.status,
                'account_email', l.account_email,
                'last_sync_at', l.last_sync_at,
                'last_error', l.last_error,
                'created_at', l.created_at,
                'copies', (select count(*) from private.outlook_copies c where c.link_id = l.id),
                'pending', (select count(*) from private.outlook_outbox o where o.link_id = l.id)
            ) order by coalesce(nullif(p.full_name, ''), p.email)), '[]'::jsonb)
            from public.outlook_links l
            join public.profiles p on p.id = l.user_id
        )
    )
    from private.outlook_settings s
$$;

revoke execute on function private.outlook_settings_summary() from public, anon, authenticated;

create function privileged.operator_outlook() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    perform private.require_operator();
    return private.outlook_settings_summary();
end
$$;

-- Switching off ends every link at once (their tokens go; copies stay in Outlook: the console offers to
-- remove them first, operator_outlook_remove_copies).
create function privileged.operator_set_outlook(p_enabled boolean, p_details text, p_time_zone text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_before private.outlook_settings;
begin
    perform private.require_mfa();
    perform private.require_operator();
    if p_enabled is null then
        raise exception 'invalid switch' using errcode = '22023';
    end if;
    if p_details is null or p_details not in ('full', 'few') then
        raise exception 'invalid details' using errcode = '22023', hint = 'full or few.';
    end if;
    if p_time_zone is null or p_time_zone not in ('America/St_Johns', 'America/Halifax', 'America/Moncton', 'America/Toronto',
                                                   'America/Winnipeg', 'America/Regina', 'America/Edmonton', 'America/Vancouver', 'UTC') then
        raise exception 'invalid time zone' using errcode = '22023';
    end if;

    select * into v_before from private.outlook_settings for update;
    update private.outlook_settings
    set enabled = p_enabled, details = p_details, time_zone = p_time_zone, updated_at = now(), updated_by = auth.uid()
    where singleton;

    if v_before.enabled and not p_enabled then
        -- "where true": through the API, PostgREST's safeupdate refuses a delete without a where clause.
        delete from public.outlook_links where true;
        delete from private.outlook_auth_states where true;
    end if;
    -- What every copy says changes: each one is looked at again.
    if p_enabled and v_before.enabled and (v_before.details, v_before.time_zone) is distinct from (p_details, p_time_zone) then
        perform private.outlook_enqueue_link(l.id) from public.outlook_links l where l.status = 'active';
    end if;

    perform private.log_operator('settings.updated', null, null, jsonb_build_object('outlook', jsonb_build_object(
        'enabled', jsonb_build_array(v_before.enabled, p_enabled),
        'details', jsonb_build_array(v_before.details, p_details),
        'time_zone', jsonb_build_array(v_before.time_zone, p_time_zone)
    )));
    return private.outlook_settings_summary();
end
$$;

-- Before switching off: every link closes and its copies are removed from its Outlook.
create function privileged.operator_outlook_remove_copies() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_closing integer := 0;
    v_link record;
begin
    perform private.require_mfa();
    perform private.require_operator();
    for v_link in select l.id from public.outlook_links l where l.status <> 'closing' loop
        if private.outlook_close_link(v_link.id, true) then
            v_closing := v_closing + 1;
        end if;
    end loop;
    perform private.log_operator('settings.updated', null, null, jsonb_build_object('outlook', jsonb_build_object('remove_copies', v_closing)));
    return private.outlook_settings_summary();
end
$$;

revoke execute on function privileged.outlook_my_link(), privileged.outlook_begin_link(text, text), privileged.outlook_finish_link(text),
    privileged.outlook_disconnect(boolean), privileged.operator_outlook(), privileged.operator_set_outlook(boolean, text, text),
    privileged.operator_outlook_remove_copies()
from public, anon;
grant execute on function privileged.outlook_my_link(), privileged.outlook_begin_link(text, text), privileged.outlook_finish_link(text),
    privileged.outlook_disconnect(boolean), privileged.operator_outlook(), privileged.operator_set_outlook(boolean, text, text),
    privileged.operator_outlook_remove_copies()
to authenticated;

-- The doors in public (see 20261126150000).

create function public.outlook_my_link() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.outlook_my_link();
end;

create function public.outlook_begin_link(p_state_hash text, p_code_verifier text) returns void
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.outlook_begin_link(p_state_hash, p_code_verifier);
end;

create function public.outlook_finish_link(p_state_hash text) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.outlook_finish_link(p_state_hash);
end;

create function public.outlook_disconnect(p_remove_copies boolean default true) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.outlook_disconnect(p_remove_copies);
end;

create function public.operator_outlook() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.operator_outlook();
end;

create function public.operator_set_outlook(p_enabled boolean, p_details text, p_time_zone text) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_set_outlook(p_enabled, p_details, p_time_zone);
end;

create function public.operator_outlook_remove_copies() returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_outlook_remove_copies();
end;

revoke execute on function public.outlook_my_link(), public.outlook_begin_link(text, text), public.outlook_finish_link(text),
    public.outlook_disconnect(boolean), public.operator_outlook(), public.operator_set_outlook(boolean, text, text),
    public.operator_outlook_remove_copies()
from public, anon;
grant execute on function public.outlook_my_link(), public.outlook_begin_link(text, text), public.outlook_finish_link(text),
    public.outlook_disconnect(boolean), public.operator_outlook(), public.operator_set_outlook(boolean, text, text),
    public.operator_outlook_remove_copies()
to authenticated;

-- What the function does (service_role only, with the caller's rights) --------------------------------

-- The settings the function works with. Each call also records where the database reaches the
-- function (p_url: its own SUPABASE_URL) and the key its gateway may ask for.
create function public.outlook_worker_settings(p_url text default null, p_auth text default null) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
    v_settings private.outlook_settings;
begin
    if p_url is not null then
        update private.outlook_settings
        set worker_url = p_url, worker_auth = p_auth
        where singleton and (worker_url is distinct from p_url or worker_auth is distinct from p_auth);
    end if;
    select * into v_settings from private.outlook_settings;
    return jsonb_build_object(
        'enabled', v_settings.enabled,
        'details', v_settings.details,
        'time_zone', v_settings.time_zone,
        'worker_token', v_settings.worker_token
    );
end
$$;

-- A link made (or made again): its tokens, then every meeting of the person is queued. Another
-- Microsoft account than before: the old copies stay in the old mailbox, the new one gets its own.
create function public.outlook_worker_save_link(p_user_id uuid, p_organization_id uuid, p_account_email text, p_sealed text) returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare
    v_link_id uuid;
    v_previous text;
begin
    if not (select s.enabled from private.outlook_settings s) then
        raise exception 'OUTLOOK_DISABLED' using errcode = '42501';
    end if;
    if not private.outlook_may_link(p_user_id, p_organization_id) then
        raise exception 'OUTLOOK_NOT_ALLOWED' using errcode = '42501';
    end if;
    -- The history names the person who linked.
    perform set_config('request.jwt.claims', jsonb_build_object(
        'sub', p_user_id, 'role', 'service_role', 'email', (select p.email from public.profiles p where p.id = p_user_id))::text, true);

    select l.id, l.account_email into v_link_id, v_previous from public.outlook_links l where l.user_id = p_user_id;
    if v_link_id is null then
        insert into public.outlook_links (organization_id, user_id, account_email)
        values (p_organization_id, p_user_id, p_account_email)
        returning id into v_link_id;
    else
        if lower(v_previous) is distinct from lower(p_account_email) then
            delete from private.outlook_copies where link_id = v_link_id;
        end if;
        update public.outlook_links
        set status = 'active', account_email = p_account_email, organization_id = p_organization_id, last_error = null
        where id = v_link_id;
    end if;
    insert into private.outlook_tokens (link_id, sealed) values (v_link_id, p_sealed)
    on conflict (link_id) do update set sealed = excluded.sealed, leased_until = '-infinity', updated_at = now();
    perform private.outlook_enqueue_link(v_link_id);
    return v_link_id;
end
$$;

-- Leases up to p_links links with due work that no other run holds, for two minutes, and returns
-- each with its sealed tokens and its due jobs (up to p_jobs each).
create function public.outlook_worker_claim(p_links integer default 5, p_jobs integer default 100) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
    v_result jsonb;
begin
    if not (select s.enabled from private.outlook_settings s) then
        return '[]'::jsonb;
    end if;
    with candidates as (
        select t.link_id
        from private.outlook_tokens t
        join public.outlook_links l on l.id = t.link_id
        where l.status in ('active', 'closing') and t.leased_until < now()
          and exists (select 1 from private.outlook_outbox o where o.link_id = t.link_id and o.due_at <= now())
        order by t.leased_until
        limit greatest(p_links, 1)
        for update of t skip locked
    ), leased as (
        update private.outlook_tokens t
        set leased_until = now() + interval '2 minutes'
        from candidates c
        where t.link_id = c.link_id
        returning t.link_id, t.sealed
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'link_id', l.id,
        'user_id', l.user_id,
        'status', l.status,
        'sealed', leased.sealed,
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

-- What one copy should be: upsert (with what to send), delete, or none. The payload carries what the
-- copy shows; with "few details" the location, description, producer and farm stay out of it.
create function public.outlook_worker_plan(p_link_id uuid, p_event_id uuid) returns jsonb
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
        if v_copy.synced_hash = v_hash then
            return jsonb_build_object('action', 'none');
        end if;
        return jsonb_build_object('action', 'upsert', 'outlook_id', v_copy.outlook_id, 'event', v_payload, 'hash', v_hash);
    end if;

    if v_copy.link_id is not null then
        return jsonb_build_object('action', 'delete', 'outlook_id', v_copy.outlook_id);
    end if;
    return jsonb_build_object('action', 'none');
end
$$;

-- A job done: the copy as Outlook now has it (p_outlook_id null: there is none), and the job leaves
-- the queue unless it was queued again meanwhile.
create function public.outlook_worker_done(
    p_link_id uuid, p_event_id uuid, p_generation bigint, p_outlook_id text default null, p_change_key text default null, p_hash text default null
) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
    if not exists (select 1 from public.outlook_links l where l.id = p_link_id) then
        return;
    end if;
    if p_outlook_id is null then
        delete from private.outlook_copies where link_id = p_link_id and event_id = p_event_id;
    else
        insert into private.outlook_copies (link_id, event_id, outlook_id, change_key, synced_hash)
        values (p_link_id, p_event_id, p_outlook_id, p_change_key, p_hash)
        on conflict (link_id, event_id) do update
            set outlook_id = excluded.outlook_id, change_key = excluded.change_key, synced_hash = excluded.synced_hash, synced_at = now();
    end if;
    delete from private.outlook_outbox where link_id = p_link_id and event_id = p_event_id and generation = p_generation;
    update public.outlook_links set last_sync_at = now(), last_error = null where id = p_link_id;
end
$$;

-- A job with nothing to do: it leaves the queue (unless queued again meanwhile); the copy stays as it is.
create function public.outlook_worker_skip(p_link_id uuid, p_event_id uuid, p_generation bigint) returns void
language sql volatile security invoker set search_path = '' as $$
    delete from private.outlook_outbox where link_id = p_link_id and event_id = p_event_id and generation = p_generation
$$;

-- A job failed: it waits (Graph's Retry-After, or longer each time, an hour at most).
create function public.outlook_worker_failed(p_link_id uuid, p_event_id uuid, p_generation bigint, p_error text, p_retry_after integer default null)
returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
    update private.outlook_outbox
    set attempts = attempts + 1,
        last_error = left(p_error, 500),
        due_at = now() + make_interval(secs => coalesce(p_retry_after, least(3600, 30 * power(2, least(attempts, 7))::integer)))
    where link_id = p_link_id and event_id = p_event_id and generation = p_generation;
    update public.outlook_links set last_error = left(p_error, 500) where id = p_link_id;
end
$$;

-- Microsoft refused the token (password changed, consent withdrawn, 90 days unused…): the link waits
-- for the person to link again, and they are told. A link that was closing just goes.
create function public.outlook_worker_link_refused(p_link_id uuid, p_error text) returns void
language plpgsql volatile security invoker set search_path = '' as $$
declare
    v_link public.outlook_links;
begin
    select * into v_link from public.outlook_links where id = p_link_id for update;
    if v_link.id is null then
        return;
    end if;
    if v_link.status = 'closing' then
        delete from public.outlook_links where id = p_link_id;
        return;
    end if;
    update public.outlook_links set status = 'reconnect', last_error = left(p_error, 500) where id = p_link_id;
    if v_link.status = 'active' then
        insert into public.notifications (user_id, organization_id, kind, data, link)
        values (v_link.user_id, v_link.organization_id, 'outlook_reconnect',
                jsonb_build_object('account_email', v_link.account_email), '/settings?tab=account');
    end if;
end
$$;

-- New tokens after a refresh.
create function public.outlook_worker_store_tokens(p_link_id uuid, p_sealed text) returns void
language sql volatile security invoker set search_path = '' as $$
    update private.outlook_tokens set sealed = p_sealed, updated_at = now() where link_id = p_link_id
$$;

-- The end of a run on a link: the lease is let go, and a closing link with nothing left goes.
create function public.outlook_worker_release(p_link_id uuid) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
    update private.outlook_tokens set leased_until = '-infinity' where link_id = p_link_id;
    delete from public.outlook_links l
    where l.id = p_link_id and l.status = 'closing'
      and not exists (select 1 from private.outlook_copies c where c.link_id = l.id)
      and not exists (select 1 from private.outlook_outbox o where o.link_id = l.id);
end
$$;

revoke execute on function public.outlook_worker_settings(text, text), public.outlook_worker_save_link(uuid, uuid, text, text),
    public.outlook_worker_claim(integer, integer), public.outlook_worker_plan(uuid, uuid),
    public.outlook_worker_done(uuid, uuid, bigint, text, text, text), public.outlook_worker_skip(uuid, uuid, bigint),
    public.outlook_worker_failed(uuid, uuid, bigint, text, integer),
    public.outlook_worker_link_refused(uuid, text), public.outlook_worker_store_tokens(uuid, text), public.outlook_worker_release(uuid)
from public, anon, authenticated;
grant execute on function public.outlook_worker_settings(text, text), public.outlook_worker_save_link(uuid, uuid, text, text),
    public.outlook_worker_claim(integer, integer), public.outlook_worker_plan(uuid, uuid),
    public.outlook_worker_done(uuid, uuid, bigint, text, text, text), public.outlook_worker_skip(uuid, uuid, bigint),
    public.outlook_worker_failed(uuid, uuid, bigint, text, integer),
    public.outlook_worker_link_refused(uuid, text), public.outlook_worker_store_tokens(uuid, text), public.outlook_worker_release(uuid)
to service_role;

-- The notification "link Outlook again" ------------------------------------------------------------------
-- The kinds are added to the list the database holds now (other migrations add theirs).

do $$
declare
    v_kinds text[];
begin
    select array_agg(distinct m[1] order by m[1]) into v_kinds
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
    where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check';
    if v_kinds is null then
        raise exception 'notifications_kind_check was not found';
    end if;
    if not 'outlook_reconnect' = any (v_kinds) then
        v_kinds := v_kinds || 'outlook_reconnect'::text;
    end if;
    alter table public.notifications drop constraint notifications_kind_check;
    execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', v_kinds);
end
$$;

-- The clock -----------------------------------------------------------------------------------------

-- Every minute: wake the function while jobs are due; drop spent link attempts and closing links
-- with nothing left.
create function private.outlook_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
    delete from private.outlook_auth_states where expires_at < now();
    delete from public.outlook_links l
    where l.status = 'closing'
      and not exists (select 1 from private.outlook_copies c where c.link_id = l.id)
      and not exists (select 1 from private.outlook_outbox o where o.link_id = l.id);
    if (select s.enabled from private.outlook_settings s) and exists (
        select 1 from private.outlook_outbox o join public.outlook_links l on l.id = o.link_id
        where o.due_at <= now() and l.status in ('active', 'closing')
    ) then
        perform private.outlook_wake();
    end if;
end
$$;

-- Each night: every active link is looked at again (the window moves; names and types change).
create function private.outlook_nightly() returns void
language plpgsql security definer set search_path = '' as $$
begin
    perform private.outlook_enqueue_link(l.id) from public.outlook_links l where l.status = 'active';
end
$$;

revoke execute on function private.outlook_tick(), private.outlook_nightly() from public, anon, authenticated;

do $$
begin
    if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
        raise notice 'pg_cron is not available here: the Outlook sync is not scheduled';
        return;
    end if;
    create extension if not exists pg_cron;
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname in ('outlook-tick', 'outlook-nightly');
    perform cron.schedule('outlook-tick', '* * * * *', 'select private.outlook_tick()');
    perform cron.schedule('outlook-nightly', '17 3 * * *', 'select private.outlook_nightly()');
end
$$;

do $$
begin
    if not exists (select 1 from pg_available_extensions where name = 'pg_net') then
        raise notice 'pg_net is not available here: the Outlook sync is not woken at once (the function runs when called)';
        return;
    end if;
    create extension if not exists pg_net;
end
$$;
