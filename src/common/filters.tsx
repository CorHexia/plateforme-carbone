// Date buckets for filters (FilterBar's BucketSelect). Each value names every
// bound, with undefined clearing the others, so picking a bucket replaces the
// previous one.

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Timestamp buckets relative to now, in the user's time zone (weeks start on Monday). */
export const recentBuckets = (column: string) => {
    const now = new Date();
    const today = startOfDay(now);
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const range = (from?: Date, to?: Date) => ({
        [`${column}@gte`]: from?.toISOString(),
        [`${column}@lt`]: to?.toISOString(),
    });
    return [
        { key: 'today', value: range(today) },
        { key: 'this_week', value: range(weekStart) },
        { key: 'this_month', value: range(monthStart) },
        { key: 'last_month', value: range(lastMonthStart, monthStart) },
        { key: 'earlier', value: range(undefined, lastMonthStart) },
    ];
};

/** Calendar-date buckets by year (for SQL date columns). */
export const yearBuckets = (column: string) => {
    const year = new Date().getFullYear();
    const range = (from?: string, to?: string) => ({ [`${column}@gte`]: from, [`${column}@lt`]: to, [`${column}@is`]: undefined });
    return [
        { key: 'this_year', value: range(`${year}-01-01`) },
        { key: 'last_year', value: range(`${year - 1}-01-01`, `${year}-01-01`) },
        { key: 'older', value: range(undefined, `${year - 1}-01-01`) },
        { key: 'not_set', value: { [`${column}@gte`]: undefined, [`${column}@lt`]: undefined, [`${column}@is`]: 'null' } },
    ];
};
