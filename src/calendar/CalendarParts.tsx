import {
    cloneElement,
    isValidElement,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type MouseEvent,
    type ReactElement,
    type ReactNode,
} from 'react';
import { Box, Button, ButtonBase, IconButton, Paper, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import NotesRoundedIcon from '@mui/icons-material/NotesRounded';
import PeopleOutlineRoundedIcon from '@mui/icons-material/PeopleOutlineRounded';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { differenceInMinutes, format } from 'date-fns';
import type { EventProps, EventWrapperProps, HeaderProps, ToolbarProps, View } from 'react-big-calendar';
import { useLocaleState, useTranslate } from 'react-admin';
import { EVENT_STATUS_COLORS } from '../domain';
import { FarmsIcon, ProducersIcon } from '../icons';
import { formatDate } from '../lib/format';
import type { CalendarItem } from './calendarUtils';
import { useEventTypes } from './useEventTypes';

// Pieces of the calendar (CalendarToolbar, CalendarDayHeader,
// CalendarGridWrappers, CalendarEvent, CalendarEventHover, CalendarLegend),
// made for farm events.

/** One date pill and one view switch. */
export const CalendarToolbar = ({ label, view, views, onNavigate, onView, localizer: { messages } }: ToolbarProps<CalendarItem>) => {
    const viewNames = (Array.isArray(views) ? views : Object.keys(views)) as View[];
    const previous = String(messages.previous ?? '');
    const next = String(messages.next ?? '');
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 1.5 }}>
            <Paper
                variant="outlined"
                sx={{ display: 'flex', alignItems: 'center', flex: { xs: '1 1 auto', sm: '0 0 auto' }, minWidth: 0, p: 0.5, borderRadius: 2.5, bgcolor: 'background.default' }}
            >
                <Tooltip title={previous}>
                    <IconButton size="small" aria-label={previous} onClick={() => onNavigate('PREV')}>
                        <ChevronLeftIcon />
                    </IconButton>
                </Tooltip>
                <Typography
                    variant="body2"
                    sx={{ px: 1, fontWeight: 800, flex: { xs: 1, sm: 'none' }, minWidth: { xs: 0, sm: 200 }, textAlign: 'center', whiteSpace: { xs: 'normal', sm: 'nowrap' } }}
                >
                    {label.charAt(0).toUpperCase() + label.slice(1)}
                </Typography>
                <Tooltip title={next}>
                    <IconButton size="small" aria-label={next} onClick={() => onNavigate('NEXT')}>
                        <ChevronRightIcon />
                    </IconButton>
                </Tooltip>
                <Button size="small" onClick={() => onNavigate('TODAY')} sx={{ mx: 0.5, flexShrink: 0 }}>
                    {messages.today}
                </Button>
            </Paper>
            {viewNames.length > 1 && (
                <ToggleButtonGroup exclusive size="small" value={view} onChange={(_event, value) => value && onView(value)} sx={{ marginInlineStart: 'auto' }}>
                    {viewNames.map((name) => (
                        <ToggleButton key={name} value={name} sx={{ px: 1.75 }}>
                            {messages[name]}
                        </ToggleButton>
                    ))}
                </ToggleButtonGroup>
            )}
        </Box>
    );
};

/** Week and day columns: a small weekday over a big day number. */
export const CalendarDayHeader = ({ date, localizer }: HeaderProps) => (
    <span className="cal-dh" role="columnheader" aria-sort="none">
        <span className="cal-dh-weekday">{localizer.format(date, 'weekdayFormat')}</span>
        <span className="cal-dh-num">{date.getDate()}</span>
    </span>
);

/** Stamps each slot with its time so the stylesheet can show "+ 09:30" on hover. */
export const TimeSlotWithTime = ({ value, children }: { value: Date; children: ReactElement<Record<string, unknown>> }) =>
    cloneElement(children, { 'data-time': format(value, 'HH:mm') });

const LABEL_CLEARANCE = 15;

/** "14:05" in the time gutter, level with the now line; slides clear of the hour labels. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const NowGutter = ({ slotMetrics, children }: { slotMetrics: any; children: ReactElement<{ children?: ReactNode }> }) => {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = window.setInterval(() => setNow(new Date()), 30_000);
        return () => window.clearInterval(id);
    }, []);

    const groups: Date[][] = slotMetrics?.groups ?? [];
    const first = groups[0]?.[0];
    const at = first ? new Date(first) : null;
    at?.setHours(now.getHours(), now.getMinutes(), 0, 0);
    const top = at ? slotMetrics.getCurrentTimePosition(at) : -1;
    const visible = Boolean(first) && Boolean(at) && at! >= first! && top < 100;

    const pill = useRef<HTMLSpanElement>(null);
    const [gutterPx, setGutterPx] = useState(0);
    useLayoutEffect(() => {
        const gutter = pill.current?.parentElement;
        if (!gutter) return;
        const measure = () => setGutterPx(gutter.offsetHeight);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(gutter);
        return () => observer.disconnect();
    }, [visible]);

    if (!visible || !first || !at) return children;

    const groupMinutes = groups[1] ? (groups[1][0].getTime() - first.getTime()) / 60_000 : 60;
    const sinceFirst = (at.getTime() - first.getTime()) / 60_000;
    const near = Math.round(sinceFirst / groupMinutes);
    const pxPerMinute = gutterPx / (groups.length * groupMinutes);
    const fromLabel = (sinceFirst - near * groupMinutes) * pxPerMinute;
    const nudge =
        near < groups.length && pxPerMinute && Math.abs(fromLabel) < LABEL_CLEARANCE
            ? (fromLabel >= 0 ? LABEL_CLEARANCE : -LABEL_CLEARANCE) - fromLabel
            : 0;

    return cloneElement(
        children,
        undefined,
        children.props.children,
        <span key="now" ref={pill} className="cal-now-pill" style={{ top: `${top}%`, transform: `translateY(calc(-50% + ${nudge}px))` }}>
            {format(now, 'HH:mm')}
        </span>,
    );
};

const HALF_HOUR = 30 * 60_000;

const EventBody = ({ event, title, isAllDay, inline, detail }: EventProps<CalendarItem> & { inline?: boolean; detail?: boolean }) => {
    const emoji = useEventTypes().view(event.eventType).emoji;
    if (isAllDay) {
        return (
            <>
                <span aria-hidden>{emoji} </span>
                {title}
            </>
        );
    }
    const name = (
        <span className="cal-ev-name">
            <span aria-hidden>{emoji} </span>
            {title}
        </span>
    );
    const start = format(event.start, 'HH:mm');
    const time = `${start} – ${format(event.end, 'HH:mm')}`;
    const where = event.resource.producerName ?? event.resource.location ?? '';
    if (inline || event.end.getTime() - event.start.getTime() <= HALF_HOUR) {
        return (
            <span className="cal-ev cal-ev--line">
                {name}
                <span className="cal-ev-meta">{detail ? time : start}</span>
                {detail && where && <span className="cal-ev-meta">{where}</span>}
            </span>
        );
    }
    return (
        <span className="cal-ev">
            {name}
            <span className="cal-ev-meta">{detail && where ? `${time} · ${where}` : time}</span>
            {!detail && where && <span className="cal-ev-meta">{where}</span>}
        </span>
    );
};

export const CalendarEvent = (props: EventProps<CalendarItem>) => <EventBody {...props} />;
export const CalendarDayEvent = (props: EventProps<CalendarItem>) => <EventBody {...props} detail />;
export const CalendarMonthEvent = (props: EventProps<CalendarItem>) => <EventBody {...props} inline />;
export const CalendarAgendaEvent = ({ event, title }: EventProps<CalendarItem>) => {
    const emoji = useEventTypes().view(event.eventType).emoji;
    return (
        <span>
            <span aria-hidden>{emoji} </span>
            {title}
        </span>
    );
};

const duration = (minutes: number) =>
    minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, '0')}` : ''}`;

const HoverRow = ({ icon, children }: { icon: ReactElement; children: ReactNode }) => (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <Box sx={{ color: 'text.secondary', display: 'flex', pt: '2px', '& svg': { fontSize: 15 } }}>{icon}</Box>
        <Typography component="div" sx={{ minWidth: 0, flex: 1, fontSize: 13 }}>
            {children}
        </Typography>
    </Box>
);

const EventHoverCard = ({ event, memberNames }: { event: CalendarItem; memberNames: (ids: string[]) => string[] }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const eventTypes = useEventTypes();
    const type = eventTypes.swatchOf(event.eventType);
    const kind = eventTypes.view(event.eventType);
    const statusColor = EVENT_STATUS_COLORS[event.status];
    const day = formatDate(event.start, locale, { weekday: 'long', day: 'numeric', month: 'long' });
    const when = event.allDay
        ? day
        : `${day} · ${format(event.start, 'HH:mm')} – ${format(event.end, 'HH:mm')} (${duration(differenceInMinutes(event.end, event.start))})`;
    const people = memberNames(event.resource.memberIds);
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, borderInlineStart: `3px solid ${type.border}`, paddingInlineStart: 1.25 }}>
            <Box>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: 14, lineHeight: 1.3, flex: 1 }}>{event.title}</Typography>
                    <Box
                        component="span"
                        sx={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 0.5,
                            fontSize: 11,
                            fontWeight: 700,
                            color: statusColor,
                            whiteSpace: 'nowrap',
                            '&::before': { content: '""', width: 6, height: 6, borderRadius: '50%', bgcolor: 'currentColor' },
                        }}
                    >
                        {translate(`app.event_status.${event.status}`)}
                    </Box>
                </Box>
                <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.25, '&::first-letter': { textTransform: 'uppercase' } }}>{when}</Typography>
            </Box>
            <Box
                component="span"
                sx={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1, py: 0.25, borderRadius: 999, fontSize: 12, fontWeight: 600, bgcolor: type.bg, color: type.text }}
            >
                {kind.emoji} {kind.name}
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                {event.resource.producerName && <HoverRow icon={<ProducersIcon size={15} />}>{event.resource.producerName}</HoverRow>}
                {event.resource.farmName && <HoverRow icon={<FarmsIcon size={15} />}>{event.resource.farmName}</HoverRow>}
                {event.resource.location && <HoverRow icon={<PlaceOutlinedIcon />}>{event.resource.location}</HoverRow>}
                {people.length > 0 && <HoverRow icon={<PeopleOutlineRoundedIcon />}>{people.join(', ')}</HoverRow>}
                {event.resource.description && (
                    <HoverRow icon={<NotesRoundedIcon />}>
                        <Box
                            component="span"
                            sx={{ fontSize: 12, color: 'text.secondary', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-line' }}
                        >
                            {event.resource.description}
                        </Box>
                    </HoverRow>
                )}
            </Box>
        </Box>
    );
};

/** react-big-calendar's eventWrapper: a detail card on hover, closed on click. */
export const makeEventHoverWrapper = (memberNames: (ids: string[]) => string[]) => {
    const Wrapper = ({ event, children }: EventWrapperProps<CalendarItem> & { children?: ReactNode }) => {
        const [open, setOpen] = useState(false);
        if (!isValidElement(children)) return <>{children}</>;
        const element = children as ReactElement<{ onClick?: (event: MouseEvent<HTMLElement>) => void }>;
        const child = cloneElement(element, {
            onClick: (clickEvent: MouseEvent<HTMLElement>) => {
                setOpen(false);
                element.props.onClick?.(clickEvent);
            },
        });
        return (
            <Tooltip
                open={open}
                onOpen={() => setOpen(true)}
                onClose={() => setOpen(false)}
                title={<EventHoverCard event={event} memberNames={memberNames} />}
                placement="right-start"
                enterDelay={350}
                enterNextDelay={250}
                disableInteractive
                slotProps={{
                    popper: { modifiers: [{ name: 'flip', options: { fallbackPlacements: ['left-start', 'bottom-start', 'top-start'] } }] },
                    tooltip: {
                        sx: {
                            bgcolor: 'background.paper',
                            color: 'text.primary',
                            border: '1px solid',
                            borderColor: 'divider',
                            borderRadius: 2.5,
                            boxShadow: '0 12px 32px -8px rgba(15, 23, 42, 0.22), 0 2px 6px rgba(15, 23, 42, 0.06)',
                            p: 1.5,
                            maxWidth: 320,
                            minWidth: 220,
                        },
                    },
                }}
            >
                {child}
            </Tooltip>
        );
    };
    return Wrapper;
};

/** One chip per kind of event; a click singles that kind out on the grid. */
export const CalendarLegend = ({ highlighted, onToggle, onClear }: { highlighted: string[]; onToggle: (key: string) => void; onClear: () => void }) => {
    const translate = useTranslate();
    const eventTypes = useEventTypes();
    const hasHighlight = highlighted.length > 0;
    // The types offered, and an archived one while it is singled out.
    const shown = eventTypes.types.filter((type) => type.active || highlighted.includes(type.code)).map((type) => type.code);
    return (
        <Box
            sx={{
                display: 'flex',
                flexWrap: { xs: 'nowrap', md: 'wrap' },
                overflowX: { xs: 'auto', md: 'visible' },
                gap: 1,
                mb: 1.5,
                alignItems: 'center',
                scrollbarWidth: 'none',
            }}
        >
            {shown.map((type) => {
                const kind = eventTypes.view(type);
                const color = kind.color;
                const on = highlighted.includes(type);
                return (
                    <Tooltip key={type} title={translate('app.calendar.highlight_hint')} enterDelay={700} enterNextDelay={700}>
                        <ButtonBase
                            onClick={() => onToggle(type)}
                            aria-pressed={on}
                            sx={{
                                flexShrink: 0,
                                gap: 0.75,
                                px: 1.25,
                                py: 0.5,
                                borderRadius: 999,
                                border: '1px solid',
                                borderColor: on ? color : 'divider',
                                bgcolor: on ? `${color}1f` : 'background.paper',
                                boxShadow: on ? `0 0 0 2px ${color}33` : 'none',
                                opacity: hasHighlight && !on ? 0.45 : 1,
                                transition: 'all 0.2s ease',
                            }}
                        >
                            <Box component="span" sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
                            <Typography component="span" sx={{ fontSize: '0.85rem', whiteSpace: 'nowrap', color: on ? 'text.primary' : 'text.secondary', fontWeight: on ? 700 : 500 }}>
                                {kind.emoji} {kind.name}
                            </Typography>
                        </ButtonBase>
                    </Tooltip>
                );
            })}
            {hasHighlight && (
                <Button size="small" onClick={onClear} sx={{ flexShrink: 0, minWidth: 0, px: 1, fontSize: '0.8rem', color: 'text.secondary', boxShadow: 'none' }}>
                    {translate('app.calendar.clear_highlight')}
                </Button>
            )}
        </Box>
    );
};
