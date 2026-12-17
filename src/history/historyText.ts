import type { RaRecord } from 'react-admin';
import { countryName } from '../address/countries';
import { formatCalendarDate, formatMoney, formatNumber, formatPercent, formatTonnes } from '../lib/format';

export type AuditRow = RaRecord & {
    table_name: string;
    record_id: string;
    action: 'insert' | 'update' | 'delete';
    changed_fields: string[] | null;
    old_data: Record<string, unknown> | null;
    new_data: Record<string, unknown> | null;
    actor_id: string | null;
    actor_email: string | null;
    created_at: string;
};

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Names for the ids a history row holds: the practices of the catalogue, the projects, the farms. */
export type HistoryLookups = {
    practices?: Map<string, { code: string; name: string }>;
    projects?: Map<string, { name: string; code: string | null }>;
    farms?: Map<string, string>;
    /** Partners and document titles, for the documents shared with a partner. */
    partners?: Map<string, string>;
    documents?: Map<string, string>;
    /** External parties: a document filed under one, a project's third-party verifier. */
    externalParties?: Map<string, string>;
    /** Names of the organization's own lists, by code group (client_type, document_category). */
    options?: Record<string, (code: string) => string>;
    /** People named by a livrable or its steps (their responsible person), by id. */
    people?: Map<string, string>;
    /** Producers, for what a livrable is linked to. */
    producers?: Map<string, string>;
};

/** Columns whose values are codes, shown through their labels. */
const CODE_GROUPS: Record<string, string> = {
    status: 'status',
    kind: 'kind',
    category_code: 'category',
    category: 'document_category',
    production_types: 'production_type',
    role: 'role',
    manure_system: 'manure_system',
    event_type: 'event_type',
};

/** The same column name can hold different codes from one table to another. */
const TABLE_CODE_GROUPS: Record<string, Record<string, string>> = {
    producer_contacts: { role: 'contact_role' },
    farms: { client_type: 'client_type', decarbonization_plan: 'tri_state', reduction_practices: 'tri_state' },
    project_producers: { status: 'enrollment_status' },
    project_farms: { status: 'enrollment_status' },
    farm_transfers: { reason: 'transfer_reason' },
    farm_practices: {
        status: 'practice_status',
        follow_up: 'tri_state',
        subsidy: 'tri_state',
        performance_eligible: 'tri_state',
        cost_level: 'cost_level',
    },
    farm_practice_years: {
        proof_received: 'tri_state',
        advisor_verified: 'tri_state',
        adoption_eligible: 'tri_state',
        third_party_verified: 'tri_state',
        third_party_proof: 'tri_state',
    },
    farm_carbon_assessments: { kind: 'assessment_kind', report_status: 'tri_state' },
    external_parties: { party_types: 'external_party_type' },
    // Under the module's own words: app.deliverables.step_status.*.
    deliverable_steps: { status: 'deliverables.step_status' },
};

/** Fields hidden for one table only: when and by whom a livrable or a step was done (the line says who), a step's place. */
const TABLE_HIDDEN_FIELDS: Record<string, string[]> = {
    deliverables: ['done_at', 'done_by'],
    deliverable_steps: ['position', 'done_at', 'done_by', 'deliverable_id'],
};

/** A livrable's and a step's due dates, shown as dates. */
const DATE_FIELDS: Record<string, string[]> = {
    deliverables: ['due_date'],
    deliverable_steps: ['due_date'],
};

const groupOf = (table: string, field: string) => TABLE_CODE_GROUPS[table]?.[field] ?? CODE_GROUPS[field];

/** Bookkeeping columns and ids that say nothing to a reader. */
const HIDDEN_FIELDS = new Set([
    'id', 'organization_id', 'producer_id', 'farm_id', 'document_id', 'user_id', 'created_by', 'created_at', 'updated_at',
    'display_name', 'details', 'file_path', 'thumbnail_path', 'file_kind', 'mime_type', 'image_width', 'image_height',
    'farm_practice_id', 'estimated_total_t', 'seq', 'from_producer_id', 'to_producer_id', 'partner_id',
    // Who confirmed a performance incentive and when: the history line itself says both.
    'performance_confirmed_at', 'performance_confirmed_by',
]);

/** Shown as "changed", without values (paths mean nothing to a reader). */
const VALUELESS_FIELDS = new Set(['avatar_path']);

export type FieldChange = { field: string; label: string; before: string; after: string; valueless: boolean };

const formatValue = (table: string, field: string, value: unknown, translate: Translate, locale: string, lookups: HistoryLookups): string => {
    if (value === null || value === undefined || value === '') return '—';
    if (field === 'practice_id') {
        const practice = lookups.practices?.get(String(value));
        if (practice) return `${practice.code} · ${practice.name}`;
    }
    if (field === 'project_id') {
        const project = lookups.projects?.get(String(value));
        if (project) return project.code || project.name;
    }
    // The external party a document is filed under, or a project's third-party verifier.
    if (field === 'external_party_id' || field === 'verifier_id') {
        const party = lookups.externalParties?.get(String(value));
        if (party) return party;
    }
    // A livrable's or a step's responsible person, by name; a step's weight as such.
    if (field === 'responsible_id') {
        const person = lookups.people?.get(String(value));
        if (person) return person;
    }
    if (table === 'deliverable_steps' && field === 'weight') return `×${formatNumber(Number(value), locale)}`;
    if (DATE_FIELDS[table]?.includes(field) && typeof value === 'string') return formatCalendarDate(value, locale);
    if (field === 'country_code') return countryName(String(value), locale);
    const group = groupOf(table, field);
    const named = (code: unknown) =>
        (group && lookups.options?.[group]?.(String(code))) || (group ? translate(`app.${group}.${code}`, { _: String(code) }) : String(code));
    if (Array.isArray(value)) {
        if (value.length === 0) return '—';
        return value.map(named).join(', ');
    }
    if (group) return named(value);
    if (typeof value === 'boolean') return translate(value ? 'app.common.yes' : 'app.common.no');
    if (field === 'ownership_share') return formatPercent(Number(value) / 100, locale, 2);
    if (typeof value === 'number') return formatNumber(value, locale, 3);
    if (field === 'size_bytes') return String(value);
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return text.length > 80 ? `${text.slice(0, 77)}…` : text;
};

/** What changed in an update, field by field, in words. */
export const fieldChanges = (row: AuditRow, translate: Translate, locale: string, lookups: HistoryLookups = {}): FieldChange[] => {
    if (row.action !== 'update') return [];
    return (row.changed_fields ?? [])
        .filter((field) => !HIDDEN_FIELDS.has(field) && !TABLE_HIDDEN_FIELDS[row.table_name]?.includes(field))
        .map((field) => ({
            field,
            label: translate(`resources.${row.table_name}.fields.${field}`, { _: field }),
            before: formatValue(row.table_name, field, row.old_data?.[field], translate, locale, lookups),
            after: formatValue(row.table_name, field, row.new_data?.[field], translate, locale, lookups),
            valueless: VALUELESS_FIELDS.has(field),
        }));
};

/** A short name for the row the change was about. */
const subjectOf = (row: AuditRow, translate: Translate, locale: string, lookups: HistoryLookups): string => {
    const data = row.new_data ?? row.old_data ?? {};
    const project = data.project_id ? lookups.projects?.get(String(data.project_id)) : undefined;
    switch (row.table_name) {
        case 'producers':
            return String(data.display_name ?? '');
        case 'producer_contacts':
            return String(data.full_name ?? '');
        case 'farms':
            return String(data.name ?? '');
        case 'livestock_inventories':
            return [
                translate(`app.category_short.${data.category_code}`, { _: String(data.category_code) }),
                data.year,
                translate('app.livestock.heads', { count: formatNumber(Number(data.head_count ?? 0), locale, 2) }),
            ].join(' · ');
        case 'farm_inputs':
            return String(data.year ?? '');
        case 'emission_estimates':
            return `${data.year} · ${formatTonnes(Number(data.co2e_kg ?? 0), locale)} ${translate('app.units.t_co2e')}`;
        case 'documents':
            return String(data.title ?? '');
        case 'document_versions':
            return `v${data.version_number ?? '?'} · ${data.file_name ?? ''}`;
        case 'project_producers':
            return project ? project.code || project.name : '';
        case 'project_farms':
            return [project ? project.code || project.name : '', lookups.farms?.get(String(data.farm_id))].filter(Boolean).join(' · ');
        case 'farm_transfers':
            return `${data.farm_name ?? ''} (${data.from_name ?? ''} → ${data.to_name ?? ''})`;
        case 'farm_practices': {
            const practice = lookups.practices?.get(String(data.practice_id));
            return practice ? `${practice.code} · ${practice.name}` : '';
        }
        case 'farm_practice_years':
            return String(data.year ?? '');
        case 'farm_practice_notes': {
            const body = String(data.body ?? '');
            return body.length > 60 ? `${body.slice(0, 57)}…` : body;
        }
        case 'farm_carbon_assessments':
            return `${translate(`app.assessment_kind.${data.kind}`, { _: String(data.kind) })} ${data.year ?? ''}`;
        case 'document_shares':
            return translate('app.history.share_subject', {
                title: lookups.documents?.get(String(data.document_id)) ?? translate('app.history.a_document'),
                partner: lookups.partners?.get(String(data.partner_id)) ?? '?',
            });
        case 'deliverables':
        case 'deliverable_steps':
            return String(data.name ?? '');
        // What a livrable was linked to: its name when known.
        case 'deliverable_links': {
            if (data.project_id) return project ? project.code || project.name : '';
            if (data.farm_id) return lookups.farms?.get(String(data.farm_id)) ?? '';
            if (data.partner_id) return lookups.partners?.get(String(data.partner_id)) ?? '';
            if (data.external_party_id) return lookups.externalParties?.get(String(data.external_party_id)) ?? '';
            return lookups.producers?.get(String(data.producer_id)) ?? '';
        }
        default:
            return '';
    }
};

/**
 * A farm's performance incentive confirmed, changed or withdrawn on its
 * enrollment (project_farms.performance_amount): said as such, not as "a
 * modifié l'inscription".
 */
const performanceChange = (row: AuditRow): { key: string; amount: number | null } | null => {
    if (row.table_name !== 'project_farms' || row.action !== 'update' || !(row.changed_fields ?? []).includes('performance_amount')) return null;
    const before = row.old_data?.performance_amount ?? null;
    const after = row.new_data?.performance_amount ?? null;
    if (after === null) return { key: 'performance_withdrawn', amount: null };
    return { key: before === null ? 'performance_confirmed' : 'performance_changed', amount: Number(after) };
};

/** "a modifié la ferme Ferme du Lac": the sentence after the author's name. */
export const describeChange = (row: AuditRow, translate: Translate, locale: string, lookups: HistoryLookups = {}) => {
    const name = subjectOf(row, translate, locale, lookups);
    const performance = performanceChange(row);
    if (performance) {
        return translate(`app.history.sentence.project_farms.${performance.key}`, {
            name,
            amount: performance.amount === null ? '' : formatMoney(performance.amount, locale, Number.isInteger(performance.amount) ? 0 : 2),
        });
    }
    // An estimate typed in is said as such, not as calculated.
    const action = row.table_name === 'emission_estimates' && row.action === 'insert' && row.new_data?.entry_mode === 'entered' ? 'entered' : row.action;
    return translate(`app.history.sentence.${row.table_name}.${action}`, {
        name,
        _: `${translate(`app.history.action.${row.action}`)} · ${translate(`app.history.table.${row.table_name}`, { _: row.table_name })}`,
    });
};

export const ACTION_COLORS: Record<AuditRow['action'], string> = {
    insert: '#2f8f4e',
    update: '#336eac',
    delete: '#c2416b',
};
