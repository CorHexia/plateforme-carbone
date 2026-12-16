-- Producer search, for the palette opened with Ctrl K (⌘ K on a Mac) or the
-- search box in the top bar.
--
-- public.search_producers() finds the producers whose names, reference,
-- business number, e-mail, phone, town, region or postal code, or the name or
-- town of one of their farms, contain every word typed, in any order, ignoring
-- case and accents: "belanger hel" finds Hélène Bélanger, "erables" the
-- producer of Ferme des Érables, "4505550123" the number written 450 555-0123.
--
-- It runs as the caller (security invoker), so RLS decides what it returns: an
-- advisor finds only the producers assigned to them, with their farms. Nothing
-- is stored: the searched text is put together by each query, so producers get
-- no extra column or trigger and their history only shows real changes. That
-- is cheap at the size of an organization (a few thousand producers).
--
-- Best matches come first: a name that starts with what was typed, then names
-- where every word typed starts a word, then names that contain every word,
-- then the producers found elsewhere (town, e-mail, phone, a farm...).
-- Alphabetical within each group, accents ignored, whatever the database
-- collation (in C, "Érablière" would otherwise come after "Zénon").
--
-- p_ids limits the search to some producers. The palette uses it to refresh
-- its "recently viewed" list, so a producer that was deleted, or that the user
-- may no longer see, drops out of it.

create extension if not exists unaccent with schema extensions;

-- 20261122233500 revokes EXECUTE from PUBLIC on every function postgres
-- creates, extension functions included. The search runs as the caller, who
-- must be able to call unaccent.
grant execute on function extensions.unaccent(regdictionary, text) to authenticated;

create function public.search_producers(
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
    cross join lateral (
        select
            lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p.display_name, ''))) as display,
            lower(extensions.unaccent('extensions.unaccent'::regdictionary, concat_ws(' ',
                p.display_name, p.legal_name, p.trade_name, p.contact_name
            ))) as names,
            -- The phone also as bare digits and the postal code also without its
            -- space, so either way of typing them matches.
            lower(extensions.unaccent('extensions.unaccent'::regdictionary, concat_ws(' ',
                p.reference, p.business_number, p.email, p.phone, regexp_replace(p.phone, '\D', '', 'g'),
                p.city, p.region, p.postal_code, replace(p.postal_code, ' ', '')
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

revoke execute on function public.search_producers(text, text, uuid[], integer, integer) from public, anon;
grant execute on function public.search_producers(text, text, uuid[], integer, integer) to authenticated;
