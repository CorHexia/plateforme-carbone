-- Supabase's Security Advisor warns about every SECURITY DEFINER function that
-- an API role can execute in a schema the API exposes (lints 0028 "Public Can
-- Execute SECURITY DEFINER Function" and 0029 "Signed-In Users Can Execute
-- SECURITY DEFINER Function"). Supabase's advice is to keep such functions out
-- of the exposed schemas; here that is public.
--
-- * public.rls_auto_enable() is Supabase's own function behind the "automatic
--   RLS" event trigger. No one has to call it: the event trigger runs it, and an
--   event trigger needs no EXECUTE grant. PUBLIC, anon and authenticated lose
--   EXECUTE on it.
--
-- * The app's 13 functions that run with their owner's rights move, unchanged,
--   to schema privileged, which the API does not expose. Each one keeps a door
--   in public with the same name, arguments, defaults and result: a SECURITY
--   INVOKER function that only calls it. The app's calls (/rest/v1/rpc/<name>)
--   stay the same, and so does who may do what, because every check is still
--   inside the function: the second factor first, then the caller's role.
--
-- From now on, a function that needs its owner's rights is created in
-- privileged, starts with `perform private.require_mfa();`, is granted to
-- authenticated, and gets its door in public. 000_catalog_safety.sql fails if
-- anon or authenticated can execute a SECURITY DEFINER function in public.

create schema privileged;
comment on schema privileged is
    'Functions that run with their owner''s rights. The API does not expose this schema: '
    'the app calls the SECURITY INVOKER function of the same name in public, which calls the one here.';
grant usage on schema privileged to authenticated, service_role;

-- Supabase's event-trigger function: only the event trigger runs it.
do $$
begin
    if to_regprocedure('public.rls_auto_enable()') is not null then
        revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
    end if;
end
$$;

-- The functions move with their owner, grants, settings and bodies.
alter function public.add_document_version(uuid, text, text, text, integer, integer, text, boolean) set schema privileged;
alter function public.add_member(uuid, text, text, text, text, uuid) set schema privileged;
alter function public.create_emission_estimate(uuid, integer, text, text) set schema privileged;
alter function public.delete_document_version(uuid) set schema privileged;
alter function public.member_security(uuid) set schema privileged;
alter function public.my_access() set schema privileged;
alter function public.partner_portal(uuid) set schema privileged;
alter function public.preview_emission_estimate(jsonb, text) set schema privileged;
alter function public.reset_member_mfa(uuid, uuid) set schema privileged;
alter function public.reset_member_password(uuid, uuid, text) set schema privileged;
alter function public.restore_default_practices(uuid) set schema privileged;
alter function public.transfer_farm(uuid, uuid, date, text, text) set schema privileged;
alter function public.undo_farm_transfer(uuid) set schema privileged;

-- The doors. A BEGIN ATOMIC body records its dependency on the function it
-- calls, so that function cannot be dropped and leave a broken door behind.

create function public.add_document_version(
    p_document_id uuid, p_file_path text, p_thumbnail_path text, p_file_name text,
    p_image_width integer, p_image_height integer, p_note text, p_keep_previous boolean default true
) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.add_document_version(p_document_id, p_file_path, p_thumbnail_path, p_file_name,
                                           p_image_width, p_image_height, p_note, p_keep_previous);
end;

create function public.add_member(
    p_organization_id uuid, p_email text, p_full_name text, p_role text, p_temporary_password text,
    p_partner_id uuid default null
) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.add_member(p_organization_id, p_email, p_full_name, p_role, p_temporary_password, p_partner_id);
end;

create function public.create_emission_estimate(
    p_farm_id uuid, p_year integer, p_gwp_set_code text default 'AR6', p_notes text default null
) returns public.emission_estimates
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.create_emission_estimate(p_farm_id, p_year, p_gwp_set_code, p_notes);
end;

create function public.delete_document_version(p_version_id uuid) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.delete_document_version(p_version_id);
end;

create function public.member_security(p_organization_id uuid)
returns table (user_id uuid, mfa_enabled boolean, mfa_enabled_at timestamptz, last_sign_in_at timestamptz)
language sql stable security invoker set search_path = ''
begin atomic
    select * from privileged.member_security(p_organization_id);
end;

create function public.my_access() returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.my_access();
end;

create function public.partner_portal(p_partner_id uuid default null) returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.partner_portal(p_partner_id);
end;

create function public.preview_emission_estimate(p_inputs jsonb, p_gwp_set_code text default 'AR6') returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
    select privileged.preview_emission_estimate(p_inputs, p_gwp_set_code);
end;

create function public.reset_member_mfa(p_organization_id uuid, p_user_id uuid) returns jsonb
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.reset_member_mfa(p_organization_id, p_user_id);
end;

create function public.reset_member_password(p_organization_id uuid, p_user_id uuid, p_temporary_password text) returns void
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.reset_member_password(p_organization_id, p_user_id, p_temporary_password);
end;

create function public.restore_default_practices(p_organization_id uuid) returns integer
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.restore_default_practices(p_organization_id);
end;

create function public.transfer_farm(
    p_farm_id uuid, p_producer_id uuid, p_transferred_on date, p_reason text default null, p_notes text default null
) returns uuid
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.transfer_farm(p_farm_id, p_producer_id, p_transferred_on, p_reason, p_notes);
end;

create function public.undo_farm_transfer(p_transfer_id uuid) returns void
language sql volatile security invoker set search_path = ''
begin atomic
    select privileged.undo_farm_transfer(p_transfer_id);
end;

-- The doors open to signed-in users only, as the functions did.
revoke execute on function
    public.add_document_version(uuid, text, text, text, integer, integer, text, boolean),
    public.add_member(uuid, text, text, text, text, uuid),
    public.create_emission_estimate(uuid, integer, text, text),
    public.delete_document_version(uuid),
    public.member_security(uuid),
    public.my_access(),
    public.partner_portal(uuid),
    public.preview_emission_estimate(jsonb, text),
    public.reset_member_mfa(uuid, uuid),
    public.reset_member_password(uuid, uuid, text),
    public.restore_default_practices(uuid),
    public.transfer_farm(uuid, uuid, date, text, text),
    public.undo_farm_transfer(uuid)
from public, anon;

grant execute on function
    public.add_document_version(uuid, text, text, text, integer, integer, text, boolean),
    public.add_member(uuid, text, text, text, text, uuid),
    public.create_emission_estimate(uuid, integer, text, text),
    public.delete_document_version(uuid),
    public.member_security(uuid),
    public.my_access(),
    public.partner_portal(uuid),
    public.preview_emission_estimate(jsonb, text),
    public.reset_member_mfa(uuid, uuid),
    public.reset_member_password(uuid, uuid, text),
    public.restore_default_practices(uuid),
    public.transfer_farm(uuid, uuid, date, text, text),
    public.undo_farm_transfer(uuid)
to authenticated, service_role;
