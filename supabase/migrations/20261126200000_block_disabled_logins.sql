-- A person without any active access can no longer sign in.
--
-- Until now, disabling a membership cut the data and files at once (every rule
-- checks the status live), but the login account itself still worked: the
-- password and the code still opened a session that only had its own old
-- notifications to read. Now, when someone's last active membership is
-- disabled or removed, their login account is blocked (auth.users.banned_until,
-- which Supabase Auth refuses at sign-in and at every token refresh) and their
-- open sessions end. When an admin gives them an active membership again, the
-- block is lifted.
--
-- Only blocks placed here are lifted here: private.login_locks remembers them.
-- A block placed by hand (Supabase dashboard) is left as it is. Operators
-- (private.operators) are never blocked this way: they use the console without
-- any membership.

create table private.login_locks (
    user_id uuid primary key references auth.users (id) on delete cascade,
    banned_until timestamptz not null,
    locked_at timestamptz not null default now()
);

comment on table private.login_locks is
    'Login accounts blocked because no active membership is left (20261126200000). The block is lifted when a membership becomes active again.';

-- Blocks or unblocks one account, from its memberships as they are now.
create function private.sync_login_lock(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_until timestamptz;
begin
    -- The account is being deleted (memberships go with it): nothing to do.
    if p_user_id is null or not exists (select 1 from auth.users u where u.id = p_user_id) then
        return;
    end if;

    if exists (select 1 from public.memberships m where m.user_id = p_user_id and m.status = 'active') then
        -- Access again: lift our block, unless someone has changed it since.
        update auth.users u set banned_until = null, updated_at = now()
        from private.login_locks l
        where l.user_id = p_user_id and u.id = p_user_id and u.banned_until = l.banned_until;
        delete from private.login_locks where user_id = p_user_id;
        return;
    end if;

    if exists (select 1 from private.operators o where o.user_id = p_user_id) then
        return;
    end if;

    -- 100 years, as Supabase's own "ban" does (Auth cannot read 'infinity').
    v_until := date_trunc('second', now()) + interval '100 years';
    update auth.users set banned_until = v_until, updated_at = now()
    where id = p_user_id and (banned_until is null or banned_until <= now());
    if found then
        insert into private.login_locks (user_id, banned_until) values (p_user_id, v_until)
        on conflict (user_id) do update set banned_until = excluded.banned_until, locked_at = now();
    end if;

    -- Open sessions end now (their refresh tokens go with them).
    delete from auth.sessions where user_id = p_user_id;
end
$$;

create function private.memberships_login_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if tg_op in ('UPDATE', 'DELETE') then
        perform private.sync_login_lock(old.user_id);
    end if;
    if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
        perform private.sync_login_lock(new.user_id);
    end if;
    return null;
end
$$;

create trigger memberships_login_lock
    after insert or update of status, user_id or delete on public.memberships
    for each row execute function private.memberships_login_lock();

-- People who already have no active access (disabled before today).
do $$
begin
    perform private.sync_login_lock(u.id)
    from auth.users u
    where exists (select 1 from public.memberships m where m.user_id = u.id)
      and not exists (select 1 from public.memberships m where m.user_id = u.id and m.status = 'active');
end
$$;
