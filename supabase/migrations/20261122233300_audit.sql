-- Change history.
--
-- Every insert, update and delete on the business tables lands here through a
-- trigger, with the full row before and after, the changed fields and who made
-- the change. Rows are written only by the trigger and never change. There is
-- no foreign key to producers on purpose: history outlives the records.

create table public.audit_log (
    id bigint generated always as identity primary key,
    organization_id uuid,
    producer_id uuid,
    table_name text not null,
    record_id uuid not null,
    action text not null check (action in ('insert', 'update', 'delete')),
    changed_fields text[],
    old_data jsonb,
    new_data jsonb,
    actor_id uuid,
    actor_email text,
    created_at timestamptz not null default now()
);

create index audit_log_producer_idx on public.audit_log (producer_id, created_at desc);
create index audit_log_org_idx on public.audit_log (organization_id, created_at desc);

create function private.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_old jsonb;
    v_new jsonb;
    v_row jsonb;
    v_changed text[];
begin
    if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
    if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
    v_row := coalesce(v_new, v_old);

    if tg_op = 'UPDATE' then
        select coalesce(array_agg(n.key order by n.key), '{}') into v_changed
        from jsonb_each(v_new) as n
        where n.key <> 'updated_at' and n.value is distinct from v_old -> n.key;

        if cardinality(v_changed) = 0 then
            return null;  -- nothing but updated_at changed
        end if;
    end if;

    insert into public.audit_log (
        organization_id, producer_id, table_name, record_id, action,
        changed_fields, old_data, new_data, actor_id, actor_email
    ) values (
        case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
             else (v_row ->> 'organization_id')::uuid end,
        case when tg_table_name = 'producers' then (v_row ->> 'id')::uuid
             else (v_row ->> 'producer_id')::uuid end,
        tg_table_name,
        (v_row ->> 'id')::uuid,
        lower(tg_op),
        v_changed,
        v_old,
        v_new,
        auth.uid(),
        nullif(auth.jwt() ->> 'email', '')
    );
    return null;
end
$$;

create trigger organizations_audit after insert or update or delete on public.organizations
    for each row execute function private.audit_row_change();
create trigger memberships_audit after insert or update or delete on public.memberships
    for each row execute function private.audit_row_change();
create trigger producers_audit after insert or update or delete on public.producers
    for each row execute function private.audit_row_change();
create trigger producer_assignments_audit after insert or update or delete on public.producer_assignments
    for each row execute function private.audit_row_change();
create trigger farms_audit after insert or update or delete on public.farms
    for each row execute function private.audit_row_change();
create trigger livestock_inventories_audit after insert or update or delete on public.livestock_inventories
    for each row execute function private.audit_row_change();
create trigger emission_estimates_audit after insert or delete on public.emission_estimates
    for each row execute function private.audit_row_change();

-- Access ------------------------------------------------------------------------
-- A producer's history is readable by whoever can read the producer; the
-- organization-level rows (memberships, settings) only by admins.

alter table public.audit_log enable row level security;

create policy audit_log_select on public.audit_log for select to authenticated using (
    organization_id = any ((select authz.orgs_with('audit.read_all'))::uuid[])
    or (
        producer_id is not null
        and (
            organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
            or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
        )
    )
);

grant select on public.audit_log to authenticated;
