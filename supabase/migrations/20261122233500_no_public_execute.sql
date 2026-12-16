-- Postgres lets PUBLIC execute every new function through a global default
-- that the schema-level revokes in the foundation migration cannot remove, so
-- anon could call the app's functions (they refused, but they ran). Remove
-- PUBLIC from that default for functions created by migrations, and from the
-- functions that already exist. Supabase's own rls_auto_enable is left alone.

alter default privileges for role postgres revoke execute on functions from public;

revoke execute on function
    public.my_access(),
    public.dashboard_summary(),
    public.create_emission_estimate(uuid, integer, text, text),
    authz.orgs_with(text),
    authz.member_orgs(),
    authz.colleague_ids(),
    authz.assigned_producers(text)
from public, anon;

-- Trigger functions need no EXECUTE grant to fire.
revoke execute on all functions in schema private from public, anon;
