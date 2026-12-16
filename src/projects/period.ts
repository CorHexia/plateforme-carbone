// A project's years. A project often starts before it counts: the papers are
// signed the first year, the plans are made the next, and only then do the
// practices, their follow-up and the incentives start (October 2026 to March
// 2032, counted from 2028). `incentives_start_year` is that first counted year;
// empty, the project counts from the year it starts.

/** What of a project tells its years (a project record, or the one embedded in a practice or an enrollment). */
export type ProjectPeriod = { start_date?: string | null; end_date?: string | null; incentives_start_year?: number | null };

const yearOf = (date: string | null | undefined) => {
    const year = date ? Number(date.slice(0, 4)) : NaN;
    return Number.isFinite(year) ? year : null;
};

const range = (first: number | null, last: number | null): number[] =>
    first === null || last === null || last < first || last - first > 50 ? [] : Array.from({ length: last - first + 1 }, (_, index) => first + index);

/** The first year counted for the follow-up, the incentives and the totals: the one set on the project, else the year it starts. */
export const firstCountedYear = (project: ProjectPeriod | null | undefined): number | null =>
    project?.incentives_start_year ?? yearOf(project?.start_date);

/** The years the project counts, oldest first (2028 … 2032); empty when its end or its first year is unknown. */
export const countedYears = (project: ProjectPeriod | null | undefined): number[] => range(firstCountedYear(project), yearOf(project?.end_date));

/** The years before the project counts, from the one it starts (2026, 2027): signing, planning. */
export const preparationYears = (project: ProjectPeriod | null | undefined): number[] => {
    const first = firstCountedYear(project);
    return range(yearOf(project?.start_date), first === null ? null : first - 1);
};

/** Whether a year counts in the project; any year does outside a project, or when the project's first year is unknown. */
export const yearCounts = (project: ProjectPeriod | null | undefined, year: number): boolean => {
    const first = firstCountedYear(project);
    return first === null || year >= first;
};

/**
 * A practice's default duration, the number of years it counts in its project:
 * from the year it is planned (not before the project counts) to the project's
 * last year. Null when it cannot be told. The database follows the same rule
 * (private.default_practice_duration).
 */
export const defaultDuration = (project: ProjectPeriod | null | undefined, plannedYear: number | null | undefined): number | null => {
    const last = yearOf(project?.end_date);
    if (last === null || !plannedYear) return null;
    const duration = last - Math.max(plannedYear, firstCountedYear(project) ?? plannedYear) + 1;
    return duration >= 1 && duration <= 50 ? duration : null;
};
