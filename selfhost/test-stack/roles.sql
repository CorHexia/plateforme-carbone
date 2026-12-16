-- What Supabase's own docker/volumes/db/roles.sql does: the service roles (Auth,
-- Storage…) already exist in the Supabase Postgres image; this gives them the
-- password the throwaway stack's services connect with.
ALTER USER authenticator WITH PASSWORD 'test-only-password';
ALTER USER supabase_auth_admin WITH PASSWORD 'test-only-password';
ALTER USER supabase_storage_admin WITH PASSWORD 'test-only-password';
