-- Contact people of a producer.
--
-- A farm run by a company or a partnership has several people to deal with:
-- the partners or shareholders who own it (Marc 60 %, Julie 40 %), the
-- successor, the manager, the accountant, the agronomist. Each producer now
-- keeps a list of them, in place of the single producers.contact_name. An
-- individual producer can have some too (a spouse, a successor).
--
-- A contact has a name, a role (a code; labels live in the app's translation
-- files), the share of the business an owner holds, an e-mail, a phone and
-- notes. At most one contact per producer is the primary one: marking a
-- contact primary takes the mark off the previous one.
--
-- Contacts are part of the producer's file: whoever reads the producer reads
-- them (not partner users: their portal names the producer only), whoever
-- edits the producer edits them, and their changes show in the producer's
-- history.
--
-- The names in producers.contact_name become each producer's primary contact
-- (role not set), then the column goes. That move is not written to the
-- history: those people were already on file.

create table public.producer_contacts (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete restrict,
    producer_id uuid not null references public.producers (id) on delete cascade,
    full_name text not null check (length(btrim(full_name)) between 1 and 200),
    role text check (role in (
        'owner', 'successor', 'manager', 'employee', 'family', 'accountant', 'agronomist', 'other'
    )),
    ownership_share numeric(5, 2) check (ownership_share > 0 and ownership_share <= 100),
    email text check (email is null or (length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
    phone text check (phone is null or length(phone) <= 40),
    is_primary boolean not null default false,
    notes text check (notes is null or length(notes) <= 1000),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- A share of the business is held by an owner (partner, shareholder).
    constraint producer_contacts_share_of_owner check (ownership_share is null or role = 'owner')
);

create index producer_contacts_producer_idx on public.producer_contacts (producer_id);
create index producer_contacts_org_idx on public.producer_contacts (organization_id);
create unique index producer_contacts_one_primary on public.producer_contacts (producer_id) where is_primary;

-- The contact names on file, before any trigger: no history row, and the
-- author and dates of the producer record they came from.
insert into public.producer_contacts (organization_id, producer_id, full_name, is_primary, created_by, created_at, updated_at)
select p.organization_id, p.id, btrim(p.contact_name), true, p.created_by, p.created_at, p.updated_at
from public.producers p
where btrim(coalesce(p.contact_name, '')) <> '';

-- Marking a contact primary unmarks the producer's other one. Runs as the
-- caller: RLS lets them change that row, since it is the same producer's.
create function private.keep_one_primary_contact() returns trigger
language plpgsql set search_path = '' as $$
begin
    if new.is_primary and (tg_op = 'INSERT' or not old.is_primary) then
        update public.producer_contacts set is_primary = false
        where producer_id = new.producer_id and is_primary and id <> new.id;
    end if;
    return new;
end
$$;

revoke execute on function private.keep_one_primary_contact() from public, anon;

-- Triggers fire in name order: the organization is filled in first.
create trigger producer_contacts_inherit before insert or update of producer_id on public.producer_contacts
    for each row execute function private.inherit_from_producer();
create trigger producer_contacts_primary before insert or update of is_primary on public.producer_contacts
    for each row execute function private.keep_one_primary_contact();
create trigger producer_contacts_stamp before insert on public.producer_contacts
    for each row execute function private.stamp_created_by();
create trigger producer_contacts_touch before update on public.producer_contacts
    for each row execute function private.touch_updated_at();
create trigger producer_contacts_audit after insert or update or delete on public.producer_contacts
    for each row execute function private.audit_row_change();

-- Access: the producer's own rules ---------------------------------------------------

alter table public.producer_contacts enable row level security;

create policy producer_contacts_select on public.producer_contacts for select to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.read_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.read_assigned'))::uuid[])
);
create policy producer_contacts_insert on public.producer_contacts for insert to authenticated with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy producer_contacts_update on public.producer_contacts for update to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
) with check (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);
create policy producer_contacts_delete on public.producer_contacts for delete to authenticated using (
    organization_id = any ((select authz.orgs_with('producers.write_all'))::uuid[])
    or producer_id = any ((select authz.assigned_producers('producers.write_assigned'))::uuid[])
);

grant select, delete on public.producer_contacts to authenticated;
grant insert (producer_id, full_name, role, ownership_share, email, phone, is_primary, notes)
    on public.producer_contacts to authenticated;
grant update (full_name, role, ownership_share, email, phone, is_primary, notes)
    on public.producer_contacts to authenticated;

-- The search finds a producer by its contacts' names, e-mails and phones ---------------
-- Same function as 20261123210000_producer_search.sql; contacts replace contact_name.

create or replace function public.search_producers(
    p_search text default '',
    p_status text default null,
    p_ids uuid[] default null,
    p_limit integer default 50,
    p_offset integer default 0
) returns setof jsonb
language sql stable security invoker set search_path = '' as $$
    with query as (
        -- Lower case, no accents, one space between words.
        select lower(extensions.unaccent(
            'extensions.unaccent'::regdictionary,
            regexp_replace(btrim(coalesce(p_search, '')), '\s+', ' ', 'g')
        )) as text
    ),
    words as (
        -- LIKE patterns. A % _ or \ typed by the user is taken literally.
        select
            replace(replace(replace(q.text, '\', '\\'), '%', '\%'), '_', '\_') || '%' as prefix,
            coalesce(array_agg('%' || w.escaped || '%') filter (where w.escaped is not null), '{}') as anywhere,
            coalesce(array_agg('% ' || w.escaped || '%') filter (where w.escaped is not null), '{}') as word_start
        from query q
        left join lateral (
            select replace(replace(replace(word, '\', '\\'), '%', '\%'), '_', '\_') as escaped
            from unnest(string_to_array(q.text, ' ')) as word
        ) w on true
        group by q.text
    )
    select jsonb_build_object(
        'id', p.id,
        'organization_id', p.organization_id,
        'kind', p.kind,
        'status', p.status,
        'display_name', p.display_name,
        'avatar_path', p.avatar_path,
        'reference', p.reference,
        'email', p.email,
        'phone', p.phone,
        'city', p.city,
        'region', p.region,
        'farms', coalesce(f.farms, '[]'::jsonb)
    )
    from public.producers p
    cross join words w
    left join lateral (
        select
            string_agg(pc.full_name, ' ') as names,
            string_agg(concat_ws(' ', pc.email, pc.phone, regexp_replace(pc.phone, '\D', '', 'g')), ' ') as other
        from public.producer_contacts pc
        where pc.producer_id = p.id
    ) c on true
    cross join lateral (
        select
            lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p.display_name, ''))) as display,
            lower(extensions.unaccent('extensions.unaccent'::regdictionary, concat_ws(' ',
                p.display_name, p.legal_name, p.trade_name, c.names
            ))) as names,
            -- The phone also as bare digits and the postal code also without its
            -- space, so either way of typing them matches.
            lower(extensions.unaccent('extensions.unaccent'::regdictionary, concat_ws(' ',
                p.reference, p.business_number, p.email, p.phone, regexp_replace(p.phone, '\D', '', 'g'),
                p.city, p.region, p.postal_code, replace(p.postal_code, ' ', ''), c.other
            ))) as other
    ) h
    left join lateral (
        select
            jsonb_agg(jsonb_build_object('id', fa.id, 'name', fa.name, 'city', fa.city) order by fa.name, fa.id) as farms,
            lower(extensions.unaccent('extensions.unaccent'::regdictionary,
                string_agg(concat_ws(' ', fa.name, fa.city), ' ')
            )) as text
        from public.farms fa
        where fa.producer_id = p.id
    ) f on true
    where (p_status is null or p.status = p_status)
      and (p_ids is null or p.id = any (p_ids))
      and concat_ws(' ', h.names, h.other, f.text) like all (w.anywhere)
    order by
        case
            when h.display like w.prefix then 0
            when ' ' || regexp_replace(h.names, '[[:space:][:punct:]]+', ' ', 'g') like all (w.word_start) then 1
            when h.names like all (w.anywhere) then 2
            else 3
        end,
        h.display,
        p.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
$$;

-- The single contact name is gone: the contacts list holds it -------------------------

alter table public.producers drop column contact_name;

-- The second-factor rule (20261126120000) covers every table that exists when it
-- runs; on a database where it ran before this migration, the new table gets it here.
do $$
begin
    if to_regprocedure('private.require_mfa_on(regclass)') is not null then
        perform private.require_mfa_on('public.producer_contacts');
    end if;
end
$$;
