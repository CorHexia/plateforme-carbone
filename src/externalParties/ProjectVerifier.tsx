import { useState } from 'react';
import { Autocomplete, Box, Chip, Stack, TextField, Typography, createFilterOptions, type SxProps, type Theme } from '@mui/material';
import { FieldTitle, InputHelperText, useCanAccess, useGetList, useGetOne, useInput, useTranslate, type Identifier } from 'react-admin';
import { Link } from 'react-router-dom';
import { PartnerLogo } from '../partners/PartnerLogo';
import { CreateLink, CreateOptionLine, ExternalPartyQuickCreate, isCreateOption, typedOf, useCreated, withCreateOption } from '../quickCreate';
import { VERIFIER_TYPE, type ExternalParty } from './externalParty';

// A project's third-party verifier (projects.verifier_id): optional, one at
// most, with or without partners. Picked among the
// organization's external parties of type "Audit et vérification" (the
// database checks it); never among the partners.

const VERIFIERS = {
    filter: { 'party_types@ov': [VERIFIER_TYPE] },
    pagination: { page: 1, perPage: 500 },
    sort: { field: 'name', order: 'ASC' as const },
};

const matchingVerifiers = createFilterOptions<ExternalParty>();

/**
 * The project's verifier in a form: one of the active external parties of
 * that type, or none. Its root carries `ra-input`, so a FormGrid spaces it
 * like its other inputs. A verifier that does not exist yet is created from
 * here (the list's last line, or the link under the field), over the form,
 * and named at once.
 */
export const VerifierInput = ({ source = 'verifier_id', sx }: { source?: string; sx?: SxProps<Theme> }) => {
    const translate = useTranslate();
    const { field, fieldState } = useInput({ source, defaultValue: null });
    const { data: listed = [], isPending } = useGetList<ExternalParty>('external_parties', VERIFIERS);
    const { canAccess: canAdd } = useCanAccess({ resource: 'external_parties', action: 'create' });
    const fresh = useCreated<ExternalParty>();
    const verifiers = fresh.merge(listed);
    /** The name typed when "create" was chosen; null while its dialog is closed. */
    const [creating, setCreating] = useState<string | null>(null);
    const picked = field.value ? String(field.value) : null;
    const value = verifiers.find((verifier) => String(verifier.id) === picked) ?? null;
    // Active ones, and the one already named even if it became inactive.
    const options = verifiers.filter((verifier) => verifier.status === 'active' || String(verifier.id) === picked);
    const noneYet = !isPending && verifiers.length === 0;
    const label = translate('resources.projects.fields.verifier_id');
    const hint = (
        <>
            {translate(noneYet ? 'app.external_parties.verifier_none_yet' : 'app.external_parties.verifier_hint')}
            {canAdd && (
                <>
                    {' '}
                    <CreateLink kind="verifier" label="app.external_parties.verifier_add" onClick={() => setCreating('')} />
                </>
            )}
        </>
    );

    return (
        <Box className={`ra-input ra-input-${source}`} data-label={label} sx={sx}>
            <Autocomplete
                options={options}
                value={value}
                loading={isPending}
                getOptionLabel={(verifier) => verifier.name}
                isOptionEqualToValue={(option, chosen) => option.id === chosen.id}
                filterOptions={(list, state) => {
                    const matching = matchingVerifiers(list, state);
                    return canAdd ? withCreateOption(matching, state.inputValue, 'name') : matching;
                }}
                onChange={(_event, verifier) => {
                    if (isCreateOption(verifier)) {
                        setCreating(typedOf(verifier));
                        return;
                    }
                    field.onChange(verifier ? String(verifier.id) : null);
                }}
                noOptionsText={translate('app.external_parties.verifier_none_yet')}
                renderOption={({ key, ...props }, verifier) =>
                    isCreateOption(verifier) ? (
                        <li key={key} {...props}>
                            <CreateOptionLine kind="verifier" typed={verifier.name} />
                        </li>
                    ) : (
                        <li key={key} {...props}>
                            <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                                <PartnerLogo partner={verifier} size={30} />
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                                        {verifier.name}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                        {[verifier.city, verifier.region].filter(Boolean).join(', ') || verifier.contact_name || ''}
                                    </Typography>
                                </Box>
                            </Stack>
                        </li>
                    )
                }
                renderInput={(params) => (
                    <TextField
                        {...params}
                        margin="none"
                        label={<FieldTitle label="resources.projects.fields.verifier_id" />}
                        placeholder={translate('app.external_parties.verifier_none')}
                        inputRef={field.ref}
                        error={fieldState.invalid}
                        helperText={fieldState.error?.message ? <InputHelperText error={fieldState.error.message} /> : hint}
                        onBlur={field.onBlur}
                    />
                )}
            />
            {creating !== null && (
                <ExternalPartyQuickCreate
                    typed={creating}
                    verifier
                    onClose={(party) => {
                        setCreating(null);
                        if (!party) return;
                        fresh.add(party);
                        field.onChange(String(party.id));
                    }}
                />
            )}
        </Box>
    );
};

/** "🔎 Vérifié par …" in a project's banner, opening the verifier's page. */
export const VerifierHeroChip = ({ verifierId, sx }: { verifierId: Identifier; sx?: SxProps<Theme> }) => {
    const translate = useTranslate();
    const { data: verifier } = useGetOne<ExternalParty>('external_parties', { id: verifierId });
    if (!verifier) return null;
    return (
        <Chip
            size="small"
            clickable
            component={Link}
            to={`/external_parties/${verifier.id}/show`}
            label={`🔎 ${translate('app.external_parties.verified_by', { name: verifier.name })}`}
            sx={[{ fontWeight: 600, maxWidth: '100%' }, ...(Array.isArray(sx) ? sx : [sx])]}
        />
    );
};

/** The project's verifier, read-only: its logo and name, linking to its page; nothing when there is none. */
export const VerifierLink = ({ verifierId, size = 28 }: { verifierId: Identifier | null | undefined; size?: number }) => {
    const { data: verifier } = useGetOne<ExternalParty>('external_parties', { id: verifierId ?? '' }, { enabled: Boolean(verifierId) });
    if (!verifierId || !verifier) return null;
    return (
        <Stack
            component={Link}
            to={`/external_parties/${verifier.id}/show`}
            direction="row"
            gap={1}
            alignItems="center"
            sx={{ color: 'inherit', textDecoration: 'none', minWidth: 0, '&:hover .verifier-name': { textDecoration: 'underline' } }}
        >
            <PartnerLogo partner={verifier} size={size} />
            <Typography className="verifier-name" variant="body2" sx={{ fontWeight: 600 }} noWrap>
                {verifier.name}
            </Typography>
        </Stack>
    );
};
