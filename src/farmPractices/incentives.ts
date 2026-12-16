import type { RaRecord } from 'react-admin';
import type { CostLevel, EligibilityState, PracticeStatus, TriState } from '../domain';
import type { Practice } from '../practices/PracticeChip';
import { yearCounts, type ProjectPeriod } from '../projects/period';

export type PracticeYear = RaRecord & {
    farm_practice_id: string;
    year: number;
    reduction_t: number | string | null;
    reduction_pct: number | string | null;
    proof_received: TriState | null;
    advisor_verified: TriState | null;
    adoption_eligible: EligibilityState | null;
    /** For information only: never part of the eligibility. Optional: the partner portal does not send them. */
    third_party_verified?: TriState | null;
    third_party_proof?: TriState | null;
    notes: string | null;
};

/**
 * A farm's enrollment in a practice's project (public.project_farms), with the
 * farm's performance incentive once someone confirmed it (20261130120000).
 */
export type PracticeEnrollment = {
    id: string;
    status?: string | null;
    /** The amount confirmed; null until then. Absent where the database does not keep confirmations yet. */
    performance_amount?: number | string | null;
    /** The team's word about it; the partner portal does not receive it. */
    performance_note?: string | null;
    performance_confirmed_at?: string | null;
    performance_confirmed_by?: string | null;
    /** The calculation as it stood when the amount was confirmed: its result and its three terms. */
    performance_calculated?: number | string | null;
    performance_full?: number | string | null;
    performance_estimated_t?: number | string | null;
    performance_observed_t?: number | string | null;
};

/** A confirmed performance incentive: the amount that counts, and the calculation kept with it. */
export type PerformanceConfirmation = {
    amount: number;
    note: string | null;
    at: string | null;
    by: string | null;
    calculated: number | null;
    full: number | null;
    estimated: number | null;
    observed: number | null;
};

/** A row of public.farm_practices with what the data provider embeds. */
export type FarmPractice = RaRecord & {
    organization_id: string;
    producer_id: string;
    farm_id: string;
    practice_id: string;
    project_id: string | null;
    status: PracticeStatus;
    planned_year: number | null;
    implemented_year: number | null;
    duration_years: number | null;
    fields: string | null;
    area_ha: number | string | null;
    estimated_reduction_t: number | string | null;
    estimated_reduction_pct: number | string | null;
    estimated_total_t: number | string | null;
    /** How much the practice should lower the farm's intensity, kg CO₂e per kg of corrected milk / of meat (src/program/intensity.ts). */
    estimated_reduction_kg_per_kg_milk?: number | string | null;
    estimated_reduction_kg_per_kg_meat?: number | string | null;
    follow_up: TriState | null;
    cost_level: CostLevel | null;
    subsidy: TriState | null;
    performance_eligible: TriState | null;
    created_at: string;
    practice: Practice | null;
    /** Its project, with what tells the years it counts (src/projects/period.ts). */
    project: ({ id: string; name: string; code: string | null } & ProjectPeriod) | null;
    farm: { id: string; name: string; production_types?: string[] | null } | null;
    /** Its farm's enrollment in its project, where the performance incentive is confirmed; none outside a project. */
    enrollment?: PracticeEnrollment | null;
    years: PracticeYear[] | null;
};

export type ProjectIncentives = { adoption_incentive: number | string | null; performance_incentive: number | string | null };

const number = (value: number | string | null | undefined) => (value === null || value === undefined || value === '' ? 0 : Number(value));
const numberOrNull = (value: number | string | null | undefined) => (value === null || value === undefined || value === '' ? null : Number(value));

/** t CO2e observed over the years followed so far; a year before the project counts (preparation) is left out. */
export const observedTotal = (practice: FarmPractice) =>
    (practice.years ?? []).reduce((sum, year) => (yearCounts(practice.project, year.year) ? sum + number(year.reduction_t) : sum), 0);

/** t CO2e expected over the practice's duration (yearly estimate × duration). */
export const estimatedTotal = (practice: FarmPractice) => number(practice.estimated_total_t);

/**
 * A farm's incentives within one project:
 *  - adoption: the yearly amount, once per year in which at least one of the
 *    farm's practices is eligible, whatever the number of practices, from
 *    the project's first counted year on;
 *  - performance: the end-of-project amount × observed ÷ estimated reduction
 *    of the farm's practices in the project (project's incentive × total
 *    observed ÷ total estimated). The formula never reads the
 *    column "Admissibilité à l'incitatif de performance": that answer is kept
 *    with the practice, shown and exported, and changes nothing here (leaving
 *    a practice out would even raise the amount when it is the weak one).
 *    Capped at the project's full amount.
 * What sets each one off:
 *  - adoption: the advisor's verification of a year's proof (the year becomes
 *    eligible, and counts from then on);
 *  - performance: a person. `calculated` is what the formula gives from what
 *    has been entered so far, shown as the amount to confirm; at the end of
 *    the project someone who manages projects confirms it for the farm, as
 *    calculated or changed (PerformanceDialog), and only that confirmed amount
 *    counts (`performance`). The confirmation is kept on the farm's enrollment
 *    (public.project_farms, 20261130120000) with the calculation of that
 *    moment; follow-up entered afterwards moves `calculated`, not the amount.
 *    Where the database does not keep confirmations yet (the enrollment comes
 *    without the column), the calculation counts as it stands, as before.
 * Example: 5 eligible years × 1 000 $ = 5 000 $ of adoption; 10 000 $ × 325 t
 * observed ÷ 350 t estimated = 9 286 $ of performance.
 * `practices` are one farm's practices in one project.
 */
export const farmIncentives = (practices: FarmPractice[], project: ProjectIncentives | null | undefined) => {
    const years = new Set<number>();
    for (const practice of practices) {
        for (const year of practice.years ?? []) {
            if (year.adoption_eligible === 'yes' && yearCounts(practice.project, year.year)) years.add(year.year);
        }
    }
    const estimated = practices.reduce((sum, practice) => sum + estimatedTotal(practice), 0);
    const observed = practices.reduce((sum, practice) => sum + observedTotal(practice), 0);
    const ratio = estimated > 0 ? Math.min(1, Math.max(0, observed / estimated)) : 0;
    const adoptionAmount = number(project?.adoption_incentive);
    const performanceAmount = number(project?.performance_incentive);
    const calculated = performanceAmount * ratio;
    // In whole dollars (9 285,71 → 9 286 $), never above the project's incentive.
    const proposed = Math.min(Math.round(calculated), performanceAmount);
    // The farm's enrollment in the project comes with each of its practices.
    const enrollment = practices.find((practice) => practice.enrollment)?.enrollment ?? null;
    const confirmable = enrollment !== null && 'performance_amount' in enrollment;
    const confirmedAmount = confirmable ? numberOrNull(enrollment.performance_amount) : null;
    const confirmation: PerformanceConfirmation | null =
        enrollment !== null && confirmedAmount !== null
            ? {
                  amount: confirmedAmount,
                  note: enrollment.performance_note ?? null,
                  at: enrollment.performance_confirmed_at ?? null,
                  by: enrollment.performance_confirmed_by ?? null,
                  calculated: numberOrNull(enrollment.performance_calculated),
                  full: numberOrNull(enrollment.performance_full),
                  estimated: numberOrNull(enrollment.performance_estimated_t),
                  observed: numberOrNull(enrollment.performance_observed_t),
              }
            : null;
    return {
        adoptionYears: [...years].sort((a, b) => a - b),
        adoptionAmount,
        adoption: years.size * adoptionAmount,
        performanceAmount,
        estimated,
        observed,
        ratio,
        /** What the formula gives from what has been entered so far. */
        calculated,
        /** The same in whole dollars: the amount offered for confirmation. */
        proposed,
        /** Whether a person confirms the amount (the database keeps confirmations); otherwise the calculation counts as it stands. */
        confirmable,
        /** The farm's enrollment in the project: the row a confirmation is saved on. */
        enrollmentId: enrollment?.id ?? null,
        confirmation,
        /** The performance incentive that counts: the confirmed amount, nothing until then. */
        performance: confirmable ? (confirmedAmount ?? 0) : calculated,
        /** Calculated so far and waiting for its confirmation. */
        pending: confirmable && confirmedAmount === null ? proposed : 0,
        /** Practices answered "no" to the performance eligibility: said beside the amount, which does not depend on it. */
        refused: practices.filter((practice) => practice.performance_eligible === 'no').length,
    };
};

export type FarmIncentives = ReturnType<typeof farmIncentives>;

/**
 * Incentives added up over farms (a project's, the program's): what counts,
 * the performance still to confirm, and whether any of it waits for a person
 * (`confirmable`: the database keeps confirmations).
 */
export const addIncentives = (rows: Pick<FarmIncentives, 'adoption' | 'performance' | 'pending' | 'confirmable'>[]) =>
    rows.reduce(
        (sum, row) => ({
            adoption: sum.adoption + row.adoption,
            performance: sum.performance + row.performance,
            pending: sum.pending + row.pending,
            confirmable: sum.confirmable || row.confirmable,
        }),
        { adoption: 0, performance: 0, pending: 0, confirmable: false },
    );

/** A practice's follow-up of one year, if entered. */
export const practiceYear = (practice: FarmPractice, year: number) => (practice.years ?? []).find((row) => row.year === year);

/** The adoption incentive's eligibility for a year; NA before the project counts, or before the practice was in place. */
export const eligibilityOf = (practice: FarmPractice, year: number): EligibilityState | null =>
    !yearCounts(practice.project, year)
        ? 'na'
        : (practiceYear(practice, year)?.adoption_eligible ?? (practice.implemented_year != null && year < practice.implemented_year ? 'na' : null));

/** All practices' totals, eligible or not (what the sheet's total row shows). */
export const practiceTotals = (practices: FarmPractice[]) => {
    const estimated = practices.reduce((sum, practice) => sum + estimatedTotal(practice), 0);
    const observed = practices.reduce((sum, practice) => sum + observedTotal(practice), 0);
    const yearly = practices.reduce((sum, practice) => sum + number(practice.estimated_reduction_t), 0);
    return { estimated, observed, yearly, ratio: estimated > 0 ? observed / estimated : null };
};

/** The years a practice is followed: its project's years, else from its start for its duration. */
export const followedYears = (practice: FarmPractice, projectYears: number[]) => {
    if (projectYears.length > 0) return projectYears;
    const start = practice.implemented_year ?? practice.planned_year;
    if (!start) return [];
    const duration = Math.min(practice.duration_years ?? 1, 50);
    return Array.from({ length: duration }, (_, index) => start + index);
};

export const asNumber = number;

/**
 * The adoption incentive's eligibility for one year, as the database derives
 * it (private.derive_adoption_eligibility): NA before the project counts or
 * the practice is in place, yes once the proof is received and verified, no if
 * either is refused, pending otherwise. Used to preview the value while typing.
 */
export const deriveEligibility = (
    practice: Pick<FarmPractice, 'implemented_year' | 'status' | 'project'>,
    year: number,
    proof: string | null | undefined,
    verified: string | null | undefined,
): 'yes' | 'no' | 'pending' | 'na' => {
    if (!yearCounts(practice.project, year)) return 'na';
    if (practice.implemented_year != null && year < practice.implemented_year) return 'na';
    if (practice.implemented_year == null && practice.status !== 'implemented' && practice.status !== 'verified') return 'na';
    if (proof === 'yes' && verified === 'yes') return 'yes';
    if (proof === 'no' || verified === 'no') return 'no';
    return 'pending';
};
