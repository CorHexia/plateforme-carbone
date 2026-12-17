import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CalculateOutlinedIcon from '@mui/icons-material/CalculateOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useFormContext, useFormState } from 'react-hook-form';
import { TextInput, maxLength, minValue, required, useCanAccess, useGetList, useNotify, useRecordContext, useRedirect, useRefresh, useTranslate, type RaRecord } from 'react-admin';
import { AddAnotherSwitch, SavedChips, useAddAnother } from '../common/AddAnother';
import { useConfirm } from '../common/confirm';
import { DecimalInput } from '../common/DecimalInput';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid } from '../common/SectionCard';
import { YearInput } from '../common/YearInput';
import { useCompact } from '../compact/useCompact';
import { GWP_SETS } from '../domain';
import { InputsDialog } from '../livestock/FarmInputsPanel';
import { LivestockDialog, type LivestockRow } from '../livestock/LivestockDialog';
import { useSuggestedYears } from '../livestock/suggestedYear';
import { callRpc } from '../providers/dataProvider';
import { gasLabel } from './formulas';

// A farm's new estimate, made one of two ways, chosen at the top of the dialog:
//   - typed in ("Saisir", the way it opens): a result the organization already has, saved as it is
//     (public.create_entered_estimate). It asks for a year and a total; the rest is optional.
//   - calculated ("Calculer"): the engine runs on the year's livestock and inputs (public.create_emission_estimate).
// A farm with nothing recorded is never a dead end: its result is typed in, or its livestock and inputs are added
// on the spot, in their own dialogs opened over this one, and the year they were added for is then ready to calculate.

export type EstimateMode = 'entered' | 'calculated';

/** What the dialog starts from when it replaces an estimate: its way, its year and, typed in, its figures. */
export type EstimateSeed = {
    mode: EstimateMode;
    year: number;
    co2e_t?: number | null;
    ch4_kg?: number | null;
    n2o_kg?: number | null;
    co2_kg?: number | null;
    origin?: string | null;
    gwp_set_code?: string | null;
};

type EnteredValues = {
    year: number | null;
    co2e_t: number | null;
    ch4_kg: number | null;
    n2o_kg: number | null;
    co2_kg: number | null;
    origin: string | null;
    notes: string | null;
};

const MODES: EstimateMode[] = ['entered', 'calculated'];
const MODE_ICONS = { entered: EditOutlinedIcon, calculated: CalculateOutlinedIcon };
/** Both ways take the same room (from the tablet up), so the dialog holds still when the way changes. */
const BODY_MIN_HEIGHT = 285;

/** Changing the way drops what the other way refused: its fields are gone, and so are their errors. */
const ClearErrorsOnSwitch = ({ mode }: { mode: EstimateMode }) => {
    const { clearErrors } = useFormContext();
    useEffect(() => {
        clearErrors();
    }, [mode, clearErrors]);
    return null;
};

/** "Ajouter le cheptel" and "Ajouter les intrants": each opens its dialog over this one. */
const AddDataButtons = ({ onAdd, size = 'small' }: { onAdd: (what: 'livestock' | 'inputs') => void; size?: 'small' | 'medium' }) => {
    const translate = useTranslate();
    const { canAccess: canAddLivestock } = useCanAccess({ resource: 'livestock_inventories', action: 'create' });
    const { canAccess: canAddInputs } = useCanAccess({ resource: 'farm_inputs', action: 'create' });
    return (
        <>
            {canAddLivestock && (
                <Button variant="outlined" size={size} startIcon={<AddIcon />} onClick={() => onAdd('livestock')}>
                    {translate('app.estimate.add_livestock')}
                </Button>
            )}
            {canAddInputs && (
                <Button variant="outlined" size={size} startIcon={<AddIcon />} onClick={() => onAdd('inputs')}>
                    {translate('app.estimate.add_inputs')}
                </Button>
            )}
        </>
    );
};

/** Inside the dialog's form: whether something was typed, so that closing asks first. */
const TrackDirty = ({ into }: { into: MutableRefObject<boolean> }) => {
    const { isDirty } = useFormState();
    useEffect(() => {
        into.current = isDirty;
        return () => {
            into.current = false;
        };
    }, [into, isDirty]);
    return null;
};

const Actions = ({
    mode,
    onClose,
    busy,
    canCalculate,
    addAnother,
}: {
    mode: EstimateMode;
    onClose: () => void;
    busy: boolean;
    canCalculate: boolean;
    addAnother: { on: boolean; set: (on: boolean) => void } | null;
}) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', rowGap: 1 }}>
            <FormErrorSummary />
            {mode === 'entered' && addAnother && <AddAnotherSwitch checked={addAnother.on} onChange={addAnother.set} label="app.estimate.add_another" />}
            <Button onClick={onClose} color="inherit">
                {translate('ra.action.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting || busy || (mode === 'calculated' && !canCalculate)}>
                {translate(mode === 'entered' ? 'ra.action.save' : 'app.estimate.create')}
            </Button>
        </DialogActions>
    );
};

/** Adds an estimate to a farm: typed in or calculated. With a seed it replaces that estimate, and opens the new one once saved. */
export const NewEstimateDialog = ({ farm, seed, onClose }: { farm: RaRecord; seed?: EstimateSeed; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const redirect = useRedirect();
    const refresh = useRefresh();
    const confirm = useConfirm();
    const phone = useCompact();
    const [addAnother, setAddAnother] = useAddAnother('emission_estimates');
    const [mode, setMode] = useState<EstimateMode>(seed?.mode ?? 'entered');
    const [pickedYear, setPickedYear] = useState<number | null>(seed?.mode === 'calculated' ? seed.year : null);
    const [gwpSet, setGwpSet] = useState<string>(seed?.gwp_set_code && (GWP_SETS as readonly string[]).includes(seed.gwp_set_code) ? seed.gwp_set_code : GWP_SETS[0]);
    const [busy, setBusy] = useState(false);
    const [added, setAdded] = useState<string[]>([]);
    // Saved with "another year" on: the form empties, keeps where the results come from (one report often gives several
    // years) and offers the year that follows the way the person is going.
    const [round, setRound] = useState<{ count: number; year: number | null; saved: number | null; step: 1 | -1; origin: string | null }>({
        count: 0,
        year: null,
        saved: null,
        step: -1,
        origin: null,
    });
    const dirty = useRef(false);
    // Livestock or inputs being added on the spot, in their own dialog over this one.
    const [adding, setAdding] = useState<'livestock' | 'inputs' | null>(null);
    const suggestedYears = useSuggestedYears(farm.id);

    const { data: livestock, isPending: livestockPending } = useGetList<LivestockRow>('livestock_inventories', {
        filter: { farm_id: farm.id },
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'year', order: 'DESC' },
    });
    const { data: inputs, isPending: inputsPending } = useGetList('farm_inputs', {
        filter: { farm_id: farm.id },
        pagination: { page: 1, perPage: 100 },
        sort: { field: 'year', order: 'DESC' },
    });
    const loading = livestockPending || inputsPending;

    // A year can be calculated once it has animals or yearly inputs.
    const years = useMemo(
        () =>
            [
                ...new Set([
                    ...(livestock ?? []).filter((row) => Number(row.head_count) > 0).map((row) => Number(row.year)),
                    ...(inputs ?? []).map((row) => Number(row.year)),
                ]),
            ].sort((a, b) => b - a),
        [livestock, inputs],
    );
    const calcYear = pickedYear !== null && years.includes(pickedYear) ? pickedYear : (years[0] ?? null);

    // A year that just became calculable (its animals or inputs were added from here) is the one to calculate.
    const knownYears = useRef<number[] | null>(null);
    useEffect(() => {
        if (loading) return;
        const fresh = knownYears.current === null ? [] : years.filter((year) => !knownYears.current?.includes(year));
        if (fresh.length > 0) setPickedYear(fresh[0]);
        knownYears.current = years;
    }, [years, loading]);

    const lastCompletedYear = new Date().getFullYear() - 1;
    const record = useMemo<EnteredValues>(
        () => ({
            year: round.year ?? seed?.year ?? lastCompletedYear,
            co2e_t: round.count === 0 ? (seed?.co2e_t ?? null) : null,
            ch4_kg: round.count === 0 ? (seed?.ch4_kg || null) : null,
            n2o_kg: round.count === 0 ? (seed?.n2o_kg || null) : null,
            co2_kg: round.count === 0 ? (seed?.co2_kg || null) : null,
            origin: round.count === 0 ? (seed?.origin ?? null) : round.origin,
            notes: null,
        }),
        // The seed is read once, when the dialog opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [round],
    );

    // A click outside, Escape or "Annuler" closes at once; with something typed, it asks first.
    const close = async () => {
        if (busy) return;
        if (dirty.current) {
            const sure = await confirm(translate('app.quick_create.discard'), { confirm: 'app.quick_create.discard_yes', cancel: 'app.quick_create.keep' });
            if (!sure) return;
        }
        onClose();
    };

    const handleSubmit = async (values: Record<string, unknown>) => {
        const form = values as EnteredValues;
        setBusy(true);
        try {
            if (mode === 'calculated') {
                if (calcYear === null) return;
                const estimate = await callRpc<{ id: string }>('create_emission_estimate', {
                    p_farm_id: farm.id,
                    p_year: calcYear,
                    p_gwp_set_code: gwpSet,
                    p_notes: form.notes?.trim() || null,
                });
                notify('app.estimate.created', { type: 'success' });
                onClose();
                redirect('show', 'emission_estimates', estimate.id);
                return;
            }
            const year = Number(form.year);
            const estimate = await callRpc<{ id: string }>('create_entered_estimate', {
                p_farm_id: farm.id,
                p_year: year,
                p_co2e_t: form.co2e_t,
                p_ch4_kg: form.ch4_kg ?? null,
                p_n2o_kg: form.n2o_kg ?? null,
                p_co2_kg: form.co2_kg ?? null,
                p_origin: form.origin?.trim() || null,
                p_notes: form.notes?.trim() || null,
            });
            notify('app.estimate.created', { type: 'success' });
            if (seed) {
                onClose();
                redirect('show', 'emission_estimates', estimate.id);
            } else if (addAnother) {
                refresh();
                setAdded((list) => [...list, String(year)]);
                setRound((previous) => {
                    // The way the person is going: from the latest year back in time, from an older one forward, then as the last two years say.
                    const step = previous.saved === null ? (year >= lastCompletedYear ? -1 : 1) : year > previous.saved ? 1 : year < previous.saved ? -1 : previous.step;
                    return { count: previous.count + 1, saved: year, year: Math.min(2100, Math.max(1990, year + step)), step, origin: form.origin?.trim() || null };
                });
            } else {
                refresh();
                onClose();
            }
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog
            open
            onClose={() => void close()}
            fullWidth
            maxWidth="sm"
            fullScreen={phone}
            scroll="paper"
            slotProps={{ paper: { sx: { '& > form': { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 } } } }}
        >
            <Form key={round.count} record={record} onSubmit={handleSubmit} resource="emission_estimates">
                <TrackDirty into={dirty} />
                <ClearErrorsOnSwitch mode={mode} />
                <DialogTitle>{translate(`app.estimate.title_${mode}`)}</DialogTitle>
                <DialogContent>
                    <SavedChips labels={added} />
                    <ToggleButtonGroup
                        exclusive
                        fullWidth
                        size="small"
                        value={mode}
                        aria-label={translate('app.estimate.mode')}
                        onChange={(_event, next: EstimateMode | null) => next && setMode(next)}
                        sx={{ mb: 1.5, mt: 0.5, '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, gap: 0.75, py: 1 } }}
                    >
                        {MODES.map((item) => {
                            const Icon = MODE_ICONS[item];
                            return (
                                <ToggleButton key={item} value={item}>
                                    <Icon sx={{ fontSize: 20 }} />
                                    {translate(`app.estimate.mode_${item}`)}
                                </ToggleButton>
                            );
                        })}
                    </ToggleButtonGroup>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
                        {translate(`app.estimate.mode_${mode}_hint`)}
                    </Typography>

                    <Box className="estimate-ways" sx={{ minHeight: { sm: BODY_MIN_HEIGHT } }}>
                        {mode === 'entered' ? (
                            <>
                                <FormGrid>
                                    <YearInput source="year" label="app.estimate.entered_year" validate={required()} from={1990} />
                                    <DecimalInput
                                        source="co2e_t"
                                        label="app.estimate.entered_total"
                                        unit="t CO₂e"
                                        validate={[required(), minValue(0)]}
                                        autoFocus={!phone}
                                    />
                                </FormGrid>
                                <Typography variant="body2" sx={{ fontWeight: 700, mt: 0.5, mb: 1.25 }}>
                                    {translate('app.estimate.gases_title')}{' '}
                                    <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}>
                                        {translate('app.estimate.gases_hint')}
                                    </Box>
                                </Typography>
                                {/* One row on a phone too: three short numbers. */}
                                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', columnGap: { xs: 1, sm: 2 }, '& > .ra-input': { m: 0, mb: 1 } }}>
                                    <DecimalInput source="ch4_kg" label={gasLabel('CH4')} unit="kg" validate={minValue(0)} helperText={false} />
                                    <DecimalInput source="n2o_kg" label={gasLabel('N2O')} unit="kg" validate={minValue(0)} helperText={false} />
                                    <DecimalInput source="co2_kg" label={gasLabel('CO2')} unit="kg" validate={minValue(0)} helperText={false} />
                                </Box>
                                <TextInput source="origin" label="app.estimate.origin" helperText="app.estimate.origin_hint" validate={maxLength(200)} sx={{ mt: 1 }} />
                            </>
                        ) : !loading && years.length === 0 ? (
                            // Nothing to calculate from yet: what is missing is added from here, in its own dialog.
                            <Stack
                                alignItems="center"
                                justifyContent="center"
                                gap={1.5}
                                sx={{ minHeight: { sm: BODY_MIN_HEIGHT - 16 }, p: 2.5, textAlign: 'center', borderRadius: 2.5, border: '1px dashed', borderColor: 'divider' }}
                            >
                                <Typography sx={{ fontSize: 30, lineHeight: 1 }} aria-hidden>
                                    🐄 🌾
                                </Typography>
                                <Typography variant="body2" sx={{ maxWidth: 420 }}>
                                    {translate('app.estimate.no_data')}
                                </Typography>
                                <Stack direction="row" gap={1} flexWrap="wrap" justifyContent="center">
                                    <AddDataButtons onAdd={setAdding} size="medium" />
                                </Stack>
                                <Button size="small" startIcon={<EditOutlinedIcon />} onClick={() => setMode('entered')}>
                                    {translate('app.estimate.enter_instead')}
                                </Button>
                            </Stack>
                        ) : (
                            <>
                                <Stack direction={{ xs: 'column', sm: 'row' }} columnGap={2}>
                                    <TextField
                                        select
                                        label={translate('app.estimate.year')}
                                        value={calcYear ?? ''}
                                        onChange={(event) => setPickedYear(Number(event.target.value))}
                                        disabled={loading}
                                        sx={{ mb: 3, width: { xs: '100%', sm: 170 }, flexShrink: 0 }}
                                    >
                                        {years.map((option) => (
                                            <MenuItem key={option} value={option}>
                                                {option}
                                            </MenuItem>
                                        ))}
                                    </TextField>
                                    <TextField
                                        select
                                        label={translate('app.estimate.gwp_set')}
                                        value={gwpSet}
                                        onChange={(event) => setGwpSet(event.target.value)}
                                        sx={{ mb: 3, flex: 1, minWidth: 0 }}
                                    >
                                        {GWP_SETS.map((code) => (
                                            <MenuItem key={code} value={code}>
                                                {translate(`app.estimate.gwp.${code}`)}
                                            </MenuItem>
                                        ))}
                                    </TextField>
                                </Stack>
                                <Alert severity="info" icon={false} sx={{ borderRadius: 2.5, mb: 2 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                        {translate('app.estimate.method.ipcc2006_tier1_farm')}
                                    </Typography>
                                    <Typography variant="caption">{translate('app.estimate.method_hint')}</Typography>
                                </Alert>
                                <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" sx={{ mb: 2 }}>
                                    <Typography variant="body2" color="text.secondary" sx={{ mr: 0.5 }}>
                                        {translate('app.estimate.other_year')}
                                    </Typography>
                                    <AddDataButtons onAdd={setAdding} />
                                </Stack>
                            </>
                        )}
                    </Box>
                    <TextInput source="notes" label="app.estimate.notes" multiline minRows={2} validate={maxLength(2000)} helperText={false} />
                </DialogContent>
                <Actions
                    mode={mode}
                    onClose={() => void close()}
                    busy={busy}
                    canCalculate={calcYear !== null}
                    addAnother={seed ? null : { on: addAnother, set: setAddAnother }}
                />
            </Form>
            {adding === 'livestock' && (
                <LivestockDialog farmId={String(farm.id)} existing={livestock ?? []} defaultYear={suggestedYears.livestock} onClose={() => setAdding(null)} />
            )}
            {adding === 'inputs' && (
                <InputsDialog
                    farmId={String(farm.id)}
                    row={null}
                    defaultYear={suggestedYears.inputs}
                    takenYears={(inputs ?? []).map((row) => Number(row.year))}
                    onClose={() => setAdding(null)}
                />
            )}
        </Dialog>
    );
};

/** On a farm's page: opens the dialog that adds an estimate, typed in or calculated. */
export const NewEstimateButton = () => {
    const farm = useRecordContext();
    const translate = useTranslate();
    const { canAccess } = useCanAccess({ resource: 'emission_estimates', action: 'create' });
    const [open, setOpen] = useState(false);
    if (!farm || !canAccess) return null;
    return (
        <>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpen(true)}>
                {translate('app.estimate.new')}
            </Button>
            {open && <NewEstimateDialog farm={farm} onClose={() => setOpen(false)} />}
        </>
    );
};
