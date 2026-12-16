import { useEffect, useMemo, useState } from 'react';
import {
    Autocomplete,
    Avatar,
    Box,
    Button,
    ButtonBase,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    MenuItem,
    Stack,
    Switch,
    TextField,
    Typography,
    createFilterOptions,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { addDays, startOfDay } from 'date-fns';
import { useCanAccess, useDataProvider, useGetIdentity, useGetList, useNotify, useTranslate, type RaRecord } from 'react-admin';
import { useConfirm } from '../common/confirm';
import { EVENT_STATUSES, type EventStatus, type EventType } from '../domain';
import { useEventTypes } from './useEventTypes';
import { colorFor, initials } from '../lib/people';
import { supabase } from '../lib/supabase';
import { raise } from '../providers/dataProvider';
import { CREATE_ID, CreateOptionLine, ProducerQuickCreate, isCreateOption, typedOf, useCreated, withCreateOption } from '../quickCreate';
// (Its own file, not the folder's index: see src/projects/ProjectForm.tsx.)
import { FarmQuickCreate } from '../quickCreate/FarmQuickCreate';
import { toLocalInput } from './calendarUtils';

export type CalendarEventRecord = RaRecord & {
    organization_id: string;
    title: string;
    event_type: EventType;
    status: EventStatus;
    starts_at: string;
    ends_at: string;
    all_day: boolean;
    producer_id: string | null;
    farm_id: string | null;
    location: string | null;
    description: string | null;
    created_by: string | null;
    members?: { user_id: string }[];
};

/** Someone to invite: a colleague, or a partner user (`partner` names their partner). */
export type Colleague = { id: string; name: string; partner?: string | null };

type Props = {
    /** The event to edit, or the slot a new one starts from. */
    event?: CalendarEventRecord | null;
    initialStart?: Date;
    initialEnd?: Date;
    initialAllDay?: boolean;
    /** A new event for this producer (from the producer search). */
    initialProducerId?: string;
    colleagues: Colleague[];
    canEdit: boolean;
    onClose: () => void;
    onSaved: () => void;
};

const fromInput = (value: string) => (value ? new Date(value) : null);

const matchingProducers = createFilterOptions<RaRecord>();

/** Creates or edits an event: when, what, with whom, for which producer or farm. */
export const EventDialog = ({
    event,
    initialStart,
    initialEnd,
    initialAllDay = false,
    initialProducerId,
    colleagues,
    canEdit,
    onClose,
    onSaved,
}: Props) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const dataProvider = useDataProvider();
    const { identity } = useGetIdentity();
    const isNew = !event;

    const [title, setTitle] = useState(event?.title ?? '');
    const eventTypes = useEventTypes();
    // A new meeting starts as "Rencontre producteur", or as the first type offered if that one is archived.
    const [chosenType, setType] = useState<EventType | null>(event?.event_type ?? null);
    const type: EventType = chosenType ?? (eventTypes.has('producer_meeting') ? 'producer_meeting' : (eventTypes.offered[0]?.code ?? 'producer_meeting'));
    const [status, setStatus] = useState<EventStatus>(event?.status ?? 'scheduled');
    const [allDay, setAllDay] = useState(event?.all_day ?? initialAllDay);
    const [start, setStart] = useState(() => toLocalInput(event ? new Date(event.starts_at) : (initialStart ?? new Date())));
    const [end, setEnd] = useState(() => {
        if (event) {
            const stored = new Date(event.ends_at);
            // All-day ends are stored exclusive (the next midnight); the field shows the last day.
            return toLocalInput(event.all_day ? addDays(stored, -1) : stored, !event.all_day);
        }
        return toLocalInput(initialEnd ?? new Date(Date.now() + 3_600_000), !initialAllDay);
    });
    const [producerId, setProducerId] = useState<string | null>(event?.producer_id ?? initialProducerId ?? null);
    const [farmId, setFarmId] = useState<string | null>(event?.farm_id ?? null);
    const [location, setLocation] = useState(event?.location ?? '');
    const [description, setDescription] = useState(event?.description ?? '');
    const [memberIds, setMemberIds] = useState<string[]>(() =>
        event ? (event.members ?? []).map((member) => member.user_id) : identity?.id ? [String(identity.id)] : [],
    );
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (isNew && memberIds.length === 0 && identity?.id) setMemberIds([String(identity.id)]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [identity?.id]);

    const { data: listedProducers = [] } = useGetList<RaRecord>('producers', {
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'display_name', order: 'ASC' },
    });
    const { data: listedFarms = [] } = useGetList<RaRecord>(
        'farms',
        { filter: { producer_id: producerId }, pagination: { page: 1, perPage: 100 }, sort: { field: 'name', order: 'ASC' } },
        { enabled: Boolean(producerId) },
    );
    // A meeting with someone new: the producer, or their farm, is created from here, over this dialog.
    const { canAccess: canCreateProducer } = useCanAccess({ resource: 'producers', action: 'create' });
    const { canAccess: canCreateFarm } = useCanAccess({ resource: 'farms', action: 'create' });
    const freshProducers = useCreated<RaRecord>();
    const freshFarms = useCreated<RaRecord>();
    const producers = freshProducers.merge(listedProducers);
    const farms = freshFarms.merge(listedFarms).filter((farm) => String(farm.producer_id) === producerId);
    /** What is being created: a producer (the name typed) or a farm of the chosen one. */
    const [creating, setCreating] = useState<{ producer: string } | { farm: true } | null>(null);
    const producer = useMemo(() => producers.find((item) => item.id === producerId) ?? null, [producers, producerId]);
    const members = colleagues.filter((colleague) => memberIds.includes(colleague.id));

    // Switching to all day keeps the dates; back to hours starts at 9:00.
    const toggleAllDay = (value: boolean) => {
        setAllDay(value);
        const startDate = fromInput(start) ?? new Date();
        const endDate = fromInput(end) ?? startDate;
        if (value) {
            setStart(toLocalInput(startDate, false));
            setEnd(toLocalInput(endDate, false));
        } else {
            const from = new Date(startOfDay(startDate).getTime() + 9 * 3_600_000);
            setStart(toLocalInput(from));
            setEnd(toLocalInput(new Date(from.getTime() + 3_600_000)));
        }
    };

    const startDate = allDay ? (start ? new Date(`${start.slice(0, 10)}T00:00:00`) : null) : fromInput(start);
    const endDate = allDay ? (end ? addDays(new Date(`${end.slice(0, 10)}T00:00:00`), 1) : null) : fromInput(end);
    const invalidRange = !startDate || !endDate || endDate < startDate;
    const disabled = !canEdit || saving;

    const handleSave = async () => {
        if (!title.trim() || invalidRange || !startDate || !endDate) return;
        setSaving(true);
        const values = {
            title: title.trim(),
            event_type: type,
            status,
            all_day: allDay,
            starts_at: startDate.toISOString(),
            ends_at: endDate.toISOString(),
            producer_id: producerId,
            farm_id: farmId,
            location: location.trim() || null,
            description: description.trim() || null,
        };
        try {
            let eventId = event?.id;
            if (isNew) {
                const { data } = await dataProvider.create('calendar_events', {
                    data: { ...values, organization_id: identity?.organizationId },
                });
                eventId = data.id;
            } else if (event) {
                await dataProvider.update('calendar_events', { id: event.id, data: values, previousData: event });
            }
            const before = new Set((event?.members ?? []).map((member) => member.user_id));
            const added = memberIds.filter((id) => !before.has(id));
            const removed = [...before].filter((id) => !memberIds.includes(id));
            if (added.length > 0) {
                const { error, status: code } = await supabase
                    .from('calendar_event_members')
                    .insert(added.map((user_id) => ({ event_id: eventId, user_id })));
                if (error) raise(error, code);
            }
            if (removed.length > 0) {
                const { error, status: code } = await supabase
                    .from('calendar_event_members')
                    .delete()
                    .eq('event_id', eventId)
                    .in('user_id', removed);
                if (error) raise(error, code);
            }
            notify(isNew ? 'app.calendar.created' : 'app.calendar.updated', { type: 'success' });
            onSaved();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!event || !(await confirm(translate('app.calendar.confirm_delete'), { confirm: 'ra.action.delete', danger: true }))) return;
        setSaving(true);
        try {
            await dataProvider.delete('calendar_events', { id: event.id, previousData: event });
            notify('app.calendar.deleted', { type: 'success' });
            onSaved();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="md">
            <DialogTitle>{translate(isNew ? 'app.calendar.new_event' : canEdit ? 'app.calendar.edit_event' : 'app.calendar.event')}</DialogTitle>
            <DialogContent>
                <TextField
                    autoFocus={isNew}
                    label={translate('app.calendar.title_field')}
                    value={title}
                    onChange={(changeEvent) => setTitle(changeEvent.target.value)}
                    required
                    disabled={disabled}
                    slotProps={{ htmlInput: { maxLength: 200 } }}
                />
                <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.secondary', mt: 1.5, mb: 1 }}>
                    {translate('app.calendar.type')}
                </Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(150px, 100%), 1fr))', gap: 1 }}>
                    {eventTypes.pickable([type]).map((code) => {
                        const color = eventTypes.swatchOf(code);
                        const kind = eventTypes.view(code);
                        const on = type === code;
                        return (
                            <ButtonBase
                                key={code}
                                disabled={disabled}
                                onClick={() => setType(code)}
                                aria-pressed={on}
                                sx={{
                                    justifyContent: 'flex-start',
                                    gap: 1,
                                    px: 1.25,
                                    py: 1,
                                    borderRadius: 2.5,
                                    border: '1.5px solid',
                                    borderColor: on ? color.border : 'divider',
                                    bgcolor: on ? color.bg : 'background.paper',
                                    color: on ? color.text : 'text.primary',
                                    fontWeight: on ? 700 : 500,
                                    fontSize: 13.5,
                                    textAlign: 'left',
                                }}
                            >
                                <Box component="span" sx={{ fontSize: 18 }} aria-hidden>
                                    {kind.emoji}
                                </Box>
                                {kind.name}
                            </ButtonBase>
                        );
                    })}
                </Box>

                <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} alignItems={{ sm: 'center' }} sx={{ mt: 2 }}>
                    <FormControlLabel
                        control={<Switch checked={allDay} onChange={(changeEvent) => toggleAllDay(changeEvent.target.checked)} disabled={disabled} />}
                        label={translate('app.calendar.all_day')}
                        sx={{ flexShrink: 0 }}
                    />
                    <TextField
                        type={allDay ? 'date' : 'datetime-local'}
                        label={translate('app.calendar.starts')}
                        value={allDay ? start.slice(0, 10) : start}
                        onChange={(changeEvent) => setStart(changeEvent.target.value)}
                        disabled={disabled}
                        slotProps={{ inputLabel: { shrink: true } }}
                    />
                    <TextField
                        type={allDay ? 'date' : 'datetime-local'}
                        label={translate('app.calendar.ends')}
                        value={allDay ? end.slice(0, 10) : end}
                        onChange={(changeEvent) => setEnd(changeEvent.target.value)}
                        disabled={disabled}
                        error={invalidRange}
                        helperText={invalidRange ? translate('app.calendar.invalid_range') : undefined}
                        slotProps={{ inputLabel: { shrink: true } }}
                    />
                    <TextField
                        select
                        label={translate('app.calendar.status')}
                        value={status}
                        onChange={(changeEvent) => setStatus(changeEvent.target.value as EventStatus)}
                        disabled={disabled}
                        sx={{ minWidth: 170 }}
                    >
                        {EVENT_STATUSES.map((code) => (
                            <MenuItem key={code} value={code}>
                                {translate(`app.event_status.${code}`)}
                            </MenuItem>
                        ))}
                    </TextField>
                </Stack>

                <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
                    <Autocomplete
                        options={producers}
                        value={producer}
                        disabled={disabled}
                        getOptionLabel={(option) => String(option.display_name ?? '')}
                        isOptionEqualToValue={(option, value) => option.id === value.id}
                        filterOptions={(list, state) => {
                            const matching = matchingProducers(list, state);
                            return canCreateProducer ? withCreateOption(matching, state.inputValue, 'display_name') : matching;
                        }}
                        onChange={(_changeEvent, value) => {
                            if (isCreateOption(value)) {
                                setCreating({ producer: typedOf(value, 'display_name') });
                                return;
                            }
                            setProducerId(value ? String(value.id) : null);
                            setFarmId(null);
                        }}
                        renderOption={({ key, ...props }, option) => (
                            <li key={key} {...props}>
                                {isCreateOption(option) ? (
                                    <CreateOptionLine kind="producer" typed={String(option.display_name ?? '')} />
                                ) : (
                                    String(option.display_name ?? '')
                                )}
                            </li>
                        )}
                        renderInput={(params) => <TextField {...params} label={translate('app.calendar.producer')} />}
                        sx={{ flex: 1 }}
                    />
                    <TextField
                        select
                        label={translate('app.calendar.farm')}
                        value={farmId ?? ''}
                        onChange={(changeEvent) => {
                            if (changeEvent.target.value === CREATE_ID) setCreating({ farm: true });
                            else setFarmId(changeEvent.target.value || null);
                        }}
                        disabled={disabled || !producerId || (farms.length === 0 && !canCreateFarm)}
                        sx={{ flex: 1 }}
                    >
                        <MenuItem value="">{translate('app.calendar.no_farm')}</MenuItem>
                        {farms.map((farm) => (
                            <MenuItem key={farm.id} value={String(farm.id)}>
                                {farm.name}
                            </MenuItem>
                        ))}
                        {canCreateFarm && producer && (
                            <MenuItem value={CREATE_ID} sx={{ borderTop: 1, borderColor: 'divider', mt: 0.5, pt: 1 }}>
                                <CreateOptionLine kind="farm" />
                            </MenuItem>
                        )}
                    </TextField>
                </Stack>
                {creating && 'producer' in creating && (
                    <ProducerQuickCreate
                        typed={creating.producer}
                        onClose={(result) => {
                            setCreating(null);
                            if (!result) return;
                            freshProducers.add(result.producer);
                            setProducerId(String(result.producer.id));
                            setFarmId(null);
                        }}
                    />
                )}
                {creating && 'farm' in creating && producer && (
                    <FarmQuickCreate
                        owner={{
                            id: producer.id,
                            display_name: String(producer.display_name ?? ''),
                            organization_id: producer.organization_id,
                            avatar_path: producer.avatar_path ?? null,
                        }}
                        onClose={(created) => {
                            setCreating(null);
                            if (created.length === 0) return;
                            freshFarms.add(...created);
                            setFarmId(String(created[created.length - 1].id));
                        }}
                    />
                )}
                <TextField
                    label={translate('app.calendar.location')}
                    value={location}
                    onChange={(changeEvent) => setLocation(changeEvent.target.value)}
                    disabled={disabled}
                    slotProps={{ htmlInput: { maxLength: 300 } }}
                />
                <Autocomplete
                    multiple
                    options={colleagues}
                    value={members}
                    disabled={disabled}
                    getOptionLabel={(option) => (option.partner ? `${option.name} · ${option.partner}` : option.name)}
                    groupBy={(option) => (option.partner ? translate('app.calendar.group_partners') : translate('app.calendar.group_team'))}
                    isOptionEqualToValue={(option, value) => option.id === value.id}
                    onChange={(_changeEvent, value) => setMemberIds(value.map((item) => item.id))}
                    renderTags={(value, getTagProps) =>
                        value.map((option, index) => {
                            const { key, ...tagProps } = getTagProps({ index });
                            return (
                                <Chip
                                    key={key}
                                    {...tagProps}
                                    avatar={
                                        <Avatar sx={{ bgcolor: `${colorFor(option.id)} !important`, color: '#fff !important', fontWeight: 700 }}>
                                            {initials(option.name)}
                                        </Avatar>
                                    }
                                    label={option.partner ? `${option.name} · ${option.partner}` : option.name}
                                    variant={option.partner ? 'outlined' : 'filled'}
                                />
                            );
                        })
                    }
                    renderInput={(params) => (
                        <TextField
                            {...params}
                            label={translate(type === 'out_of_office' ? 'app.calendar.who_is_away' : 'app.calendar.participants')}
                            helperText={translate(members.some((member) => member.partner) ? 'app.calendar.partners_invited_hint' : 'app.calendar.participants_hint')}
                        />
                    )}
                />
                <TextField
                    label={translate('app.calendar.description')}
                    value={description}
                    onChange={(changeEvent) => setDescription(changeEvent.target.value)}
                    multiline
                    minRows={3}
                    disabled={disabled}
                    slotProps={{ htmlInput: { maxLength: 5000 } }}
                />
                {!canEdit && (
                    <Typography variant="caption" color="text.secondary">
                        {translate('app.calendar.read_only')}
                    </Typography>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                {!isNew && canEdit && (
                    <Button color="error" startIcon={<DeleteOutlineIcon />} onClick={handleDelete} disabled={saving} sx={{ mr: 'auto' }}>
                        {translate('ra.action.delete')}
                    </Button>
                )}
                <Button onClick={onClose} color="inherit" disabled={saving}>
                    {translate(canEdit ? 'ra.action.cancel' : 'ra.action.close')}
                </Button>
                {canEdit && (
                    <Button
                        variant="contained"
                        onClick={handleSave}
                        disabled={saving || !title.trim() || invalidRange}
                        startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                    >
                        {translate('ra.action.save')}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
};
