import { useMemo } from 'react';
import { Box, Chip, Stack, Tooltip, Typography, type SxProps, type Theme } from '@mui/material';
import { useGetList, useLocaleState, useTranslate } from 'react-admin';
import { appFr } from '../i18n/fr';
import { tint, tokens } from '../theme';

// The organization's own lists (Paramètres → Listes): partner types, external
// party types, client types, meeting types and document categories. Each is a
// table of the same shape (public.partner_types, external_party_types,
// client_types, event_types, document_categories) whose codes the rows hold. A new organization starts with the values the
// app had built in; their codes stay, added ones get a "custom-…" code from
// the database. System values are the app's own: they keep their name and
// stay offered.

export type OrgListKey = 'partner_types' | 'external_party_types' | 'client_types' | 'event_types' | 'document_categories';

export const ORG_LIST_KEYS: OrgListKey[] = ['partner_types', 'external_party_types', 'client_types', 'event_types', 'document_categories'];

export type OrgOptionRecord = {
    id: string;
    organization_id: string;
    code: string;
    name: string;
    description: string | null;
    emoji: string;
    color: string;
    sort_order: number;
    active: boolean;
    /** The app relies on it (not on partner_types). */
    system?: boolean;
};

/** A value as it is shown: its name and description in the user's language. */
export type OrgOptionView = {
    code: string;
    name: string;
    description: string | null;
    emoji: string;
    color: string;
    active: boolean;
    system: boolean;
};

type Usage = { table: string; column: string; array?: boolean; label: string };

type ListConfig = {
    /** i18n group of the built-in names (app.<group>.<code>) and of their descriptions (app.<group>_hint.<code>). */
    group: string;
    /** i18n prefix of the editor's texts. */
    texts: string;
    /** What uses the list, to count and to keep values in use. */
    usage: Usage[];
    /** The built-in values' emoji and colour, as the database seeds them (shown until the list is loaded). */
    builtIn: Record<string, [emoji: string, color: string]>;
    /** Puts back the deleted defaults. */
    restore: (organizationId: string) => [rpc: string, args: Record<string, unknown>];
};

export const ORG_LISTS: Record<OrgListKey, ListConfig> = {
    partner_types: {
        group: 'partner_type',
        texts: 'app.partner_types',
        usage: [
            { table: 'partners', column: 'partner_types', array: true, label: 'used_by_partners' },
            { table: 'project_partners', column: 'roles', array: true, label: 'used_by_roles' },
        ],
        builtIn: {
            funder: ['💰', '#2f6b3a'],
            // No longer a default (auditors are external parties, 20261128235000): kept for the organizations that still use it.
            auditor: ['🔎', '#2c5f96'],
            advisory: ['🧭', '#22706a'],
            cooperative: ['🤝', '#8a5a0b'],
            processor: ['🏭', '#9a4f1c'],
            government: ['🏛️', '#3f6183'],
            research: ['🔬', '#5845b3'],
            other: ['🏷️', '#5b6b7f'],
        },
        restore: (organizationId) => ['restore_default_partner_types', { p_organization_id: organizationId }],
    },
    // What an external party does (external_parties.party_types). "verifier" is the app's own:
    // a project's third-party verifier is picked among the external parties that have it.
    external_party_types: {
        group: 'external_party_type',
        texts: 'app.external_party_types',
        usage: [{ table: 'external_parties', column: 'party_types', array: true, label: 'used_by' }],
        builtIn: {
            verifier: ['🔎', '#2c5f96'],
            laboratory: ['🧪', '#5845b3'],
            consultant: ['🧭', '#22706a'],
            supplier: ['🚚', '#9a4f1c'],
            government: ['🏛️', '#3f6183'],
            other: ['🏷️', '#5b6b7f'],
        },
        restore: (organizationId) => ['restore_default_options', { p_organization_id: organizationId, p_list: 'external_party_types' }],
    },
    client_types: {
        group: 'client_type',
        texts: 'app.client_types',
        usage: [{ table: 'farms', column: 'client_type', label: 'used_by' }],
        builtIn: { member: ['🤝', '#2f6b3a'], client: ['💼', '#2c5f96'], prospect: ['🌱', '#8a5a0b'] },
        restore: (organizationId) => ['restore_default_options', { p_organization_id: organizationId, p_list: 'client_types' }],
    },
    event_types: {
        group: 'event_type',
        texts: 'app.event_types',
        usage: [{ table: 'calendar_events', column: 'event_type', label: 'used_by' }],
        builtIn: {
            producer_meeting: ['🧑‍🌾', '#2f8f4e'],
            client_meeting: ['🤝', '#336eac'],
            farm_visit: ['🚜', '#b8652a'],
            data_collection: ['📋', '#0f8b8d'],
            report_review: ['📝', '#6a55c8'],
            training: ['🎓', '#c98a00'],
            internal: ['💬', '#5b6b7f'],
            out_of_office: ['🌴', '#c2416b'],
            other: ['📌', '#868d96'],
        },
        restore: (organizationId) => ['restore_default_options', { p_organization_id: organizationId, p_list: 'event_types' }],
    },
    document_categories: {
        group: 'document_category',
        texts: 'app.document_categories',
        usage: [{ table: 'documents', column: 'category', label: 'used_by' }],
        builtIn: {
            ghg_report: ['📊', '#2c5f96'],
            decarbonization_plan: ['🧭', '#22706a'],
            proof: ['✅', '#2f6b3a'],
            contract: ['🤝', '#8a5a0b'],
            invoice: ['🧾', '#9a4f1c'],
            certificate: ['🏅', '#a63d62'],
            lab_analysis: ['🧪', '#5845b3'],
            fertilization_plan: ['🌱', '#4d6b1d'],
            report: ['📄', '#3f6183'],
            photo: ['📷', '#7a3fa0'],
            other: ['📁', '#5b6b7f'],
        },
        restore: (organizationId) => ['restore_default_options', { p_organization_id: organizationId, p_list: 'document_categories' }],
    },
};

const FALLBACK_COLOR = '#5b6b7f';
const frenchGroup = (group: string) => ((appFr.app as Record<string, unknown>)[group] ?? {}) as Record<string, string>;

const byOrder = (a: OrgOptionRecord, b: OrgOptionRecord) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);

/**
 * One of the organization's lists, in its order, and how to show a code. A
 * built-in value nobody renamed reads in the user's language; any other name
 * is shown as the admins wrote it.
 */
export const useOrgList = (list: OrgListKey) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { group, builtIn } = ORG_LISTS[list];
    const { data, isPending, refetch } = useGetList<OrgOptionRecord>(
        list,
        { pagination: { page: 1, perPage: 500 }, sort: { field: 'sort_order', order: 'ASC' } },
        { staleTime: 60_000 },
    );

    return useMemo(() => {
        const names = frenchGroup(group);
        const hints = frenchGroup(`${group}_hint`);
        const types = [...(data ?? [])].sort(byOrder);
        const byCode = new Map(types.map((type) => [type.code, type]));
        const french = locale === 'fr';

        const view = (code: string): OrgOptionView => {
            const type = byCode.get(code);
            if (!type) {
                // Not (yet) loaded, or a code of another organization: the built-in label, else the code.
                return {
                    code,
                    name: names[code] ? translate(`app.${group}.${code}`) : code,
                    description: null,
                    emoji: builtIn[code]?.[0] ?? '🏷️',
                    color: builtIn[code]?.[1] ?? FALLBACK_COLOR,
                    active: true,
                    system: false,
                };
            }
            const untouchedName = !french && names[code] === type.name;
            const untouchedHint = !french && Boolean(type.description) && hints[code] === type.description;
            return {
                code,
                name: untouchedName ? translate(`app.${group}.${code}`) : type.name,
                description: untouchedHint ? translate(`app.${group}_hint.${code}`) : type.description,
                emoji: type.emoji,
                color: type.color,
                active: type.active,
                system: Boolean(type.system),
            };
        };

        /** Codes once each, in the list's order; codes the list does not know come last. */
        const order = (codes: readonly (string | null | undefined)[] | null | undefined): string[] => {
            const unique = [...new Set((codes ?? []).filter((code): code is string => Boolean(code)))];
            const rank = (code: string) => byCode.get(code)?.sort_order ?? Number.MAX_SAFE_INTEGER;
            return unique.sort((a, b) => rank(a) - rank(b) || view(a).name.localeCompare(view(b).name));
        };

        const offered = types.filter((type) => type.active);
        const offeredCodes = offered.map((type) => type.code);

        return {
            list,
            types,
            /** The values offered for new picks (archived ones stay where they are, but are not offered). */
            offered,
            isPending,
            refetch,
            view,
            order,
            label: (code: string | null | undefined) => (code ? view(code).name : ''),
            /** "Bailleur de fonds · Recherche", for a line of text. */
            names: (codes: readonly string[] | null | undefined) => order(codes).map((code) => view(code).name).join(' · '),
            /** Only the codes still offered. */
            offeredOnly: (codes: readonly string[] | null | undefined) => order(codes).filter((code) => byCode.get(code)?.active ?? false),
            /** What a picker shows: the values offered, then those already picked that are no longer offered. */
            pickable: (picked: readonly (string | null | undefined)[] = []) => [
                ...offeredCodes,
                ...order(picked).filter((code) => !offeredCodes.includes(code)),
            ],
            has: (code: string) => byCode.get(code)?.active ?? false,
            /** Whether the admins named it themselves (an added value, or a built-in one renamed). */
            renamed: (code: string) => {
                const type = byCode.get(code);
                return Boolean(type) && names[code] !== type?.name;
            },
        };
    }, [data, isPending, refetch, locale, translate, group, builtIn, list]);
};

/** The value's emoji on a pale square of its colour. */
export const OptionBadge = ({ type, size = 36 }: { type: Pick<OrgOptionView, 'emoji' | 'color'>; size?: number }) => (
    <Box
        aria-hidden
        sx={{
            width: size,
            height: size,
            flexShrink: 0,
            display: 'grid',
            placeItems: 'center',
            borderRadius: `${Math.round(size * 0.3)}px`,
            bgcolor: tint(type.color, 16, tokens.paper),
            border: `1px solid ${tint(type.color, 28, tokens.paper)}`,
            fontSize: Math.round(size * 0.56),
            lineHeight: 1,
        }}
    >
        {type.emoji}
    </Box>
);

/** One value as a chip of its colour: emoji and name; the description on hover. */
export const OptionChip = ({ type, size = 'small', sx }: { type: OrgOptionView; size?: 'small' | 'medium'; sx?: SxProps<Theme> }) => {
    const translate = useTranslate();
    const chip = (
        <Chip
            size={size}
            label={
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.625, minWidth: 0 }}>
                    <Box component="span" aria-hidden sx={{ fontSize: size === 'small' ? 13 : 15, lineHeight: 1 }}>
                        {type.emoji}
                    </Box>
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {type.name}
                    </Box>
                    {!type.active && (
                        <Box component="span" sx={{ color: 'text.secondary', fontWeight: 500 }}>
                            {`(${translate('app.org_lists.archived').toLowerCase()})`}
                        </Box>
                    )}
                </Box>
            }
            sx={[
                {
                    bgcolor: tint(type.color, 10, tokens.paper),
                    border: `1px solid ${tint(type.color, 38, tokens.paper)}`,
                    color: 'text.primary',
                    fontWeight: 600,
                    maxWidth: '100%',
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        />
    );
    if (!type.description) return chip;
    return (
        <Tooltip title={type.description} arrow placement="top-start">
            {chip}
        </Tooltip>
    );
};

/** Several codes of a list as chips, in the list's order. */
export const OptionChips = ({
    list,
    codes,
    empty,
    sx,
}: {
    list: OrgListKey;
    codes: readonly string[] | null | undefined;
    /** Shown when there is none (nothing by default). */
    empty?: string;
    sx?: SxProps<Theme>;
}) => {
    const { order, view } = useOrgList(list);
    const shown = order(codes);
    if (shown.length === 0) {
        return empty ? (
            <Typography variant="body2" color="text.secondary">
                {empty}
            </Typography>
        ) : null;
    }
    return (
        <Stack direction="row" flexWrap="wrap" gap={0.5} sx={sx}>
            {shown.map((code) => (
                <OptionChip key={code} type={view(code)} />
            ))}
        </Stack>
    );
};

/** One code of a list as its chip (nothing when there is none). */
export const OptionValue = ({ list, code }: { list: OrgListKey; code: string | null | undefined }) => {
    const { view } = useOrgList(list);
    return code ? <OptionChip type={view(code)} /> : null;
};
