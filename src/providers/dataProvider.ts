import { HttpError, type DataProvider, type Identifier } from 'react-admin';
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

// One generic provider over Supabase: every resource is the table of the same
// name, filtered by RLS on the server.

type Row = Record<string, unknown>;
type FilterQuery = ReturnType<ReturnType<typeof supabase.from>['select']>;

/** Columns searched by a list's quick search (the `q` filter). */
const SEARCH_COLUMNS: Record<string, string[]> = {
    // Plus the names of their contact people (withContactMatches).
    producers: ['display_name', 'legal_name', 'email', 'reference', 'business_number', 'city', 'region'],
    farms: ['name', 'city'],
    documents: ['title', 'description', 'file_name'],
    partners: ['name', 'legal_name', 'reference', 'city', 'email', 'contact_name'],
    external_parties: ['name', 'legal_name', 'reference', 'city', 'email', 'contact_name'],
    // The library's quick search also reads the tags (written out in tags_text by the database).
    library_entries: ['title', 'description', 'authors', 'source', 'notes', 'url', 'tags_text'],
    projects: ['name', 'code', 'description'],
};

/** Related rows embedded by PostgREST, e.g. a member's name next to the membership. */
const SELECTS: Record<string, string> = {
    memberships: '*, profile:profiles(full_name, email), partner:partners(id, name)',
    producer_assignments: '*, profile:profiles(full_name, email)',
    calendar_events: '*, members:calendar_event_members(user_id), producer:producers(display_name), farm:farms(name)',
    // Projects show their partners' logos, and their farms with each farm's producer (bubbles).
    projects:
        '*, partners:project_partners(id, partner_id, partner:partners(id, name, logo_path, organization_id)), ' +
        'farms:project_farms(id, status, farm_id, producer_id, farm:farms(id, name), producer:producers(id, display_name, avatar_path, organization_id))',
    partners: '*, projects:project_partners(project_id)',
    // An external party and the projects that name it as their verifier (projects.verifier_id).
    external_parties: '*, verified:projects!projects_verifier_id_fkey(id)',
    project_partners:
        '*, partner:partners(id, name, logo_path, organization_id, partner_types, city, status), ' +
        'project:projects(id, name, code, status, start_date, end_date)',
    // An enrolled farm, its handovers (who ran it during the project), its producer and its project.
    // The project comes whole (as for a practice below): its dates and its first counted year
    // (incentives_start_year, 20261129001000) tell the years that count, and `*` reads that
    // column where the database has it without failing where it has not yet.
    project_farms:
        '*, farm:farms(id, name, city, region, production_types, transfers:farm_transfers(id, seq, transferred_on, from_name, to_name, reason)), ' +
        'producer:producers(id, display_name, avatar_path, organization_id, city, region, status), ' +
        'project:projects(*)',
    // A handover, with both producers when the reader may see them (the names of the time otherwise).
    farm_transfers:
        '*, from_producer:producers!farm_transfers_from_producer_id_fkey(id, display_name, avatar_path, organization_id), ' +
        'to_producer:producers!farm_transfers_to_producer_id_fkey(id, display_name, avatar_path, organization_id), farm:farms(id, name)',
    // A practice comes with its farm's enrollment in its project: the farm's performance incentive is
    // confirmed there (project_farms.performance_amount…, 20261130120000). `*` again, so the list
    // reads the same where the database has those columns and where it has not yet.
    farm_practices:
        '*, practice:practices(id, code, name, color, description, active, scope), project:projects(*), ' +
        'farm:farms(id, name, production_types), enrollment:project_farms!farm_practices_project_id_farm_id_fkey(*), ' +
        'years:farm_practice_years(*)',
    farm_practice_notes: '*, author:profiles(full_name, email)',
    // A note, its author, what it is about, and who it is shared with (the author alone sees the shares).
    notes:
        '*, author:profiles(full_name, email), producer:producers(id, display_name), farm:farms(id, name), project:projects(id, name, code), ' +
        'shares:note_shares(id, user_id, partner_id)',
    // A library entry: who added it, and its file when it holds one (a document of its own, 20261214150000).
    library_entries: '*, author:profiles!library_entries_author_fkey(full_name, email), file:documents(*)',
    // Which partners see each document (public.document_shares), for the "shared" mark of the lists.
    documents: '*, shares:document_shares(partner_id)',
    // A share, with its partner and its document (and where that document belongs: its farm, its producer or its project).
    document_shares:
        '*, partner:partners(id, name, logo_path, organization_id), ' +
        'document:documents(id, title, description, category, year, file_kind, file_path, file_name, thumbnail_path, size_bytes, farm_id, producer_id, ' +
        'project_id, created_at, version_number, farm:farms(id, name), producer:producers(id, display_name))',
    // A livrable with its responsible person, a summary of its steps and what it concerns (20261214120100).
    deliverables:
        '*, responsible:profiles!deliverables_responsible_id_fkey(id, full_name, email), ' +
        'steps:deliverable_steps(id, status, weight, due_date, responsible_id), ' +
        'links:deliverable_links(id, project_id, farm_id, producer_id, partner_id, external_party_id, project:projects(id, name, code, status), ' +
        'farm:farms(id, name), producer:producers(id, display_name), partner:partners(id, name), external_party:external_parties(id, name))',
    deliverable_steps: '*, responsible:profiles!deliverable_steps_responsible_id_fkey(id, full_name, email)',
};
// Typed as '*': supabase-js parses select strings at the type level and cannot
// parse one chosen at runtime; the rows are untyped here either way.
const selectFor = (resource: string) => (SELECTS[resource] ?? '*') as '*';

/** Whether the database has projects.incentives_start_year (20261129001000): a project's first counted year. Asked once. */
let incentivesStartColumn: Promise<boolean> | undefined;
export const hasIncentivesStartYear = () =>
    (incentivesStartColumn ??= (async () => {
        const { error } = await supabase.from('projects').select('incentives_start_year').limit(1);
        return error?.code !== '42703';
    })());

/** Embedded objects are read-only: never sent back on save. */
const EMBEDDED_FIELDS = [
    'profile', 'members', 'producer', 'farm', 'farms', 'partners', 'producers', 'projects', 'partner', 'project', 'practice', 'years', 'author',
    'from_producer', 'to_producer', 'shares', 'document', 'verified', 'enrollment', 'file',
    // A livrable's responsible person, steps and links (each saved on its own).
    'responsible', 'steps', 'links',
];

export const DOCUMENTS_BUCKET = 'private';

/**
 * Filter keys may carry an operator: `created_at@gte`, `region@ilike`,
 * `production_types@ov`, `joined_on@is` = 'null' (react-admin drops a null
 * filter value, so "not set" is spelled out).
 */
const OPERATORS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'ilike', 'ov', 'is']);

/**
 * Filters on what a row is linked to, by the table that links them (the key
 * is that table's column): projects filtered by `partner_id` are the projects
 * those partners take part in; producers filtered by `production_types` have
 * a farm with one of them. Each goes through an inner embed of its own
 * (`linked_partner_id`), so the lists the page shows stay whole; it is
 * dropped from the rows afterwards.
 */
const LINKED_FILTERS: Record<string, Record<string, { table: string; operator?: 'in' | 'ov' }>> = {
    projects: {
        partner_id: { table: 'project_partners' },
        producer_id: { table: 'project_farms' },
        farm_id: { table: 'project_farms' },
    },
    producers: { project_id: { table: 'project_farms' }, production_types: { table: 'farms', operator: 'ov' } },
    // Farms filtered by `project_id` are the farms enrolled in those projects.
    farms: { project_id: { table: 'project_farms' } },
    partners: { project_id: { table: 'project_partners' } },
    // Livrables about a record: linked to it (a producer's include those about their farms, whose links carry the producer).
    deliverables: {
        project_id: { table: 'deliverable_links' },
        farm_id: { table: 'deliverable_links' },
        producer_id: { table: 'deliverable_links' },
        partner_id: { table: 'deliverable_links' },
        external_party_id: { table: 'deliverable_links' },
    },
};
const LINKED_PREFIX = 'linked_';

/** Filters that are not a column. */
const DERIVED_FILTERS: Record<string, Record<string, (query: FilterQuery, value: unknown) => FilterQuery>> = {
    projects: {
        // Running at some point in a year: started by its end, not ended before
        // its start. An open start or end counts; a project without dates does not.
        active_in: (query, value) => {
            const year = Number(value);
            if (!Number.isInteger(year) || year < 1900 || year > 2200) return query;
            return query
                .or(`start_date.lte.${year}-12-31,and(start_date.is.null,end_date.not.is.null)`)
                .or(`end_date.gte.${year}-01-01,and(end_date.is.null,start_date.not.is.null)`);
        },
    },
    partners: {
        // In no project: their `projects` embed (SELECTS) is empty, an anti-join.
        without_project: (query, value) => (value ? query.is('projects', null) : query),
    },
    audit_log: {
        // A livrable's history: its own rows, and its steps' and links' (their deliverable_id).
        deliverable_id: (query, value) =>
            /^[0-9a-f-]{36}$/i.test(String(value))
                ? query.or(`record_id.eq.${value},new_data->>deliverable_id.eq.${value},old_data->>deliverable_id.eq.${value}`)
                : query,
    },
    farm_transfers: {
        // A producer's handovers, the farms they handed over and those they took over.
        producer_id: (query, value) =>
            /^[0-9a-f-]{36}$/i.test(String(value)) ? query.or(`from_producer_id.eq.${value},to_producer_id.eq.${value}`) : query,
    },
};

/** Filled by the database (defaults, generated columns, triggers); never sent. */
const SERVER_FIELDS = [
    'id', 'display_name', 'file_kind', 'version_number', 'estimated_total_t', 'created_by', 'created_at', 'updated_at',
    // A library entry's: kept by the database (the tags written out, whom a personal entry belongs to).
    'tags_text', 'private_to',
    ...EMBEDDED_FIELDS,
];
/** Set once, when the row is created: its organization and its parents. */
const FIXED_FIELDS = ['organization_id', 'producer_id', 'farm_id'];
/** What a document or a note is about can change after it is added (its links); its organization cannot. */
const fixedFields = (resource: string) =>
    resource === 'documents' || resource === 'notes'
        ? ['organization_id']
        : // A livrable's links are rows of their own; a step stays with its livrable.
          resource === 'deliverables'
          ? ['organization_id']
          : resource === 'deliverable_steps'
            ? ['organization_id', 'deliverable_id']
            : FIXED_FIELDS;

/** Postgres and PostgREST codes → i18n keys the notification can translate. */
const ERROR_MESSAGES: Record<string, string> = {
    '42501': 'app.errors.not_allowed',
    PGRST116: 'app.errors.not_found_or_not_allowed',
    '23505': 'app.errors.duplicate',
    '23503': 'app.errors.invalid_value',
    '23514': 'app.errors.invalid_value',
    '23502': 'app.errors.invalid_value',
    '22P02': 'app.errors.invalid_value',
    '22023': 'app.errors.invalid_value',
};

/** Database messages that deserve their own sentence. */
const MESSAGE_KEYS: [RegExp, string][] = [
    // The second factor (migration 20261126120000): the session is password-only, ended or too old.
    [/^MFA_REQUIRED$/, 'app.session.code_required'],
    // Temporary passwords (migration 20261130140300): one opens nothing but the screen that replaces it.
    [/^PASSWORD_CHANGE_REQUIRED$/, 'app.account.change_required'],
    [/temporary password needs at least/, 'app.members.password_too_short'],
    // The platform's own operator accounts belong to no organization (migration 20261130140000).
    [/^OPERATOR_ACCOUNT$/, 'app.members.operator_account'],
    [/also belongs to another organization/, 'app.members.other_organization'],
    [/own authenticator/, 'app.members.mfa_reset_self'],
    [/at least one active admin/, 'app.members.last_admin'],
    [/memberships_partner_id_fkey/, 'app.partners.has_users'],
    [/current version cannot be deleted/, 'app.versions.cannot_delete_current'],
    [/nothing recorded for this farm/, 'app.estimate.nothing_recorded'],
    [/project_farms_project_id_farm_id_key/, 'app.projects.farm_already_enrolled'],
    [/already belongs to this producer/, 'app.farm.transfer_same'],
    [/cannot be dated in the future/, 'app.farm.transfer_future'],
    [/must follow one another/, 'app.farm.transfer_order'],
    [/only the latest handover/, 'app.farm.undo_latest_only'],
    [/handed the farm over no longer exists/, 'app.farm.undo_no_producer'],
    [/project_partners_partner_id_fkey/, 'app.partners.in_projects'],
    [/farm_practices_practice_id_fkey/, 'app.practices.in_use'],
    [/partner type in use/, 'app.partner_types.in_use'],
    [/option in use/, 'app.org_lists.in_use'],
    [/system option/, 'app.org_lists.system_hint'],
    [/_org_name_key/, 'app.org_lists.duplicate'],
    [/unknown partner type|unknown (client_types|event_types|document_categories|external_party_types) code/, 'app.org_lists.unknown'],
    [/not offered by the organization/, 'app.farm_practices.not_offered'],
    [/farm_practices_farm_id_practice_id_project_id_key/, 'app.farm_practices.already_planned'],
    [/farm_practices_project_id_farm_id_fkey/, 'app.farm_practices.not_enrolled'],
    [/farm_carbon_assessments_farm_id_kind_year_key/, 'app.program.duplicate_assessment'],
    [/takes part in no project of the document/, 'app.sharing.not_eligible'],
    [/document_shares_document_id_partner_id_key/, 'app.sharing.already_shared'],
    // A project's first counted year stays within its dates (20261129001000).
    [/projects_incentives_start_year_check/, 'app.projects.incentives_start_outside'],
    // A farm's performance incentive, confirmed on its enrollment (20261130120000).
    [/above the project's incentive/, 'app.performance.above_maximum'],
    [/project has no performance incentive/, 'app.performance.no_incentive'],
    // External parties and a project's third-party verifier (20261128235000).
    [/projects_verifier_id_fkey/, 'app.external_parties.in_projects'],
    [/project's verifier must be an external party/, 'app.external_parties.not_a_verifier'],
    [/still verifies projects/, 'app.external_parties.still_verifies'],
    // The library (20261214150000): an address that is not http(s), too many tags, a personal entry changed by someone else.
    [/library_entries_url_check/, 'app.library.error_url'],
    [/an entry has at most 20 tags/, 'app.library.error_tags'],
    [/only the author of an entry/, 'app.library.error_author_only'],
    [/a document is either an uploaded file or a link to a file/, 'app.library.error_file_or_url'],
    [/library_entries_link_needs_url/, 'app.library.error_url_needed'],
    // Livrables (20261214120100).
    [/responsible person is not an active member/, 'app.deliverables.error_responsible'],
    [/a livrable and what it concerns are of one organization/, 'app.deliverables.error_link'],
    [/deliverable_links_\w+_key/, 'app.deliverables.error_link_twice'],
    [/deliverable_steps_weight_check/, 'app.deliverables.weight_hint'],
];

/** Turns a Supabase error into an HttpError whose message is an i18n key when one fits. */
export function raise(error: PostgrestError, status: number): never {
    const specific = MESSAGE_KEYS.find(([pattern]) => pattern.test(error.message))?.[1];
    throw new HttpError(specific ?? ERROR_MESSAGES[error.code] ?? error.message, status, {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
    });
}

/** Drops server-owned fields; an emptied form field is saved as null, not ''. */
const toColumns = (data: Row, omitted: string[]): Row =>
    Object.fromEntries(
        Object.entries(data)
            .filter(([key, value]) => !omitted.includes(key) && value !== undefined)
            .map(([key, value]) => [key, value === '' ? null : value]),
    );

/** Only what the user changed is sent, so the history records real changes. */
const changedFields = (next: Row, previous: Row): Row =>
    Object.fromEntries(
        Object.entries(next).filter(
            ([key, value]) => JSON.stringify(value ?? null) !== JSON.stringify(previous[key] ?? null),
        ),
    );

/** The quick search term, without the characters that would break PostgREST's or=() syntax. */
const searchTerm = (value: unknown) => String(value).replace(/[,()*%\\:"]/g, ' ').trim();

/** Filter key for the producers whose contact people match the quick search (see withContactMatches). */
const CONTACT_MATCHES = 'contact_matches';

/**
 * The producers list's quick search also finds a producer by one of its
 * contact people ("julie" finds Ferme Tremblay inc.): their producers are
 * looked up first (RLS applies), then OR'ed with the producer's own columns.
 */
const withContactMatches = async (resource: string, filter: Row = {}): Promise<Row> => {
    const term = resource === 'producers' && filter.q ? searchTerm(filter.q) : '';
    if (!term) return filter;
    const { data } = await supabase.from('producer_contacts').select('producer_id').ilike('full_name', `%${term}%`).limit(500);
    const ids = [...new Set((data ?? []).map((row) => String(row.producer_id)))];
    return ids.length > 0 ? { ...filter, [CONTACT_MATCHES]: ids } : filter;
};

const applyFilter = <Query extends FilterQuery>(query: Query, resource: string, filter: Row = {}): Query => {
    let filtered = query;
    for (const [key, value] of Object.entries(filter)) {
        if (value === undefined || value === '' || key === CONTACT_MATCHES) continue;

        if (key === 'q') {
            const term = searchTerm(value);
            const columns = SEARCH_COLUMNS[resource] ?? [];
            if (term && columns.length > 0) {
                const matches = columns.map((column) => `${column}.ilike.*${term}*`);
                const contactMatches = filter[CONTACT_MATCHES];
                if (Array.isArray(contactMatches) && contactMatches.length > 0) matches.push(`id.in.(${contactMatches.join(',')})`);
                filtered = filtered.or(matches.join(','));
            }
            continue;
        }

        const derived = DERIVED_FILTERS[resource]?.[key];
        if (derived) {
            filtered = derived(filtered, value) as Query;
            continue;
        }

        const [column, operator = 'eq'] = key.split('@');
        if (!OPERATORS.has(operator)) continue;

        if (value === null) filtered = filtered.is(column, null);
        else if (operator === 'is') {
            if (value === 'null') filtered = filtered.is(column, null);
        } else if (operator === 'ov') {
            // An array column sharing at least one value: `production_types@ov`.
            const values = Array.isArray(value) ? value : [value];
            if (values.length > 0) filtered = filtered.overlaps(column, values);
        } else if (Array.isArray(value)) {
            if (value.length > 0) filtered = filtered.in(column, value);
        } else if (operator === 'ilike') {
            filtered = filtered.ilike(column, `%${String(value).replace(/[%_\\]/g, '\\$&')}%`);
        } else {
            filtered = filtered.filter(column, operator, value);
        }
    }
    return filtered;
};

const idList = (value: unknown): string[] =>
    (Array.isArray(value) ? value : [value]).filter((item) => item !== undefined && item !== null && item !== '').map(String);

/** A list's rows, counted and filtered; linked filters become inner embeds. */
const listQuery = (resource: string, filter: Row = {}) => {
    const linked = LINKED_FILTERS[resource] ?? {};
    const matches = Object.keys(linked)
        .map((key) => [key, idList(filter[key])] as const)
        .filter(([, ids]) => ids.length > 0);
    const select = [selectFor(resource), ...matches.map(([key]) => `${LINKED_PREFIX}${key}:${linked[key].table}!inner(${key})`)].join(', ');
    let query = supabase.from(resource).select(select as '*', { count: 'exact' });
    for (const [key, values] of matches) {
        const column = `${LINKED_PREFIX}${key}.${key}`;
        query = linked[key].operator === 'ov' ? query.overlaps(column, values) : query.in(column, values);
    }
    const rest = Object.fromEntries(Object.entries(filter).filter(([key]) => !(key in linked)));
    return applyFilter(query, resource, rest);
};

/** Drops the embeds that only served a linked filter. */
const listRows = (resource: string, rows: unknown[] | null): Row[] => {
    const data = (rows ?? []) as Row[];
    if (!LINKED_FILTERS[resource]) return data;
    return data.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith(LINKED_PREFIX))));
};

/**
 * The API answers at most so many rows per request, whatever the range asked
 * for (PostgREST's "max rows": 1,000 on Supabase unless the project's setting
 * was changed), and it cuts without a word.
 */
const API_ROWS = 1000;
/** Ids looked up per request: short enough for the request's address, and never more rows than the API gives at once. */
const ID_BATCH = 100;

type Sort = { field: string; order: string };

/**
 * The rows `from`…`to` of a list, read in as many steps as the API needs and
 * put back together. The overview, "Suivi du programme" and the pickers ask
 * for every row at once (5,000): asked for in one request, the list came back
 * cut at 1,000 rows, and the totals built on it were wrong without any sign.
 * Each step starts where the last one stopped, so a lower limit on the
 * server only means more steps.
 *
 * Rows are ordered by the list's sort, then by id: without a fixed order
 * between rows that sort alike, two steps (or two pages of a list) could
 * show the same row twice and leave another out.
 */
const readRows = async (query: () => FilterQuery, sort: Sort, from: number, to: number) => {
    const rows: Row[] = [];
    const seen = new Set<unknown>();
    let total = 0;
    let next = from;
    for (;;) {
        let step = query().order(sort.field, { ascending: sort.order === 'ASC' });
        if (sort.field !== 'id') step = step.order('id', { ascending: true });
        const { data, error, count, status } = await step.range(next, Math.min(to, next + API_ROWS - 1));
        if (error) raise(error, status);
        const got = (data ?? []) as unknown as Row[];
        // A row added by someone else between two steps shifts the ones after it: the row read twice is kept once.
        for (const row of got) {
            if (row.id !== undefined && row.id !== null) {
                if (seen.has(row.id)) continue;
                seen.add(row.id);
            }
            rows.push(row);
        }
        total = count ?? rows.length;
        next += got.length;
        if (got.length === 0 || next > to || next >= total) break;
    }
    return { rows, total };
};

/**
 * A list asked for whole: the overview and "Suivi du programme" add their
 * figures up from every row, so a list that stopped short would give wrong
 * totals. Read in steps (readRows); both pages use this one value, so they
 * share what is loaded.
 */
export const EVERY_ROW = { pagination: { page: 1, perPage: 100_000 } };

/** Every row of a table the user may read, only the columns named: for a count that must not stop at the API's limit. */
export const readAll = async <T>(resource: string, columns: string): Promise<T[]> => {
    const { rows } = await readRows(() => supabase.from(resource).select(columns as '*', { count: 'exact' }), { field: 'id', order: 'ASC' }, 0, Number.MAX_SAFE_INTEGER);
    return rows as T[];
};

/** Removes files from Storage after their rows are gone; a leftover file is harmless, so failures only log. */
const removeFiles = async (paths: (string | null | undefined)[]) => {
    const existing = paths.filter((path): path is string => Boolean(path));
    if (existing.length === 0) return;
    const { error } = await supabase.storage.from(DOCUMENTS_BUCKET).remove(existing);
    if (error) console.warn('Storage cleanup failed', error);
};

const filesOf = (rows: Row[]) => rows.flatMap((row) => [row.file_path as string, row.thumbnail_path as string | null]);

/**
 * Every file a document owns: each of its versions (the current one included,
 * versions are rows of document_versions) and their thumbnails.
 */
const documentFiles = async (documentIds: unknown[]) => {
    const { data } = await supabase.from('document_versions').select('file_path, thumbnail_path').in('document_id', documentIds);
    return filesOf(data ?? []);
};

/** A producer's documents and versions are deleted with it (cascade); their files and picture must go too. */
const producerFiles = async (producerIds: unknown[]) => {
    const [{ data: versions }, { data: producers }] = await Promise.all([
        supabase.from('document_versions').select('file_path, thumbnail_path').in('producer_id', producerIds),
        supabase.from('producers').select('avatar_path').in('id', producerIds),
    ]);
    return [...filesOf(versions ?? []), ...(producers ?? []).map((row) => row.avatar_path as string | null)];
};

/** The logos of partners or of external parties: both keep theirs in `logo_path`. */
const logoFiles = async (table: 'partners' | 'external_parties', ids: unknown[]) => {
    const { data } = await supabase.from(table).select('logo_path').in('id', ids);
    return (data ?? []).map((row) => row.logo_path as string | null);
};

/** A library entry's file is a document of its own, deleted with the entry: its versions' files must go too. */
const libraryFiles = async (entryIds: unknown[]) => {
    const { data } = await supabase.from('documents').select('id').in('library_entry_id', entryIds);
    return documentFiles((data ?? []).map((row) => row.id));
};

const filesToRemove = (resource: string, ids: unknown[]) => {
    if (resource === 'library_entries') return libraryFiles(ids);
    if (resource === 'producers') return producerFiles(ids);
    if (resource === 'documents') return documentFiles(ids);
    if (resource === 'partners' || resource === 'external_parties') return logoFiles(resource, ids);
    return Promise.resolve([]);
};

export const removeStoredFiles = (paths: (string | null | undefined)[]) => removeFiles(paths);

export const dataProvider: DataProvider = {
    async getList(resource, params) {
        const { page, perPage } = params.pagination ?? { page: 1, perPage: 25 };
        const sort = params.sort ?? { field: 'id', order: 'ASC' };
        const filter = await withContactMatches(resource, params.filter);
        const { rows, total } = await readRows(() => listQuery(resource, filter), sort, (page - 1) * perPage, page * perPage - 1);
        return { data: listRows(resource, rows) as never[], total };
    },

    async getOne(resource, params) {
        const { data, error, status } = await supabase
            .from(resource)
            .select(selectFor(resource))
            .eq('id', params.id)
            .single();
        if (error) raise(error, status);
        return { data };
    },

    // In batches: hundreds of ids in one request make an address too long for the server, and past 1,000 the answer would be cut.
    async getMany(resource, params) {
        const ids = [...new Set(params.ids)];
        const batches = Array.from({ length: Math.ceil(ids.length / ID_BATCH) }, (_, index) => ids.slice(index * ID_BATCH, (index + 1) * ID_BATCH));
        const answers = await Promise.all(batches.map((batch) => supabase.from(resource).select(selectFor(resource)).in('id', batch)));
        const rows: unknown[] = [];
        for (const { data, error, status } of answers) {
            if (error) raise(error, status);
            rows.push(...(data ?? []));
        }
        return { data: rows as never[] };
    },

    async getManyReference(resource, params) {
        const { page, perPage } = params.pagination;
        const { rows, total } = await readRows(
            () => listQuery(resource, params.filter).eq(params.target, params.id),
            params.sort,
            (page - 1) * perPage,
            page * perPage - 1,
        );
        return { data: listRows(resource, rows) as never[], total };
    },

    async create(resource, params) {
        if (resource === 'projects') return { data: await createProject(params.data) };
        const { data, error, status } = await supabase
            .from(resource)
            .insert(toColumns(params.data, SERVER_FIELDS))
            .select(selectFor(resource))
            .single();
        if (error) raise(error, status);
        return { data };
    },

    async update(resource, params) {
        if (resource === 'projects') return { data: await updateProject(params.id, params.data, params.previousData ?? {}) };
        const changes = changedFields(
            toColumns(params.data, [...SERVER_FIELDS, ...fixedFields(resource)]),
            params.previousData ?? {},
        );
        if (Object.keys(changes).length === 0) return { data: params.previousData };

        const { data, error, status } = await supabase
            .from(resource)
            .update(changes)
            .eq('id', params.id)
            .select(selectFor(resource))
            .single();
        if (error) raise(error, status);
        return { data };
    },

    async updateMany(resource, params) {
        const { data, error, status } = await supabase
            .from(resource)
            .update(toColumns(params.data, [...SERVER_FIELDS, ...fixedFields(resource)]))
            .in('id', params.ids)
            .select('id');
        if (error) raise(error, status);
        return { data: (data ?? []).map((row) => row.id) };
    },

    // Rows first (RLS decides), then their files.
    async delete(resource, params) {
        const files = await filesToRemove(resource, [params.id]);
        const { data, error, status } = await supabase
            .from(resource)
            .delete()
            .eq('id', params.id)
            .select(selectFor(resource))
            .single();
        if (error) raise(error, status);
        await removeFiles(files);
        return { data };
    },

    async deleteMany(resource, params) {
        const files = await filesToRemove(resource, params.ids);
        const { data, error, status } = await supabase.from(resource).delete().in('id', params.ids).select('id');
        if (error) raise(error, status);
        const rows = (data ?? []) as unknown as Row[];
        await removeFiles(files);
        return { data: rows.map((row) => row.id as Identifier) };
    },
};

type PartnerPicks = { partner_id: string; roles?: string[] }[];

/**
 * A project is created with its partners and farms in one call
 * (public.create_project), either list possibly empty.
 */
const createProject = async (values: Row) => {
    const { partner_list: partners = [], farm_list: farms = [], ...project } = values as Row & {
        partner_list?: PartnerPicks;
        farm_list?: { farm_id: string; enrolled_on?: string | null }[];
    };
    const { data: id, error, status } = await supabase.rpc('create_project', {
        p_project: toColumns(project, SERVER_FIELDS),
        p_partners: partners,
        p_farms: farms.map(({ farm_id, enrolled_on }) => ({ farm_id, enrolled_on: enrolled_on || null })),
    });
    if (error) raise(error, status);
    // create_project lists the columns it fills: the first counted year is set right after.
    const firstYear = project.incentives_start_year;
    if (firstYear !== undefined && firstYear !== null && firstYear !== '' && (await hasIncentivesStartYear())) {
        const set = await supabase.from('projects').update({ incentives_start_year: firstYear }).eq('id', id);
        if (set.error) raise(set.error, set.status);
    }
    const created = await supabase.from('projects').select(selectFor('projects')).eq('id', id).single();
    if (created.error) raise(created.error, created.status);
    return created.data;
};

/** A project's changes, those that differ from what was read. */
const updateProject = async (id: Identifier, values: Row, previous: Row) => {
    const changes = changedFields(toColumns(values, [...SERVER_FIELDS, ...FIXED_FIELDS]), previous);
    if (Object.keys(changes).length === 0) return previous;
    const { data: row, error, status } = await supabase.from('projects').update(changes).eq('id', id).select(selectFor('projects')).single();
    if (error) raise(error, status);
    return row;
};

/** Calls a database function, with the same error handling as the provider. */
export async function callRpc<T>(name: string, args: Row = {}): Promise<T> {
    const { data, error, status } = await supabase.rpc(name, args);
    if (error) raise(error, status);
    return data as T;
}
