import { useState } from 'react';
import { Autocomplete, Box, ButtonBase, Stack, TextField, Tooltip, Typography, createFilterOptions } from '@mui/material';
import {
    FieldTitle,
    InputHelperText,
    TextInput,
    maxLength,
    maxValue,
    minValue,
    required,
    useCanAccess,
    useGetList,
    useInput,
    useTranslate,
} from 'react-admin';
import { AddressFields } from '../address/AddressFields';
import { DecimalInput } from '../common/DecimalInput';
import { FormGrid } from '../common/SectionCard';
import { PRODUCTION_EMOJI, PRODUCTION_GROUPS, RETIRED_PRODUCTION_TYPES, type ProductionType } from '../domain';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { CreateLink, CreateOptionLine, ProducerQuickCreate, isCreateOption, typedOf, useCreated, withCreateOption } from '../quickCreate';
import { tint, tokens } from '../theme';

/** One production as a tile that toggles: emoji, name, and its SCIAN code (the official title on hover). */
const ProductionTile = ({ code, on, retired, onToggle }: { code: ProductionType; on: boolean; retired?: boolean; onToggle: () => void }) => {
    const translate = useTranslate();
    const hint = translate(`app.production_type_hint.${code}`);
    return (
        <Tooltip title={hint} arrow placement="top" enterDelay={400}>
            <ButtonBase
                onClick={onToggle}
                aria-pressed={on}
                aria-label={translate(`app.production_type.${code}`)}
                sx={{
                    justifyContent: 'flex-start',
                    alignItems: 'center',
                    gap: 1,
                    px: 1.25,
                    py: 0.875,
                    textAlign: 'left',
                    borderRadius: '12px',
                    border: '1.5px solid',
                    borderColor: on ? 'primary.main' : tokens.border,
                    bgcolor: on ? tint(tokens.primary, 8) : 'background.paper',
                    opacity: retired && !on ? 0.7 : 1,
                    transition: 'all 0.15s ease',
                    '&:hover': { borderColor: 'primary.main' },
                }}
            >
                <Box component="span" sx={{ fontSize: 20, flexShrink: 0 }} aria-hidden>
                    {PRODUCTION_EMOJI[code]}
                </Box>
                <Box component="span" sx={{ minWidth: 0 }}>
                    <Box component="span" sx={{ display: 'block', fontSize: 14, fontWeight: on ? 700 : 600, lineHeight: 1.25 }}>
                        {translate(`app.production_type.${code}`)}
                    </Box>
                    <Box component="span" sx={{ display: 'block', fontSize: 11.5, color: 'text.secondary', lineHeight: 1.3 }}>
                        {retired ? translate('app.production_group.retired') : hint.split(' · ')[0]}
                    </Box>
                </Box>
            </ButtonBase>
        </Tooltip>
    );
};

/**
 * The farm's productions as tiles that toggle on and off, in the two groups of
 * the industry's classification (SCIAN: animal production, then crops).
 * Retired values only show on a farm that has one.
 */
export const ProductionTypesInput = ({ source = 'production_types' }: { source?: string }) => {
    const translate = useTranslate();
    const { field } = useInput({ source, defaultValue: [] });
    const value: ProductionType[] = Array.isArray(field.value) ? field.value : [];
    const toggle = (code: ProductionType) => field.onChange(value.includes(code) ? value.filter((item) => item !== code) : [...value, code]);
    const retired = RETIRED_PRODUCTION_TYPES.filter((code) => value.includes(code));
    const groups: [string, readonly ProductionType[]][] = [
        ['animals', PRODUCTION_GROUPS.animals],
        ['crops', [...PRODUCTION_GROUPS.crops, ...retired]],
    ];
    return (
        <Box sx={{ mb: 1.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.secondary', mb: 1 }}>
                <FieldTitle source={source} resource="farms" />
            </Typography>
            <Stack gap={1.25}>
                {groups.map(([group, codes]) => (
                    <Box key={group} role="group" aria-label={translate(`app.production_group.${group}`)}>
                        <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, color: 'text.secondary', mb: 0.5, letterSpacing: 0.3 }}>
                            {translate(`app.production_group.${group}`)}
                        </Typography>
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(172px, 100%), 1fr))', gap: 0.75 }}>
                            {codes.map((code) => (
                                <ProductionTile
                                    key={code}
                                    code={code}
                                    on={value.includes(code)}
                                    retired={(RETIRED_PRODUCTION_TYPES as readonly string[]).includes(code)}
                                    onToggle={() => toggle(code)}
                                />
                            ))}
                        </Box>
                    </Box>
                ))}
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                {translate('app.production_group.source')}
            </Typography>
        </Box>
    );
};

type ProducerOption = { id: string; organization_id: string; display_name: string; avatar_path: string | null; city: string | null; status: string };

const matchingProducers = createFilterOptions<ProducerOption>();

/**
 * The farm's producer, when the farm is created from the farms list (from a
 * producer's page it comes filled). A producer who does not exist yet is
 * created from here (the list's last line, or the link under the field),
 * over the form, by those who may, and picked at once.
 */
const ProducerInput = ({ source = 'producer_id' }: { source?: string }) => {
    const translate = useTranslate();
    const { field, fieldState, isRequired } = useInput({ source, validate: required() });
    const { data: listed = [], isPending } = useGetList<ProducerOption>('producers', {
        pagination: { page: 1, perPage: 2000 },
        sort: { field: 'display_name', order: 'ASC' },
    });
    const { canAccess: canCreate } = useCanAccess({ resource: 'producers', action: 'create' });
    const fresh = useCreated<ProducerOption>();
    const producers = fresh.merge(listed);
    /** The name typed when "create" was chosen; null while its dialog is closed. */
    const [creating, setCreating] = useState<string | null>(null);
    const picked = field.value ? String(field.value) : null;
    const value = producers.find((producer) => String(producer.id) === picked) ?? null;

    return (
        <Box className={`ra-input ra-input-${source}`} sx={{ mb: 1 }}>
            <Autocomplete
                options={producers}
                value={value}
                loading={isPending}
                getOptionLabel={(producer) => producer.display_name}
                isOptionEqualToValue={(option, chosen) => option.id === chosen.id}
                filterOptions={(list, state) => {
                    const matching = matchingProducers(list, state);
                    return canCreate ? withCreateOption(matching, state.inputValue, 'display_name') : matching;
                }}
                onChange={(_event, producer) => {
                    if (isCreateOption(producer)) setCreating(typedOf(producer, 'display_name'));
                    else field.onChange(producer ? String(producer.id) : null);
                }}
                renderOption={({ key, ...props }, producer) =>
                    isCreateOption(producer) ? (
                        <li key={key} {...props}>
                            <CreateOptionLine kind="producer" typed={producer.display_name} />
                        </li>
                    ) : (
                        <li key={key} {...props}>
                            <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                                <ProducerAvatar producer={producer} size={30} />
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                                        {producer.display_name}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                        {[translate(`app.status.${producer.status}`), producer.city].filter(Boolean).join(' · ')}
                                    </Typography>
                                </Box>
                            </Stack>
                        </li>
                    )
                }
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={<FieldTitle source={source} resource="farms" isRequired={isRequired} />}
                        inputRef={field.ref}
                        error={fieldState.invalid}
                        helperText={
                            <>
                                <InputHelperText error={fieldState.error?.message} />
                                {canCreate && (
                                    <>
                                        {' '}
                                        <CreateLink kind="producer" onClick={() => setCreating('')} />
                                    </>
                                )}
                            </>
                        }
                        onBlur={field.onBlur}
                    />
                )}
            />
            {creating !== null && (
                <ProducerQuickCreate
                    typed={creating}
                    onClose={(result) => {
                        setCreating(null);
                        if (!result) return;
                        const { id, organization_id, display_name, avatar_path, city, status } = result.producer;
                        fresh.add({ id: String(id), organization_id, display_name, avatar_path, city, status });
                        field.onChange(String(id));
                    }}
                />
            )}
        </Box>
    );
};

export const FarmGeneralInputs = ({ isCreate = false }: { isCreate?: boolean }) => (
    <>
        {isCreate && <ProducerInput />}
        <TextInput source="name" validate={[required(), maxLength(200)]} />
        <ProductionTypesInput />
        <FormGrid>
            <DecimalInput source="total_area_ha" unit="ha" validate={minValue(0)} />
        </FormGrid>
    </>
);

// A farm has a single address line.
export const FarmLocationInputs = () => (
    <>
        <AddressFields line2={false} />
        <FormGrid>
            <DecimalInput source="latitude" allowNegative unit="°" validate={[minValue(-90), maxValue(90)]} />
            <DecimalInput source="longitude" allowNegative unit="°" validate={[minValue(-180), maxValue(180)]} />
        </FormGrid>
    </>
);

export const FarmClimateInputs = () => (
    <DecimalInput source="average_temperature_c" allowNegative unit="°C" helperText="app.farm.temperature_hint" validate={[minValue(-30), maxValue(40)]} />
);

export const FarmNotesInputs = () => <TextInput source="notes" multiline minRows={4} validate={maxLength(5000)} />;
