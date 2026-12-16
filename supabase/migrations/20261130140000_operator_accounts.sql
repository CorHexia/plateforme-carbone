-- Operator accounts stay out of the organizations.
--
-- Closes a way from an organization's admin to the platform operator's
-- account: public.add_member takes any existing account by its e-mail, and reset_member_password / reset_member_mfa refused only the
-- accounts that also belong to ANOTHER organization. An operator belongs to none,
-- so an admin could add it, then give it a password of their own and remove its
-- authenticator.
--
-- From now on:
--   * an account listed in private.operators is never a member of an
--     organization, whoever asks (an admin through add_member, a direct insert,
--     the console itself), and a member is never made an operator;
--   * the two resets refuse an operator's account by themselves, whatever the
--     memberships say.
-- Both answer OPERATOR_ACCOUNT (42501).

do $$
begin
    if exists (select 1 from private.operators o join public.memberships m on m.user_id = o.user_id) then
        raise exception 'an operator''s account is a member of an organization: decide which it is before this migration';
    end if;
end
$$;

create function private.refuse_operator_membership() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if exists (select 1 from private.operators o where o.user_id = new.user_id) then
        raise exception 'OPERATOR_ACCOUNT' using errcode = '42501',
            hint = 'This account runs the platform: it cannot be a member of an organization.';
    end if;
    return new;
end
$$;

create trigger memberships_no_operator
    before insert or update of user_id on public.memberships
    for each row execute function private.refuse_operator_membership();

create function private.refuse_member_as_operator() returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if exists (select 1 from public.memberships m where m.user_id = new.user_id) then
        raise exception 'this account is a member of an organization: an operator''s account belongs to none'
            using errcode = '23514', hint = 'Use an account of its own for the console.';
    end if;
    return new;
end
$$;

create trigger operators_no_member
    before insert or update of user_id on private.operators
    for each row execute function private.refuse_member_as_operator();

-- The two resets, patched where they stand (what later migrations added to them stays):
-- an operator's account is refused before anything is looked up about its organizations.
do $$
declare
    v_function regprocedure;
    v_definition text;
    v_patched text;
    v_anchor constant text := $a$    if exists (
        select 1 from public.memberships m
        where m.user_id = p_user_id and not m.organization_id = any (authz.orgs_with('members.manage'))
    ) then$a$;
    v_check constant text := $a$    if exists (select 1 from private.operators o where o.user_id = p_user_id) then
        raise exception 'OPERATOR_ACCOUNT' using errcode = '42501',
            hint = 'This account runs the platform: only its owner changes its password and its authenticator.';
    end if;
$a$;
begin
    foreach v_function in array array[
        'privileged.reset_member_password(uuid, uuid, text)'::regprocedure,
        'privileged.reset_member_mfa(uuid, uuid)'::regprocedure
    ] loop
        v_definition := pg_get_functiondef(v_function);
        v_patched := replace(v_definition, v_anchor, v_check || v_anchor);
        if v_patched = v_definition then
            raise exception '%: the other-organization check was not found', v_function;
        end if;
        execute v_patched;
    end loop;
end
$$;
