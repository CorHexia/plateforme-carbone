-- Invitations by e-mail (migration 20261130150000).
--
-- Pinned here:
--   * add_member without a temporary password creates an account that has no
--     password, answers needs_password, and notes on the account what the
--     e-mail says: team or partner, who invites, the organization, the partner;
--   * the invited person starts in the inviter's language, and a profile's
--     language is always the one of the account's e-mails;
--   * with a temporary password nothing changes: no note, needs_password false;
--   * the note goes with the first password, whoever sets it;
--   * an account that already has a password is added as before, untouched;
--     one still without a password gets the latest invitation's note;
--   * the operators' console notes its invitations too, without an inviter;
--   * who may add users is unchanged, and an operator's account is still refused.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organizations; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a3100000-0000-4000-8000-000000000001'
        when 'viewer'   then 'a3100000-0000-4000-8000-000000000002'
        when 'operator' then 'a3100000-0000-4000-8000-000000000003'
        when 'settled'  then 'a3100000-0000-4000-8000-000000000004'
        when 'org_a'    then 'b3100000-0000-4000-8000-000000000001'
        when 'org_b'    then 'b3100000-0000-4000-8000-000000000002'
        when 'P'        then 'e1310000-0000-4000-8000-000000000001'
    end::uuid
$$;

create function test.become(p_name text) returns void
language plpgsql security definer as $$
declare
    v_session uuid := gen_random_uuid();
begin
    insert into auth.sessions (id, user_id, created_at) values (v_session, test.id(p_name), now() - interval '1 minute');
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', 'aal2', 'session_id', v_session)::text,
        true
    );
end
$$;

-- An account as the owner sees it: its password ('' when none) and what is noted on it.
create function test.account(p_email text) returns jsonb
language sql stable security definer as $$
    select jsonb_build_object('password', coalesce(u.encrypted_password, ''), 'note', coalesce(u.raw_user_meta_data, '{}'::jsonb),
                              'profile_locale', p.locale,
                              'temporary', exists (select 1 from private.temporary_passwords t where t.user_id = u.id))
    from auth.users u left join public.profiles p on p.id = u.id
    where u.email = p_email
$$;

create function test.refusal(p_statement text) returns text
language plpgsql as $$
begin
    execute p_statement;
    return '';
exception when others then
    return sqlstate || ' ' || sqlerrm;
end
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', 'hash-of-' || u.name, now(), '{}', jsonb_build_object('full_name', u.full_name), now(), now()
from (values ('admin', 'Camille Roy'), ('viewer', 'Luc Tessier'), ('operator', 'Console'), ('settled', 'Déjà Là')) as u (name, full_name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Coop des Érables'), (test.id('org_b'), 'Autre organisation');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_b'), test.id('settled'), 'viewer');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie Boréale');
insert into private.operators (user_id) values (test.id('operator'));
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
values (gen_random_uuid(), test.id('operator'), 'phone', 'totp', 'verified', now(), now(), 'SECRET');

-- The language of a person's e-mails is their profile's.
do $$
begin
    assert (test.account('admin@example.com') -> 'note' ->> 'locale') = 'fr', 'a new account''s e-mails are not in its profile''s language';
    update public.profiles set locale = 'en' where id = test.id('admin');
    assert (test.account('admin@example.com') -> 'note' ->> 'locale') = 'en', 'a changed language did not reach the account';
    assert (test.account('admin@example.com') -> 'note' ->> 'full_name') = 'Camille Roy', 'the name noted on the account was lost';
    raise notice 'ok: an account''s e-mails follow its profile''s language';
end
$$;

-- An invitation: no temporary password -------------------------------------------------------------

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_added jsonb;
    v_account jsonb;
begin
    v_added := public.add_member(test.id('org_a'), 'Nouvelle@Example.com ', 'Nouvelle Collègue', 'advisor', null);
    assert (v_added ->> 'created')::boolean and (v_added ->> 'needs_password')::boolean, 'an invitation: ' || v_added::text;

    v_account := test.account('nouvelle@example.com');
    assert v_account ->> 'password' = '' and not (v_account ->> 'temporary')::boolean, 'the invited account has a password: ' || v_account::text;
    assert v_account -> 'note' = jsonb_build_object('full_name', 'Nouvelle Collègue', 'locale', 'en', 'invitation', 'team',
                                                    'invited_by', 'Camille Roy', 'invited_to', 'Coop des Érables'),
        'what the invitation says: ' || (v_account -> 'note')::text;
    assert v_account ->> 'profile_locale' = 'en', 'the person does not start in the inviter''s language';
    assert (select role || '/' || status from public.memberships where user_id = (v_added ->> 'user_id')::uuid) = 'advisor/active',
        'the membership';
    raise notice 'ok: a colleague invited without a password gets an account with none, and the invitation''s note';
end
$$;
do $$
declare
    v_added jsonb := public.add_member(test.id('org_a'), 'partenaire@example.com', 'Marie Côté', 'partner', null, test.id('P'));
    v_note jsonb := test.account('partenaire@example.com') -> 'note';
begin
    assert (v_added ->> 'needs_password')::boolean and v_note ->> 'invitation' = 'partner' and v_note ->> 'invited_for' = 'Laiterie Boréale'
       and v_note ->> 'invited_by' = 'Camille Roy' and v_note ->> 'invited_to' = 'Coop des Érables', 'a partner''s user: ' || v_note::text;
    raise notice 'ok: a partner''s user is invited for its partner';
end
$$;

-- A temporary password: as before.
do $$
declare
    v_added jsonb := public.add_member(test.id('org_a'), 'temporaire@example.com', 'Avec Temporaire', 'viewer', 'Grange-4821-7365-Verger');
    v_account jsonb := test.account('temporaire@example.com');
begin
    assert (v_added ->> 'created')::boolean and not (v_added ->> 'needs_password')::boolean, 'with a temporary password: ' || v_added::text;
    assert v_account ->> 'password' <> '' and (v_account ->> 'temporary')::boolean and not (v_account -> 'note') ? 'invitation',
        'a temporary password leaves no invitation: ' || v_account::text;
    raise notice 'ok: with a temporary password nothing changes, and nothing is noted';
end
$$;

-- An account that already has its password, added here: untouched, and no e-mail to send.
do $$
declare
    v_added jsonb := public.add_member(test.id('org_a'), 'settled@example.com', null, 'viewer', null);
    v_account jsonb := test.account('settled@example.com');
begin
    assert not (v_added ->> 'created')::boolean and not (v_added ->> 'needs_password')::boolean, 'an existing account: ' || v_added::text;
    assert v_account ->> 'password' = 'hash-of-settled' and not (v_account -> 'note') ? 'invitation', 'an existing account was changed: ' || v_account::text;
    raise notice 'ok: an account that has its password is added as before, with nothing to send';
end
$$;
reset role;

-- The same person invited again before choosing a password: the latest invitation's note.
update public.profiles set full_name = 'Camille R.' where id = test.id('admin');
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_added jsonb := public.add_member(test.id('org_a'), 'nouvelle@example.com', null, 'manager', null);
begin
    assert not (v_added ->> 'created')::boolean and (v_added ->> 'needs_password')::boolean, 'invited again: ' || v_added::text;
    assert (test.account('nouvelle@example.com') -> 'note' ->> 'invited_by') = 'Camille R.', 'the note is not the latest invitation''s';
    raise notice 'ok: invited again before choosing a password, the account still needs one and the note is refreshed';
end
$$;
reset role;

-- The first password closes the invitation -----------------------------------------------------------

-- Supabase Auth writes the hash when the person chooses a password from the link.
update auth.users set encrypted_password = 'her-own-password-hash' where email = 'nouvelle@example.com';
-- An admin's temporary password does the same for the partner's user.
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    perform public.reset_member_password(test.id('org_a'), (select id from public.profiles where email = 'partenaire@example.com'), 'Verger-1234-5678-Silo');
end
$$;
reset role;
do $$
declare
    v_note jsonb := test.account('nouvelle@example.com') -> 'note';
begin
    assert v_note = jsonb_build_object('full_name', 'Nouvelle Collègue', 'locale', 'en'), 'after the first password: ' || v_note::text;
    assert not (test.account('partenaire@example.com') -> 'note') ? 'invitation', 'a temporary password left the invitation open';
    raise notice 'ok: the note goes with the first password; the name and the language stay';
end
$$;

-- The operators' console --------------------------------------------------------------------------------
-- It works in the installation's organization (20261214100000): here, A.

do $$ begin perform set_config('plateforme.test_organization', test.id('org_a')::text, true); end $$;
do $$ begin perform test.become('operator'); end $$;
set local role authenticated;
do $$
declare
    v_note jsonb;
begin
    perform public.operator_add_member('console.invite@example.com', 'Par La Console', 'admin');
    v_note := test.account('console.invite@example.com') -> 'note';
    assert v_note ->> 'invitation' = 'team' and v_note ->> 'invited_to' = 'Coop des Érables' and not v_note ? 'invited_by',
        'invited from the console: ' || v_note::text;

    perform public.operator_add_member('console.temp@example.com', 'Avec Temporaire', 'viewer', 'Grange-4821-7365-Verger');
    assert not (test.account('console.temp@example.com') -> 'note') ? 'invitation', 'the console''s temporary password left a note';
    raise notice 'ok: the console notes its invitations too, without naming an inviter';
end
$$;
reset role;

-- Who may invite is unchanged --------------------------------------------------------------------------

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal(format($q$select public.add_member(%L, 'intrus@example.com', 'Intrus', 'admin', null)$q$, test.id('org_a'))) = '42501 not allowed',
        'a viewer invited someone';
end
$$;
reset role;
do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal(format($q$select public.add_member(%L, 'operator@example.com', null, 'viewer', null)$q$, test.id('org_a'))) = '42501 OPERATOR_ACCOUNT',
        'an operator''s account was invited';
    assert test.refusal(format($q$select public.add_member(%L, 'pas-une-adresse', null, 'viewer', null)$q$, test.id('org_a'))) like '22023 %',
        'an invalid address was invited';
    raise notice 'ok: only those who manage users invite, and an operator''s account is still refused';
end
$$;
reset role;

rollback;
