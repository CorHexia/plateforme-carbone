import { useEffect, useMemo, useState } from 'react';
import { Autocomplete, Box, Checkbox, FormControlLabel, IconButton, Stack, TextField, Tooltip, Typography, createFilterOptions } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useWatch } from 'react-hook-form';
import {
    DateInput,
    FieldTitle,
    InputHelperText,
    SelectInput,
    TextInput,
    maxLength,
    minValue,
    required,
    useCanAccess,
    useGetList,
    useInput,
    useTranslate,
} from 'react-admin';
import { DecimalInput } from '../common/DecimalInput';
import { FormGrid } from '../common/SectionCard';
import { YearInput } from '../common/YearInput';
import { PROJECT_STATUSES, choices } from '../domain';
import { usePartnerTypes } from '../partnerTypes/partnerTypes';
import { PartnerLogo, type PartnerLike } from '../partners/PartnerLogo';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { hasIncentivesStartYear } from '../providers/dataProvider';
import {
    CreateLink,
    CreateOptionLine,
    PartnerQuickCreate,
    ProducerQuickCreate,
    isCreateOption,
    typedOf,
    useCreated,
    withCreateOption,
    type ProducerResult,
    type QuickFarm,
} from '../quickCreate';
// FarmQuickCreate comes from its own file, not through the folder's index: it and the farm form need each other,
// and the build could not keep the two together once the pages were split into files of their own.
import { FarmQuickCreate } from '../quickCreate/FarmQuickCreate';
import { tokens } from '../theme';
import { RolePicker } from './PartnerRoles';
import { countedYears, preparationYears } from './period';

// The end cannot come before the start (the database checks it too).
const endAfterStart = (value: unknown, values: Record<string, unknown>) =>
    value && values.start_date && String(value) < String(values.start_date) ? 'app.calendar.invalid_range' : undefined;

// The project's first counted year (incentives_start_year) stays within its dates (the database checks it too).
const firstYearOf = (values: Record<string, unknown>) => (values.incentives_start_year ? Number(values.incentives_start_year) : null);
const startKeepsFirstYear = (value: unknown, values: Record<string, unknown>) => {
    const first = firstYearOf(values);
    return value && first !== null && Number(String(value).slice(0, 4)) > first ? 'app.projects.incentives_start_outside' : undefined;
};
const endKeepsFirstYear = (value: unknown, values: Record<string, unknown>) => {
    const first = firstYearOf(values);
    return value && first !== null && Number(String(value).slice(0, 4)) < first ? 'app.projects.incentives_start_outside' : undefined;
};

export const ProjectGeneralInputs = () => (
    // Two full rows, in the order of the read view. The verifier sits with the partners (ProjectCreate, ProjectShow).
    <FormGrid columns={3}>
        <TextInput source="name" validate={[required(), maxLength(200)]} />
        <TextInput source="code" validate={maxLength(50)} />
        <SelectInput source="status" choices={choices(PROJECT_STATUSES, 'app.project_status')} validate={required()} />
        <DateInput source="start_date" validate={startKeepsFirstYear} size="medium" />
        <DateInput source="end_date" validate={[endAfterStart, endKeepsFirstYear]} size="medium" />
        <YearInput source="reference_year" />
    </FormGrid>
);

const yearOfDate = (value: unknown) => (value ? Number(String(value).slice(0, 4)) : null);

// The first counted year stays within the project's dates (the database checks it too).
const withinProject = (value: unknown, values: Record<string, unknown>) => {
    if (value === null || value === undefined || value === '') return undefined;
    const [start, end] = [yearOfDate(values.start_date), yearOfDate(values.end_date)];
    return (start !== null && Number(value) < start) || (end !== null && Number(value) > end) ? 'app.projects.incentives_start_outside' : undefined;
};

/** Whether the database knows a project's first counted year (20261129001000): its input shows only then. */
const useHasIncentivesStartYear = () => {
    const [known, setKnown] = useState(false);
    useEffect(() => {
        let mounted = true;
        void hasIncentivesStartYear().then((has) => {
            if (mounted) setKnown(has);
        });
        return () => {
            mounted = false;
        };
    }, []);
    return known;
};

/**
 * The first year the project counts for the follow-up, the incentives and the
 * totals: a project often starts with a year or two of preparation (papers
 * signed, plans made). Offered among the project's own years; under it, what
 * the choice gives.
 */
const IncentivesStartInput = () => {
    const translate = useTranslate();
    const supported = useHasIncentivesStartYear();
    const [start, end, first] = useWatch({ name: ['start_date', 'end_date', 'incentives_start_year'] });
    if (!supported) return null;
    const period = { start_date: start ? String(start) : null, end_date: end ? String(end) : null, incentives_start_year: first ? Number(first) : null };
    const counted = countedYears(period);
    const preparation = preparationYears(period);
    return (
        <Box sx={{ gridColumn: '1 / -1', mb: 1 }}>
            <FormGrid>
                <YearInput
                    source="incentives_start_year"
                    from={yearOfDate(start) ?? undefined}
                    to={yearOfDate(end) ?? undefined}
                    validate={withinProject}
                    helperText="app.projects.incentives_start_hint"
                    // Empty means the project's first year: said in the field, which also keeps the long label clear of the arrow.
                    placeholder={translate('app.projects.incentives_start_empty')}
                />
                {counted.length > 0 && (
                    <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center', mb: 1 }}>
                        {translate('app.projects.counted_years', { smart_count: counted.length, first: counted[0], last: counted[counted.length - 1] })}
                        {preparation.length > 0 && ` ${translate('app.projects.preparation_years', { smart_count: preparation.length, years: preparation.join(', ') })}`}
                    </Typography>
                )}
            </FormGrid>
        </Box>
    );
};

export const ProjectIncentiveInputs = () => {
    const translate = useTranslate();
    return (
        <FormGrid>
            <DecimalInput
                source="adoption_incentive"
                unit={`$ ${translate('app.projects.per_year')}`}
                validate={minValue(0)}
                helperText="app.projects.adoption_hint"
            />
            <DecimalInput source="performance_incentive" unit="$" validate={minValue(0)} helperText="app.projects.performance_hint" />
            <IncentivesStartInput />
        </FormGrid>
    );
};

export const ProjectDescriptionInputs = () => (
    <>
        <TextInput source="description" multiline minRows={3} validate={maxLength(5000)} />
        <TextInput source="notes" multiline minRows={2} validate={maxLength(5000)} />
    </>
);

type PartnerOption = PartnerLike & { partner_types: string[]; city: string | null; status: string };
type ProducerOption = { id: string; organization_id: string; display_name: string; avatar_path: string | null; city: string | null; status: string };
type FarmOption = { id: string; producer_id: string; name: string; city: string | null };

export type PartnerPick = { partner_id: string; roles: string[] };
export type FarmPick = { farm_id: string; enrolled_on?: string | null };

const matchingPartners = createFilterOptions<PartnerOption>();

/**
 * The project's partners: pick them, then tick what each does in the project
 * (several roles at once; the types on its profile come ticked). None is
 * needed: a project may have no partner. A partner that does not exist yet
 * is created from here (the list's last line, or the link under the
 * field), over the form, and picked at once.
 */
export const PartnerPicker = ({ source = 'partner_list', exclude }: { source?: string; /** Partners already in the project. */ exclude?: Set<string> }) => {
    const translate = useTranslate();
    const partnerTypes = usePartnerTypes();
    const { field, fieldState, isRequired } = useInput({ source, defaultValue: [] });
    const { data: listed = [] } = useGetList<PartnerOption>('partners', { pagination: { page: 1, perPage: 1000 }, sort: { field: 'name', order: 'ASC' } });
    const { canAccess: canCreate } = useCanAccess({ resource: 'partners', action: 'create' });
    const fresh = useCreated<PartnerOption>();
    const partners = fresh.merge(listed);
    /** The name typed when "create" was chosen; null while its dialog is closed. */
    const [creating, setCreating] = useState<string | null>(null);
    const picks: PartnerPick[] = Array.isArray(field.value) ? field.value : [];
    const byId = new Map(partners.map((partner) => [String(partner.id), partner]));
    const selected = picks.map((pick) => byId.get(pick.partner_id)).filter((partner): partner is PartnerOption => Boolean(partner));

    return (
        <Box className={`ra-input ra-input-${source}`} sx={{ mb: 1 }}>
            <Autocomplete
                multiple
                options={partners.filter(
                    (partner) =>
                        !exclude?.has(String(partner.id)) && (partner.status === 'active' || picks.some((pick) => pick.partner_id === partner.id)),
                )}
                value={selected}
                getOptionLabel={(partner) => partner.name}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                filterOptions={(options, state) => {
                    const matching = matchingPartners(options, state);
                    return canCreate ? withCreateOption(matching, state.inputValue, 'name') : matching;
                }}
                onChange={(_event, value, _reason, details) => {
                    if (isCreateOption(details?.option)) {
                        setCreating(typedOf(details?.option));
                        return;
                    }
                    field.onChange(
                        value.map(
                            (partner) =>
                                picks.find((pick) => pick.partner_id === partner.id) ?? {
                                    partner_id: String(partner.id),
                                    roles: partnerTypes.offeredOnly(partner.partner_types),
                                },
                        ),
                    );
                }}
                renderOption={({ key, ...props }, partner) =>
                    isCreateOption(partner) ? (
                        <li key={key} {...props}>
                            <CreateOptionLine kind="partner" typed={partner.name} />
                        </li>
                    ) : (
                        <li key={key} {...props}>
                            <Stack direction="row" gap={1.25} alignItems="center">
                                <PartnerLogo partner={partner} size={30} />
                                <Box>
                                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                        {partner.name}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        {partnerTypes.names(partner.partner_types) || partner.city || ''}
                                    </Typography>
                                </Box>
                            </Stack>
                        </li>
                    )
                }
                renderTags={() => null}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={<FieldTitle label="app.projects.pick_partners" isRequired={isRequired} />}
                        inputRef={field.ref}
                        error={fieldState.invalid}
                        helperText={
                            <>
                                <InputHelperText error={fieldState.error?.message} helperText="app.projects.pick_partners_hint" />
                                {canCreate && (
                                    <>
                                        {' '}
                                        <CreateLink kind="partner" onClick={() => setCreating('')} />
                                    </>
                                )}
                            </>
                        }
                        onBlur={field.onBlur}
                    />
                )}
            />
            {creating !== null && (
                <PartnerQuickCreate
                    typed={creating}
                    onClose={(partner) => {
                        setCreating(null);
                        if (!partner) return;
                        fresh.add(partner);
                        field.onChange([...picks, { partner_id: String(partner.id), roles: partnerTypes.offeredOnly(partner.partner_types) }]);
                    }}
                />
            )}
            <Stack gap={1} sx={{ mt: 1 }}>
                {selected.map((partner) => {
                    const pick = picks.find((row) => row.partner_id === partner.id);
                    return (
                        <Box key={partner.id} sx={{ p: 1.5, borderRadius: 2.5, border: `1px solid ${tokens.divider}`, bgcolor: tokens.surface }}>
                            <Stack direction="row" gap={1.25} alignItems="center">
                                <PartnerLogo partner={partner} size={36} />
                                <Typography sx={{ fontWeight: 700, flex: 1, minWidth: 0 }} noWrap>
                                    {partner.name}
                                </Typography>
                                <Tooltip title={translate('app.projects.remove')}>
                                    <IconButton size="small" onClick={() => field.onChange(picks.filter((row) => row.partner_id !== partner.id))}>
                                        <CloseIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            </Stack>
                            <RolePicker
                                value={pick?.roles ?? []}
                                onChange={(roles) => field.onChange(picks.map((row) => (row.partner_id === partner.id ? { ...row, roles } : row)))}
                                sx={{ mt: 1.25 }}
                            />
                        </Box>
                    );
                })}
            </Stack>
        </Box>
    );
};

/** Farm names without accents or case, to match what is typed. */
const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** What is being created from the farms picker: a producer (the name typed), or a farm for one of them. */
type Creating = { producer: string } | { farmFor: ProducerOption } | null;

const asFarmOption = (farm: QuickFarm): FarmOption => ({ id: String(farm.id), producer_id: farm.producer_id, name: farm.name, city: farm.city });

/**
 * The project's farms, chosen producer by producer: pick a producer (or type
 * one of their farms' names), and their farms come ticked; untick those that
 * do not take part. Farms already in the project (`exclude`) are shown, not
 * offered. None is needed. A producer who does not exist yet is created
 * from here with their farm, and a farm is added to a producer who lacks it
 * (the list's last line, the link under the field, "Ajouter une ferme" on a
 * producer): over the form, and ticked at once.
 */
export const FarmPicker = ({ source = 'farm_list', exclude }: { source?: string; /** Farms already in the project. */ exclude?: Set<string> }) => {
    const translate = useTranslate();
    const { field, fieldState, isRequired } = useInput({ source, defaultValue: [] });
    const { data: listedProducers = [] } = useGetList<ProducerOption>('producers', {
        pagination: { page: 1, perPage: 2000 },
        sort: { field: 'display_name', order: 'ASC' },
    });
    const { data: listedFarms = [] } = useGetList<FarmOption>('farms', { pagination: { page: 1, perPage: 5000 }, sort: { field: 'name', order: 'ASC' } });
    const { canAccess: canCreateProducer } = useCanAccess({ resource: 'producers', action: 'create' });
    const { canAccess: canCreateFarm } = useCanAccess({ resource: 'farms', action: 'create' });
    // Created from here: offered, shown and ticked before the lists are read again.
    const { merge: withNewProducers, add: addProducers } = useCreated<ProducerOption>();
    const { merge: withNewFarms, add: addNewFarms } = useCreated<FarmOption>();
    const producers = useMemo(() => withNewProducers(listedProducers), [withNewProducers, listedProducers]);
    const farms = useMemo(() => withNewFarms(listedFarms), [withNewFarms, listedFarms]);
    const [creating, setCreating] = useState<Creating>(null);
    const picks: FarmPick[] = Array.isArray(field.value) ? field.value : [];
    const ticked = new Set(picks.map((pick) => pick.farm_id));

    const farmsOf = useMemo(() => {
        const byProducer = new Map<string, FarmOption[]>();
        for (const farm of farms) byProducer.set(farm.producer_id, [...(byProducer.get(farm.producer_id) ?? []), farm]);
        return byProducer;
    }, [farms]);
    const isFree = (farm: FarmOption) => !exclude?.has(String(farm.id));
    const freeFarms = (producerId: string) => (farmsOf.get(producerId) ?? []).filter(isFree);

    // The producers chosen, in the order they were picked; those whose farms
    // came ticked from elsewhere (a producer's page) follow.
    const [order, setOrder] = useState<string[]>([]);
    const farmProducer = new Map(farms.map((farm) => [String(farm.id), farm.producer_id]));
    const fromPicks = [...new Set(picks.map((pick) => farmProducer.get(pick.farm_id)).filter((id): id is string => Boolean(id)))];
    const chosenIds = [...order, ...fromPicks.filter((id) => !order.includes(id))];
    const byId = new Map(producers.map((producer) => [String(producer.id), producer]));
    const chosen = chosenIds.map((id) => byId.get(id)).filter((producer): producer is ProducerOption => Boolean(producer));

    const setTicked = (next: Set<string>) =>
        field.onChange([...next].map((farmId) => picks.find((pick) => pick.farm_id === farmId) ?? { farm_id: farmId }));
    const choose = (value: ProducerOption[]) => {
        const ids = value.map((producer) => String(producer.id));
        const next = new Set([...ticked].filter((farmId) => ids.includes(farmProducer.get(farmId) ?? '')));
        for (const id of ids.filter((id) => !chosenIds.includes(id))) for (const farm of freeFarms(id)) next.add(String(farm.id));
        setOrder(ids);
        setTicked(next);
    };
    const toggle = (farmId: string) => {
        const next = new Set(ticked);
        if (next.has(farmId)) next.delete(farmId);
        else next.add(farmId);
        setTicked(next);
    };

    /** Farms created from here take part: they come ticked. */
    const farmsCreated = (created: QuickFarm[]) => {
        if (created.length === 0) return;
        addNewFarms(...created.map(asFarmOption));
        field.onChange([...picks, ...created.map((farm) => ({ farm_id: String(farm.id) }))]);
    };
    /** A producer created from here is chosen, with the farms created for them (without one, their card offers to add it). */
    const producerCreated = (result: ProducerResult | null) => {
        setCreating(null);
        if (!result) return;
        const { id, organization_id, display_name, avatar_path, city, status } = result.producer;
        addProducers({ id: String(id), organization_id, display_name, avatar_path, city, status });
        setOrder([...chosenIds.filter((chosenId) => chosenId !== String(id)), String(id)]);
        farmsCreated(result.farms);
    };
    const hasNoFarm = (producerId: string) => (farmsOf.get(producerId) ?? []).length === 0;

    return (
        <Box className={`ra-input ra-input-${source}`} sx={{ mb: 1 }}>
            <Autocomplete
                multiple
                options={producers}
                value={chosen}
                getOptionLabel={(producer) => producer.display_name}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                // Nothing left to enrol; a producer without any farm is picked to be given one, by those who may.
                getOptionDisabled={(producer) =>
                    !isCreateOption(producer) && freeFarms(String(producer.id)).length === 0 && !(canCreateFarm && hasNoFarm(String(producer.id)))
                }
                filterOptions={(options, { inputValue }) => {
                    const term = fold(inputValue.trim());
                    const matching = term
                        ? options.filter(
                              (producer) =>
                                  fold(producer.display_name).includes(term) ||
                                  (farmsOf.get(String(producer.id)) ?? []).some((farm) => fold(farm.name).includes(term)),
                          )
                        : options;
                    return canCreateProducer ? withCreateOption(matching, inputValue, 'display_name') : matching;
                }}
                onChange={(_event, value, reason, details) => {
                    const option = details?.option;
                    if (isCreateOption(option)) {
                        setCreating({ producer: typedOf(option, 'display_name') });
                        return;
                    }
                    choose(value);
                    if (reason === 'selectOption' && option && hasNoFarm(String(option.id))) setCreating({ farmFor: option });
                }}
                renderOption={({ key, ...props }, producer) => {
                    if (isCreateOption(producer)) {
                        return (
                            <li key={key} {...props}>
                                <CreateOptionLine kind="producer" typed={producer.display_name} />
                            </li>
                        );
                    }
                    const own = farmsOf.get(String(producer.id)) ?? [];
                    return (
                        <li key={key} {...props}>
                            <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                                <ProducerAvatar producer={producer as never} size={30} />
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                        {producer.display_name}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                        {own.length === 0
                                            ? translate(canCreateFarm ? 'app.quick_create.no_farm_yet' : 'app.projects.no_farm')
                                            : freeFarms(String(producer.id)).length === 0
                                              ? translate('app.projects.all_enrolled')
                                              : own.map((farm) => farm.name).join(' · ')}
                                    </Typography>
                                </Box>
                            </Stack>
                        </li>
                    );
                }}
                renderTags={() => null}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={<FieldTitle label="app.projects.pick_farms" isRequired={isRequired} />}
                        inputRef={field.ref}
                        error={fieldState.invalid}
                        helperText={
                            <>
                                <InputHelperText error={fieldState.error?.message} helperText="app.projects.pick_farms_hint" />
                                {canCreateProducer && (
                                    <>
                                        {' '}
                                        <CreateLink kind="producer" onClick={() => setCreating({ producer: '' })} />
                                    </>
                                )}
                            </>
                        }
                        onBlur={field.onBlur}
                    />
                )}
            />
            {creating && 'producer' in creating && <ProducerQuickCreate typed={creating.producer} thenFarms onClose={producerCreated} />}
            {creating && 'farmFor' in creating && (
                <FarmQuickCreate
                    owner={creating.farmFor}
                    intro="app.quick_create.intro.project_farm"
                    onClose={(created) => {
                        setCreating(null);
                        farmsCreated(created);
                    }}
                />
            )}
            <Stack gap={1} sx={{ mt: 1 }}>
                {chosen.map((producer) => {
                    const own = farmsOf.get(String(producer.id)) ?? [];
                    return (
                        <Box key={producer.id} sx={{ p: 1.5, borderRadius: 2.5, border: `1px solid ${tokens.divider}`, bgcolor: tokens.surface }}>
                            <Stack direction="row" gap={1.25} alignItems="center">
                                <ProducerAvatar producer={producer as never} size={36} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography sx={{ fontWeight: 700 }} noWrap>
                                        {producer.display_name}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" component="p">
                                        {own.length === 0 && canCreateFarm
                                            ? translate('app.quick_create.no_farm_card')
                                            : translate('app.projects.farms_ticked', {
                                                  smart_count: own.filter((farm) => ticked.has(String(farm.id))).length,
                                                  total: own.length,
                                              })}
                                    </Typography>
                                    {canCreateFarm && (
                                        <Typography variant="caption" component="p">
                                            <CreateLink kind="farm" label="app.farm.add" onClick={() => setCreating({ farmFor: producer })} />
                                        </Typography>
                                    )}
                                </Box>
                                <Tooltip title={translate('app.projects.remove')}>
                                    <IconButton size="small" onClick={() => choose(chosen.filter((entry) => entry.id !== producer.id))}>
                                        <CloseIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            </Stack>
                            <Box sx={{ mt: 1, display: 'grid', gap: 0.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))' }}>
                                {own.map((farm) => {
                                    const taken = !isFree(farm);
                                    return (
                                        <FormControlLabel
                                            key={farm.id}
                                            disabled={taken}
                                            control={<Checkbox size="small" checked={taken || ticked.has(String(farm.id))} onChange={() => toggle(String(farm.id))} />}
                                            label={
                                                <Box sx={{ minWidth: 0 }}>
                                                    <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
                                                        {farm.name}
                                                    </Typography>
                                                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                                        {taken ? translate('app.projects.already_enrolled') : farm.city || ''}
                                                    </Typography>
                                                </Box>
                                            }
                                            sx={{ m: 0, minWidth: 0, '& .MuiFormControlLabel-label': { minWidth: 0 } }}
                                        />
                                    );
                                })}
                            </Box>
                        </Box>
                    );
                })}
            </Stack>
        </Box>
    );
};
