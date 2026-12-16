/**
 * Emission intensity: a farm's emissions per kg of what it produces
 * (migration 20261128230000). A dairy farm's is counted per kg of corrected
 * milk (lait corrigé pour le gras et la protéine, LCGP; FPCM in English), a
 * beef farm's per kg of meat. The total says how much a farm emits, the
 * intensity how well it produces: a farm that grows can emit more in all
 * while emitting less per kg.
 */
export const INTENSITY_KINDS = ['milk', 'meat'] as const;
export type IntensityKind = (typeof INTENSITY_KINDS)[number];

/** The production each intensity is counted for (public.farms.production_types). */
export const INTENSITY_PRODUCTION: Record<IntensityKind, string> = { milk: 'dairy', meat: 'beef' };

/** Where an assessment keeps each intensity (kg CO₂e per kg). */
export const ASSESSMENT_INTENSITY = { milk: 'intensity_kg_per_kg_milk', meat: 'intensity_kg_per_kg_meat' } as const;

/** Where a practice keeps the reduction of each intensity it should bring (kg CO₂e per kg). */
export const PRACTICE_INTENSITY = { milk: 'estimated_reduction_kg_per_kg_milk', meat: 'estimated_reduction_kg_per_kg_meat' } as const;

/** "kg CO₂e/kg lait corrigé", "kg CO₂e/kg viande" (translation keys). */
export const intensityUnit = (kind: IntensityKind) => `app.units.kg_per_kg_${kind}`;

/** Intensities and their reductions are small numbers: 1,17, 0,033. */
export const INTENSITY_DIGITS = 3;

type Value = number | string | null | undefined;

const filled = (value: unknown) => value !== null && value !== undefined && value !== '';

/** A stored numeric (PostgREST sends numerics as strings), or null when empty. */
export const intensityValue = (value: Value) => (filled(value) ? Number(value) : null);

type Rows = readonly (Record<string, unknown> | null | undefined)[];

/** The kinds some of the rows already carry a value for. */
const filledKinds = (rows: Rows, fields: Record<IntensityKind, string>) =>
    INTENSITY_KINDS.filter((kind) => rows.some((row) => filled(row?.[fields[kind]])));

/**
 * The intensities a farm is followed by: per kg of milk for a dairy farm, per
 * kg of meat for a beef farm, both when it does both. A farm whose productions
 * are not given yet is taken as dairy, like the program's workbook. A kind
 * already filled in on one of the rows stays, whatever the farm produces now.
 */
export const intensityKinds = (
    productionTypes: readonly string[] | null | undefined,
    rows: Rows = [],
    fields: Record<IntensityKind, string> = ASSESSMENT_INTENSITY,
): IntensityKind[] => {
    const types = productionTypes ?? [];
    const inRows = filledKinds(rows, fields);
    return INTENSITY_KINDS.filter(
        (kind) => types.includes(INTENSITY_PRODUCTION[kind]) || (kind === 'milk' && types.length === 0) || inRows.includes(kind),
    );
};

/** The same over several farms (the columns of a table): a kind one of them is followed by. */
export const intensityKindsOf = (
    farms: readonly { production_types?: readonly string[] | null }[],
    rows: Rows = [],
    fields: Record<IntensityKind, string> = ASSESSMENT_INTENSITY,
): IntensityKind[] => {
    const kinds = new Set([...farms.flatMap((farm) => intensityKinds(farm.production_types)), ...filledKinds(rows, fields)]);
    return INTENSITY_KINDS.filter((kind) => kinds.has(kind));
};

/**
 * What a reduction of the emissions does to the intensity when the farm
 * produces as much as before: it falls in the same proportion. Reference
 * intensity × yearly reduction ÷ reference total, e.g. a practice saving 50 t
 * a year on a farm at 1,17: 1,17 × 50 t ÷ 1 791 t = 0,033 kg CO₂e/kg lait corrigé.
 * A practice that also raises production lowers the intensity more.
 */
export const intensityAtEqualProduction = (referenceIntensity: number | null, referenceTotal: number | null, yearlyReduction: number | null) => {
    if (referenceIntensity === null || referenceTotal === null || yearlyReduction === null) return null;
    if (referenceIntensity <= 0 || referenceTotal <= 0 || yearlyReduction < 0) return null;
    return Math.round(((referenceIntensity * yearlyReduction) / referenceTotal) * 10_000) / 10_000;
};
