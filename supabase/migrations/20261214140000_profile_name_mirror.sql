-- A person edits their own name (Paramètres → Mon compte).
--
-- profiles.full_name was already theirs to change (column grant, self-only
-- policy); nothing carried the change to the account. The e-mail templates
-- (supabase/templates) read the name from the account's user metadata
-- (auth.users.raw_user_meta_data), which until now only the account's creation
-- filled, so a password e-mail would still greet someone by their old name.
--
-- The profile's name is the master, as its language already is
-- (20261130150000, profiles_mirror_locale): whoever changes it (the person, an
-- admin through the console) the account follows. A name emptied is removed
-- from the metadata (the templates then say "Bonjour," alone).
--
-- Checked by supabase/tests/038_notes.sql.

create function private.mirror_profile_full_name() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    update auth.users u
    set raw_user_meta_data = case
            when new.full_name is null then coalesce(u.raw_user_meta_data, '{}'::jsonb) - 'full_name'
            else jsonb_set(coalesce(u.raw_user_meta_data, '{}'::jsonb), '{full_name}', to_jsonb(new.full_name))
        end
    where u.id = new.id and (u.raw_user_meta_data ->> 'full_name') is distinct from new.full_name;
    return null;
end
$$;

revoke all on function private.mirror_profile_full_name() from public;

create trigger profiles_mirror_full_name
    after update of full_name on public.profiles
    for each row when (old.full_name is distinct from new.full_name)
    execute function private.mirror_profile_full_name();

-- A name is kept without its outer spaces, and a blank one is none (the app then shows the e-mail address).
create function private.prepare_profile_name() returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.full_name := nullif(btrim(new.full_name), '');
    return new;
end
$$;

create trigger profiles_prepare_name before update of full_name on public.profiles
    for each row execute function private.prepare_profile_name();
