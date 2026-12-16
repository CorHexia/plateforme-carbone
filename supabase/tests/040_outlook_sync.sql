-- Outlook calendar sync, stages 1 and 2 (migrations 20261214160000 and 20261214161000, docs/outlook-sync.md).
--
-- Pinned here:
--   * off by default; only an active operator with the code switches it on, and the console's
--     journal keeps the change; switched off, no link can be made and nothing is queued;
--   * the tokens, copies, queue and link attempts are closed to every API role; the function's own
--     database functions (outlook_worker_*) are refused to signed-in users and visitors;
--   * a member reads their own link only and changes only the types they keep out;
--   * team members link (viewers too), partner users and disabled members do not; a link attempt
--     is the person's own, spent once, ten minutes at most;
--   * a link queues the person's meetings in the window (those they take part in, or created with no
--     participants), not the others'; what a copy should be follows the meeting (edits, types kept
--     out, cancelled, a participant removed, a meeting deleted), with "few details" sending neither
--     location, description nor producer;
--   * a job queued again while the function worked on it stays queued; two runs never hold one link;
--   * a refused token puts the link on "reconnect" and tells the person; unlinking removes the copies
--     first (or at once, keeping them); leaving the team closes the link; switching off ends them all;
--   * stage 2: a linked calendar with copies is read every five minutes; an edit read in Outlook is
--     applied as the person (their rights, their name in the history, marked as from Outlook), refused
--     and put back for a viewer, retried when the meeting changed meanwhile; an Outlook value lost to
--     a platform change is kept in the history and the person is told; a copy deleted in Outlook is
--     withdrawn (not sent again) until the person puts it back, and forgotten once no longer meant.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;
-- These checks build their own organization; the database holds one otherwise (20261214100000).
set local plateforme.allow_extra_organizations = on;

create schema test;
grant usage on schema test to authenticated, anon, service_role;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'operator' then 'a4000000-0000-4000-8000-000000000001'
        when 'admin'    then 'a4000000-0000-4000-8000-000000000002'
        when 'adv'      then 'a4000000-0000-4000-8000-000000000003'
        when 'adv2'     then 'a4000000-0000-4000-8000-000000000004'
        when 'viewer'   then 'a4000000-0000-4000-8000-000000000005'
        when 'puser'    then 'a4000000-0000-4000-8000-000000000006'
        when 'gone'     then 'a4000000-0000-4000-8000-000000000007'
        when 'org_a'    then 'b4000000-0000-4000-8000-000000000001'
        when 'P'        then 'c4000000-0000-4000-8000-000000000001'
        when 'p1'       then 'd4000000-0000-4000-8000-000000000001'
        when 'e_mine'   then 'e4000000-0000-4000-8000-000000000001'
        when 'e_solo'   then 'e4000000-0000-4000-8000-000000000002'
        when 'e_other'  then 'e4000000-0000-4000-8000-000000000003'
        when 'e_far'    then 'e4000000-0000-4000-8000-000000000004'
        when 'e_old'    then 'e4000000-0000-4000-8000-000000000005'
        when 'e_oof'    then 'e4000000-0000-4000-8000-000000000006'
        when 'e_view'   then 'e4000000-0000-4000-8000-000000000007'
    end::uuid
$$;

-- The token the API would carry, with a live session row: password and code (aal2), or the password alone.
create function test.become(p_name text, p_aal text default 'aal2') returns void
language plpgsql security definer as $$
declare
    v_session uuid := gen_random_uuid();
begin
    insert into auth.sessions (id, user_id, created_at) values (v_session, test.id(p_name), now() - interval '1 minute');
    perform set_config(
        'request.jwt.claims',
        json_build_object('sub', test.id(p_name), 'role', 'authenticated', 'email', p_name || '@example.com',
                          'aal', p_aal, 'session_id', v_session)::text,
        true
    );
end
$$;

-- The function's key: no user.
create function test.as_function() returns void
language sql as $$
    select set_config('request.jwt.claims', '{"role": "service_role"}', true)
$$;

-- What the tables hold, read as their owner.
create function test.peek(p_query text) returns text
language plpgsql security definer as $$
declare
    v_result text;
begin
    execute p_query into v_result;
    return v_result;
end
$$;

-- The error a statement raises ('' when it raises none), run with the caller's rights.
create function test.refusal(p_statement text) returns text
language plpgsql as $$
begin
    execute p_statement;
    return '';
exception when others then
    return sqlstate || ' ' || sqlerrm;
end
$$;

-- The queue's pairs for one person, as 'event name' list.
create function test.queued(p_user text) returns text
language plpgsql security definer as $$
declare
    v_result text;
begin
    select coalesce(string_agg(n.name, ',' order by n.name), '') into v_result
    from private.outlook_outbox o
    join public.outlook_links l on l.id = o.link_id
    cross join lateral (select x.name from unnest(array['e_mine', 'e_solo', 'e_other', 'e_far', 'e_old', 'e_oof']) as x (name)
                        where test.id(x.name) = o.event_id) n
    where l.user_id = test.id(p_user);
    return v_result;
end
$$;

create function test.link_of(p_user text) returns uuid
language sql security definer as $$
    select l.id from public.outlook_links l where l.user_id = test.id(p_user)
$$;

create function test.generation(p_user text, p_event text) returns bigint
language sql security definer as $$
    select o.generation from private.outlook_outbox o where o.link_id = test.link_of(p_user) and o.event_id = test.id(p_event)
$$;

grant execute on all functions in schema test to authenticated, anon, service_role;

-- What the installation has now (compared with, not assumed; it all rolls back).
create table test.before as select enabled, details, time_zone from private.outlook_settings;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', 'hash-of-' || u.name, now(), '{}', jsonb_build_object('full_name', initcap(u.name)), now(), now()
from unnest(array['operator', 'admin', 'adv', 'adv2', 'viewer', 'puser', 'gone']) as u (name);

insert into public.organizations (id, name) values (test.id('org_a'), 'Test org A');
insert into public.partners (id, organization_id, name) values (test.id('P'), test.id('org_a'), 'Laiterie P');
insert into public.memberships (organization_id, user_id, role) values
    (test.id('org_a'), test.id('admin'), 'admin'),
    (test.id('org_a'), test.id('adv'), 'advisor'),
    (test.id('org_a'), test.id('adv2'), 'advisor'),
    (test.id('org_a'), test.id('viewer'), 'viewer'),
    (test.id('org_a'), test.id('gone'), 'advisor');
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.id('org_a'), test.id('puser'), 'partner', test.id('P'));
update public.memberships set status = 'disabled' where user_id = test.id('gone');
insert into private.operators (user_id) values (test.id('operator'));
insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.id('org_a'), 'individual', 'Daniel', 'Lait');

-- The meetings, made by adv on the platform. e_mine: adv and adv2 take part; e_solo: adv's, nobody
-- invited; e_other: adv2 alone; e_far: adv's, in two years; e_old: adv's, two months ago; e_oof: adv away.
-- Written as the owner (the ids are fixed) with adv's token, so adv is their creator.
do $$ begin perform test.become('adv'); end $$;
insert into public.calendar_events (id, organization_id, title, event_type, starts_at, ends_at, producer_id, location, description) values
    (test.id('e_mine'), test.id('org_a'), 'Visite Daniel', 'farm_visit', now() + interval '2 days', now() + interval '2 days 1 hour',
     test.id('p1'), '12 rang du Lait', 'Apporter le bilan'),
    (test.id('e_solo'), test.id('org_a'), 'Saisie', 'data_collection', now() + interval '3 days', now() + interval '3 days 1 hour', null, null, null),
    (test.id('e_other'), test.id('org_a'), 'Pour adv2', 'internal', now() + interval '4 days', now() + interval '4 days 1 hour', null, null, null),
    (test.id('e_far'), test.id('org_a'), 'Lointain', 'internal', now() + interval '2 years', now() + interval '2 years 1 hour', null, null, null),
    (test.id('e_old'), test.id('org_a'), 'Ancien', 'internal', now() - interval '60 days', now() - interval '60 days' + interval '1 hour', null, null, null),
    (test.id('e_oof'), test.id('org_a'), 'Congé', 'out_of_office', now() + interval '5 days', now() + interval '6 days', null, null, null);
insert into public.calendar_event_members (event_id, user_id) values
    (test.id('e_mine'), test.id('adv')), (test.id('e_mine'), test.id('adv2')),
    (test.id('e_other'), test.id('adv2')),
    (test.id('e_far'), test.id('adv')), (test.id('e_old'), test.id('adv')), (test.id('e_oof'), test.id('adv'));

-- Off by default, and closed -----------------------------------------------------------------------

do $$
begin
    assert test.peek($q$select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                        where d.adrelid = 'private.outlook_settings'::regclass and a.attname = 'enabled'$q$) = 'false', 'off by default';
    assert test.peek('select count(*) from private.outlook_settings') = '1', 'one row of settings';
    assert test.peek('select count(*) from private.outlook_outbox') = '0', 'nothing queued while off, whatever the calendar does';
    raise notice 'ok: off by default; meetings made while it is off queue nothing';
end
$$;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_table text;
    v_function text;
begin
    foreach v_table in array array['private.outlook_settings', 'private.outlook_tokens', 'private.outlook_copies',
                                   'private.outlook_outbox', 'private.outlook_auth_states', 'private.outlook_delta'] loop
        assert test.refusal('select count(*) from ' || v_table) like '42501 %', 'a signed-in member reads ' || v_table;
    end loop;
    foreach v_function in array array[
        'public.outlook_worker_settings()', 'public.outlook_worker_claim()',
        $f$public.outlook_worker_save_link('a4000000-0000-4000-8000-000000000002', 'b4000000-0000-4000-8000-000000000001', 'x@example.com', 'x')$f$,
        $f$public.outlook_worker_plan(gen_random_uuid(), gen_random_uuid())$f$,
        $f$public.outlook_worker_done(gen_random_uuid(), gen_random_uuid(), 1)$f$,
        $f$public.outlook_worker_skip(gen_random_uuid(), gen_random_uuid(), 1)$f$,
        $f$public.outlook_worker_failed(gen_random_uuid(), gen_random_uuid(), 1, 'x')$f$,
        $f$public.outlook_worker_link_refused(gen_random_uuid(), 'x')$f$,
        $f$public.outlook_worker_store_tokens(gen_random_uuid(), 'x')$f$,
        $f$public.outlook_worker_release(gen_random_uuid())$f$,
        $f$public.outlook_worker_copies(gen_random_uuid())$f$,
        $f$public.outlook_worker_withdrawn(gen_random_uuid(), gen_random_uuid())$f$,
        $f$public.outlook_worker_polled(gen_random_uuid(), null, null, null)$f$,
        $f$public.outlook_worker_apply(gen_random_uuid(), gen_random_uuid(), now(), 'k', '{}', '{}', '{}', false)$f$] loop
        assert test.refusal('select ' || v_function) like '42501 %', 'a signed-in member calls ' || v_function;
    end loop;
    assert (public.outlook_my_link() ->> 'enabled')::boolean = false, 'the person reads that it is off';
    assert test.refusal($q$select public.outlook_begin_link(repeat('a', 64), repeat('b', 43))$q$) = '42501 OUTLOOK_DISABLED', 'no link while off';
    assert test.refusal('select public.operator_set_outlook(true, ''full'', ''America/Toronto'')') = '42501 OPERATOR_REQUIRED', 'an admin of the team';
    raise notice 'ok: tokens, copies, queue and link attempts closed to members; the function''s own calls refused; no link while off';
end
$$;
reset role;

set local role anon;
do $$
begin
    assert test.refusal('select public.outlook_my_link()') like '42501 %', 'a visitor';
    assert test.refusal('select public.outlook_worker_claim()') like '42501 %', 'a visitor calls the function''s own';
    assert test.refusal('select count(*) from public.outlook_links') like '42501 %', 'a visitor reads links';
    raise notice 'ok: a visitor without an account gets nothing';
end
$$;
reset role;

-- The operator switches it on --------------------------------------------------------------------------

do $$ begin perform test.become('operator', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal('select public.operator_set_outlook(true, ''full'', ''America/Toronto'')') = '42501 MFA_REQUIRED', 'password alone';
    raise notice 'ok: an operator without the code is refused';
end
$$;
reset role;

do $$ begin perform test.become('operator'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
begin
    assert test.refusal('select public.operator_set_outlook(true, ''some'', ''America/Toronto'')') = '22023 invalid details', 'details';
    assert test.refusal('select public.operator_set_outlook(true, ''full'', ''Europe/Paris'')') = '22023 invalid time zone', 'time zone';
    v_result := public.operator_set_outlook(true, 'full', 'America/Toronto');
    assert (v_result ->> 'enabled')::boolean and v_result ->> 'time_zone' = 'America/Toronto', 'on: ' || v_result::text;
    assert jsonb_array_length(v_result -> 'links') = 0, 'no link yet';
    raise notice 'ok: an operator with the code switches it on; unknown details or time zones are refused';
end
$$;
reset role;

do $$
begin
    assert test.peek($q$select (details -> 'outlook' -> 'enabled')::text from private.operator_log
                        where action = 'settings.updated' and actor_id = 'a4000000-0000-4000-8000-000000000001' order by created_at desc, id desc limit 1$q$)
        = format('[%s, true]', (select enabled from test.before)::text), 'the journal keeps before → after';
    raise notice 'ok: the console''s journal keeps the switch';
end
$$;

-- Who may link, and the link attempt ------------------------------------------------------------------

do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert (public.outlook_my_link() ->> 'allowed')::boolean = false, 'a partner user is not offered it';
    assert test.refusal($q$select public.outlook_begin_link(repeat('a', 64), repeat('b', 43))$q$) = '42501 OUTLOOK_NOT_ALLOWED', 'a partner user';
    raise notice 'ok: a partner user cannot link';
end
$$;
reset role;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
begin
    assert (public.outlook_my_link() ->> 'allowed')::boolean, 'a viewer may';
    perform public.outlook_begin_link(repeat('c', 64), repeat('v', 43));
    raise notice 'ok: a viewer may link';
end
$$;
reset role;

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
begin
    assert test.refusal($q$select public.outlook_begin_link('not-a-hash', repeat('b', 43))$q$) = '22023 invalid state', 'a malformed state';
    assert test.refusal($q$select public.outlook_begin_link(repeat('a', 64), 'short')$q$) = '22023 invalid state', 'a malformed verifier';
    perform public.outlook_begin_link(repeat('a', 64), repeat('b', 43));
    -- Somebody else's attempt is not adv's to finish.
    assert test.refusal($q$select public.outlook_finish_link(repeat('c', 64))$q$) = '42501 OUTLOOK_STATE_INVALID', 'the viewer''s state';
    v_result := public.outlook_finish_link(repeat('a', 64));
    assert v_result ->> 'user_id' = test.id('adv')::text and v_result ->> 'code_verifier' = repeat('b', 43), 'finished: ' || v_result::text;
    assert test.refusal($q$select public.outlook_finish_link(repeat('a', 64))$q$) = '42501 OUTLOOK_STATE_INVALID', 'spent once';
    perform public.outlook_begin_link(repeat('d', 64), repeat('b', 43));
    raise notice 'ok: a link attempt is the person''s own and is spent once';
end
$$;
reset role;

update private.outlook_auth_states set expires_at = now() - interval '1 second' where state_hash = repeat('d', 64);
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal($q$select public.outlook_finish_link(repeat('d', 64))$q$) = '42501 OUTLOOK_STATE_INVALID', 'expired';
    raise notice 'ok: an attempt older than ten minutes is refused';
end
$$;
reset role;

-- The function saves the links; the person's meetings are queued --------------------------------------

set local role service_role;
do $$
begin
    perform test.as_function();
    assert test.refusal($f$select public.outlook_worker_save_link('a4000000-0000-4000-8000-000000000006', 'b4000000-0000-4000-8000-000000000001', 'p@example.com', 'x')$f$)
        = '42501 OUTLOOK_NOT_ALLOWED', 'not for a partner user, even from the function';
    perform public.outlook_worker_save_link(test.id('adv'), test.id('org_a'), 'adv@ferme.example', 'sealed-adv');
    perform public.outlook_worker_save_link(test.id('adv2'), test.id('org_a'), 'adv2@ferme.example', 'sealed-adv2');
    assert test.queued('adv') = 'e_mine,e_oof,e_solo', 'adv: their meetings in the window: ' || test.queued('adv');
    assert test.queued('adv2') = 'e_mine,e_other', 'adv2: theirs: ' || test.queued('adv2');
    raise notice 'ok: a link queues the person''s meetings in the window, not the others'' nor those out of it';
end
$$;
reset role;

do $$
begin
    assert test.peek($q$select actor_id::text from public.audit_log where table_name = 'outlook_links' and action = 'insert'
                        and new_data ->> 'user_id' = 'a4000000-0000-4000-8000-000000000003'$q$) = test.id('adv')::text,
        'the history names who linked';
    raise notice 'ok: the history names the person who linked';
end
$$;

-- The person's view of their link ---------------------------------------------------------------------

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
declare
    v_link jsonb := public.outlook_my_link() -> 'link';
begin
    assert v_link ->> 'account_email' = 'adv@ferme.example' and v_link ->> 'status' = 'active', 'adv reads their link: ' || v_link::text;
    assert (v_link ->> 'pending')::integer = 3, 'and what is left to do';
    assert (select count(*) from public.outlook_links) = 1, 'adv sees their own link only';
    assert test.refusal('update public.outlook_links set status = ''reconnect''') like '42501 %', 'not the status';
    assert test.refusal('update public.outlook_links set account_email = ''x@example.com''') like '42501 %', 'nor the address';
    raise notice 'ok: a member reads their own link only, and cannot change its status or address';
end
$$;
reset role;

do $$ begin perform test.become('adv', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal('select public.outlook_my_link()') = '42501 MFA_REQUIRED', 'password alone';
    assert (select count(*) from public.outlook_links) = 0, 'and no row';
    raise notice 'ok: without the code, the link is not shown';
end
$$;
reset role;

-- What a copy should be ------------------------------------------------------------------------------------

set local role service_role;
do $$
declare
    v_plan jsonb;
    v_claim jsonb;
    v_link uuid := test.link_of('adv');
begin
    perform test.as_function();
    v_plan := public.outlook_worker_plan(v_link, test.id('e_mine'));
    assert v_plan ->> 'action' = 'upsert' and v_plan ->> 'outlook_id' is null, 'a new copy: ' || v_plan::text;
    assert v_plan -> 'event' ->> 'title' = 'Visite Daniel' and v_plan -> 'event' ->> 'location' = '12 rang du Lait'
       and v_plan -> 'event' ->> 'producer' = 'Daniel Lait' and v_plan -> 'event' ->> 'type_name' is not null
       and v_plan -> 'event' ->> 'time_zone' = 'America/Toronto', 'what it shows: ' || v_plan::text;
    assert public.outlook_worker_plan(v_link, test.id('e_other')) ->> 'action' = 'none', 'not adv''s meeting';
    assert public.outlook_worker_plan(test.link_of('adv2'), test.id('e_solo')) ->> 'action' = 'none', 'adv''s own (no participant) is not adv2''s';

    -- One run holds adv's link; a second run gets nothing of it.
    v_claim := public.outlook_worker_claim();
    assert jsonb_array_length(v_claim) = 2, 'two links with work: ' || v_claim::text;
    assert (select count(*) from jsonb_array_elements(v_claim) c where c ->> 'sealed' in ('sealed-adv', 'sealed-adv2')) = 2, 'with their sealed tokens';
    assert public.outlook_worker_claim() = '[]'::jsonb, 'a second run finds both links held';

    -- The copy is made; the same meeting then needs nothing.
    perform public.outlook_worker_done(v_link, test.id('e_mine'), test.generation('adv', 'e_mine'), 'AAMk-mine', 'ck1', v_plan ->> 'hash');
    assert public.outlook_worker_plan(v_link, test.id('e_mine')) ->> 'action' = 'none', 'unchanged: nothing to send';
    assert test.queued('adv') = 'e_oof,e_solo', 'the job left the queue';
    v_plan := public.outlook_worker_plan(v_link, test.id('e_solo'));
    perform public.outlook_worker_done(v_link, test.id('e_solo'), test.generation('adv', 'e_solo'), 'AAMk-solo', 'ck1', v_plan ->> 'hash');
    v_plan := public.outlook_worker_plan(v_link, test.id('e_oof'));
    perform public.outlook_worker_done(v_link, test.id('e_oof'), test.generation('adv', 'e_oof'), 'AAMk-oof', 'ck1', v_plan ->> 'hash');
    v_plan := public.outlook_worker_plan(test.link_of('adv2'), test.id('e_mine'));
    perform public.outlook_worker_done(test.link_of('adv2'), test.id('e_mine'), test.generation('adv2', 'e_mine'), 'AAMk-mine2', 'ck1', v_plan ->> 'hash');
    perform public.outlook_worker_release(v_link);
    perform public.outlook_worker_release(test.link_of('adv2'));
    raise notice 'ok: a copy is planned with what it shows, made once, then left alone; two runs never hold one link';
end
$$;
reset role;

-- An edit on the platform queues the copies of both participants again, and changes the plan.
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
update public.calendar_events set title = 'Visite Daniel (déplacée)' where id = test.id('e_mine');
reset role;

set local role service_role;
do $$
declare
    v_plan jsonb;
    v_link uuid := test.link_of('adv');
    v_generation bigint;
begin
    perform test.as_function();
    assert test.queued('adv') = 'e_mine' and test.queued('adv2') = 'e_mine,e_other', 'both copies queued again: ' || test.queued('adv2');
    v_plan := public.outlook_worker_plan(v_link, test.id('e_mine'));
    assert v_plan ->> 'action' = 'upsert' and v_plan ->> 'outlook_id' = 'AAMk-mine'
       and v_plan -> 'event' ->> 'title' = 'Visite Daniel (déplacée)', 'the copy is updated: ' || v_plan::text;
    -- Queued again while the function works on it: done with the older generation leaves it queued.
    v_generation := test.generation('adv', 'e_mine');
    perform test.peek(format($q$select 1 from (select private.outlook_enqueue_event(%L)) x$q$, test.id('e_mine')));
    perform public.outlook_worker_done(v_link, test.id('e_mine'), v_generation, 'AAMk-mine', 'ck2', v_plan ->> 'hash');
    assert test.queued('adv') = 'e_mine', 'still queued after a newer change';
    raise notice 'ok: an edit queues every copy again; a job queued again meanwhile stays queued';
end
$$;
reset role;

-- Few details: neither location, description nor producer leave the platform.
update private.outlook_settings set details = 'few';
set local role service_role;
do $$
declare
    v_event jsonb;
begin
    perform test.as_function();
    v_event := public.outlook_worker_plan(test.link_of('adv'), test.id('e_mine')) -> 'event';
    assert v_event ->> 'title' is not null and v_event ->> 'starts_at' is not null, 'title and times';
    assert not (v_event ? 'location') and not (v_event ? 'description') and not (v_event ? 'producer')
       and not (v_event ? 'farm') and not (v_event ? 'type_name'), 'nothing else: ' || v_event::text;
    raise notice 'ok: with "few details" only the title, the times and the type''s code are sent';
end
$$;
reset role;
update private.outlook_settings set details = 'full';

-- Stage 2: edits made in Outlook ------------------------------------------------------------------------

-- e_view: adv's, with the viewer taking part. The viewer links too.
do $$ begin perform test.become('adv'); end $$;
insert into public.calendar_events (id, organization_id, title, event_type, starts_at, ends_at) values
    (test.id('e_view'), test.id('org_a'), 'Revue avec le lecteur', 'report_review', now() + interval '7 days', now() + interval '7 days 1 hour');
insert into public.calendar_event_members (event_id, user_id) values (test.id('e_view'), test.id('adv')), (test.id('e_view'), test.id('viewer'));

set local role service_role;
do $$
declare
    v_link uuid := test.link_of('adv');
    v_claim jsonb;
    v_entry jsonb;
begin
    perform test.as_function();
    perform public.outlook_worker_save_link(test.id('viewer'), test.id('org_a'), 'viewer@ferme.example', 'sealed-viewer');

    -- adv holds copies and was never read: the calendar is due, from the start of the window.
    v_claim := public.outlook_worker_claim();
    select c into v_entry from jsonb_array_elements(v_claim) c where c ->> 'link_id' = v_link::text;
    assert v_entry -> 'poll' ->> 'window_start' is not null and v_entry -> 'poll' -> 'delta_link' = 'null'::jsonb, 'adv''s calendar is read: ' || v_claim::text;
    select c into v_entry from jsonb_array_elements(v_claim) c where c ->> 'link_id' = test.link_of('viewer')::text;
    assert v_entry -> 'poll' = 'null'::jsonb, 'the viewer holds no copy yet: nothing to read';
    perform public.outlook_worker_release((c ->> 'link_id')::uuid) from jsonb_array_elements(v_claim) c;

    perform public.outlook_worker_polled(v_link, 'https://graph.example/delta?token=1', now() - interval '30 days', now() + interval '366 days');
    assert test.peek($q$select (next_poll_at > now() + interval '4 minutes')::text || ' ' || delta_link from private.outlook_delta d
                        join public.outlook_links l on l.id = d.link_id where l.user_id = 'a4000000-0000-4000-8000-000000000003'$q$)
        = 'true https://graph.example/delta?token=1', 'where to go on from, in five minutes';
    v_claim := public.outlook_worker_claim();
    select c into v_entry from jsonb_array_elements(v_claim) c where c ->> 'link_id' = v_link::text;
    assert v_entry -> 'poll' = 'null'::jsonb, 'read a moment ago: not again';
    perform public.outlook_worker_release((c ->> 'link_id')::uuid) from jsonb_array_elements(v_claim) c;
    raise notice 'ok: a linked calendar with copies is read, then not before five minutes';
end
$$;
reset role;

-- adv renames the meeting in Outlook: the platform takes it, as adv, marked as from Outlook.
set local role service_role;
do $$
declare
    v_link uuid := test.link_of('adv');
    v_plan jsonb;
    v_stale timestamptz;
begin
    perform test.as_function();
    v_plan := public.outlook_worker_plan(v_link, test.id('e_mine'));
    assert v_plan ->> 'updated_at' is not null and v_plan -> 'event' ->> 'title' = 'Visite Daniel (déplacée)', 'the merge''s base: ' || v_plan::text;
    v_stale := (v_plan ->> 'updated_at')::timestamptz;
    assert public.outlook_worker_apply(v_link, test.id('e_mine'), v_stale, 'ck3', '{"title": "Visite Daniel 11 h"}',
                                       '{}', '{"title": "Visite Daniel 11 h", "when": "w"}', false) = 'applied', 'applied';
    assert test.peek($q$select title from public.calendar_events where id = 'e4000000-0000-4000-8000-000000000001'$q$) = 'Visite Daniel 11 h', 'renamed';
    assert test.peek($q$select actor_id || ' ' || (new_data ->> 'origin') || ' ' || array_to_string(changed_fields, ',') from public.audit_log
                        where table_name = 'calendar_events' and record_id = 'e4000000-0000-4000-8000-000000000001' order by id desc limit 1$q$)
        = test.id('adv') || ' outlook title', 'the history names adv, from Outlook';
    assert test.peek($q$select change_key || ' ' || (snapshot ->> 'title') from private.outlook_copies
                        where event_id = 'e4000000-0000-4000-8000-000000000001' and outlook_id = 'AAMk-mine'$q$) = 'ck3 Visite Daniel 11 h', 'the copy''s agreed values';
    assert test.queued('adv2') like '%e_mine%', 'the other participant''s copy follows';

    -- Merged against a meeting that changed meanwhile: tried again. (One transaction here, so now()
    -- does not move: the merge's base is dated a second earlier.)
    assert public.outlook_worker_apply(v_link, test.id('e_mine'), v_stale - interval '1 second', 'ck3', '{"title": "Autre"}', '{}', '{}', false) = 'retry', 'retry';
    assert test.peek($q$select title from public.calendar_events where id = 'e4000000-0000-4000-8000-000000000001'$q$) = 'Visite Daniel 11 h', 'unchanged';
    raise notice 'ok: an Outlook edit is applied as the person, kept in the history as from Outlook, and reaches the other copies; a stale merge is retried';
end
$$;
reset role;

-- A clash: the platform keeps its time, Outlook's is in the history and adv is told; the copy goes back.
set local role service_role;
do $$
declare
    v_link uuid := test.link_of('adv');
    v_plan jsonb;
begin
    perform test.as_function();
    v_plan := public.outlook_worker_plan(v_link, test.id('e_mine'));
    assert public.outlook_worker_apply(v_link, test.id('e_mine'), (v_plan ->> 'updated_at')::timestamptz, 'ck4', '{}',
                                       '{"when": {"all_day": false, "starts_at": "2030-01-01T15:00:00Z", "ends_at": "2030-01-01T16:00:00Z"}}',
                                       '{"title": "Visite Daniel 11 h", "when": "w"}', true) = 'kept', 'kept';
    assert test.peek($q$select count(*) from public.notifications where user_id = 'a4000000-0000-4000-8000-000000000003' and kind = 'outlook_conflict'$q$) = '1',
        'adv is told';
    assert test.peek($q$select new_data -> 'outlook_lost' -> 'when' ->> 'starts_at' from public.audit_log
                        where table_name = 'calendar_events' and record_id = 'e4000000-0000-4000-8000-000000000001' order by id desc limit 1$q$)
        = '2030-01-01T15:00:00Z', 'the lost value is in the history';
    assert test.peek($q$select synced_hash || '|' || change_key from private.outlook_copies where outlook_id = 'AAMk-mine'$q$) = '|ck4', 'the copy is sent again';
    assert test.queued('adv') like '%e_mine%', 'queued';
    raise notice 'ok: on a clash the platform wins, the Outlook value goes to the history and the person is told';
end
$$;
reset role;

-- The viewer edits their copy: refused, put back, told; the meeting does not change.
set local role service_role;
do $$
declare
    v_link uuid := test.link_of('viewer');
    v_plan jsonb;
begin
    perform test.as_function();
    v_plan := public.outlook_worker_plan(v_link, test.id('e_view'));
    perform public.outlook_worker_done(v_link, test.id('e_view'), test.peek(format($q$select generation from private.outlook_outbox
                                       where link_id = %L and event_id = 'e4000000-0000-4000-8000-000000000007'$q$, v_link))::bigint,
                                       'AAMk-view', 'ck1', v_plan ->> 'hash', '{"title": "Revue avec le lecteur", "when": "w"}');
    assert public.outlook_worker_apply(v_link, test.id('e_view'), (v_plan ->> 'updated_at')::timestamptz, 'ck2', '{"title": "Changé par le lecteur"}',
                                       '{}', '{"title": "Changé par le lecteur", "when": "w"}', false) = 'refused', 'refused';
    assert test.peek($q$select title from public.calendar_events where id = 'e4000000-0000-4000-8000-000000000007'$q$) = 'Revue avec le lecteur', 'unchanged';
    assert test.peek($q$select count(*) from public.notifications where user_id = 'a4000000-0000-4000-8000-000000000005' and kind = 'outlook_refused'$q$) = '1',
        'the viewer is told';
    assert test.peek(format($q$select synced_hash || '|' || change_key || '|' || (snapshot ->> 'title') from private.outlook_copies
                               where link_id = %L and event_id = 'e4000000-0000-4000-8000-000000000007'$q$, v_link)) = '|ck2|Revue avec le lecteur',
        'the copy goes back to the agreed values';
    assert test.peek(format($q$select count(*) from private.outlook_outbox where link_id = %L and event_id = 'e4000000-0000-4000-8000-000000000007'$q$, v_link)) = '1',
        'queued to be put back';
    assert test.peek($q$select new_data ->> 'outcome' || ' ' || (new_data -> 'outlook_refused' ->> 'title') from public.audit_log
                        where table_name = 'calendar_events' and record_id = 'e4000000-0000-4000-8000-000000000007' order by id desc limit 1$q$)
        = 'refused Changé par le lecteur', 'the history keeps what was asked';
    raise notice 'ok: an Outlook edit by someone who may not change the meeting is refused, undone and told';
end
$$;
reset role;

-- adv deletes a copy in Outlook: withdrawn, not sent again; adv puts it back.
set local role service_role;
do $$
begin
    perform test.as_function();
    perform public.outlook_worker_withdrawn(test.link_of('adv'), test.id('e_solo'));
    assert public.outlook_worker_plan(test.link_of('adv'), test.id('e_solo')) = '{"action": "none", "withdrawn": true}'::jsonb, 'not sent again';
    assert (select c -> 'withdrawn' from jsonb_array_elements(public.outlook_worker_copies(test.link_of('adv'))) c
            where c ->> 'event_id' = test.id('e_solo')::text) = 'true'::jsonb, 'listed as withdrawn';
end
$$;
reset role;

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    assert (public.outlook_my_link() -> 'link' ->> 'withdrawn')::integer = 1, 'adv sees one withdrawn';
    assert public.outlook_restore_withdrawn() = 1, 'put back';
    assert (public.outlook_my_link() -> 'link' ->> 'withdrawn')::integer = 0, 'none left';
end
$$;
reset role;

do $$ begin perform test.become('adv', 'aal1'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal('select public.outlook_restore_withdrawn()') = '42501 MFA_REQUIRED', 'password alone';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal('select public.outlook_restore_withdrawn()') = 'P0002 OUTLOOK_NOT_LINKED', 'no link';
end
$$;
reset role;

set local role service_role;
do $$
declare
    v_link uuid := test.link_of('adv');
    v_plan jsonb;
begin
    perform test.as_function();
    v_plan := public.outlook_worker_plan(v_link, test.id('e_solo'));
    assert v_plan ->> 'action' = 'upsert' and v_plan ->> 'outlook_id' is null and test.queued('adv') like '%e_solo%', 'made again: ' || v_plan::text;
    perform public.outlook_worker_done(v_link, test.id('e_solo'), test.generation('adv', 'e_solo'), 'AAMk-solo2', 'ck1', v_plan ->> 'hash');

    -- The viewer's withdrawn copy, once the viewer no longer takes part: forgotten (nothing to remove).
    perform public.outlook_worker_withdrawn(test.link_of('viewer'), test.id('e_view'));
end
$$;
reset role;

delete from public.calendar_event_members where event_id = test.id('e_view') and user_id = test.id('viewer');

set local role service_role;
do $$
begin
    perform test.as_function();
    assert public.outlook_worker_plan(test.link_of('viewer'), test.id('e_view')) = '{"action": "forget"}'::jsonb, 'forgotten';
    raise notice 'ok: a copy deleted in Outlook is withdrawn, put back on request (with the code), and forgotten once no longer meant';
end
$$;
reset role;

-- Types kept out: the copy goes. The person changes them; it queues every meeting of the link.
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
update public.outlook_links set excluded_types = array['out_of_office'];
reset role;

set local role service_role;
do $$
begin
    perform test.as_function();
    assert test.queued('adv') = 'e_mine,e_oof,e_solo', 'every meeting of the link queued again: ' || test.queued('adv');
    assert public.outlook_worker_plan(test.link_of('adv'), test.id('e_oof')) = jsonb_build_object('action', 'delete', 'outlook_id', 'AAMk-oof'),
        'the copy of a type kept out goes';
    perform public.outlook_worker_done(test.link_of('adv'), test.id('e_oof'), test.generation('adv', 'e_oof'));
    assert test.peek($q$select count(*) from private.outlook_copies where event_id = 'e4000000-0000-4000-8000-000000000006'$q$) = '0', 'gone';
    raise notice 'ok: a type kept out removes its copies';
end
$$;
reset role;

-- Cancelled, a participant removed, a meeting deleted: the copies go.
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
update public.calendar_events set status = 'cancelled' where id = test.id('e_solo');
delete from public.calendar_event_members where event_id = test.id('e_mine') and user_id = test.id('adv2');
reset role;

set local role service_role;
do $$
begin
    perform test.as_function();
    assert public.outlook_worker_plan(test.link_of('adv'), test.id('e_solo')) ->> 'action' = 'delete', 'cancelled';
    assert public.outlook_worker_plan(test.link_of('adv2'), test.id('e_mine')) = jsonb_build_object('action', 'delete', 'outlook_id', 'AAMk-mine2'),
        'adv2 no longer takes part';
    perform public.outlook_worker_done(test.link_of('adv2'), test.id('e_mine'), test.generation('adv2', 'e_mine'));
end
$$;
reset role;

do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
delete from public.calendar_events where id = test.id('e_mine');
reset role;

set local role service_role;
do $$
begin
    perform test.as_function();
    assert test.queued('adv') like '%e_mine%', 'a deleted meeting''s copy is queued';
    assert public.outlook_worker_plan(test.link_of('adv'), test.id('e_mine')) = jsonb_build_object('action', 'delete', 'outlook_id', 'AAMk-mine'),
        'and goes';
    raise notice 'ok: cancelled, a participant removed or a meeting deleted: the copies go';
end
$$;
reset role;

-- Failures ----------------------------------------------------------------------------------------------

set local role service_role;
do $$
begin
    perform test.as_function();
    perform public.outlook_worker_failed(test.link_of('adv'), test.id('e_solo'), test.generation('adv', 'e_solo'), 'Graph 503', null);
    assert test.peek($q$select (due_at > now() + interval '20 seconds')::text from private.outlook_outbox
                        where event_id = 'e4000000-0000-4000-8000-000000000002'$q$) = 'true', 'the job waits';
    assert test.peek($q$select last_error from public.outlook_links where user_id = 'a4000000-0000-4000-8000-000000000003'$q$) = 'Graph 503',
        'the person sees why';

    perform public.outlook_worker_link_refused(test.link_of('adv2'), 'invalid_grant');
    assert test.peek($q$select status from public.outlook_links where user_id = 'a4000000-0000-4000-8000-000000000004'$q$) = 'reconnect', 'reconnect';
    assert test.peek($q$select count(*) from public.notifications where user_id = 'a4000000-0000-4000-8000-000000000004' and kind = 'outlook_reconnect'$q$) = '1',
        'and is told';
    raise notice 'ok: a failed job waits and says why; a refused token asks the person to link again, with a notification';
end
$$;
reset role;

-- Unlinking ------------------------------------------------------------------------------------------------

-- adv2 (reconnect: no working token) unlinks: the link goes at once.
do $$ begin perform test.become('adv2'); end $$;
set local role authenticated;
do $$
begin
    assert (public.outlook_disconnect(true) ->> 'closing')::boolean = false, 'nothing to remove with';
    assert (select count(*) from public.outlook_links) = 0, 'gone';
    assert test.refusal('select public.outlook_disconnect(true)') like 'P0002 OUTLOOK_NOT_LINKED', 'twice';
    raise notice 'ok: a link that cannot reach Outlook goes at once';
end
$$;
reset role;

do $$
begin
    assert test.peek($q$select count(*) from private.outlook_tokens t where not exists (select 1 from public.outlook_links l where l.id = t.link_id)$q$) = '0',
        'its tokens went with it';
end
$$;

-- adv unlinks, removing the copies: the link closes, every copy is planned for deletion, then it goes.
do $$ begin perform test.become('adv'); end $$;
set local role authenticated;
do $$
begin
    assert (public.outlook_disconnect(true) ->> 'closing')::boolean, 'closing';
    assert (public.outlook_my_link() -> 'link' ->> 'status') = 'closing', 'the person sees it closing';
end
$$;
reset role;

set local role service_role;
do $$
declare
    v_link uuid := test.link_of('adv');
    v_job record;
begin
    perform test.as_function();
    for v_job in select o.event_id, o.generation, c.event_id is not null as copied
                 from private.outlook_outbox o left join private.outlook_copies c on c.link_id = o.link_id and c.event_id = o.event_id
                 where o.link_id = v_link loop
        if v_job.copied then
            assert public.outlook_worker_plan(v_link, v_job.event_id) ->> 'action' = 'delete', 'every copy goes';
            perform public.outlook_worker_done(v_link, v_job.event_id, v_job.generation);
        else
            assert public.outlook_worker_plan(v_link, v_job.event_id) ->> 'action' = 'none', 'nothing else is sent';
            perform public.outlook_worker_skip(v_link, v_job.event_id, v_job.generation);
        end if;
    end loop;
    perform public.outlook_worker_release(v_link);
    assert test.link_of('adv') is null, 'then the link goes';
    raise notice 'ok: unlinking removes the copies first, then the link and its tokens';
end
$$;
reset role;

-- Leaving the team, switching off --------------------------------------------------------------------------

set local role service_role;
do $$
begin
    perform test.as_function();
    perform public.outlook_worker_save_link(test.id('viewer'), test.id('org_a'), 'viewer@ferme.example', 'sealed-viewer');
    perform public.outlook_worker_save_link(test.id('adv'), test.id('org_a'), 'adv@ferme.example', 'sealed-adv');
    insert into private.outlook_copies (link_id, event_id, outlook_id, synced_hash) values (test.link_of('adv'), test.id('e_solo'), 'AAMk-solo', 'x');
end
$$;
reset role;

update public.memberships set status = 'disabled' where user_id = test.id('adv');
do $$
begin
    assert test.peek($q$select status from public.outlook_links where user_id = 'a4000000-0000-4000-8000-000000000003'$q$) = 'closing',
        'a disabled member''s link closes';
    raise notice 'ok: a member who leaves the team loses their link (copies removed first)';
end
$$;

do $$ begin perform test.become('operator'); end $$;
set local role authenticated;
do $$
declare
    v_result jsonb;
begin
    v_result := public.operator_outlook();
    assert jsonb_array_length(v_result -> 'links') = 2, 'the console lists the links: ' || (v_result -> 'links')::text;
    assert not ((v_result -> 'links' -> 0) ? 'sealed'), 'never the tokens';
    v_result := public.operator_set_outlook(false, 'full', 'America/Toronto');
    assert jsonb_array_length(v_result -> 'links') = 0, 'switching off ends every link';
    raise notice 'ok: the console lists the links without tokens; switching off ends them all';
end
$$;
reset role;

do $$
begin
    assert test.peek('select count(*) from private.outlook_tokens') = '0', 'no token is left';
    assert test.peek('select count(*) from private.outlook_outbox') = '0', 'nor any job';
    raise notice 'ok: switched off, no token and no job are left';
end
$$;

rollback;
