import type { CSSProperties } from 'react';
import {
    addDays,
    endOfDay,
    endOfMonth,
    endOfWeek,
    format,
    getDay,
    isSameDay,
    parse,
    startOfDay,
    startOfMonth,
    startOfWeek,
} from 'date-fns';
import { enCA, frCA } from 'date-fns/locale';
import { dateFnsLocalizer, type DateFormatFunction, type DateRangeFormatFunction, type View } from 'react-big-calendar';
import type { EventStatus, EventType, Swatch } from '../domain';

// Localizer ---------------------------------------------------------------------

const WEEK = { weekStartsOn: 1 } as const;

/** Weeks run Monday to Sunday in both languages; 24-hour clock. */
export const localizer = dateFnsLocalizer({
    format,
    parse,
    startOfWeek: (date: Date) => startOfWeek(date, WEEK),
    getDay,
    locales: { fr: frCA, en: enCA },
});

const HM = 'HH:mm';
const timeRange: DateRangeFormatFunction = ({ start, end }, culture, local) =>
    `${local!.format(start, HM, culture)} – ${local!.format(end, HM, culture)}`;
const dateRange: DateRangeFormatFunction = ({ start, end }, culture, local) => {
    const sameYear = start.getFullYear() === end.getFullYear();
    const sameMonth = sameYear && start.getMonth() === end.getMonth();
    const from = local!.format(start, sameMonth ? 'd' : sameYear ? 'd MMM' : 'd MMM yyyy', culture);
    return `${from} – ${local!.format(end, sameMonth ? 'd MMMM yyyy' : 'd MMM yyyy', culture)}`;
};
// "lun." → "lun": the headers are uppercase, the dot is noise there.
const weekday: DateFormatFunction = (date, culture, local) => local!.format(date, 'EEE', culture).replace(/\.$/, '');

localizer.formats = {
    ...localizer.formats,
    timeGutterFormat: HM,
    eventTimeRangeFormat: timeRange,
    eventTimeRangeStartFormat: ({ start }, culture, local) => `${local!.format(start, HM, culture)} – `,
    eventTimeRangeEndFormat: ({ end }, culture, local) => ` – ${local!.format(end, HM, culture)}`,
    selectRangeFormat: timeRange,
    agendaTimeFormat: HM,
    agendaTimeRangeFormat: timeRange,
    agendaDateFormat: (date, culture, local) => `${weekday(date, culture, local)} ${local!.format(date, 'd MMM yyyy', culture)}`,
    agendaHeaderFormat: dateRange,
    dayFormat: 'EEE d',
    weekdayFormat: weekday,
    dateFormat: 'd',
    dayHeaderFormat: 'EEEE d MMMM yyyy',
    dayRangeHeaderFormat: dateRange,
    monthHeaderFormat: 'MMMM yyyy',
};

// Grid ------------------------------------------------------------------------

const AGENDA_DAYS = 30;

/** The dates a view shows around `date`, as react-big-calendar lays them out. */
export const viewRange = (view: View, date: Date): { start: Date; end: Date } => {
    switch (view) {
        case 'month':
            return { start: startOfWeek(startOfMonth(date), WEEK), end: endOfWeek(endOfMonth(date), WEEK) };
        case 'day':
            return { start: startOfDay(date), end: endOfDay(date) };
        case 'agenda':
            return { start: startOfDay(date), end: endOfDay(addDays(date, AGENDA_DAYS)) };
        default:
            return { start: startOfWeek(date, WEEK), end: endOfWeek(date, WEEK) };
    }
};

const DAY_START_MIN = 7 * 60;
const DAY_END_MIN = 19 * 60;

/** 07:00–19:00, stretched to whole hours over anything scheduled outside it. */
export const gridBounds = (events: { start: Date; end: Date; allDay?: boolean }[], range: { start: Date; end: Date }) => {
    let min = DAY_START_MIN;
    let max = DAY_END_MIN;
    for (const event of events) {
        if (event.allDay || event.end < range.start || event.start > range.end) continue;
        const startMinutes = event.start.getHours() * 60 + event.start.getMinutes();
        const endMinutes = isSameDay(event.start, event.end) ? event.end.getHours() * 60 + event.end.getMinutes() : 24 * 60;
        min = Math.min(min, Math.floor(startMinutes / 60) * 60);
        max = Math.max(max, Math.ceil(endMinutes / 60) * 60);
    }
    return {
        min: new Date(2000, 0, 1, 0, min),
        max: max >= 24 * 60 ? new Date(2000, 0, 1, 23, 59, 59) : new Date(2000, 0, 1, 0, max),
    };
};

// Events ----------------------------------------------------------------------

export type CalendarItem = {
    id: string;
    title: string;
    start: Date;
    end: Date;
    allDay: boolean;
    eventType: EventType;
    status: EventStatus;
    resource: {
        producerName: string | null;
        farmName: string | null;
        location: string | null;
        description: string | null;
        memberIds: string[];
        createdBy: string | null;
    };
};

/** The legend item an event answers to. */
export const legendKey = (event: CalendarItem) => event.eventType;

/**
 * A tint of the type colour with a solid strip down the reading edge and a
 * paper ring so back-to-back cards stay apart. Past, done and cancelled events
 * fade; time off is hatched.
 */
export const eventStyle = (event: CalendarItem, end: Date, highlighted: string[], swatchOf: (code: string) => Swatch) => {
    const color = swatchOf(event.eventType);
    const faded = end < new Date() || event.status === 'completed' || event.status === 'cancelled';
    const fill = faded ? `color-mix(in srgb, ${color.bg} 55%, var(--cal-paper))` : color.bg;
    const strip = faded ? `color-mix(in srgb, ${color.border} 45%, var(--cal-paper))` : color.border;
    const hatch =
        event.eventType === 'out_of_office'
            ? `, repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, ${color.border} 14%, transparent) 6px 9px)`
            : '';
    const style: CSSProperties = {
        background: `linear-gradient(${strip}, ${strip}) 0 0 / 3px 100% no-repeat${hatch}, ${fill}`,
        color: faded ? 'var(--cal-text-secondary)' : color.text,
        border: 'none',
        borderRadius: 6,
        boxShadow: '0 0 0 1px var(--cal-paper)',
        padding: '2px 7px 1px 9px',
        textDecoration: event.status === 'cancelled' ? 'line-through' : undefined,
    };
    if (highlighted.length > 0) {
        if (highlighted.includes(legendKey(event))) {
            style.boxShadow = `0 0 0 2px ${color.border}, 0 2px 6px rgba(15, 23, 42, 0.15)`;
            style.zIndex = 3;
        } else {
            style.opacity = 0.3;
            style.filter = 'grayscale(60%)';
        }
    }
    style.transition = 'opacity 0.2s ease, box-shadow 0.2s ease';
    return { style };
};

/** "2026-11-23T09:30" for a datetime-local field, in local time. */
export const toLocalInput = (date: Date, withTime = true) => format(date, withTime ? "yyyy-MM-dd'T'HH:mm" : 'yyyy-MM-dd');
