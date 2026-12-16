import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type ComponentType } from 'react';
import { Box, Button, CircularProgress, Fab, Paper } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { keepPreviousData } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Calendar as BigCalendar, type Components, type View } from 'react-big-calendar';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { useSearchParams } from 'react-router-dom';
import {
    Title,
    useDataProvider,
    useGetIdentity,
    useGetList,
    useLocaleState,
    usePermissions,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { tint, tokens } from '../theme';
import './Calendar.css';
import {
    CalendarAgendaEvent,
    CalendarDayEvent,
    CalendarDayHeader,
    CalendarEvent,
    CalendarLegend,
    CalendarMonthEvent,
    CalendarToolbar,
    NowGutter,
    TimeSlotWithTime,
    makeEventHoverWrapper,
} from './CalendarParts';
import { eventStyle, gridBounds, localizer, viewRange, type CalendarItem } from './calendarUtils';
import { useEventTypes } from './useEventTypes';
import { EventDialog, type CalendarEventRecord, type Colleague } from './EventDialog';

type DialogState =
    | { mode: 'closed' }
    | { mode: 'create'; start: Date; end: Date; allDay: boolean; producerId?: string }
    | { mode: 'edit'; event: CalendarEventRecord };

/** A new event starts at the next half hour, for an hour. */
const nextSlot = () => {
    const start = new Date();
    start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
    return { start, end: new Date(start.getTime() + 3_600_000) };
};

type Membership = RaRecord & { user_id: string; profile: { full_name: string | null; email: string } | null; partner: { id: string; name: string } | null };

const DateJump = (props: { value: string; onChange: (value: string) => void; label: string }) => (
    <Box
        component="input"
        type="date"
        value={props.value}
        aria-label={props.label}
        title={props.label}
        onChange={(event: ChangeEvent<HTMLInputElement>) => props.onChange(event.target.value)}
        sx={{
            px: 2,
            py: 1.25,
            borderRadius: '12px',
            border: `1px solid ${tokens.border}`,
            bgcolor: 'background.paper',
            color: 'text.primary',
            font: 'inherit',
            fontSize: '0.95rem',
            cursor: 'pointer',
            outline: 'none',
            '&:hover, &:focus-visible': { borderColor: 'primary.main' },
        }}
    />
);

/** The team calendar: meetings, farm visits, data collection, time off. */
export const CalendarPage = () => {
    const translate = useTranslate();
    const eventTypes = useEventTypes();
    const [locale] = useLocaleState();
    const dataProvider = useDataProvider();
    const { identity } = useGetIdentity();
    const { permissions, isPending: permissionsPending } = usePermissions<string[]>();
    const [params, setParams] = useSearchParams();
    const [date, setDate] = useState(new Date());
    const phone = useCompact();
    const [view, setView] = useState<View>(() => (window.innerWidth < 700 ? 'day' : 'week'));
    // A week of seven columns does not fit a phone: the day, the month or the list.
    const views: View[] = phone ? ['day', 'month', 'agenda'] : ['month', 'week', 'day', 'agenda'];
    const shownView: View = phone && view === 'week' ? 'day' : view;
    const [dialog, setDialog] = useState<DialogState>({ mode: 'closed' });
    const [highlighted, setHighlighted] = useState<string[]>([]);

    const canWrite = Array.isArray(permissions) && permissions.includes('calendar.write');
    const canManage = Array.isArray(permissions) && permissions.includes('calendar.manage');

    const range = useMemo(() => viewRange(shownView, date), [shownView, date]);
    const { data: rows = [], isPending, refetch } = useGetList<CalendarEventRecord>(
        'calendar_events',
        {
            filter: { 'starts_at@lte': range.end.toISOString(), 'ends_at@gte': range.start.toISOString() },
            pagination: { page: 1, perPage: 1000 },
            sort: { field: 'starts_at', order: 'ASC' },
        },
        { placeholderData: keepPreviousData },
    );
    const { data: memberships = [] } = useGetList<Membership>('memberships', {
        filter: { status: 'active' },
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'created_at', order: 'ASC' },
    });

    // The team first, then partner users under their partner's name (they see the meetings they are invited to in their portal).
    const colleagues: Colleague[] = useMemo(
        () =>
            memberships
                .map((membership) => ({
                    id: membership.user_id,
                    name: membership.profile?.full_name || membership.profile?.email || '?',
                    partner: membership.partner?.name ?? null,
                }))
                .sort((a, b) => (a.partner ?? '').localeCompare(b.partner ?? '') || a.name.localeCompare(b.name)),
        [memberships],
    );
    const memberNames = useCallback(
        (ids: string[]) => ids.map((id) => colleagues.find((colleague) => colleague.id === id)?.name).filter((name): name is string => Boolean(name)),
        [colleagues],
    );

    const events: CalendarItem[] = useMemo(
        () =>
            rows.map((row) => {
                const start = new Date(row.starts_at);
                let end = new Date(row.ends_at);
                if (end <= start) end = new Date(start.getTime() + 30 * 60_000);
                return {
                    id: String(row.id),
                    title: row.title,
                    start,
                    end,
                    allDay: row.all_day,
                    eventType: row.event_type,
                    status: row.status,
                    resource: {
                        producerName: (row as { producer?: { display_name?: string } }).producer?.display_name ?? null,
                        farmName: (row as { farm?: { name?: string } }).farm?.name ?? null,
                        location: row.location,
                        description: row.description,
                        memberIds: (row.members ?? []).map((member) => member.user_id),
                        createdBy: row.created_by,
                    },
                };
            }),
        [rows],
    );

    // A link from a notification: /calendar?event=<id>
    useEffect(() => {
        const id = params.get('event');
        if (!id) return;
        dataProvider
            .getOne<CalendarEventRecord>('calendar_events', { id })
            .then(({ data }) => {
                setDate(new Date(data.starts_at));
                setDialog({ mode: 'edit', event: data });
            })
            .catch(() => undefined)
            .finally(() => {
                params.delete('event');
                setParams(params, { replace: true });
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // From the producer search: /calendar?producer=<id> opens a new event for
    // that producer, also when the calendar is already on screen.
    const producerParam = params.get('producer');
    useEffect(() => {
        if (!producerParam || permissionsPending) return;
        if (canWrite) setDialog({ mode: 'create', ...nextSlot(), allDay: false, producerId: producerParam });
        params.delete('producer');
        setParams(params, { replace: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [producerParam, permissionsPending]);

    const canEditEvent = (event: CalendarEventRecord) =>
        canManage ||
        (canWrite && (event.created_by === identity?.id || (event.members ?? []).some((member) => member.user_id === identity?.id)));

    // The wrappers receive props react-big-calendar's types leave out (value, slotMetrics).
    const components = useMemo(
        (): Components<CalendarItem> => ({
            toolbar: CalendarToolbar,
            timeSlotWrapper: TimeSlotWithTime as unknown as ComponentType,
            timeGutterWrapper: NowGutter as unknown as ComponentType,
            eventWrapper: makeEventHoverWrapper(memberNames),
            month: { event: CalendarMonthEvent },
            week: { header: CalendarDayHeader, event: CalendarEvent },
            day: { header: CalendarDayHeader, event: CalendarDayEvent },
            agenda: { event: CalendarAgendaEvent },
        }),
        [memberNames],
    );

    const { min, max } = useMemo(() => gridBounds(events, range), [events, range]);
    const scrollToTime = useMemo(() => {
        const now = new Date();
        now.setHours(Math.max(now.getHours() - 1, 0), 0, 0, 0);
        return now;
    }, []);

    const messages = useMemo(
        () => ({
            today: translate('app.calendar.today'),
            previous: translate('app.calendar.previous'),
            next: translate('app.calendar.next'),
            month: translate('app.calendar.month'),
            week: translate('app.calendar.week'),
            day: translate('app.calendar.day'),
            agenda: translate('app.calendar.agenda'),
            event: translate('app.calendar.event'),
            allDay: translate('app.calendar.all_day'),
            date: translate('app.calendar.date'),
            time: translate('app.calendar.time'),
            noEventsInRange: translate('app.calendar.no_events'),
            showMore: (count: number) => translate('app.calendar.show_more', { count }),
        }),
        [translate],
    );

    const openCreate = (start: Date, end: Date, allDay: boolean) => {
        if (!canWrite) return;
        setDialog({ mode: 'create', start, end, allDay });
    };

    const handleSelectSlot = ({ start, end, slots }: { start: Date; end: Date; slots: Date[] }) => {
        const wholeDays = start.getHours() === 0 && start.getMinutes() === 0 && end.getHours() === 0 && end.getMinutes() === 0;
        if (wholeDays && shownView === 'month' && slots.length <= 1) {
            const from = new Date(start);
            from.setHours(9, 0, 0, 0);
            openCreate(from, new Date(from.getTime() + 3_600_000), false);
        } else if (wholeDays) {
            openCreate(start, new Date(end.getTime() - 1), true);
        } else {
            openCreate(start, end, false);
        }
    };

    const handleSelectEvent = (item: CalendarItem) => {
        const row = rows.find((candidate) => String(candidate.id) === item.id);
        if (row) setDialog({ mode: 'edit', event: row });
    };

    const closeDialog = () => setDialog({ mode: 'closed' });

    return (
        <Box sx={{ height: { md: 'calc(100dvh - 96px)' }, display: 'flex', flexDirection: 'column', minHeight: 640 }}>
            <Title title={translate('app.menu.calendar')} />
            <Paper
                className="cal-root"
                sx={(theme) => ({
                    '--cal-paper': theme.palette.background.paper,
                    '--cal-divider': theme.palette.divider,
                    '--cal-text': theme.palette.text.primary,
                    '--cal-text-secondary': theme.palette.text.secondary,
                    '--cal-text-disabled': theme.palette.text.disabled,
                    '--cal-primary': theme.palette.primary.main,
                    '--cal-error': theme.palette.error.main,
                    flex: 1,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    p: { xs: 1.5, md: 2.5 },
                    overflow: 'hidden',
                    borderRadius: '16px',
                    border: `1px solid ${tokens.divider}`,
                })}
            >
                <Box sx={{ display: 'flex', gap: 1.5, mb: 2, flexWrap: 'wrap', alignItems: 'center' }}>
                    <DateJump
                        value={format(date, 'yyyy-MM-dd')}
                        label={translate('app.calendar.go_to_date')}
                        onChange={(value) => value && setDate(new Date(`${value}T12:00:00`))}
                    />
                    <Box sx={{ marginInlineStart: 'auto', display: 'flex', gap: 1.5, alignItems: 'center' }}>
                        {canWrite && phone && (
                            // A phone: the new event is a thumb's reach away, above the bottom bar.
                            <Fab
                                color="primary"
                                aria-label={translate('app.calendar.new_event')}
                                onClick={() => {
                                    const { start, end } = nextSlot();
                                    openCreate(start, end, false);
                                }}
                                sx={{ position: 'fixed', right: 16, bottom: 'calc(var(--app-bottom-nav-h, 0px) + env(safe-area-inset-bottom, 0px) + 16px)', zIndex: 1000 }}
                            >
                                <AddIcon />
                            </Fab>
                        )}
                        {canWrite && !phone && (
                            <Button
                                variant="contained"
                                startIcon={<AddIcon />}
                                sx={{ height: 44, px: 2.25 }}
                                onClick={() => {
                                    const { start, end } = nextSlot();
                                    openCreate(start, end, false);
                                }}
                            >
                                {translate('app.calendar.new_event')}
                            </Button>
                        )}
                    </Box>
                </Box>

                {/* Highlighting a type is for a big screen; a phone keeps the room for the meetings. */}
                {!phone && (
                    <CalendarLegend
                        highlighted={highlighted}
                        onToggle={(key) => setHighlighted((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]))}
                        onClear={() => setHighlighted([])}
                    />
                )}

                <Box sx={{ flex: '1 1 auto', minHeight: 520, position: 'relative', display: 'flex', flexDirection: 'column' }}>
                    {isPending && (
                        <Box sx={{ position: 'absolute', inset: 0, bgcolor: tint(tokens.paper, 65), display: 'grid', placeItems: 'center', zIndex: 20 }}>
                            <CircularProgress size={32} />
                        </Box>
                    )}
                    <BigCalendar<CalendarItem>
                        localizer={localizer}
                        culture={locale === 'en' ? 'en' : 'fr'}
                        events={events}
                        startAccessor="start"
                        endAccessor="end"
                        allDayAccessor="allDay"
                        tooltipAccessor={null}
                        view={shownView}
                        onView={setView}
                        views={views}
                        date={date}
                        onNavigate={setDate}
                        onSelectEvent={handleSelectEvent}
                        onSelectSlot={handleSelectSlot}
                        selectable={canWrite}
                        dayLayoutAlgorithm="no-overlap"
                        eventPropGetter={(event, _start, end) => eventStyle(event, end, highlighted, eventTypes.swatchOf)}
                        messages={messages}
                        min={min}
                        max={max}
                        scrollToTime={scrollToTime}
                        components={components}
                        popup
                    />
                </Box>
            </Paper>

            {dialog.mode !== 'closed' && (
                <EventDialog
                    event={dialog.mode === 'edit' ? dialog.event : null}
                    initialStart={dialog.mode === 'create' ? dialog.start : undefined}
                    initialEnd={dialog.mode === 'create' ? dialog.end : undefined}
                    initialAllDay={dialog.mode === 'create' ? dialog.allDay : false}
                    initialProducerId={dialog.mode === 'create' ? dialog.producerId : undefined}
                    colleagues={colleagues}
                    canEdit={dialog.mode === 'create' ? canWrite : canEditEvent(dialog.event)}
                    onClose={closeDialog}
                    onSaved={() => {
                        closeDialog();
                        refetch();
                    }}
                />
            )}
        </Box>
    );
};
