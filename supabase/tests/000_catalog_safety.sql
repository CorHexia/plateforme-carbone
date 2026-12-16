-- Safety net over the whole schema, so a future migration cannot quietly
-- expose something: every public table has RLS on, anon can neither touch a
-- table nor execute an app function, the API reaches no owner-rights function
-- directly (Supabase's Security Advisor), and every table, file and
-- owner-rights function asks for the second factor.
begin;

do $$
declare
    v_found text;
begin
    select string_agg(c.relname, ', ') into v_found
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
    assert v_found is null, format('RLS is off on: %s', v_found);

    select string_agg(c.relname, ', ') into v_found
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
      and (has_table_privilege('anon', c.oid, 'select')
           or has_table_privilege('anon', c.oid, 'insert')
           or has_table_privilege('anon', c.oid, 'update')
           or has_table_privilege('anon', c.oid, 'delete'));
    assert v_found is null, format('anon has privileges on: %s', v_found);

    -- Two exceptions, before anyone signs in (20261214101000): platform_identity (is the platform
    -- set up, the organization's name and logo, for the sign-in pages) and setup_platform (the
    -- console's first run, behind a one-time code), each as its door and its privileged body.
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'authz', 'private', 'privileged')
      and has_function_privilege('anon', p.oid, 'execute')
      and not (n.nspname in ('public', 'privileged') and p.proname in ('platform_identity', 'setup_platform'));
    assert v_found is null, format('anon can execute: %s', v_found);

    select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into v_found
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'privileged') and has_function_privilege('anon', p.oid, 'execute');
    assert v_found = 'platform_identity(), privileged.platform_identity(), privileged.setup_platform(text,text,text,text,text,text,text,boolean), '
                     'setup_platform(text,text,text,text,text,text,text,boolean)',
        format('the functions anon may call changed: %s', v_found);

    -- Supabase's Security Advisor (lints 0028 and 0029): no SECURITY DEFINER function in the
    -- schema the API exposes is executable by anon or authenticated. Those live in schema
    -- privileged, each called through a SECURITY INVOKER door of the same name in public.
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
    assert v_found is null,
        format('SECURITY DEFINER functions the API can call in public: %s (move them to schema privileged, see 20261126150000)', v_found);

    -- Each privileged function the app may call has its door: same name, arguments, defaults,
    -- result and volatility, running with the caller's rights.
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'privileged' and has_function_privilege('authenticated', p.oid, 'execute')
      and not exists (
          select 1 from pg_proc d
          where d.pronamespace = 'public'::regnamespace and d.proname = p.proname and not d.prosecdef
            and pg_get_function_arguments(d.oid) = pg_get_function_arguments(p.oid)
            and pg_get_function_result(d.oid) = pg_get_function_result(p.oid)
            and d.provolatile = p.provolatile
            and has_function_privilege('authenticated', d.oid, 'execute')
      );
    assert v_found is null, format('privileged functions without a matching door in public: %s', v_found);

    -- private.* holds secrets (temporary password hashes): no API role touches it.
    select string_agg(c.relname, ', ') into v_found
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private' and c.relkind in ('r', 'p', 'v', 'm')
      and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'));
    assert v_found is null, format('API roles can read private tables: %s', v_found);

    -- The second factor (20261126120000): every table carries the restrictive rule
    -- (a new table calls private.require_mfa_on), and so do the private bucket's files.
    select string_agg(c.relname, ', ') into v_found
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and not exists (
          select 1 from pg_policy p
          where p.polrelid = c.oid and not p.polpermissive and pg_get_expr(p.polqual, p.polrelid) like '%session_ok()%'
      );
    assert v_found is null, format('no second-factor rule on: %s (call private.require_mfa_on)', v_found);

    assert exists (
        select 1 from pg_policy p
        where p.polrelid = 'storage.objects'::regclass and not p.polpermissive and pg_get_expr(p.polqual, p.polrelid) like '%session_ok()%'
    ), 'no second-factor rule on storage.objects';

    -- Functions that run with their owner's rights skip those rules: each checks the session itself.
    -- Two answer after the password alone, about the caller only: my_access (the platform's sign-in)
    -- and is_operator (the console's). Two answer before any sign-in (see above): platform_identity
    -- and setup_platform.
    select string_agg(p.oid::regprocedure::text, ', ') into v_found
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'privileged') and p.prokind = 'f' and p.prosecdef
      and p.proname not in ('my_access', 'is_operator', 'platform_identity', 'setup_platform', 'rls_auto_enable')
      and p.prosrc not like '%private.require_mfa()%';
    assert v_found is null, format('SECURITY DEFINER functions without perform private.require_mfa(): %s', v_found);

    raise notice 'ok: RLS everywhere, nothing granted to anon, no owner-rights function in the API, private schema closed, second factor everywhere';
end
$$;

rollback;
