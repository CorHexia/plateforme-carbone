-- Invitations by e-mail.
--
-- Until now an admin gave a new colleague (or a partner's user) a temporary
-- password, and no e-mail left the platform. With a mail service behind
-- Supabase Auth, the usual way becomes an invitation: the account is created
-- without a password, the person receives a link and chooses their own. A
-- temporary password stays possible (someone whose mail is blocked or slow).
--
-- Nothing here sends mail: Supabase Auth does, when the app asks for the
-- "choose a password" e-mail right after the account is created (the same
-- e-mail as "forgot password"). What the database adds is what that e-mail
-- needs to read as an invitation, kept on the account (auth.users'
-- user metadata, which the e-mail templates can read, supabase/templates):
--
--     invitation   'team' or 'partner'
--     invited_by   who added the person (not set from the operators' console)
--     invited_to   the organization
--     invited_for  the partner the person represents
--     locale       the language of the person's e-mails: their profile's
--
-- The note is removed as soon as the account has a password: later e-mails
-- are plain "forgot password" ones.

-- The note ------------------------------------------------------------------------------------------

-- For an account that has no password yet (it does nothing otherwise). The person starts in
-- the language of whoever invites them, in the app and in their e-mails.
create function private.note_invitation(p_user_id uuid, p_organization_id uuid, p_partner_id uuid, p_by text) returns void
language plpgsql
set search_path = ''
as $$
begin
    if not exists (select 1 from auth.users u where u.id = p_user_id and coalesce(u.encrypted_password, '') = '') then
        return;
    end if;

    update public.profiles p
    set locale = inviter.locale
    from public.profiles inviter
    where p.id = p_user_id and inviter.id = auth.uid() and p.locale is distinct from inviter.locale;

    update auth.users u
    set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) - 'invited_by' - 'invited_for'
            || jsonb_strip_nulls(jsonb_build_object(
                'invitation', case when p_partner_id is null then 'team' else 'partner' end,
                'invited_by', nullif(left(btrim(coalesce(p_by, '')), 80), ''),
                'invited_to', (select left(o.name, 120) from public.organizations o where o.id = p_organization_id),
                'invited_for', (select left(pa.name, 120) from public.partners pa where pa.id = p_partner_id))),
        updated_at = now()
    where u.id = p_user_id;
end
$$;

revoke all on function private.note_invitation(uuid, uuid, uuid, text) from public;

-- Gone with the first password, whoever sets it (the person from the link, an admin's
-- temporary password). Runs inside Supabase Auth's own update: it only edits the row at hand.
create function private.close_invitation() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if coalesce(new.encrypted_password, '') <> '' and new.raw_user_meta_data ? 'invitation' then
        new.raw_user_meta_data := new.raw_user_meta_data - 'invitation' - 'invited_by' - 'invited_to' - 'invited_for';
    end if;
    return new;
end
$$;

create trigger on_auth_user_password_set
    before update of encrypted_password on auth.users
    for each row execute function private.close_invitation();

-- The language of a person's e-mails is their profile's -----------------------------------------------

create function private.mirror_profile_locale() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    update auth.users u
    set raw_user_meta_data = jsonb_set(coalesce(u.raw_user_meta_data, '{}'::jsonb), '{locale}', to_jsonb(new.locale))
    where u.id = new.id and (u.raw_user_meta_data ->> 'locale') is distinct from new.locale;
    return null;
end
$$;

create trigger profiles_mirror_locale
    after insert or update of locale on public.profiles
    for each row execute function private.mirror_profile_locale();

update auth.users u
set raw_user_meta_data = jsonb_set(coalesce(u.raw_user_meta_data, '{}'::jsonb), '{locale}', to_jsonb(p.locale))
from public.profiles p
where p.id = u.id and (u.raw_user_meta_data ->> 'locale') is distinct from p.locale;

-- add_member: a temporary password, or none (an invitation) --------------------------------------------
-- Patched where it stands. It now also answers needs_password: the account has no password
-- yet, so the app asks Supabase Auth for the e-mail.

do $$
declare
    v_definition text := pg_get_functiondef('privileged.add_member(uuid, text, text, text, text, uuid)'::regprocedure);
    v_step record;
begin
    for v_step in
        select * from (values
            (1, 'the temporary password''s check',
             $a$        perform private.check_temporary_password(p_temporary_password);
        v_user_id := gen_random_uuid();$a$,
             $a$        -- No temporary password: an invitation, the person chooses theirs from the e-mail's link.
        if p_temporary_password is not null then
            perform private.check_temporary_password(p_temporary_password);
        end if;
        v_user_id := gen_random_uuid();$a$),
            (2, 'the temporary password itself',
             $a$        perform private.set_temporary_password(v_user_id, p_temporary_password);
        v_created := true;$a$,
             $a$        if p_temporary_password is not null then
            perform private.set_temporary_password(v_user_id, p_temporary_password);
        end if;
        v_created := true;$a$),
            (3, 'its answer',
             $a$    return jsonb_build_object('user_id', v_user_id, 'created', v_created);$a$,
             $a$    -- Invited (no temporary password given): what the e-mail will say, for an account still without a password.
    if p_temporary_password is null then
        perform private.note_invitation(v_user_id, p_organization_id, p_partner_id, private.actor_name());
    end if;

    return jsonb_build_object(
        'user_id', v_user_id,
        'created', v_created,
        'needs_password', exists (select 1 from auth.users u where u.id = v_user_id and coalesce(u.encrypted_password, '') = '')
    );$a$)
        ) as steps (n, what, old, new)
        order by n
    loop
        if (length(v_definition) - length(replace(v_definition, v_step.old, ''))) <> length(v_step.old) then
            raise exception 'add_member: % not found exactly once', v_step.what;
        end if;
        v_definition := replace(v_definition, v_step.old, v_step.new);
    end loop;
    execute v_definition;
end
$$;

-- The operators' console: the same note for the people it invites by e-mail (no inviter named).
do $$
declare
    v_target record;
    v_definition text;
    v_patched text;
begin
    for v_target in
        select * from (values
            ('privileged.operator_add_member(uuid, text, text, text, text)'::regprocedure,
             $a$    perform private.log_operator('member.added', p_organization_id, v_account.o_user_id,$a$,
             $a$    if p_temporary_password is null then
        perform private.note_invitation(v_account.o_user_id, p_organization_id, null, null);
    end if;

$a$),
            ('privileged.operator_create_organization(text, text, text, text, text)'::regprocedure,
             $a$    perform private.log_operator('organization.created', v_organization_id, v_account.o_user_id,$a$,
             $a$    if p_temporary_password is null then
        perform private.note_invitation(v_account.o_user_id, v_organization_id, null, null);
    end if;

$a$)
        ) as targets (func, anchor, addition)
    loop
        v_definition := pg_get_functiondef(v_target.func);
        v_patched := replace(v_definition, v_target.anchor, v_target.addition || v_target.anchor);
        if v_patched = v_definition then
            raise exception '%: its journal line was not found', v_target.func;
        end if;
        execute v_patched;
    end loop;
end
$$;
