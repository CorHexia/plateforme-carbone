import { asNumber, estimatedTotal, observedTotal, type FarmPractice } from '../farmPractices/incentives';
import { ASSESSMENT_INTENSITY, intensityKinds, intensityValue, type IntensityKind } from './intensity';

// A farm's carbon numbers as the program counts them, in one place: its banner
// and the farms list show the same ones, by the rules of the overview and of
// the partner portal (the latest reference bilan that has its emissions; the
// reductions observed on its practices, year by year).

/** What of a carbon assessment these numbers read (public.farm_carbon_assessments). */
export type CarbonAssessment = {
    farm_id: string;
    kind: 'reference' | 'follow_up';
    year: number;
    total_t_co2e: number | string | null;
    intensity_kg_per_kg_milk?: number | string | null;
    intensity_kg_per_kg_meat?: number | string | null;
};

export type FarmCarbon = {
    /**
     * The reference bilan the program counts: the latest one with its emissions
     * entered. When none has them yet, the latest reference all the same, its
     * total still to enter (null). Null without any reference.
     */
    reference: { year: number; total: number | null } | null;
    /** That reference's intensity, per kg of what the farm produces (milk before meat). */
    intensity: { kind: IntensityKind; value: number } | null;
    /** What its practices have reduced so far and what they aim at, in t CO₂e; null without any practice. */
    reductions: { observed: number; estimated: number } | null;
};

const latest = <Row extends { year: number }>(rows: Row[]) => rows.reduce<Row | undefined>((best, row) => (!best || row.year > best.year ? row : best), undefined);

/** `assessments` and `practices` are the farm's own. */
export const farmCarbon = (productionTypes: readonly string[] | null | undefined, assessments: CarbonAssessment[], practices: FarmPractice[]): FarmCarbon => {
    const references = assessments.filter((row) => row.kind === 'reference');
    const counted = latest(references.filter((row) => row.total_t_co2e != null));
    const row = counted ?? latest(references);
    let intensity: FarmCarbon['intensity'] = null;
    if (row) {
        for (const kind of intensityKinds(productionTypes, [row])) {
            const value = intensityValue(row[ASSESSMENT_INTENSITY[kind]]);
            if (value !== null) {
                intensity = { kind, value };
                break;
            }
        }
    }
    return {
        reference: row ? { year: row.year, total: counted ? asNumber(counted.total_t_co2e) : null } : null,
        intensity,
        reductions:
            practices.length > 0
                ? {
                      observed: practices.reduce((sum, practice) => sum + observedTotal(practice), 0),
                      estimated: practices.reduce((sum, practice) => sum + estimatedTotal(practice), 0),
                  }
                : null,
    };
};

/** A number of tonnes as the banners write it: one decimal under 100 t, none above. */
export const tonnesDigits = (value: number) => (Math.abs(value) < 100 ? 1 : 0);
