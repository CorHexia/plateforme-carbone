import type { RaRecord } from 'react-admin';
import type { ProjectStatus, TriState } from '../domain';
import { addIncentives, asNumber, estimatedTotal, farmIncentives, followedYears, observedTotal, type FarmPractice } from '../farmPractices/incentives';
import { takingPart, withdrawnCount } from '../projects/participation';
import { countedYears } from '../projects/period';
import type { Practice } from '../practices/PracticeChip';
import type { ProjectRecord } from '../projects/ProjectCard';

// The overview's figures, from the lists the "Suivi du programme" page loads.
// The program is every project that is not cancelled; its farms are the farms
// enrolled in them (enrolled or done, not withdrawn), as in the workbook's
// "Tableau de bord", and its producers those farms' producers. Reductions and
// incentives are summed project by project with the project page's own rules
// (src/farmPractices/incentives).

export type OverviewFarm = RaRecord & {
    producer_id: string;
    name: string;
    decarbonization_plan: TriState | null;
    reduction_practices: TriState | null;
};

export type OverviewAssessment = RaRecord & {
    farm_id: string;
    kind: 'reference' | 'follow_up';
    year: number;
    total_t_co2e: number | string | null;
    intensity_kg_per_kg_milk: number | string | null;
    intensity_kg_per_kg_meat?: number | string | null;
    report_status: TriState | null;
};

/** Oui, en attente, non, or not answered yet. */
export const STEP_STATES = ['yes', 'pending', 'no', 'none'] as const;
export type StepState = (typeof STEP_STATES)[number];
export type StepCounts = Record<StepState, number>;

export type ProjectTime =
    | { state: 'undated' }
    | { state: 'upcoming'; start: string }
    | { state: 'running'; year: number; years: number | null; share: number | null }
    | { state: 'ended'; closed: boolean };

export type ProjectFigures = {
    project: ProjectRecord;
    farms: OverviewFarm[];
    producers: number;
    withdrawn: number;
    time: ProjectTime;
    observed: number;
    estimated: number;
    adoption: number;
    /** The performance incentives that count: those confirmed (every calculated one where the database keeps no confirmation). */
    performance: number;
    /** Performance incentives calculated so far and waiting for their confirmation. */
    pending: number;
    /** Whether performance incentives are confirmed by a person (the database keeps confirmations). */
    confirmable: boolean;
    /** Every farm earning every year's adoption incentive and the whole performance one; null when the years are unknown. */
    max: number | null;
    hasIncentives: boolean;
};

/** In the order of a farm's year: its assessments, their reports, then each practice's follow-up. */
export const TODO_KINDS = ['assessments', 'reports', 'followups', 'proofs', 'verifications'] as const;
export type TodoKind = (typeof TODO_KINDS)[number];
export type TodoItem = {
    key: string;
    farm: string;
    to: string;
    /** The practice's code (A2), for a practice's year. */
    code?: string;
    year?: number;
    reference?: boolean;
};

export type Lever = { practice: Practice; farms: number; yearly: number; verified: number };

export type ProgramFigures = {
    projects: ProjectFigures[];
    byStatus: Partial<Record<ProjectStatus, number>>;
    farms: number;
    producers: number;
    partners: number;
    /** Each farm's latest reference assessment, added up. */
    reference: {
        total: number;
        assessed: number;
        /** kg CO2e per kg of milk over all the milk: Σ emissions ÷ Σ milk. */
        intensity: number | null;
        /** Latest yearly assessment against the reference, for the farms that have both. */
        change: { ratio: number; farms: number } | null;
    };
    reductions: { observed: number; estimated: number };
    incentives: { adoption: number; performance: number; pending: number; confirmable: boolean; max: number | null };
    steps: { report: StepCounts; plan: StepCounts; practices: StepCounts };
    todo: Record<TodoKind, TodoItem[]>;
    levers: Lever[];
    /** Abandoned practices: left out of the levers. */
    abandoned: number;
};

const ORDER: Record<ProjectStatus, number> = { active: 0, planned: 1, completed: 2, cancelled: 3 };

/** Today as a SQL date, in the user's time zone. */
const localDay = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const yearOf = (day: string) => Number(day.slice(0, 4));

/** Where a project stands in its period today: not started, year n of N, over. */
export const projectTime = (project: Pick<ProjectRecord, 'status' | 'start_date' | 'end_date'>, today: Date): ProjectTime => {
    const now = localDay(today);
    const { start_date: start, end_date: end } = project;
    if (project.status === 'completed') return { state: 'ended', closed: true };
    if (end && now > end) return { state: 'ended', closed: false };
    if (!start) return { state: 'undated' };
    if (now < start) return { state: 'upcoming', start };
    return {
        state: 'running',
        year: today.getFullYear() - yearOf(start) + 1,
        years: end ? yearOf(end) - yearOf(start) + 1 : null,
        share: end ? (dayNumber(now) - dayNumber(start) + 1) / (dayNumber(end) - dayNumber(start) + 1) : null,
    };
};

const groupBy = <Row>(rows: Row[], key: (row: Row) => string) => {
    const groups = new Map<string, Row[]>();
    for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
    return groups;
};

const emptySteps = (): StepCounts => ({ yes: 0, pending: 0, no: 0, none: 0 });

/** One project: who takes part, where it stands, its reductions and incentives (as on its page). */
export const projectFigures = (project: ProjectRecord, farms: OverviewFarm[], practices: FarmPractice[], today: Date): ProjectFigures => {
    const enrolled = takingPart(project.farms);
    const farmIds = new Set(enrolled.map((row) => row.farm_id));
    const producers = new Set(enrolled.map((row) => row.producer_id));
    const projectFarms = farms.filter((farm) => farmIds.has(String(farm.id)));
    const rows = practices.filter((practice) => practice.project_id === String(project.id));
    const { adoption, performance, pending, confirmable } = addIncentives(
        [...groupBy(rows, (row) => row.farm_id).values()].map((farmRows) => farmIncentives(farmRows, project)),
    );
    const years = countedYears(project).length;
    const adoptionAmount = asNumber(project.adoption_incentive);
    const performanceAmount = asNumber(project.performance_incentive);
    return {
        project,
        farms: projectFarms,
        producers: producers.size,
        withdrawn: withdrawnCount(project.farms),
        time: projectTime(project, today),
        observed: rows.reduce((sum, row) => sum + observedTotal(row), 0),
        estimated: rows.reduce((sum, row) => sum + estimatedTotal(row), 0),
        adoption,
        performance,
        pending,
        confirmable,
        max: adoptionAmount > 0 && years === 0 ? null : projectFarms.length * (adoptionAmount * years + performanceAmount),
        hasIncentives: adoptionAmount > 0 || performanceAmount > 0,
    };
};

const latest = <Row extends { year: number }>(rows: Row[], test: (row: Row) => boolean) =>
    rows.filter(test).reduce<Row | undefined>((best, row) => (!best || row.year > best.year ? row : best), undefined);

export const programFigures = (
    { projects, farms, assessments, practices }: { projects: ProjectRecord[]; farms: OverviewFarm[]; assessments: OverviewAssessment[]; practices: FarmPractice[] },
    today: Date,
): ProgramFigures => {
    const thisYear = today.getFullYear();
    const program = projects
        .filter((project) => project.status !== 'cancelled')
        .sort((a, b) => ORDER[a.status] - ORDER[b.status] || (b.start_date ?? '').localeCompare(a.start_date ?? ''));
    const figures = program.map((project) => projectFigures(project, farms, practices, today));

    const byStatus: ProgramFigures['byStatus'] = {};
    for (const project of program) byStatus[project.status] = (byStatus[project.status] ?? 0) + 1;

    const farmIds = new Set(figures.flatMap((entry) => entry.farms.map((farm) => String(farm.id))));
    const programFarms = farms.filter((farm) => farmIds.has(String(farm.id)));
    const assessmentsOf = groupBy(
        assessments.filter((row) => farmIds.has(row.farm_id)),
        (row) => row.farm_id,
    );

    // Assessments and the two questions, farm by farm ------------------------------------------
    const reference = { total: 0, assessed: 0 };
    let emissionsWithMilk = 0;
    let milk = 0;
    let before = 0;
    let after = 0;
    let compared = 0;
    const steps = { report: emptySteps(), plan: emptySteps(), practices: emptySteps() };
    const todo: Record<TodoKind, TodoItem[]> = { assessments: [], reports: [], followups: [], proofs: [], verifications: [] };
    for (const farm of programFarms) {
        const rows = assessmentsOf.get(String(farm.id)) ?? [];
        const programTab = `/farms/${farm.id}/show/program`;
        steps.report[latest(rows, (row) => row.kind === 'reference')?.report_status ?? 'none'] += 1;
        steps.plan[farm.decarbonization_plan ?? 'none'] += 1;
        steps.practices[farm.reduction_practices ?? 'none'] += 1;

        const counted = latest(rows, (row) => row.kind === 'reference' && row.total_t_co2e != null);
        if (counted) {
            const total = asNumber(counted.total_t_co2e);
            reference.total += total;
            reference.assessed += 1;
            const intensity = asNumber(counted.intensity_kg_per_kg_milk);
            if (intensity > 0) {
                emissionsWithMilk += total;
                milk += total / intensity;
            }
            const followUp = latest(rows, (row) => row.kind === 'follow_up' && row.total_t_co2e != null && row.year > counted.year);
            if (followUp) {
                before += total;
                after += asNumber(followUp.total_t_co2e);
                compared += 1;
            }
        }

        // A report is awaited while pending; a "no" only counts once its year is over.
        for (const row of rows) {
            if (row.report_status === 'pending' || (row.report_status === 'no' && (row.kind === 'reference' || row.year < thisYear))) {
                todo.reports.push({ key: String(row.id), farm: farm.name, to: programTab, year: row.year, reference: row.kind === 'reference' });
            }
        }
    }

    // Each project wants the reference of its reference year ("Année de Ref"), then one assessment
    // per finished year (the "Bilans carbone - Projet" columns); a row without its t CO2e is still to enter.
    const missing = new Map<string, TodoItem>();
    for (const entry of figures) {
        const referenceYear = entry.project.reference_year;
        const years = countedYears(entry.project).filter((year) => year < thisYear);
        for (const farm of entry.farms) {
            const rows = (assessmentsOf.get(String(farm.id)) ?? []).filter((row) => row.total_t_co2e != null);
            const to = `/farms/${farm.id}/show/program`;
            if (!rows.some((row) => row.kind === 'reference' && (referenceYear == null || row.year === referenceYear))) {
                const key = `${farm.id}-reference-${referenceYear ?? ''}`;
                missing.set(key, { key, farm: farm.name, to, reference: true, year: referenceYear ?? undefined });
            }
            for (const year of years) {
                if (rows.some((row) => row.kind === 'follow_up' && row.year === year)) continue;
                missing.set(`${farm.id}-${year}`, { key: `${farm.id}-${year}`, farm: farm.name, to, year });
            }
        }
    }
    // References first, then year by year.
    todo.assessments = [...missing.values()].sort(
        (a, b) => Number(Boolean(b.reference)) - Number(Boolean(a.reference)) || (a.year ?? 0) - (b.year ?? 0) || a.farm.localeCompare(b.farm),
    );

    // Practices of the program's projects -------------------------------------------------------
    const programIds = new Set(program.map((project) => String(project.id)));
    const programPractices = practices.filter((practice) => practice.project_id !== null && programIds.has(practice.project_id));
    for (const practice of programPractices) {
        if (practice.status === 'abandoned' || !farmIds.has(practice.farm_id)) continue;
        const farm = practice.farm?.name ?? '';
        const to = `/farms/${practice.farm_id}/show/practices?practice=${practice.id}`;
        const code = practice.practice?.code;
        for (const year of practice.years ?? []) {
            // "En attente": in place that year, and the proof or the verification is still to come.
            if (year.adoption_eligible !== 'pending') continue;
            const kind = year.proof_received === 'yes' ? 'verifications' : 'proofs';
            todo[kind].push({ key: String(year.id), farm, to, code, year: year.year });
        }
        const start = practice.implemented_year ?? (practice.status === 'implemented' || practice.status === 'verified' ? practice.planned_year : null);
        if (start == null) continue;
        const recorded = new Set((practice.years ?? []).map((row) => row.year));
        const projectYears = countedYears(practice.project);
        for (const year of followedYears(practice, projectYears)) {
            if (year >= start && year < thisYear && !recorded.has(year)) {
                todo.followups.push({ key: `${practice.id}-${year}`, farm, to, code, year });
            }
        }
    }
    for (const kind of ['reports', 'followups', 'proofs', 'verifications'] as const) {
        todo[kind].sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || a.farm.localeCompare(b.farm));
    }

    // The levers: which practices carry the reductions planned ------------------------------------
    const levers: Lever[] = [];
    let abandoned = 0;
    for (const rows of groupBy(programPractices, (row) => row.practice_id).values()) {
        const practice = rows[0].practice;
        const kept = rows.filter((row) => row.status !== 'abandoned');
        abandoned += rows.length - kept.length;
        if (!practice || kept.length === 0) continue;
        levers.push({
            practice,
            farms: new Set(kept.map((row) => row.farm_id)).size,
            yearly: kept.reduce((sum, row) => sum + asNumber(row.estimated_reduction_t), 0),
            verified: kept.filter((row) => row.status === 'verified').length,
        });
    }
    levers.sort((a, b) => b.yearly - a.yearly || a.practice.code.localeCompare(b.practice.code, 'fr', { numeric: true }));

    const sum = (pick: (entry: ProjectFigures) => number) => figures.reduce((total, entry) => total + pick(entry), 0);
    const maxes = figures.filter((entry) => entry.hasIncentives).map((entry) => entry.max);
    return {
        projects: figures,
        byStatus,
        farms: programFarms.length,
        producers: new Set(program.flatMap((project) => takingPart(project.farms).map((row) => row.producer_id))).size,
        partners: new Set(program.flatMap((project) => (project.partners ?? []).map((row) => row.partner_id))).size,
        reference: {
            ...reference,
            intensity: milk > 0 ? emissionsWithMilk / milk : null,
            change: compared > 0 && before > 0 ? { ratio: after / before - 1, farms: compared } : null,
        },
        reductions: { observed: sum((entry) => entry.observed), estimated: sum((entry) => entry.estimated) },
        incentives: {
            adoption: sum((entry) => entry.adoption),
            performance: sum((entry) => entry.performance),
            pending: sum((entry) => entry.pending),
            confirmable: figures.some((entry) => entry.confirmable),
            max: maxes.length === 0 || maxes.some((value) => value === null) ? null : maxes.reduce<number>((total, value) => total + (value ?? 0), 0),
        },
        steps,
        todo,
        levers,
        abandoned,
    };
};
