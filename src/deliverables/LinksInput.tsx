import { useMemo, useState } from 'react';
import { Autocomplete, Box, Chip, TextField, createFilterOptions } from '@mui/material';
import { useCanAccess, useTranslate } from 'react-admin';
import { LinkOptionLine, useLinkOptions, type LinkOption } from '../documents/links';
import { CREATE_ID, CreateOptionLine, ExternalPartyQuickCreate, PartnerQuickCreate, ProducerQuickCreate, useCreated } from '../quickCreate';
// (Its own file, not the folder's index: see src/projects/ProjectForm.tsx.)
import { FarmQuickCreate } from '../quickCreate/FarmQuickCreate';
import { LINK_KINDS, type LinkKind, type LinkValue } from './model';
import { LINK_ICONS } from './parts';

// "Lié à": what a livrable concerns, in one field. Projects, farms, producers,
// partners and external parties, several of each, in any mix, grouped by kind
// in the list. A producer, a partner, an external party (or a farm of a
// producer already picked) that does not exist yet is created from the list,
// over the form, and picked at once.

type Option = LinkOption & { kind: LinkKind };
type CreatableKind = Exclude<LinkKind, 'project'>;

const keyOf = (option: { kind: string; id: string }) => `${option.kind}:${option.id}`;
const matching = createFilterOptions<Option>({ stringify: (option) => `${option.label} ${option.secondary ?? ''}` });

export const LinksInput = ({
    value,
    onChange,
    known = [],
    disabled,
}: {
    value: LinkValue[];
    onChange: (next: LinkValue[]) => void;
    /** Names already known (the livrable's own links), shown before the lists are read. */
    known?: { kind: LinkKind; id: string; name: string }[];
    disabled?: boolean;
}) => {
    const translate = useTranslate();
    const { options: listed, isPending } = useLinkOptions(true);
    const { created, add: addCreated } = useCreated<Option>();
    const [creating, setCreating] = useState<{ kind: CreatableKind; typed: string } | null>(null);
    const { canAccess: canCreateProducer } = useCanAccess({ resource: 'producers', action: 'create' });
    const { canAccess: canCreateFarm } = useCanAccess({ resource: 'farms', action: 'create' });
    const { canAccess: canCreatePartner } = useCanAccess({ resource: 'partners', action: 'create' });
    const { canAccess: canCreateParty } = useCanAccess({ resource: 'external_parties', action: 'create' });

    const options = useMemo(() => {
        const all: Option[] = [];
        const seen = new Set<string>();
        for (const kind of LINK_KINDS) {
            for (const option of [...listed[kind], ...created.filter((item) => item.kind === kind)]) {
                const key = keyOf(option);
                if (seen.has(key)) continue;
                seen.add(key);
                all.push({ ...option, kind });
            }
        }
        return all;
    }, [listed, created]);

    const byKey = useMemo(() => new Map(options.map((option) => [keyOf(option), option])), [options]);
    const selected: Option[] = value.map(
        (link) => byKey.get(keyOf(link)) ?? { kind: link.kind, id: link.id, label: known.find((item) => keyOf(item) === keyOf(link))?.name ?? '…' },
    );
    // A farm is created for a producer: the last one picked.
    const owner = [...selected].reverse().find((option) => option.kind === 'producer');
    const creatable: { kind: CreatableKind; allowed: boolean | undefined }[] = [
        { kind: 'producer', allowed: canCreateProducer },
        { kind: 'farm', allowed: canCreateFarm && Boolean(owner) },
        { kind: 'partner', allowed: canCreatePartner },
        { kind: 'external_party', allowed: canCreateParty },
    ];

    const pick = (kind: LinkKind, id: string) => {
        if (value.some((link) => link.kind === kind && link.id === id)) return;
        onChange([...value, { kind, id }]);
    };

    return (
        <>
            <Autocomplete
                multiple
                className="ra-input ra-input-links"
                options={options}
                value={selected}
                loading={isPending}
                disabled={disabled}
                disableCloseOnSelect
                filterSelectedOptions
                filterOptions={(list, state) => {
                    const found = matching(list, state);
                    const typed = state.inputValue.trim();
                    if (!typed) return found;
                    return [
                        ...found,
                        ...creatable.filter((item) => item.allowed).map((item): Option => ({ kind: item.kind, id: CREATE_ID, label: typed })),
                    ];
                }}
                groupBy={(option) => (option.id === CREATE_ID ? translate('app.deliverables.link_create_group') : translate(`app.deliverables.link_groups.${option.kind}`))}
                getOptionLabel={(option) => option.label}
                getOptionKey={(option) => keyOf(option)}
                isOptionEqualToValue={(option, current) => keyOf(option) === keyOf(current)}
                onChange={(_event, next, _reason, details) => {
                    const option = details?.option;
                    if (option && option.id === CREATE_ID) {
                        if (option.kind !== 'project') setCreating({ kind: option.kind, typed: option.label });
                        return;
                    }
                    onChange(next.filter((item) => item.id !== CREATE_ID).map((item) => ({ kind: item.kind, id: item.id })));
                }}
                renderOption={({ key, ...props }, option) => (
                    <li key={key} {...props}>
                        {option.id === CREATE_ID && option.kind !== 'project' ? (
                            <CreateOptionLine kind={option.kind} typed={option.kind === 'farm' && owner ? `${option.label}` : option.label} />
                        ) : (
                            <LinkOptionLine option={option} />
                        )}
                    </li>
                )}
                renderTags={(tags, getTagProps) =>
                    tags.map((option, index) => {
                        const Icon = LINK_ICONS[option.kind];
                        const { key, ...props } = getTagProps({ index });
                        return (
                            <Chip
                                key={key}
                                {...props}
                                size="small"
                                icon={<Icon size={16} />}
                                label={option.label}
                                title={`${translate(`app.deliverables.link_kinds.${option.kind}`)} · ${option.label}`}
                                sx={{ maxWidth: 260, '& .MuiChip-icon': { ml: 0.75 } }}
                            />
                        );
                    })
                }
                noOptionsText={translate('app.deliverables.link_no_options')}
                loadingText={translate('ra.page.loading')}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={translate('app.deliverables.links')}
                        placeholder={selected.length === 0 ? translate('app.deliverables.links_placeholder') : undefined}
                        helperText={translate('app.deliverables.links_hint')}
                        InputLabelProps={{ ...params.InputLabelProps, shrink: true }}
                    />
                )}
            />
            <Box>
                {creating?.kind === 'producer' && (
                    <ProducerQuickCreate
                        typed={creating.typed}
                        onClose={(result) => {
                            setCreating(null);
                            if (!result) return;
                            const id = String(result.producer.id);
                            addCreated({ kind: 'producer', id, label: result.producer.display_name, secondary: result.producer.city || undefined });
                            pick('producer', id);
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
                            addCreated(...farms.map((farm): Option => ({ kind: 'farm', id: String(farm.id), label: farm.name, secondary: owner.label, producerId: owner.id })));
                            onChange([...value, ...farms.map((farm) => ({ kind: 'farm' as const, id: String(farm.id) }))]);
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
                            pick('partner', String(partner.id));
                        }}
                    />
                )}
                {creating?.kind === 'external_party' && (
                    <ExternalPartyQuickCreate
                        typed={creating.typed}
                        onClose={(party) => {
                            setCreating(null);
                            if (!party) return;
                            addCreated({ kind: 'external_party', id: String(party.id), label: String(party.name) });
                            pick('external_party', String(party.id));
                        }}
                    />
                )}
            </Box>
        </>
    );
};
