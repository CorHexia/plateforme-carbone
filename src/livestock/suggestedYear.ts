import { useGetList, type Identifier } from 'react-admin';

/**
 * The year a farm's next animals or inputs most likely belong to: the farm's
 * latest year until it has both, then the year after. Never before last year,
 * the latest complete one, so an empty or long-idle farm starts there.
 */
export const suggestYear = (livestockYears: number[], inputYears: number[], today = new Date()): number => {
    const lastYear = today.getFullYear() - 1;
    const latest = Math.max(...livestockYears, ...inputYears);
    if (latest < lastYear) return lastYear;
    return livestockYears.includes(latest) && inputYears.includes(latest) ? latest + 1 : latest;
};

/**
 * The year both "add" forms of a farm propose. Inputs are one row per year, so
 * when that year already has them the inputs form proposes the next one.
 * Same queries as the farm's panels, so both lists come from the cache.
 */
export const useSuggestedYears = (farmId: Identifier | undefined) => {
    const enabled = farmId !== undefined;
    const { data: livestock = [] } = useGetList(
        'livestock_inventories',
        { filter: { farm_id: farmId }, pagination: { page: 1, perPage: 500 }, sort: { field: 'year', order: 'DESC' } },
        { enabled },
    );
    const { data: inputs = [] } = useGetList(
        'farm_inputs',
        { filter: { farm_id: farmId }, pagination: { page: 1, perPage: 100 }, sort: { field: 'year', order: 'DESC' } },
        { enabled },
    );
    const inputYears = inputs.map((row) => Number(row.year));
    const year = suggestYear(livestock.map((row) => Number(row.year)), inputYears);
    return { livestock: year, inputs: inputYears.includes(year) ? year + 1 : year };
};
