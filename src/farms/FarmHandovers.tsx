import { useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    MenuItem,
    Stack,
    TextField,
    Tooltip,
    Typography,
    createFilterOptions,
} from '@mui/material';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import UndoIcon from '@mui/icons-material/Undo';
import {
    useCanAccess,
    useDataProvider,
    useGetList,
    useGetOne,
    useLocaleState,
    useNotify,
    useRecordContext,
    useRefresh,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { Link } from 'react-router-dom';
import { useConfirm } from '../common/confirm';
import { SectionCard } from '../common/SectionCard';
import { StatusDot } from '../common/fields';
import { TRANSFER_REASON_EMOJI, TRANSFER_REASONS, type ProducerStatus, type TransferReason } from '../domain';
import { FarmsIcon, ProducersIcon } from '../icons';
import { formatCalendarDate } from '../lib/format';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { localToday } from '../program/FarmProjectsCard';
import { useFarmProjects } from '../program/useFarmProjects';
import { callRpc } from '../providers/dataProvider';
import { CreateOptionLine, ProducerQuickCreate, isCreateOption, typedOf, useCreated, withCreateOption } from '../quickCreate';
import { tint, tokens } from '../theme';

type ProducerLike = { id: string; organization_id: string; display_name: string; avatar_path: string | null };

/** A row of public.farm_transfers, with what the data provider embeds. */
export type Handover = RaRecord & {
    farm_id: string;
    seq: number;
    from_producer_id: string | null;
    to_producer_id: string | null;
    farm_name: string;
    from_name: string;
    to_name: string;
    transferred_on: string;
    reason: TransferReason | null;
    notes: string | null;
    created_at: string;
    from_producer: ProducerLike | null;
    to_producer: ProducerLike | null;
    farm: { id: string; name: string } | null;
};

type Farm = RaRecord & { organization_id: string; producer_id: string; name: string };
type ProducerOption = ProducerLike & { city: string | null; status: ProducerStatus };

const MANY = { pagination: { page: 1, perPage: 500 } };

const failure = (error: unknown) => (error instanceof Error ? error.message : 'ra.notification.http_error');

const matchingProducers = createFilterOptions<ProducerOption>();

/** A farm's handovers, the latest first. */
export const useFarmHandovers = (farmId: RaRecord['id'] | undefined) =>
    useGetList<Handover>('farm_transfers', { filter: { farm_id: farmId }, ...MANY, sort: { field: 'seq', order: 'DESC' } }, { enabled: Boolean(farmId) });

const ReasonSelect = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => {
    const translate = useTranslate();
    return (
        <TextField select label={translate('resources.farm_transfers.fields.reason')} value={value} onChange={(event) => onChange(event.target.value)}>
            <MenuItem value="">
                <em>{translate('app.farm.no_reason')}</em>
            </MenuItem>
            {TRANSFER_REASONS.map((reason) => (
                <MenuItem key={reason} value={reason}>
                    {`${TRANSFER_REASON_EMOJI[reason]} ${translate(`app.transfer_reason.${reason}`)}`}
                </MenuItem>
            ))}
        </TextField>
    );
};

/** How many of a farm's rows there are, from the list's count. */
const useCount = (resource: string, filter: Record<string, unknown>, enabled = true) =>
    useGetList(resource, { filter, pagination: { page: 1, perPage: 1 }, sort: { field: 'id', order: 'ASC' } }, { enabled }).total ?? 0;

/** What goes with the farm, counted, so nobody is surprised afterwards. */
const MovingFigures = ({ farm, date }: { farm: Farm; date: string }) => {
    const translate = useTranslate();
    const practices = useCount('farm_practices', { farm_id: farm.id });
    const assessments = useCount('farm_carbon_assessments', { farm_id: farm.id });
    const documents = useCount('documents', { farm_id: farm.id });
    const estimates = useCount('emission_estimates', { farm_id: farm.id });
    const meetings = useCount('calendar_events', { farm_id: farm.id, producer_id: farm.producer_id, 'starts_at@gte': date || localToday() });
    const { data: livestock = [] } = useGetList<RaRecord & { year: number }>('livestock_inventories', { filter: { farm_id: farm.id }, ...MANY, sort: { field: 'year', order: 'ASC' } });
    const { data: inputs = [] } = useGetList<RaRecord & { year: number }>('farm_inputs', { filter: { farm_id: farm.id }, ...MANY, sort: { field: 'year', order: 'ASC' } });
    const { enrollments } = useFarmProjects(farm.id);
    const years = (rows: { year: number }[]) => new Set(rows.map((row) => row.year)).size;
    const figures = [
        { label: 'app.tabs.practices', count: practices },
        { label: 'app.farm.moving_assessments', count: assessments },
        { label: 'app.tabs.documents', count: documents },
        { label: 'app.farm.moving_livestock', count: years(livestock) },
        { label: 'app.farm.moving_inputs', count: years(inputs) },
        { label: 'app.tabs.estimates', count: estimates },
        { label: 'app.farm.moving_meetings', count: meetings },
    ].filter((figure) => figure.count > 0);

    return (
        <Stack gap={1.25}>
            <Box>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
                    {translate('app.farm.transfer_moves')}
                </Typography>
                <Stack direction="row" gap={0.5} flexWrap="wrap">
                    {figures.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.farm.transfer_moves_none')}
                        </Typography>
                    ) : (
                        figures.map((figure) => <Chip key={figure.label} size="small" label={`${translate(figure.label)} · ${figure.count}`} />)
                    )}
                </Stack>
            </Box>
            {enrollments.length > 0 && (
                <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
                        {translate('app.farm.transfer_projects')}
                    </Typography>
                    <Stack direction="row" gap={0.5} flexWrap="wrap">
                        {enrollments.map((row) => (
                            <Chip
                                key={row.id}
                                size="small"
                                color="primary"
                                variant="outlined"
                                label={`${row.project?.code ?? row.project?.name ?? ''} · ${translate(`app.enrollment_status.${row.status}`)}`}
                            />
                        ))}
                    </Stack>
                </Box>
            )}
        </Stack>
    );
};

/**
 * Hands the farm over to another producer: who takes it, from when, and why.
 * The farm moves with everything filed under it and keeps its projects;
 * what is the producer's own stays with them. The one who takes it over is
 * often new: they are created from the list, over this dialog.
 */
const TransferFarmDialog = ({ farm, fromName, onClose }: { farm: Farm; fromName: string; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const [to, setTo] = useState<ProducerOption | null>(null);
    const [date, setDate] = useState(localToday());
    const [reason, setReason] = useState('');
    const [notes, setNotes] = useState('');
    const [saving, setSaving] = useState(false);
    const { data: listed = [] } = useGetList<ProducerOption>('producers', {
        pagination: { page: 1, perPage: 2000 },
        sort: { field: 'display_name', order: 'ASC' },
    });
    const { canAccess: canCreate } = useCanAccess({ resource: 'producers', action: 'create' });
    const fresh = useCreated<ProducerOption>();
    const producers = fresh.merge(listed);
    /** The name typed when "create" was chosen; null while its dialog is closed. */
    const [creating, setCreating] = useState<string | null>(null);

    const save = async () => {
        if (!to) return;
        setSaving(true);
        try {
            await callRpc('transfer_farm', {
                p_farm_id: farm.id,
                p_producer_id: to.id,
                p_transferred_on: date,
                p_reason: reason || null,
                p_notes: notes.trim() || null,
            });
            notify('app.farm.transferred', { type: 'success', messageArgs: { name: to.display_name } });
            refresh();
            onClose();
        } catch (error) {
            notify(failure(error), { type: 'error' });
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>{translate('app.farm.transfer_title', { name: farm.name })}</DialogTitle>
            <DialogContent>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {translate('app.farm.transfer_intro')}
                </Typography>
                <Autocomplete
                    options={producers.filter((producer) => producer.id !== farm.producer_id)}
                    value={to}
                    onChange={(_event, value) => {
                        if (isCreateOption(value)) setCreating(typedOf(value, 'display_name'));
                        else setTo(value);
                    }}
                    getOptionLabel={(producer) => producer.display_name}
                    isOptionEqualToValue={(option, value) => option.id === value.id}
                    filterOptions={(list, state) => {
                        const matching = matchingProducers(list, state);
                        return canCreate ? withCreateOption(matching, state.inputValue, 'display_name') : matching;
                    }}
                    renderOption={({ key, ...props }, producer) =>
                        isCreateOption(producer) ? (
                            <li key={key} {...props}>
                                <CreateOptionLine kind="producer" typed={producer.display_name} />
                            </li>
                        ) : (
                            <li key={key} {...props}>
                                <Stack direction="row" gap={1.25} alignItems="center">
                                    <ProducerAvatar producer={producer as never} size={30} />
                                    <Box>
                                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                            {producer.display_name}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary">
                                            {[translate(`app.status.${producer.status}`), producer.city].filter(Boolean).join(' · ')}
                                        </Typography>
                                    </Box>
                                </Stack>
                            </li>
                        )
                    }
                    renderInput={(params) => <TextField {...params} label={translate('resources.farm_transfers.fields.to_producer_id')} />}
                />
                {creating !== null && (
                    <ProducerQuickCreate
                        typed={creating}
                        intro="app.quick_create.intro.new_owner"
                        onClose={(result) => {
                            setCreating(null);
                            if (!result) return;
                            const { id, organization_id, display_name, avatar_path, city, status } = result.producer;
                            const producer: ProducerOption = { id: String(id), organization_id, display_name, avatar_path, city, status: status as ProducerStatus };
                            fresh.add(producer);
                            setTo(producer);
                        }}
                    />
                )}
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
                    <TextField
                        type="date"
                        label={translate('resources.farm_transfers.fields.transferred_on')}
                        helperText={translate('app.farm.transfer_date_hint')}
                        value={date}
                        onChange={(event) => setDate(event.target.value)}
                        slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: localToday() } }}
                    />
                    <ReasonSelect value={reason} onChange={setReason} />
                </Box>
                <TextField
                    label={translate('resources.farm_transfers.fields.notes')}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    multiline
                    minRows={2}
                    slotProps={{ htmlInput: { maxLength: 2000 } }}
                />
                <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: tokens.surface, border: `1px solid ${tokens.divider}` }}>
                    <MovingFigures farm={farm} date={date} />
                    <Typography variant="body2" sx={{ mt: 1.25 }}>
                        <b>{translate('app.farm.transfer_stays', { name: fromName })}</b> {translate('app.farm.transfer_stays_detail')}
                    </Typography>
                </Box>
                {to && (
                    <Alert severity="info" sx={{ mt: 1.5 }}>
                        {translate('app.farm.transfer_access', { from: fromName, to: to.display_name })}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} color="inherit" disabled={saving}>
                    {translate('ra.action.cancel')}
                </Button>
                <Button
                    variant="contained"
                    disabled={!to || !date || saving}
                    onClick={save}
                    startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SwapHorizIcon />}
                >
                    {translate('app.farm.transfer_confirm')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/** Corrects a handover's date, reason or notes (who gave the farm to whom stays). */
const HandoverEditDialog = ({ handover, onClose }: { handover: Handover; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const dataProvider = useDataProvider();
    const [date, setDate] = useState(handover.transferred_on);
    const [reason, setReason] = useState<string>(handover.reason ?? '');
    const [notes, setNotes] = useState(handover.notes ?? '');
    const [saving, setSaving] = useState(false);

    const save = async () => {
        setSaving(true);
        try {
            await dataProvider.update('farm_transfers', {
                id: handover.id,
                data: { transferred_on: date, reason: reason || null, notes: notes.trim() || null },
                previousData: handover,
            });
            notify('app.farm.handover_saved', { type: 'success' });
            refresh();
            onClose();
        } catch (error) {
            notify(failure(error), { type: 'error' });
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
            <DialogTitle>{translate('app.farm.edit_handover')}</DialogTitle>
            <DialogContent>
                <Typography variant="body2" sx={{ mb: 2 }}>
                    {`${handover.from_name} → ${handover.to_name}`}
                </Typography>
                <TextField
                    type="date"
                    label={translate('resources.farm_transfers.fields.transferred_on')}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: localToday() } }}
                />
                <ReasonSelect value={reason} onChange={setReason} />
                <TextField
                    label={translate('resources.farm_transfers.fields.notes')}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    multiline
                    minRows={2}
                    slotProps={{ htmlInput: { maxLength: 2000 } }}
                />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} color="inherit" disabled={saving}>
                    {translate('ra.action.cancel')}
                </Button>
                <Button variant="contained" disabled={!date || saving} onClick={save}>
                    {translate('ra.action.save')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/** A producer's name, linked to their page when the reader can see it. */
const ProducerName = ({ producer, name }: { producer: ProducerLike | null; name: string }) =>
    producer ? (
        <Box component={Link} to={`/producers/${producer.id}/show/farms`} sx={{ color: 'inherit', fontWeight: 700 }}>
            {producer.display_name}
        </Box>
    ) : (
        <b>{name}</b>
    );

/** The farm's handovers, the latest first; the latest can be corrected or undone. */
const HandoverList = ({ handovers, editable }: { handovers: Handover[]; editable: boolean }) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const [editing, setEditing] = useState<Handover | null>(null);
    const [undoing, setUndoing] = useState(false);
    const latest = handovers[0];

    const undo = async (handover: Handover) => {
        const question = translate('app.farm.undo_confirm', { date: formatCalendarDate(handover.transferred_on, locale), name: handover.from_name });
        if (!(await confirm(question, { confirm: 'app.farm.undo', cancel: 'app.farm.keep_handover' }))) return;
        setUndoing(true);
        try {
            await callRpc('undo_farm_transfer', { p_transfer_id: handover.id });
            notify('app.farm.undone', { type: 'success', messageArgs: { name: handover.from_name } });
            refresh();
        } catch (error) {
            notify(failure(error), { type: 'error' });
        } finally {
            setUndoing(false);
        }
    };

    return (
        <Box sx={{ mt: 2, pt: 1.5, borderTop: `1px solid ${tokens.divider}` }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 1 }}>
                {translate('app.farm.handovers')}
            </Typography>
            <Stack gap={1.25}>
                {handovers.map((handover) => (
                    <Stack key={handover.id} direction="row" gap={1} alignItems="flex-start">
                        <Box
                            aria-hidden
                            sx={{ width: 28, height: 28, borderRadius: '8px', display: 'grid', placeItems: 'center', bgcolor: tint(tokens.primary, 10), flexShrink: 0, fontSize: 15 }}
                        >
                            {handover.reason ? TRANSFER_REASON_EMOJI[handover.reason] : '🔁'}
                        </Box>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography variant="body2">
                                <ProducerName producer={handover.from_producer} name={handover.from_name} /> →{' '}
                                <ProducerName producer={handover.to_producer} name={handover.to_name} />
                            </Typography>
                            <Typography variant="caption" color="text.secondary" component="p">
                                {[
                                    formatCalendarDate(handover.transferred_on, locale),
                                    handover.reason ? translate(`app.transfer_reason.${handover.reason}`) : null,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </Typography>
                            {handover.notes && (
                                <Typography variant="caption" component="p" sx={{ whiteSpace: 'pre-wrap', mt: 0.25 }}>
                                    {handover.notes}
                                </Typography>
                            )}
                        </Box>
                        {editable && (
                            <Stack direction="row">
                                <Tooltip title={translate('app.farm.edit_handover')}>
                                    <IconButton size="small" onClick={() => setEditing(handover)}>
                                        <EditOutlinedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                                {handover.id === latest?.id && (
                                    <Tooltip title={translate('app.farm.undo')}>
                                        <span>
                                            <IconButton
                                                size="small"
                                                aria-label={translate('app.farm.undo')}
                                                onClick={() => undo(handover)}
                                                disabled={undoing || !handover.from_producer_id}
                                            >
                                                <UndoIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                )}
                            </Stack>
                        )}
                    </Stack>
                ))}
            </Stack>
            {editing && <HandoverEditDialog handover={editing} onClose={() => setEditing(null)} />}
        </Box>
    );
};

/**
 * Who runs the farm: its producer (a link), since when if it changed hands,
 * the handover to another producer, and the farm's past producers.
 */
export const FarmOwnerCard = () => {
    const farm = useRecordContext<Farm>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [transferring, setTransferring] = useState(false);
    const { canAccess } = useCanAccess({ resource: 'farm_transfers', action: 'create' });
    const { data: producer } = useGetOne('producers', { id: farm?.producer_id ?? '' }, { enabled: Boolean(farm) });
    const { data: handovers = [] } = useFarmHandovers(farm?.id);
    if (!farm || !producer) return null;
    const latest = handovers[0];

    return (
        <SectionCard
            title="resources.farms.fields.producer_id"
            icon={<ProducersIcon size={20} />}
            action={
                canAccess ? (
                    <Tooltip title={translate('app.farm.transfer_hint')}>
                        <Button size="small" variant="outlined" startIcon={<SwapHorizIcon />} onClick={() => setTransferring(true)}>
                            {translate('app.farm.transfer')}
                        </Button>
                    </Tooltip>
                ) : null
            }
        >
            <Stack direction="row" gap={1.5} alignItems="center" component={Link} to={`/producers/${producer.id}/show`} sx={{ textDecoration: 'none', color: 'inherit' }}>
                <ProducerAvatar producer={producer as never} size={48} />
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700 }} noWrap>
                        {producer.display_name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" component="div">
                        <StatusDot status={producer.status} />
                    </Typography>
                    {latest && latest.to_producer_id === producer.id && (
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.farm.since', { date: formatCalendarDate(latest.transferred_on, locale) })}
                        </Typography>
                    )}
                    <Typography variant="caption" color="primary" sx={{ fontWeight: 700 }}>
                        {translate('app.farm.open_producer')}
                    </Typography>
                </Box>
            </Stack>
            {handovers.length > 0 && <HandoverList handovers={handovers} editable={canAccess === true} />}
            {transferring && <TransferFarmDialog farm={farm} fromName={producer.display_name} onClose={() => setTransferring(false)} />}
        </SectionCard>
    );
};

/**
 * A producer's side of the handovers: the farms they took over (by farm, the
 * handover that gave it to them) and the farms they handed over.
 */
export const useProducerHandovers = (producerId: RaRecord['id'] | undefined) => {
    const { data: handovers = [] } = useGetList<Handover>(
        'farm_transfers',
        { filter: { producer_id: producerId }, ...MANY, sort: { field: 'seq', order: 'ASC' } },
        { enabled: Boolean(producerId) },
    );
    const latestByFarm = new Map<string, Handover>();
    for (const handover of handovers) latestByFarm.set(handover.farm_id, handover);
    const takenOver = new Map<string, Handover>();
    const handedOver: Handover[] = [];
    for (const [farmId, latest] of latestByFarm) {
        if (latest.to_producer_id === String(producerId)) {
            takenOver.set(farmId, latest);
            continue;
        }
        // Handed over (and not taken back): the latest handover from this producer.
        const given = [...handovers].reverse().find((handover) => handover.farm_id === farmId && handover.from_producer_id === String(producerId));
        if (given) handedOver.push(given);
    }
    handedOver.sort((a, b) => b.transferred_on.localeCompare(a.transferred_on));
    return { takenOver, handedOver };
};

/** The farms a producer handed over to another producer, with when and to whom. */
export const HandedOverFarms = ({ handovers }: { handovers: Handover[] }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    if (handovers.length === 0) return null;
    return (
        <SectionCard title="app.farm.handed_over" icon={<FarmsIcon />} subtitle={translate('app.farm.handed_over_hint')}>
            <Stack gap={1}>
                {handovers.map((handover) => (
                    <Stack
                        key={handover.id}
                        direction="row"
                        gap={1.25}
                        alignItems="center"
                        sx={{ p: 1.25, borderRadius: 3, border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper' }}
                    >
                        <Box aria-hidden sx={{ fontSize: 20 }}>
                            {handover.reason ? TRANSFER_REASON_EMOJI[handover.reason] : '🔁'}
                        </Box>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            {handover.farm ? (
                                <Typography component={Link} to={`/farms/${handover.farm.id}/show`} sx={{ fontWeight: 700, color: 'inherit' }}>
                                    {handover.farm.name}
                                </Typography>
                            ) : (
                                <Typography sx={{ fontWeight: 700 }}>{handover.farm_name}</Typography>
                            )}
                            <Typography variant="caption" color="text.secondary" component="p">
                                {[
                                    translate('app.farm.handed_over_to', {
                                        name: handover.to_producer?.display_name ?? handover.to_name,
                                        date: formatCalendarDate(handover.transferred_on, locale),
                                    }),
                                    handover.reason ? translate(`app.transfer_reason.${handover.reason}`) : null,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </Typography>
                        </Box>
                    </Stack>
                ))}
            </Stack>
        </SectionCard>
    );
};
