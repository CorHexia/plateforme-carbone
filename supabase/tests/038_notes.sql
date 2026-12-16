-- Own name (20261214140000) and Notes (20261214140100).
--
-- Pinned here:
--   * a person edits their own name, never another's; it is trimmed, a blank
--     one is none, 200 characters at most; the account's metadata (which the
--     e-mail templates read) follows it, and the rest of the metadata stays;
--   * a note is private to its author: admins, managers and the rest of the team read
--     nothing of it and cannot change it; the change history keeps the fact of
--     a change, never the title, the text or what the note is about;
--   * the team reads a note shared with the team; a colleague reads a note shared with them
--     and nobody else does; a share goes to members of the team only, never to oneself;
--   * a partner reads a note only when it is about a project the partner takes part in and
--     the author shared it with that partner: not before, not after the note moves to another
--     project, not once the partner has left the project; partner users write no note;
--   * only the author sees, adds and removes the shares;
--   * a note is about one thing at most, and about something its author may read;
--   * an author who left the team (disabled) reads nothing; a session without the code reads nothing;
--   * a note outlives the producer it was about.
-- Throwaway fixtures in one transaction that rolls back at the end.
begin;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.id(p_name text) returns uuid
language sql immutable as $$
    select case p_name
        when 'admin'    then 'a3800000-0000-4000-8000-000000000001'
        when 'manager'  then 'a3800000-0000-4000-8000-000000000002'
        when 'advisor'  then 'a3800000-0000-4000-8000-000000000003'
        when 'advisor2' then 'a3800000-0000-4000-8000-000000000004'
        when 'viewer'   then 'a3800000-0000-4000-8000-000000000005'
        when 'puser'    then 'a3800000-0000-4000-8000-000000000006'
        when 'puser2'   then 'a3800000-0000-4000-8000-000000000007'
        when 'nobody'   then 'a3800000-0000-4000-8000-000000000008'
        when 'former'   then 'a3800000-0000-4000-8000-000000000009'
        when 'partner1' then 'c3800000-0000-4000-8000-000000000001'
        when 'partner2' then 'c3800000-0000-4000-8000-000000000002'
        when 'projectA' then 'd3800000-0000-4000-8000-000000000001'
        when 'projectB' then 'd3800000-0000-4000-8000-000000000002'
        when 'p1'       then 'e3800000-0000-4000-8000-000000000001'
        when 'p2'       then 'e3800000-0000-4000-8000-000000000002'
        when 'f1'       then 'f3800000-0000-4000-8000-000000000001'
        when 'new_org'  then 'b3800000-0000-4000-8000-000000000001'
    end::uuid
$$;

-- The organization the test works in: the platform's own, or one made for the test.
create table test.ctx (org uuid not null);
insert into test.ctx select coalesce((select id from public.organizations order by created_at, id limit 1), test.id('new_org'));
insert into public.organizations (id, name)
select org, 'Test org' from test.ctx where not exists (select 1 from public.organizations o where o.id = test.ctx.org);
grant select on test.ctx to authenticated, anon;
create function test.org() returns uuid language sql stable as $$ select org from test.ctx $$;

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

-- The error a statement raises ('' when it raises none), run with the caller's rights.
create function test.refusal(p_statement text) returns text
language plpgsql as $$
begin
    execute p_statement;
    return '';
exception when others then
    return sqlstate;
end
$$;

-- The titles of the notes the caller reads.
create function test.seen() returns text[]
language sql stable as $$
    select coalesce(array_agg(coalesce(title, '(sans titre)') order by coalesce(title, '(sans titre)')), '{}') from public.notes
$$;

-- A note's id by its title, whoever asks.
create function test.note(p_title text) returns uuid
language sql stable security definer as $$
    select id from public.notes where title = p_title
$$;

-- An account's metadata, whoever asks.
create function test.meta(p_name text) returns jsonb
language sql stable security definer as $$
    select raw_user_meta_data from auth.users where id = test.id(p_name)
$$;

grant execute on all functions in schema test to authenticated, anon;

-- Fixtures (as the table owner) -----------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select test.id(u.name), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.name || '@example.com', now(), '{}', jsonb_build_object('full_name', 'Nom de ' || u.name, 'locale', 'fr', 'invitation', 'team'), now(), now()
from unnest(array['admin', 'manager', 'advisor', 'advisor2', 'viewer', 'puser', 'puser2', 'nobody', 'former']) as u (name);

insert into public.partners (id, organization_id, name) values
    (test.id('partner1'), test.org(), 'Laiterie du Nord'),
    (test.id('partner2'), test.org(), 'Coop du Sud');
insert into public.memberships (organization_id, user_id, role)
select test.org(), test.id(m.name), m.role
from (values ('admin', 'admin'), ('manager', 'manager'), ('advisor', 'advisor'), ('advisor2', 'advisor'), ('viewer', 'viewer'), ('former', 'manager'))
    as m (name, role);
insert into public.memberships (organization_id, user_id, role, partner_id) values
    (test.org(), test.id('puser'), 'partner', test.id('partner1')),
    (test.org(), test.id('puser2'), 'partner', test.id('partner2'));

insert into public.producers (id, organization_id, kind, first_name, last_name) values
    (test.id('p1'), test.org(), 'individual', 'Marie', 'Côté'),
    (test.id('p2'), test.org(), 'individual', 'Paul', 'Roy');
insert into public.producer_assignments (producer_id, user_id) values (test.id('p1'), test.id('advisor'));
insert into public.farms (id, producer_id, name) values (test.id('f1'), test.id('p1'), 'Ferme Côté');
insert into public.projects (id, organization_id, name, status) values
    (test.id('projectA'), test.org(), 'Projet A', 'active'),
    (test.id('projectB'), test.org(), 'Projet B', 'active');
insert into public.project_partners (project_id, partner_id) values
    (test.id('projectA'), test.id('partner1')),
    (test.id('projectB'), test.id('partner2'));

-- Own name ------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.profiles set full_name = '  Camille Roy  ' where id = test.id('advisor');
    assert (select full_name from public.profiles where id = test.id('advisor')) = 'Camille Roy', 'the name is kept without its outer spaces';
    assert test.meta('advisor') ->> 'full_name' = 'Camille Roy', 'the account''s name follows the profile (the e-mails read it)';
    assert test.meta('advisor') ->> 'locale' = 'fr' and test.meta('advisor') ->> 'invitation' = 'team', 'the rest of the account''s note stays';

    update public.profiles set locale = 'en' where id = test.id('advisor');
    assert test.meta('advisor') ->> 'locale' = 'en' and test.meta('advisor') ->> 'full_name' = 'Camille Roy', 'the language still follows, the name stays';

    update public.profiles set full_name = '   ' where id = test.id('advisor');
    assert (select full_name from public.profiles where id = test.id('advisor')) is null, 'a blank name is none';
    assert not (test.meta('advisor') ? 'full_name'), 'and the account has no name any more';

    assert test.refusal(format('update public.profiles set full_name = %L where id = %L', repeat('x', 201), test.id('advisor'))) = '23514',
        'a name has 200 characters at most';

    update public.profiles set full_name = 'Nom de pirate' where id = test.id('admin');
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nobody changes another person''s name';
    update public.profiles set full_name = 'Camille Roy' where id = test.id('advisor');
    raise notice 'ok: own name, mirrored to the account, never another''s';
end
$$;
reset role;

do $$
begin
    assert test.meta('admin') ->> 'full_name' = 'Nom de admin', 'another person''s account was left alone';
end
$$;

-- A private note, and who reads it ------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_row public.notes;
begin
    insert into public.notes (organization_id, title, body, producer_id)
    values (test.org(), '  Visite de mars  ', '  Le puits est à sec.  ', test.id('p1'))
    returning * into v_row;
    assert v_row.title = 'Visite de mars' and v_row.body = 'Le puits est à sec.', 'trimmed title and text';
    assert v_row.created_by = test.id('advisor') and not v_row.shared_with_team, 'private, and the author is the caller';

    insert into public.notes (organization_id, title, body) values (test.org(), '   ', 'Sans titre');
    assert (select title from public.notes where body = 'Sans titre') is null, 'a blank title is none';

    assert test.refusal(format('insert into public.notes (organization_id, body) values (%L, %L)', test.org(), '   ')) = '23514', 'a note has a text';
    assert test.refusal(format('insert into public.notes (organization_id, body, created_by) values (%L, %L, %L)', test.org(), 'x', test.id('admin')))
        = '42501', 'nobody writes in another''s name';
    assert test.refusal(format('insert into public.notes (organization_id, body, producer_id, farm_id) values (%L, %L, %L, %L)',
        test.org(), 'Deux liens', test.id('p1'), test.id('f1'))) = '23514', 'a note is about one thing at most';
    assert test.refusal(format('insert into public.notes (organization_id, body, producer_id) values (%L, %L, %L)', test.org(), 'Pas le leur', test.id('p2')))
        = '42501', 'a note is about what its author may read (an advisor follows their own producers)';
    assert test.seen() = array['(sans titre)', 'Visite de mars'], 'the author reads their notes';
    raise notice 'ok: a private note, its author''s';
end
$$;
reset role;

do $$ begin perform test.become('admin'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    assert test.seen() = '{}', 'an admin reads no private note';
    update public.notes set title = 'Piraté';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'an admin changes no private note';
    delete from public.notes;
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor deletes one';
    assert (select count(*) from public.audit_log where table_name = 'notes') >= 2, 'but the history shows that notes were written';
    assert not exists (
        select 1 from public.audit_log
        where table_name = 'notes' and (new_data ? 'title' or new_data ? 'body' or new_data ? 'producer_id' or old_data ? 'title' or old_data ? 'body' or producer_id is not null)
    ), 'the history never holds a note''s title, text or subject';
    raise notice 'ok: not even an admin reads a private note, and the history keeps no content';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    assert test.seen() = array['(sans titre)', 'Visite de mars'], 'the admin''s delete removed nothing';
    update public.notes set body = 'Le puits est rempli.' where title = 'Visite de mars';
end
$$;
reset role;
do $$
begin
    assert exists (
        select 1 from public.audit_log where table_name = 'notes' and action = 'update' and changed_fields = array['content'] and old_data is not null
    ), 'a change of text is in the history as "content", nothing more';
end
$$;

do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    assert test.seen() = '{}', 'a manager reads no private note';
end
$$;
reset role;

-- Shared with the team ---------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
update public.notes set shared_with_team = true where title = 'Visite de mars';
reset role;

do $$
declare
    v_who text;
begin
    foreach v_who in array array['admin', 'manager', 'advisor2', 'viewer', 'former'] loop
        perform test.become(v_who);
        set local role authenticated;
        assert test.seen() = array['Visite de mars'], format('%s reads a note shared with the team, and only that one', v_who);
        reset role;
    end loop;
    foreach v_who in array array['puser', 'puser2', 'nobody'] loop
        perform test.become(v_who);
        set local role authenticated;
        assert test.seen() = '{}', format('%s does not read a note shared with the team', v_who);
        reset role;
    end loop;
    raise notice 'ok: shared with the team: the team reads it, no partner and no outsider does';
end
$$;

do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$
declare
    v_rows integer;
begin
    update public.notes set body = 'Modifié' where title = 'Visite de mars';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'a reader of a shared note cannot change it';
    delete from public.notes where title = 'Visite de mars';
    get diagnostics v_rows = row_count;
    assert v_rows = 0, 'nor delete it';
    assert (select count(*) from public.note_shares) = 0, 'nor see who else it is shared with';
end
$$;
reset role;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
update public.notes set shared_with_team = false where title = 'Visite de mars';
do $$
begin
    assert (select count(*) from public.notes) = 2, 'back to private, the author still reads both';
end
$$;
reset role;
do $$ begin perform test.become('viewer'); end $$;
set local role authenticated;
do $$ begin assert test.seen() = '{}', 'back to private, the team reads nothing'; end $$;
reset role;

-- Shared with a colleague ------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_note uuid := test.note('Visite de mars');
begin
    insert into public.note_shares (note_id, user_id) values (v_note, test.id('manager'));
    assert test.refusal(format('insert into public.note_shares (note_id, user_id) values (%L, %L)', v_note, test.id('manager'))) = '23505', 'once only';
    assert test.refusal(format('insert into public.note_shares (note_id, user_id) values (%L, %L)', v_note, test.id('advisor'))) = '23514', 'not with oneself';
    assert test.refusal(format('insert into public.note_shares (note_id, user_id) values (%L, %L)', v_note, test.id('puser'))) = '23514',
        'not with a partner''s user (a partner is shared with as a partner)';
    assert test.refusal(format('insert into public.note_shares (note_id, user_id) values (%L, %L)', v_note, test.id('nobody'))) = '23514', 'not with someone outside the team';
    insert into public.note_shares (note_id, user_id) values (v_note, test.id('former'));
    assert test.refusal(format('insert into public.note_shares (note_id, user_id, partner_id) values (%L, %L, %L)', v_note, test.id('viewer'), test.id('partner1')))
        = '23514', 'a share names a colleague or a partner, not both';
    assert (select count(*) from public.note_shares) = 2, 'the author sees the shares of their notes';
end
$$;
reset role;

do $$
declare
    v_who text;
begin
    perform test.become('manager');
    set local role authenticated;
    assert test.seen() = array['Visite de mars'], 'the colleague reads the note shared with them';
    reset role;
    perform test.become('former');
    set local role authenticated;
    assert test.seen() = array['Visite de mars'], 'a colleague still on the team reads it';
    reset role;
    foreach v_who in array array['admin', 'advisor2', 'viewer', 'puser'] loop
        perform test.become(v_who);
        set local role authenticated;
        assert test.seen() = '{}', format('%s was not chosen: reads nothing', v_who);
        reset role;
    end loop;
end
$$;

-- A colleague who may not add shares to a note that is not theirs.
do $$ begin perform test.become('manager'); end $$;
set local role authenticated;
do $$
begin
    assert test.refusal(format('insert into public.note_shares (note_id, user_id) values (%L, %L)', test.note('Visite de mars'), test.id('viewer'))) = '42501',
        'only the author shares a note';
    assert (select count(*) from public.note_shares) = 0, 'the colleague does not see the shares';
    delete from public.note_shares;
end
$$;
reset role;
do $$
begin
    assert (select count(*) from public.note_shares) = 2, 'and removed none';
    raise notice 'ok: shared with a colleague: they read it, nobody else does, only the author manages the shares';
end
$$;

-- A colleague who leaves, an author who leaves
update public.memberships set status = 'disabled' where user_id = test.id('former');
do $$
declare
    v_note uuid := test.note('Visite de mars');
begin
    perform test.become('former');
    set local role authenticated;
    assert test.seen() = '{}', 'a colleague who left the team no longer reads what was shared with them';
    reset role;

    perform test.become('advisor');
    set local role authenticated;
    delete from public.note_shares where user_id = test.id('former');
    assert test.refusal(format('insert into public.note_shares (note_id, user_id) values (%L, %L)', v_note, test.id('former'))) = '23514',
        'a colleague whose membership is disabled cannot be chosen';
    reset role;

    insert into public.notes (organization_id, title, body, created_by) values (test.org(), 'Note de l''ancien', 'x', test.id('former'));
    perform test.become('former');
    set local role authenticated;
    assert test.seen() = '{}', 'an author who left the team reads nothing, their own notes included';
    reset role;
    raise notice 'ok: a disabled account reads nothing';
end
$$;

-- Partners ---------------------------------------------------------------------------------------

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_note uuid := test.note('Visite de mars');
begin
    assert test.refusal(format('insert into public.note_shares (note_id, partner_id) values (%L, %L)', v_note, test.id('partner1'))) = '23514',
        'a note about a producer is not shared with a partner (only a note about a project)';
    insert into public.notes (organization_id, title, body, project_id) values (test.org(), 'Point du projet A', 'Rencontre jeudi', test.id('projectA'));
    v_note := test.note('Point du projet A');
    assert test.refusal(format('insert into public.note_shares (note_id, partner_id) values (%L, %L)', v_note, test.id('partner2'))) = '23514',
        'a partner that does not take part in the project is refused';
    insert into public.note_shares (note_id, partner_id) values (v_note, test.id('partner1'));
end
$$;
reset role;

do $$
declare
    v_who text;
begin
    perform test.become('puser');
    set local role authenticated;
    assert test.seen() = array['Point du projet A'], 'the partner''s user reads the note shared with their partner';
    assert (select count(*) from public.note_shares) = 0, 'but not who else it is shared with';
    assert test.refusal(format('insert into public.notes (organization_id, body) values (%L, %L)', test.org(), 'Pas de note')) = '42501', 'a partner''s user writes no note';
    assert test.refusal(format('update public.notes set body = %L', 'Modifié')) = '', 'an update runs';
    reset role;
    assert (select body from public.notes where title = 'Point du projet A') = 'Rencontre jeudi', 'and changes nothing';

    foreach v_who in array array['puser2', 'nobody'] loop
        perform test.become(v_who);
        set local role authenticated;
        assert test.seen() = '{}', format('%s does not read it', v_who);
        reset role;
    end loop;
    perform test.become('viewer');
    set local role authenticated;
    assert test.seen() = '{}', 'sharing with a partner does not share with the team';
    reset role;
    raise notice 'ok: a note about a project is shared with a partner of that project: its users read it, no other partner does';
end
$$;

-- No session code: nothing
do $$ begin perform test.become('puser', 'aal1'); end $$;
set local role authenticated;
do $$ begin assert test.seen() = '{}', 'a session without the code reads nothing'; end $$;
reset role;
do $$ begin perform test.become('advisor', 'aal1'); end $$;
set local role authenticated;
do $$ begin assert test.seen() = '{}', 'nor does the author'; end $$;
reset role;

-- The note moves, or the partner leaves the project
do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    update public.notes set project_id = test.id('projectB') where title = 'Point du projet A';
    assert (select count(*) from public.note_shares where partner_id = test.id('partner1')) = 0, 'a note moved to another project loses the shares that no longer fit';
    update public.notes set project_id = test.id('projectA') where title = 'Point du projet A';
    insert into public.note_shares (note_id, partner_id) values (test.note('Point du projet A'), test.id('partner1'));
end
$$;
reset role;
do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$ begin assert test.seen() = array['Point du projet A'], 'shared again'; end $$;
reset role;

delete from public.project_partners where project_id = test.id('projectA') and partner_id = test.id('partner1');
do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$ begin assert test.seen() = '{}', 'a partner that left the project reads the note no more'; end $$;
reset role;
insert into public.project_partners (project_id, partner_id) values (test.id('projectA'), test.id('partner1'));
do $$ begin perform test.become('puser'); end $$;
set local role authenticated;
do $$
begin
    assert test.seen() = array['Point du projet A'], 'back in the project, it reads the note again (the share was never removed)';
    raise notice 'ok: partner access follows the note''s project and the partner''s place in it';
end
$$;
reset role;

-- The history, a producer that goes, deleting -----------------------------------------------------

do $$
begin
    assert exists (select 1 from public.audit_log where table_name = 'note_shares' and action = 'insert' and producer_id is null and new_data ? 'partner_id'),
        'a share is in the history';
    assert not exists (select 1 from public.audit_log where table_name in ('notes', 'note_shares') and (old_data::text like '%Le puits%' or new_data::text like '%Le puits%')),
        'the history holds no text of a note';
end
$$;

delete from public.producers where id = test.id('p2');
do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
begin
    insert into public.notes (organization_id, title, body, farm_id) values (test.org(), 'Sur la ferme', 'Clôture à refaire', test.id('f1'));
end
$$;
reset role;
delete from public.farms where id = test.id('f1');
do $$
begin
    assert (select farm_id from public.notes where title = 'Sur la ferme') is null, 'a note outlives the farm it was about';
    assert exists (select 1 from public.notes where title = 'Sur la ferme'), 'and stays';
end
$$;

do $$ begin perform test.become('advisor'); end $$;
set local role authenticated;
do $$
declare
    v_note uuid := test.note('Point du projet A');
begin
    delete from public.notes where id = v_note;
    assert (select count(*) from public.notes where id = v_note) = 0, 'the author deletes their note';
    assert (select count(*) from public.note_shares where note_id = v_note) = 0, 'and its shares go with it';
    raise notice 'ok: a note outlives what it was about; deleting it deletes its shares';
end
$$;
reset role;

rollback;
