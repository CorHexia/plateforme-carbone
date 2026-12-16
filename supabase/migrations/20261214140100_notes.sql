-- Notes: what someone wants to remember, kept private unless they share it.
--
-- A note is a title (optional) and a text, written by one person, which may
-- be about one producer, one farm or one project. It is PRIVATE to its author
-- until the author shares it:
--   * with the whole team (shared_with_team), or
--   * with chosen colleagues (note_shares.user_id), or
--   * with chosen partners (note_shares.partner_id): only for a note about a
--     project, and only with partners that take part in that project. The
--     partner's users read the note in their portal, nothing else of it.
--
-- Nobody else reads a note, admins included: there is no organization-wide
-- rule over notes, and the change history keeps the fact of a change (who,
-- when, shared or not) but never the title, the text or what the note is about
-- (private.audit_note_change). Only the author edits, shares or deletes a note.
--
-- Sharing outlives nothing it should not: a share is read at the moment of
-- reading. A colleague who leaves the team, a partner that leaves the project,
-- a note moved to another project, all stop seeing it without anyone cleaning
-- up (the share rows that no longer allow a read are also removed).
--
-- Checked by supabase/tests/038_notes.sql.

-- 1. The tables -----------------------------------------------------------------------------------

create table public.notes (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    title text check (title is null or length(btrim(title)) between 1 and 200),
    body text not null check (length(btrim(body)) between 1 and 5000),
    shared_with_team boolean not null default false,
    -- What the note is about, if anything (one of the three at most).
    producer_id uuid references public.producers (id) on delete set null,
    farm_id uuid references public.farms (id) on delete set null,
    project_id uuid references public.projects (id) on delete set null,
    -- Also the key PostgREST follows to the author's name.
    created_by uuid not null references public.profiles (id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint notes_one_link check (num_nonnulls(producer_id, farm_id, project_id) <= 1)
);

comment on table public.notes is
    'Private notes: read by their author only, unless shared (the team, chosen colleagues, chosen partners of the note''s project). No back door for admins.';
comment on column public.notes.shared_with_team is
    'true: every member of the team (organization.read) reads the note. Partners never read it through this.';

create index notes_author_idx on public.notes (created_by, updated_at desc);
create index notes_producer_idx on public.notes (producer_id) where producer_id is not null;
create index notes_farm_idx on public.notes (farm_id) where farm_id is not null;
create index notes_project_idx on public.notes (project_id) where project_id is not null;

create table public.note_shares (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    note_id uuid not null references public.notes (id) on delete cascade,
    -- A colleague, or a partner (its users read the note in their portal): one of the two.
    user_id uuid references public.profiles (id) on delete cascade,
    partner_id uuid references public.partners (id) on delete cascade,
    created_at timestamptz not null default now(),
    constraint note_shares_one_target check (num_nonnulls(user_id, partner_id) = 1),
    constraint note_shares_user_key unique (note_id, user_id),
    constraint note_shares_partner_key unique (note_id, partner_id)
);

comment on table public.note_shares is
    'Who a note is shared with besides the team: a colleague (user_id) or a partner of the note''s project (partner_id). Seen, added and removed by the note''s author only.';

create index note_shares_user_idx on public.note_shares (user_id) where user_id is not null;
create index note_shares_partner_idx on public.note_shares (partner_id) where partner_id is not null;

-- 2. Who reads a note ---------------------------------------------------------------------------

-- One rule for every reader, run per note with owner rights so that the policies of notes
-- and note_shares never call each other. The caller is auth.uid(). It is given the note's own
-- columns rather than its id: a function reading the table would not see the row an INSERT
-- ... RETURNING has just written.
create function authz.can_read_note(p_note_id uuid, p_author uuid, p_organization_id uuid, p_shared_with_team boolean, p_project_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
    select
        -- Its author, while they belong to the team.
        (p_author = auth.uid() and p_organization_id = any (authz.member_orgs()))
        -- The team, or the colleagues it was shared with.
        or (p_organization_id = any (authz.orgs_with('organization.read'))
            and (p_shared_with_team
                 or exists (select 1 from public.note_shares s where s.note_id = p_note_id and s.user_id = auth.uid())))
        -- A partner's user: the note is about a project the partner takes part in, and was shared with it.
        or (p_project_id is not null
            and p_project_id = any (authz.partner_projects())
            and exists (
                select 1 from public.note_shares s
                join public.memberships m on m.partner_id = s.partner_id and m.organization_id = p_organization_id
                join public.project_partners pp on pp.project_id = p_project_id and pp.partner_id = s.partner_id
                where s.note_id = p_note_id and m.user_id = auth.uid() and m.status = 'active'
            ))
$$;

grant execute on function authz.can_read_note(uuid, uuid, uuid, boolean, uuid) to authenticated;

alter table public.notes enable row level security;
alter table public.note_shares enable row level security;

create policy notes_select on public.notes for select to authenticated using (authz.can_read_note(id, created_by, organization_id, shared_with_team, project_id));
-- Anyone on the team writes notes (they are private).
create policy notes_insert on public.notes for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('organization.read'))::uuid[])
    and created_by = (select auth.uid())
);
create policy notes_update on public.notes for update to authenticated
    using (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]))
    with check (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));
create policy notes_delete on public.notes for delete to authenticated
    using (created_by = (select auth.uid()) and organization_id = any ((select authz.orgs_with('organization.read'))::uuid[]));

-- The shares: the author's, to see, add and remove (a share is never edited).
create policy note_shares_select on public.note_shares for select to authenticated using (
    exists (select 1 from public.notes n where n.id = note_id and n.created_by = (select auth.uid()))
);
create policy note_shares_insert on public.note_shares for insert to authenticated with check (
    exists (select 1 from public.notes n where n.id = note_id and n.created_by = (select auth.uid()))
);
create policy note_shares_delete on public.note_shares for delete to authenticated using (
    exists (select 1 from public.notes n where n.id = note_id and n.created_by = (select auth.uid()))
);

-- The author and the dates are the database's.
grant select, delete on public.notes to authenticated;
grant insert (organization_id, title, body, shared_with_team, producer_id, farm_id, project_id) on public.notes to authenticated;
grant update (title, body, shared_with_team, producer_id, farm_id, project_id) on public.notes to authenticated;
grant select, delete on public.note_shares to authenticated;
grant insert (note_id, user_id, partner_id) on public.note_shares to authenticated;

-- 3. What the database checks and keeps in step ------------------------------------------------

-- A title and a text without their outer spaces, a blank title is none; the author is the caller.
create function private.prepare_note() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.title := nullif(btrim(new.title), '');
    new.body := btrim(new.body);
    return new;
end
$$;

-- A note is about something its author may read (the rules of that table apply to the caller).
-- Checked when the link is set or changed only: a producer an advisor no longer follows does not break old notes.
create function private.check_note_link() returns trigger
language plpgsql set search_path = '' as $$
begin
    if new.producer_id is not null and (tg_op = 'INSERT' or new.producer_id is distinct from old.producer_id)
       and not exists (select 1 from public.producers p where p.id = new.producer_id) then
        raise exception 'that producer is not available' using errcode = '42501';
    end if;
    if new.farm_id is not null and (tg_op = 'INSERT' or new.farm_id is distinct from old.farm_id)
       and not exists (select 1 from public.farms f where f.id = new.farm_id) then
        raise exception 'that farm is not available' using errcode = '42501';
    end if;
    if new.project_id is not null and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id)
       and not exists (select 1 from public.projects p where p.id = new.project_id) then
        raise exception 'that project is not available' using errcode = '42501';
    end if;
    return new;
end
$$;

-- A note moved to another project (or to none) keeps only the partner shares that still make sense.
create function private.note_shares_follow_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    delete from public.note_shares s
    where s.note_id = new.id and s.partner_id is not null
      and (new.project_id is null
           or not exists (select 1 from public.project_partners pp where pp.project_id = new.project_id and pp.partner_id = s.partner_id));
    return null;
end
$$;

-- A share goes to someone who may read it: a colleague on the team, or a partner of the note's project.
-- The share's organization is its note's.
create function private.prepare_note_share() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_note public.notes;
begin
    select * into v_note from public.notes n where n.id = new.note_id;
    if not found then
        raise exception 'unknown note' using errcode = '23503';
    end if;
    new.organization_id := v_note.organization_id;

    if new.user_id is not null then
        if new.user_id = v_note.created_by then
            raise exception 'a note is already its author''s' using errcode = '23514';
        end if;
        if not exists (
            select 1 from public.memberships m
            join public.role_permissions rp on rp.role = m.role and rp.permission = 'organization.read'
            where m.user_id = new.user_id and m.organization_id = v_note.organization_id and m.status = 'active'
        ) then
            raise exception 'a note is shared with members of the team only' using errcode = '23514';
        end if;
    else
        if v_note.project_id is null then
            raise exception 'a note is shared with partners only when it is about a project' using errcode = '23514';
        end if;
        if not exists (select 1 from public.project_partners pp where pp.project_id = v_note.project_id and pp.partner_id = new.partner_id) then
            raise exception 'that partner does not take part in the note''s project' using errcode = '23514';
        end if;
    end if;
    return new;
end
$$;

-- The change history keeps the fact, never the content: who changed a note, when, whether it is shared.
-- (The generic trigger copies whole rows, which admins read, and files a row under its producer.)
create function private.audit_note_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    c_hidden constant text[] := array['title', 'body', 'producer_id', 'farm_id', 'project_id'];
    v_old jsonb;
    v_new jsonb;
    v_row jsonb;
    v_changed text[];
begin
    if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old) - c_hidden; end if;
    if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new) - c_hidden; end if;
    v_row := coalesce(v_new, v_old);

    if tg_op = 'UPDATE' then
        select coalesce(array_agg(n.key order by n.key), '{}') into v_changed
        from jsonb_each(to_jsonb(new)) as n
        where n.key <> 'updated_at' and n.value is distinct from to_jsonb(old) -> n.key;
        if cardinality(v_changed) = 0 then
            return null;
        end if;
        -- Which fields changed is kept; what they held is not.
        v_changed := array(select k from unnest(v_changed) k where not k = any (c_hidden)) || array(select 'content' where v_changed && c_hidden);
    end if;

    insert into public.audit_log (organization_id, producer_id, table_name, record_id, action, changed_fields, old_data, new_data, actor_id, actor_email)
    values ((v_row ->> 'organization_id')::uuid, null, tg_table_name, (v_row ->> 'id')::uuid, lower(tg_op), v_changed, v_old, v_new,
            auth.uid(), nullif(auth.jwt() ->> 'email', ''));
    return null;
end
$$;

revoke all on function private.prepare_note(), private.check_note_link(), private.note_shares_follow_link(),
    private.prepare_note_share(), private.audit_note_change() from public;

create trigger notes_prepare before insert or update of title, body on public.notes
    for each row execute function private.prepare_note();
create trigger notes_check_link before insert or update of producer_id, farm_id, project_id on public.notes
    for each row execute function private.check_note_link();
create trigger notes_stamp before insert on public.notes
    for each row execute function private.stamp_created_by();
create trigger notes_touch before update on public.notes
    for each row execute function private.touch_updated_at();
create trigger notes_follow_link after update of project_id on public.notes
    for each row when (old.project_id is distinct from new.project_id)
    execute function private.note_shares_follow_link();
create trigger notes_audit after insert or update or delete on public.notes
    for each row execute function private.audit_note_change();

create trigger note_shares_prepare before insert on public.note_shares
    for each row execute function private.prepare_note_share();
create trigger note_shares_audit after insert or delete on public.note_shares
    for each row execute function private.audit_note_change();

select private.require_mfa_on('public.notes');
select private.require_mfa_on('public.note_shares');
