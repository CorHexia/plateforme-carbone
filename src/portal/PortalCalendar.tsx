import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Paper, Stack, Typography } from '@mui/material';
import { Calendar as BigCalendar, type Components, type View } from 'react-big-calendar';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { Title, useLocaleState, useTranslate } from 'react-admin';
import '../calendar/Calendar.css';
import {
    CalendarAgendaEvent,
    CalendarDayEvent,
    CalendarDayHeader,
    CalendarEvent,
    CalendarMonthEvent,
    CalendarToolbar,
    NowGutter,
    TimeSlotWithTime,
    makeEventHoverWrapper,
} from '../calendar/CalendarParts';
import { eventStyle, gridBounds, localizer, viewRange, type CalendarItem } from '../calendar/calendarUtils';
import { useCompact } from '../compact/useCompact';
import { CalendarIcon } from '../icons';
import { tokens } from '../theme';
import { EventDialog, EventLine, PortalGate } from './parts';
import type { PortalData, PortalEvent } from './portalData';
import { useEventTypes } from '../calendar/useEventTypes';

const NO_HIGHLIGHT: string[] = [];

const CalendarView = ({ data }: { data: PortalData }) => {
    const translate = useTranslate();
    const eventTypes = useEventTypes();
    const [locale] = useLocaleState();
    const [params, setParams] = useSearchParams();
    const [date, setDate] = useState(new Date());
    const phone = useCompact();
    const [view, setView] = useState<View>(() => (window.innerWidth < 700 ? 'agenda' : 'month'));
    // A week of seven columns does not fit a phone: the list, the day or the month.
    const shownView: View = phone && view === 'week' ? 'agenda' : view;
    const [open, setOpen] = useState<PortalEvent | null>(null);

    const events: CalendarItem[] = useMemo(
        () =>
            data.events.map((event) => {
                const start = new Date(event.starts_at);
                let end = new Date(event.ends_at);
                if (end <= start) end = new Date(start.getTime() + 30 * 60_000);
                return {
                    id: event.id,
                    title: event.title,
                    start,
                    end,
                    allDay: event.all_day,
                    eventType: event.event_type,
                    status: event.status,
                    resource: {
                        producerName: event.producer_name,
                        farmName: event.farm_name,
                        location: event.location,
                        description: event.description,
                        memberIds: event.participants.map((person) => person.id),
                        createdBy: null,
                    },
                };
            }),
        [data.events],
    );
    const names = useMemo(() => new Map(data.events.flatMap((event) => event.participants.map((person) => [person.id, person.name] as const))), [data.events]);
    const memberNames = useCallback((ids: string[]) => ids.map((id) => names.get(id)).filter((name): name is string => Boolean(name)), [names]);

    // A notification's link: /calendar?event=<id>
    useEffect(() => {
        const id = params.get('event');
        if (!id) return;
        const event = data.events.find((item) => item.id === id);
        if (event) {
            setDate(new Date(event.starts_at));
            setOpen(event);
        }
        params.delete('event');
        setParams(params, { replace: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [params.get('event')]);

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
    const range = useMemo(() => viewRange(shownView, date), [shownView, date]);
    const { min, max } = useMemo(() => gridBounds(events, range), [events, range]);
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
            noEventsInRange: translate('app.portal.no_events_in_range'),
            showMore: (count: number) => translate('app.calendar.show_more', { count }),
        }),
        [translate],
    );
    const upcoming = useMemo(() => {
        const now = Date.now();
        return data.events.filter((event) => Date.parse(event.ends_at) >= now && event.status !== 'cancelled').slice(0, 4);
    }, [data.events]);

    return (
        <Box>
            <Title title="app.portal.calendar_title" />
            <Stack direction={{ xs: 'column', lg: 'row' }} gap={2.5} alignItems="stretch">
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
                        minWidth: 0,
                        height: { lg: 'calc(100dvh - 110px)' },
                        minHeight: 600,
                        display: 'flex',
                        flexDirection: 'column',
                        p: { xs: 1.5, md: 2.5 },
                        overflow: 'hidden',
                        borderRadius: '16px',
                        border: `1px solid ${tokens.divider}`,
                    })}
                >
                    <Box sx={{ flex: '1 1 auto', minHeight: 520, position: 'relative', display: 'flex', flexDirection: 'column' }}>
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
                            views={phone ? ['agenda', 'day', 'month'] : ['month', 'week', 'day', 'agenda']}
                            date={date}
                            onNavigate={setDate}
                            onSelectEvent={(item) => setOpen(data.events.find((event) => event.id === item.id) ?? null)}
                            selectable={false}
                            dayLayoutAlgorithm="no-overlap"
                            eventPropGetter={(event, _start, end) => eventStyle(event, end, NO_HIGHLIGHT, eventTypes.swatchOf)}
                            messages={messages}
                            min={min}
                            max={max}
                            components={components}
                            popup
                        />
                    </Box>
                </Paper>
                <Box sx={{ width: { lg: 320 }, flexShrink: 0 }}>
                    <Paper sx={{ p: 2, borderRadius: '16px', border: `1px solid ${tokens.divider}` }}>
                        <Stack direction="row" gap={1} alignItems="center" sx={{ mb: 1 }}>
                            <CalendarIcon size={22} />
                            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
                                {translate('app.portal.upcoming')}
                            </Typography>
                        </Stack>
                        <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
                            {translate('app.portal.calendar_hint', { organization: data.organization.name })}
                        </Typography>
                        {upcoming.length === 0 ? (
                            <Typography variant="body2" color="text.secondary">
                                {translate('app.portal.no_upcoming')}
                            </Typography>
                        ) : (
                            <Stack gap={0.5}>
                                {upcoming.map((event) => (
                                    <EventLine key={event.id} event={event} onOpen={() => setOpen(event)} />
                                ))}
                            </Stack>
                        )}
                    </Paper>
                </Box>
            </Stack>
            {open && <EventDialog event={open} onClose={() => setOpen(null)} />}
        </Box>
    );
};

/** The meetings the partner's user is invited to, read only. */
export const PortalCalendarPage = () => <PortalGate>{(data) => <CalendarView data={data} />}</PortalGate>;
