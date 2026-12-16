-- What the platform's open pages do when a newer version is online, chosen in
-- the operator console:
--   silent  nothing: an open page takes the new version the next time it loads;
--   notify  a banner says a new version is online, with "Recharger" and "Plus tard";
--   force   the banner stays and the page reloads itself after 10 seconds, once
--           nothing typed is left unsaved.
-- The choice holds for every later version until an operator changes it.
-- Whatever it is, the sign-in page moves onto a newer version at once: nobody
-- loses anything there, and an old one may still sign people in the old way
-- (src/common/newBuild.tsx).
--
-- Which version is online is not kept here: each build's index.html names it,
-- so a deployment publishes it with nothing to run. This row only says what a
-- page that is behind does about it.
--
-- Read by every signed-in page (public.app_release), changed by operators only
-- (public.operator_set_app_release), each change written to their journal.
-- Checked by supabase/tests/032_app_release.sql.

create table private.app_release (
    singleton boolean primary key default true check (singleton),
    mode text not null default 'notify' check (mode in ('silent', 'notify', 'force')),
    -- Shown instead of the banner's own words.
    message text check (message is null or char_length(message) between 1 and 300),
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users (id) on delete set null
);

comment on table private.app_release is
    'What open pages of the platform do when a newer version is online (silent, notify, force). Changed from the operator console.';

insert into private.app_release default values;

-- The journal knows the new action.
alter table private.operator_log drop constraint operator_log_action_check;
alter table private.operator_log add constraint operator_log_action_check check (action in (
    'organization.created', 'organization.updated', 'member.added', 'member.updated',
    'mfa.reset', 'sessions.ended', 'password.temporary', 'password.email',
    'release.updated'
));

-- The functions ----------------------------------------------------------------------------------

-- What a page that is behind does. Any signed-in page asks (the console too).
create function privileged.app_release() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform private.require_mfa();
    return (
        select jsonb_build_object('mode', r.mode, 'message', r.message, 'updated_at', r.updated_at)
        from private.app_release r
    );
end
$$;

-- An operator's choice. No message with "silent": there is no banner to put it in.
create function privileged.operator_set_app_release(p_mode text, p_message text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
    v_before text;
    v_message text := nullif(btrim(p_message), '');
begin
    perform private.require_mfa();
    perform private.require_operator();
    if p_mode is null or p_mode not in ('silent', 'notify', 'force') then
        raise exception 'invalid mode' using errcode = '22023', hint = 'silent, notify or force.';
    end if;
    if p_mode = 'silent' then
        v_message := null;
    end if;
    if char_length(v_message) > 300 then
        raise exception 'the message is too long' using errcode = '22023', hint = '300 characters at most.';
    end if;

    select r.mode into v_before from private.app_release r for update;
    update private.app_release set mode = p_mode, message = v_message, updated_at = now(), updated_by = auth.uid() where singleton;
    perform private.log_operator('release.updated', null, null,
        jsonb_build_object('mode', jsonb_build_array(v_before, p_mode), 'message', v_message));

    return (
        select jsonb_build_object('mode', r.mode, 'message', r.message, 'updated_at', r.updated_at)
        from private.app_release r
    );
end
$$;

revoke execute on function privileged.app_release(), privileged.operator_set_app_release(text, text) from public, anon;
grant execute on function privileged.app_release(), privileged.operator_set_app_release(text, text) to authenticated;

-- The doors in public (see 20261126150000) ----------------------------------------------------------

create function public.app_release() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.app_release();
end;

create function public.operator_set_app_release(p_mode text, p_message text default null) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.operator_set_app_release(p_mode, p_message);
end;

revoke execute on function public.app_release(), public.operator_set_app_release(text, text) from public, anon;
grant execute on function public.app_release(), public.operator_set_app_release(text, text) to authenticated;
