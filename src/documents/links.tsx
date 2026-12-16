import { useMemo, useState, type ComponentType, type ReactElement } from 'react';
import { Autocomplete, Box, Chip, Stack, TextField, Typography, createFilterOptions } from '@mui/material';
import { useCanAccess, useGetList, useGetManyAggregate, usePermissions, useTranslate, type RaRecord } from 'react-admin';
import { useFormContext, useWatch } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { ExternalPartiesIcon, FarmsIcon, PartnersIcon, ProducersIcon, ProjectsIcon, type NavIconProps } from '../icons';
import { useOrgList } from '../orgLists/orgLists';
import {
    CreateOptionLine,
    ExternalPartyQuickCreate,
    PartnerQuickCreate,
    ProducerQuickCreate,
    isCreateOption,
    typedOf,
    useCreated,
    withCreateOption,
} from '../quickCreate';
// (Its own file, not the folder's index: see src/projects/ProjectForm.tsx.)
import { FarmQuickCreate } from '../quickCreate/FarmQuickCreate';
import { tokens } from '../theme';

// What a document is about, besides its file: a producer (and one of their
// farms), a project, a partner, an external party (an auditor, a laboratory:
// an outside organization that is not a partner). Each has its own field: a
// partner and an external party are never picked in the same one. Every link
// is optional; a document with none is one of the organization's own (a
// program guide, an agreement…). Linking to a partner or to an external party
// files the document under it: it does not show it to them (only sharing
// shows a document to a partner, public.document_shares; an external party
// sees nothing).

export const LINK_KINDS = ['producer', 'farm', 'project', 'partner', 'external_party'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export type Links = {
    producer_id: string | null;
    farm_id: string | null;
    project_id: string | null;
    partner_id: string | null;
    external_party_id: string | null;
};

export const LINK_SOURCE = {
    producer: 'producer_id',
    farm: 'farm_id',
    project: 'project_id',
    partner: 'partner_id',
    external_party: 'external_party_id',
} as const satisfies Record<LinkKind, keyof Links>;
export const LINK_SOURCES = LINK_KINDS.map((kind) => LINK_SOURCE[kind]);
const LINK_RESOURCE: Record<LinkKind, string> = {
    producer: 'producers',
    farm: 'farms',
    project: 'projects',
    partner: 'partners',
    external_party: 'external_parties',
};
export const LINK_ICONS: Record<LinkKind, ComponentType<NavIconProps>> = {
    producer: ProducersIcon,
    farm: FarmsIcon,
    project: ProjectsIcon,
    partner: PartnersIcon,
    external_party: ExternalPartiesIcon,
};

const nameOf = (kind: LinkKind, record: RaRecord | undefined) => {
    if (!record) return '';
    if (kind === 'producer') return String(record.display_name ?? '');
    if (kind === 'project') return record.code ? `${record.code} · ${record.name}` : String(record.name ?? '');
    return String(record.name ?? '');
};

/** The links a record holds, in the order of LINK_KINDS, limited to `kinds`. */
export const linksOf = (record: Partial<Links> | undefined, kinds: readonly LinkKind[] = LINK_KINDS) =>
    kinds.flatMap((kind) => {
        const id = record?.[LINK_SOURCE[kind]];
        return id ? [{ kind, id: String(id) }] : [];
    });

/**
 * A linked record's name, page and what it is ("Partenaire", "Intervenant externe"…).
 * Lists ask for theirs together: one request per kind of link.
 */
export const useLinkTarget = (kind: LinkKind, id: string) => {
    const { data } = useGetManyAggregate(LINK_RESOURCE[kind], { ids: [id] });
    const record = data?.[0];
    return {
        name: nameOf(kind, record),
        /** For tight spots (a list's cell): a project's code when it has one. */
        short: kind === 'project' && record?.code ? String(record.code) : nameOf(kind, record),
        path: `/${LINK_RESOURCE[kind]}/${id}/show`,
        label: `app.documents.link_kinds.${kind}`,
    };
};

// Display ------------------------------------------------------------------------------------------

const LinkItem = ({ kind, id }: { kind: LinkKind; id: string }) => {
    const translate = useTranslate();
    const { name, short, label } = useLinkTarget(kind, id);
    const Icon = LINK_ICONS[kind];
    return (
        <Box
            component="span"
            title={translate('app.documents.link_title', { kind: translate(label), name })}
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0, maxWidth: '100%' }}
        >
            <Icon size={15} />
            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {short || '…'}
            </Box>
        </Box>
    );
};

/** A document's links as small icon + name items (a table cell, a phone line, a card). */
export const LinkItems = ({ record, kinds = LINK_KINDS, noWrap = false }: { record: Partial<Links> | undefined; kinds?: readonly LinkKind[]; noWrap?: boolean }) => {
    const links = linksOf(record, kinds);
    if (links.length === 0) return null;
    return (
        <Stack
            direction="row"
            columnGap={1.25}
            rowGap={0.25}
            alignItems="center"
            flexWrap={noWrap ? 'nowrap' : 'wrap'}
            sx={{ minWidth: 0, overflow: 'hidden', fontSize: 13, lineHeight: 1.4 }}
        >
            {links.map((link) => (
                <LinkItem key={link.kind} {...link} />
            ))}
        </Stack>
    );
};

/** The "Lié à" column: what the document is about, or a faint dash. */
export const LinksCell = ({ record, kinds }: { record: Partial<Links> | undefined; kinds: readonly LinkKind[] }) =>
    linksOf(record, kinds).length > 0 ? (
        <Box sx={{ maxWidth: 200 }}>
            <LinkItems record={record} kinds={kinds} />
        </Box>
    ) : (
        <Box component="span" sx={{ color: 'text.disabled' }}>
            —
        </Box>
    );

const LinkChip = ({ kind, id }: { kind: LinkKind; id: string }) => {
    const translate = useTranslate();
    const { name, path, label } = useLinkTarget(kind, id);
    const Icon = LINK_ICONS[kind];
    return (
        <Chip
            size="small"
            variant="outlined"
            icon={<Icon size={16} />}
            label={name || '…'}
            title={translate(label)}
            component={Link}
            to={path}
            clickable
        />
    );
};

/** The links as chips that open each page (the document's header). */
export const LinkChips = ({ record }: { record: Partial<Links> }) => (
    <>
        {linksOf(record).map((link) => (
            <LinkChip key={link.kind} {...link} />
        ))}
    </>
);

const LinkLine = ({ kind, id }: { kind: LinkKind; id: string }) => {
    const translate = useTranslate();
    const { name, path, label } = useLinkTarget(kind, id);
    const Icon = LINK_ICONS[kind];
    return (
        <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
            <Box
                sx={{
                    width: 34,
                    height: 34,
                    flexShrink: 0,
                    display: 'grid',
                    placeItems: 'center',
                    borderRadius: '10px',
                    bgcolor: tokens.surface,
                    border: `1px solid ${tokens.divider}`,
                }}
            >
                <Icon size={20} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ lineHeight: 1.2 }}>
                    {translate(label)}
                </Typography>
                <Typography
                    variant="body2"
                    component={Link}
                    to={path}
                    noWrap
                    sx={{ display: 'block', fontWeight: 600, color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                >
                    {name || '…'}
                </Typography>
            </Box>
        </Stack>
    );
};

/** Two per row when the card is wide enough (a dialog), one per row in a narrow card (a page's side column, a phone). */
const twoWhenRoomy = (minWidth: number) => ({
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    [`@container (min-width: ${minWidth}px)`]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
});

/** One line per link: what it is, and the name that opens its page (the document's "Lié à" card). */
export const LinksList = ({ record }: { record: Partial<Links> }) => (
    <Box sx={{ containerType: 'inline-size' }}>
        <Box sx={{ ...twoWhenRoomy(560), gap: 1.5 }}>
            {linksOf(record).map((link) => (
                <LinkLine key={link.kind} {...link} />
            ))}
        </Box>
    </Box>
);

// Choosing -----------------------------------------------------------------------------------------

export type LinkOption = {
    kind: LinkKind | 'none';
    id: string;
    label: string;
    secondary?: string;
    /** A farm's producer: picking the farm picks them too. */
    producerId?: string;
};

const MANY = { page: 1, perPage: 1000 };

/**
 * What a document can be linked to, as picker options: the producers, farms
 * (with their producer), projects, partners and external parties (with what
 * they do) the user sees. Loaded only once `enabled` (a picker opened, a
 * dialog shown).
 */
export const useLinkOptions = (enabled: boolean) => {
    const byName = { pagination: MANY, sort: { field: 'name', order: 'ASC' as const } };
    const producers = useGetList('producers', { pagination: MANY, sort: { field: 'display_name', order: 'ASC' } }, { enabled });
    const farms = useGetList('farms', byName, { enabled });
    const projects = useGetList('projects', byName, { enabled });
    const partners = useGetList('partners', byName, { enabled });
    const externalParties = useGetList('external_parties', byName, { enabled });
    const { names: partyTypeNames } = useOrgList('external_party_types');

    const options = useMemo(() => {
        const producerName = new Map((producers.data ?? []).map((producer) => [String(producer.id), nameOf('producer', producer)]));
        return {
            producer: (producers.data ?? []).map(
                (record): LinkOption => ({ kind: 'producer', id: String(record.id), label: nameOf('producer', record), secondary: record.city || undefined }),
            ),
            farm: (farms.data ?? []).map(
                (record): LinkOption => ({
                    kind: 'farm',
                    id: String(record.id),
                    label: nameOf('farm', record),
                    secondary: producerName.get(String(record.producer_id)),
                    producerId: String(record.producer_id),
                }),
            ),
            project: (projects.data ?? []).map((record): LinkOption => ({ kind: 'project', id: String(record.id), label: nameOf('project', record) })),
            partner: (partners.data ?? []).map((record): LinkOption => ({ kind: 'partner', id: String(record.id), label: nameOf('partner', record) })),
            // Each with what it does ("Audit et vérification"), which tells an auditor from a laboratory.
            external_party: (externalParties.data ?? []).map(
                (record): LinkOption => ({
                    kind: 'external_party',
                    id: String(record.id),
                    label: nameOf('external_party', record),
                    secondary: partyTypeNames(record.party_types) || undefined,
                }),
            ),
        } satisfies Record<LinkKind, LinkOption[]>;
    }, [producers.data, farms.data, projects.data, partners.data, externalParties.data, partyTypeNames]);

    const isPending = enabled && (producers.isPending || farms.isPending || projects.isPending || partners.isPending || externalParties.isPending);
    return { options, isPending };
};

/** The heading of an option's group in a picker ("Producteurs", "Intervenants externes"…). */
export const linkGroupKey = (option: LinkOption) => (option.kind === 'none' ? '' : `app.documents.link_groups.${option.kind}`);

/**
 * Who may keep a document without a producer: those who write every
 * producer's documents, or who manage the project or partner it is linked
 * to (public.documents' policies). An advisor files theirs under a producer.
 * A link to an external party opens no right: it only says what the document
 * is about.
 */
export const useCanFileWithoutProducer = () => {
    const { permissions } = usePermissions<string[]>();
    const list = Array.isArray(permissions) ? permissions : [];
    return (links: Pick<Links, 'project_id' | 'partner_id'>) =>
        list.includes('producers.write_all') ||
        (Boolean(links.project_id) && list.includes('projects.manage')) ||
        (Boolean(links.partner_id) && list.includes('partners.manage'));
};

/** An option in a picker: its icon, its name and what helps tell it apart (a farm's producer). */
export const LinkOptionLine = ({ option }: { option: LinkOption }) => {
    const Icon = option.kind === 'none' ? null : LINK_ICONS[option.kind];
    return (
        <Stack direction="row" gap={1} alignItems="center" sx={{ minWidth: 0 }}>
            {Icon ? (
                <Icon size={18} />
            ) : (
                <Box component="span" sx={{ width: 18, textAlign: 'center', color: 'text.secondary' }} aria-hidden>
                    ∅
                </Box>
            )}
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" noWrap sx={option.kind === 'none' ? { fontStyle: 'italic' } : undefined}>
                    {option.label}
                </Typography>
                {option.secondary && (
                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                        {option.secondary}
                    </Typography>
                )}
            </Box>
        </Stack>
    );
};

/** The kinds of record a document's picker can create on the spot (a project is never created from here). */
type CreatableKind = Exclude<LinkKind, 'project'>;

const matchingLinks = createFilterOptions<LinkOption>();

const LinkPicker = ({
    kind,
    label,
    options,
    value,
    onChange,
    onCreate,
    disabled,
    required,
    helperText,
    loading,
}: {
    kind: LinkKind;
    label: string;
    options: LinkOption[];
    value: string | null;
    onChange: (option: LinkOption | null) => void;
    /** Adds the list's "create" line: called with what was typed, to open the record's dialog. */
    onCreate?: (typed: string) => void;
    disabled?: boolean;
    required?: boolean;
    helperText?: string;
    loading?: boolean;
}) => {
    const translate = useTranslate();
    const selected = options.find((option) => option.id === value) ?? null;
    const grouped = new Set(options.map(linkGroupKey)).size > 1;
    const Icon = LINK_ICONS[kind];
    return (
        <Autocomplete
            className={`ra-input ra-input-${LINK_SOURCE[kind]}`}
            options={options}
            value={selected}
            loading={loading}
            disabled={disabled}
            disableClearable={required && Boolean(selected)}
            filterOptions={onCreate ? (list, state) => withCreateOption(matchingLinks(list, state), state.inputValue, 'label', { kind }) : undefined}
            onChange={(_event, option) => {
                if (onCreate && isCreateOption(option)) onCreate(typedOf(option, 'label'));
                else onChange(option);
            }}
            groupBy={grouped ? (option) => translate(linkGroupKey(option)) : undefined}
            getOptionLabel={(option) => option.label}
            isOptionEqualToValue={(option, current) => option.id === current.id}
            renderOption={({ key, ...props }, option) => (
                <li key={key} {...props}>
                    {isCreateOption(option) && kind !== 'project' ? <CreateOptionLine kind={kind} typed={option.label} /> : <LinkOptionLine option={option} />}
                </li>
            )}
            noOptionsText={translate('app.documents.link_no_options')}
            loadingText={translate('ra.page.loading')}
            renderInput={(params) => (
                <TextField
                    {...params}
                    label={label}
                    placeholder={required ? undefined : translate('app.documents.link_none')}
                    required={required}
                    error={required && !selected}
                    helperText={helperText}
                    InputLabelProps={{ ...params.InputLabelProps, shrink: true }}
                    InputProps={{
                        ...params.InputProps,
                        startAdornment: (
                            <>
                                <Box component="span" sx={{ display: 'inline-flex', ml: 0.5, mr: 0.25, opacity: selected ? 1 : 0.55 }} aria-hidden>
                                    <Icon size={18} />
                                </Box>
                                {params.InputProps.startAdornment}
                            </>
                        ),
                    }}
                />
            )}
        />
    );
};

type PickersProps = {
    value: Links;
    onChange: (next: Links) => void;
    /** Links set by where the document is added (a producer's, farm's or project's page): not offered. */
    locked?: Partial<Record<LinkKind, boolean>>;
    /** Show the locked links too, greyed (a practice's proof keeps its producer and farm). */
    showLocked?: boolean;
    /** Why the locked links cannot change, under them. */
    lockedHint?: string;
    /** Offers only these farms (e.g. a project's), with their producers. */
    farmIds?: string[];
    /** Offers only these partners (e.g. a project's). */
    partnerIds?: string[];
    disabled?: boolean;
};

/**
 * Optional pickers for what a document is about. A farm brings its producer
 * along; another producer drops a farm that is not theirs. Without the right
 * to keep documents apart from producers, the producer is required.
 *
 * A producer, a farm of the chosen producer, a partner or an external party
 * that does not exist yet is created from its picker's list, over the form,
 * by those who may create it, and picked at once. Not where the pickers are
 * limited to a project's farms or partners: a record created there would not
 * be one of them.
 */
export const LinkPickers = ({ value, onChange, locked = {}, showLocked = false, lockedHint, farmIds, partnerIds, disabled }: PickersProps) => {
    const translate = useTranslate();
    const { options: listed, isPending } = useLinkOptions(true);
    const canFileWithoutProducer = useCanFileWithoutProducer();
    const producerRequired = !canFileWithoutProducer(value);
    const { canAccess: canCreateProducer } = useCanAccess({ resource: 'producers', action: 'create' });
    const { canAccess: canCreateFarm } = useCanAccess({ resource: 'farms', action: 'create' });
    const { canAccess: canCreatePartner } = useCanAccess({ resource: 'partners', action: 'create' });
    const { canAccess: canCreateParty } = useCanAccess({ resource: 'external_parties', action: 'create' });
    // Created from here: offered and shown before the lists are read again (a picked id that is not an option shows an empty field).
    const { created, add: addCreated } = useCreated<LinkOption>();
    const [creating, setCreating] = useState<{ kind: CreatableKind; typed: string } | null>(null);
    const options = useMemo(() => {
        const withCreated = (kind: LinkKind) => {
            const known = new Set(listed[kind].map((option) => option.id));
            return [...listed[kind], ...created.filter((option) => option.kind === kind && !known.has(option.id))];
        };
        return {
            producer: withCreated('producer'),
            farm: withCreated('farm'),
            project: listed.project,
            partner: withCreated('partner'),
            external_party: withCreated('external_party'),
        } satisfies Record<LinkKind, LinkOption[]>;
    }, [listed, created]);

    const farmFilter = farmIds ? new Set(farmIds) : null;
    const farmOptions = options.farm.filter(
        (option) => (!farmFilter || farmFilter.has(option.id)) && (!value.producer_id || option.producerId === value.producer_id),
    );
    const producerOptions = farmFilter
        ? options.producer.filter((option) => options.farm.some((farm) => farmFilter.has(farm.id) && farm.producerId === option.id))
        : options.producer;
    // On a project's page: its partners (one already chosen stays offered).
    const partnerFilter = partnerIds ? new Set(partnerIds) : null;
    const partnerOptions = partnerFilter
        ? options.partner.filter((option) => partnerFilter.has(option.id) || option.id === value.partner_id)
        : options.partner;

    const set = (changes: Partial<Links>) => onChange({ ...value, ...changes });
    const shown = (kind: LinkKind) => showLocked || !locked[kind];
    /** Opens a kind's creation dialog, where it may be created: the right to, a field that can change, and no project limiting the picker. */
    const creates = (kind: CreatableKind, allowed: boolean | undefined) =>
        allowed && !disabled && !locked[kind] ? (typed: string) => setCreating({ kind, typed }) : undefined;
    const owner = options.producer.find((option) => option.id === value.producer_id);
    const createsFarm = creates('farm', canCreateFarm && !farmFilter && Boolean(owner));

    const pickers: { kind: LinkKind; node: ReactElement }[] = [];
    if (shown('producer')) {
        pickers.push({
            kind: 'producer',
            node: (
                <LinkPicker
                    kind="producer"
                    label={translate('app.documents.link_kinds.producer')}
                    options={producerOptions}
                    value={value.producer_id}
                    loading={isPending}
                    required={producerRequired && !locked.producer}
                    disabled={disabled || locked.producer}
                    helperText={producerRequired && !value.producer_id ? translate('app.documents.link_producer_required') : undefined}
                    onCreate={creates('producer', canCreateProducer && !farmFilter)}
                    onChange={(option) => {
                        const producerId = option?.id ?? null;
                        const farm = options.farm.find((item) => item.id === value.farm_id);
                        set({ producer_id: producerId, farm_id: farm && farm.producerId === producerId ? value.farm_id : null });
                    }}
                />
            ),
        });
    }
    // A producer without farms: nothing to pick, unless one can be created for them.
    if (shown('farm') && (locked.farm || value.farm_id || farmOptions.length > 0 || isPending || createsFarm)) {
        pickers.push({
            kind: 'farm',
            node: (
                <LinkPicker
                    kind="farm"
                    label={translate('app.documents.link_kinds.farm')}
                    options={farmOptions}
                    value={value.farm_id}
                    loading={isPending}
                    disabled={disabled || locked.farm}
                    onCreate={createsFarm}
                    onChange={(option) => set(option ? { farm_id: option.id, producer_id: option.producerId ?? value.producer_id } : { farm_id: null })}
                />
            ),
        });
    }
    if (shown('project')) {
        pickers.push({
            kind: 'project',
            node: (
                <LinkPicker
                    kind="project"
                    label={translate('app.documents.link_kinds.project')}
                    options={options.project}
                    value={value.project_id}
                    loading={isPending}
                    disabled={disabled || locked.project}
                    onChange={(option) => set({ project_id: option?.id ?? null })}
                />
            ),
        });
    }
    // A project without partners: nothing to pick.
    if (shown('partner') && (locked.partner || !partnerFilter || partnerOptions.length > 0 || isPending)) {
        pickers.push({
            kind: 'partner',
            node: (
                <LinkPicker
                    kind="partner"
                    label={translate('app.documents.link_kinds.partner')}
                    options={partnerOptions}
                    value={value.partner_id}
                    loading={isPending}
                    disabled={disabled || locked.partner}
                    helperText={value.partner_id ? translate('app.documents.link_partner_hint') : undefined}
                    onCreate={creates('partner', canCreatePartner && !partnerFilter)}
                    onChange={(option) => set({ partner_id: option?.id ?? null })}
                />
            ),
        });
    }
    // Its own field, never the partners': an auditor, a laboratory… Hidden while the organization has none.
    if (shown('external_party') && (locked.external_party || value.external_party_id || options.external_party.length > 0 || isPending)) {
        pickers.push({
            kind: 'external_party',
            node: (
                <LinkPicker
                    kind="external_party"
                    label={translate('app.documents.link_kinds.external_party')}
                    options={options.external_party}
                    value={value.external_party_id}
                    loading={isPending}
                    disabled={disabled || locked.external_party}
                    helperText={value.external_party_id ? translate('app.documents.link_external_party_hint') : undefined}
                    onCreate={creates('external_party', canCreateParty)}
                    onChange={(option) => set({ external_party_id: option?.id ?? null })}
                />
            ),
        });
    }

    return (
        <Box sx={{ containerType: 'inline-size' }}>
            <Box sx={{ ...twoWhenRoomy(500), gap: 2 }}>
                {pickers.map((picker, index) => (
                    // An odd one out takes the whole last row: no empty slot beside it.
                    <Box key={picker.kind} sx={{ minWidth: 0, ...(pickers.length % 2 === 1 && index === pickers.length - 1 ? { gridColumn: '1 / -1' } : {}) }}>
                        {picker.node}
                    </Box>
                ))}
            </Box>
            {showLocked && lockedHint && Object.values(locked).some(Boolean) && (
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                    {lockedHint}
                </Typography>
            )}
            {/* What a picker creates takes the same path as what it picks: a new producer drops a farm that is not theirs, a new farm brings its producer. */}
            {creating?.kind === 'producer' && (
                <ProducerQuickCreate
                    typed={creating.typed}
                    onClose={(result) => {
                        setCreating(null);
                        if (!result) return;
                        const id = String(result.producer.id);
                        addCreated({ kind: 'producer', id, label: nameOf('producer', result.producer), secondary: result.producer.city || undefined });
                        set({ producer_id: id, farm_id: null });
                    }}
                />
            )}
            {creating?.kind === 'farm' && owner && (
                <FarmQuickCreate
                    owner={{ id: owner.id, display_name: owner.label }}
                    typed={creating.typed}
                    onClose={(farms) => {
                        setCreating(null);
                        if (farms.length === 0) return;
                        addCreated(...farms.map((farm): LinkOption => ({ kind: 'farm', id: String(farm.id), label: farm.name, secondary: owner.label, producerId: owner.id })));
                        set({ farm_id: String(farms[farms.length - 1].id), producer_id: owner.id });
                    }}
                />
            )}
            {creating?.kind === 'partner' && (
                <PartnerQuickCreate
                    typed={creating.typed}
                    onClose={(partner) => {
                        setCreating(null);
                        if (!partner) return;
                        addCreated({ kind: 'partner', id: String(partner.id), label: partner.name });
                        set({ partner_id: String(partner.id) });
                    }}
                />
            )}
            {creating?.kind === 'external_party' && (
                <ExternalPartyQuickCreate
                    typed={creating.typed}
                    onClose={(party) => {
                        setCreating(null);
                        if (!party) return;
                        addCreated({ kind: 'external_party', id: String(party.id), label: party.name });
                        set({ external_party_id: String(party.id) });
                    }}
                />
            )}
        </Box>
    );
};

/**
 * The pickers inside a react-admin form (the document's "Lié à" card): they
 * read and write the record's link columns. A practice's proof keeps the
 * practice's producer and farm (the database sets them from it).
 */
export const LinkFormInputs = () => {
    const translate = useTranslate();
    const { setValue } = useFormContext();
    const [producerId, farmId, projectId, partnerId, externalPartyId, practiceId] = useWatch({ name: [...LINK_SOURCES, 'farm_practice_id'] });
    const value: Links = {
        producer_id: producerId ?? null,
        farm_id: farmId ?? null,
        project_id: projectId ?? null,
        partner_id: partnerId ?? null,
        external_party_id: externalPartyId ?? null,
    };
    const practice = Boolean(practiceId);
    return (
        <Box sx={{ mb: 1 }}>
            <LinkPickers
                value={value}
                onChange={(next) => {
                    for (const source of LINK_SOURCES) {
                        if ((next[source] ?? null) !== value[source]) setValue(source, next[source] ?? null, { shouldDirty: true });
                    }
                }}
                locked={practice ? { producer: true, farm: true } : undefined}
                showLocked={practice}
                lockedHint={translate('app.documents.link_practice_locked')}
            />
        </Box>
    );
};
