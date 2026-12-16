/** Numbers and dates follow the app's language (Canadian variants), not the browser's. */
export const intlLocale = (locale: string) => (locale === 'en' ? 'en-CA' : 'fr-CA');

export const formatNumber = (value: number, locale: string, maximumFractionDigits = 0) =>
    new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits }).format(value);

export const formatDateTime = (value: string, locale: string) =>
    new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

/** Emissions are stored in kilograms; people read them in tonnes. */
export const formatTonnes = (kilograms: number, locale: string) =>
    formatNumber(kilograms / 1000, locale, kilograms < 10_000 ? 2 : 1);

/** "1,2 Mo" in French, "1.2 MB" in English. */
export const formatBytes = (bytes: number, locale: string) => {
    const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return new Intl.NumberFormat(intlLocale(locale), {
        style: 'unit',
        unit: units[unit],
        unitDisplay: 'short',
        maximumFractionDigits: unit === 0 ? 0 : 1,
    }).format(value);
};

export const formatPercent = (share: number, locale: string, maximumFractionDigits = 0) =>
    new Intl.NumberFormat(intlLocale(locale), { style: 'percent', maximumFractionDigits }).format(share);

/** "il y a 5 min", "hier", "dans 3 jours", in the app's language. */
export const timeAgo = (value: string, locale: string) => {
    const format = new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: 'auto' });
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
        ['second', 60],
        ['minute', 60],
        ['hour', 24],
        ['day', 7],
        ['week', 4.35],
        ['month', 12],
        ['year', Infinity],
    ];
    let amount = (new Date(value).getTime() - Date.now()) / 1000;
    for (const [unit, size] of steps) {
        if (Math.abs(amount) < size) return format.format(Math.round(amount), unit);
        amount /= size;
    }
    return '';
};

export const formatDate = (value: string | Date, locale: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) =>
    new Intl.DateTimeFormat(intlLocale(locale), options).format(typeof value === 'string' ? new Date(value) : value);

/** A SQL `date` ("2026-03-01") as written, whatever the time zone. */
export const formatCalendarDate = (value: string, locale: string) =>
    new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));

/** Incentives are Canadian dollars: "1 500 $" in French, "$1,500" in English. */
export const formatMoney = (value: number, locale: string, maximumFractionDigits = 0) =>
    new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency: 'CAD', maximumFractionDigits }).format(value);

/** A project's period from its SQL dates, in words ("Du 1 janv. 2027 au 31 déc. 2031"). */
export const periodKey = (start: string | null | undefined, end: string | null | undefined) =>
    start && end ? 'app.projects.dates' : start ? 'app.projects.from' : end ? 'app.projects.until' : 'app.projects.no_dates';

/** The years a period covers, oldest first; empty without both ends. */
export const yearsBetween = (start: string | null | undefined, end: string | null | undefined): number[] => {
    if (!start || !end) return [];
    const first = Number(start.slice(0, 4));
    const last = Number(end.slice(0, 4));
    if (!Number.isFinite(first) || !Number.isFinite(last) || last < first || last - first > 50) return [];
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
};
