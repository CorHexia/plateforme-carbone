import { useMemo } from 'react';
import { useGetList, type RaRecord } from 'react-admin';
import type { ClientType, TriState } from '../domain';
import type { FarmPractice } from '../farmPractices/incentives';
import { takingPart } from '../projects/participation';
import { countedYears } from '../projects/period';
import { EVERY_ROW } from '../providers/dataProvider';

export type Farm = RaRecord & {
    producer_id: string;
    name: string;
    address_line1: string | null;
    city: string | null;
    production_types: string[] | null;
    cooperative: string | null;
    client_type: ClientType | null;
    expert_agro: string | null;
    expert_crops: string | null;
    expert_dairy: string | null;
    decarbonization_plan: TriState | null;
    reduction_practices: TriState | null;
    notes: string | null;
};
export type Producer = RaRecord & { display_name: string };
export type Assessment = RaRecord & {
    farm_id: string;
    kind: 'reference' | 'follow_up';
    year: number;
    collection_year: number | null;
    total_t_co2e: number | string | null;
    intensity_kg_per_kg_milk: number | string | null;
    intensity_kg_per_kg_meat?: number | string | null;
    report_status: TriState | null;
};
export type Project = RaRecord & {
    name: string;
    code: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
    /** The first year the project counts; empty = the year it starts (src/projects/period.ts). */
    incentives_start_year?: number | null;
    adoption_incentive: number | string | null;
    performance_incentive: number | string | null;
    /** The farms enrolled (public.project_farms). */
    farms?: { farm_id: string; producer_id: string; status: string }[];
};

/** A farm's carbon assessments: its latest reference, and one per year followed. */
export type FarmAssessments = { reference?: Assessment; years: Map<number, Assessment> };
/** A farm and its practices in the project: the "Pratiques de réduction" rows down to its total row. */
export type FarmGroup = { farm: Farm; practices: FarmPractice[] };

export const ALL_PROJECTS = 'all';
const NONE: never[] = [];
const NO_ASSESSMENTS: FarmAssessments = { years: new Map() };
// Every row (the same value as the overview's lists, so both pages share what is loaded).
const MANY = EVERY_ROW;

/** Practices in code order (A1, A2 … A10, B1), as the program lists them. */
const byCode = (a: FarmPractice, b: FarmPractice) =>
    (a.practice?.code ?? '').localeCompare(b.practice?.code ?? '', 'fr', { numeric: true }) || String(a.created_at).localeCompare(String(b.created_at));

export { eligibilityOf, practiceYear } from '../farmPractices/incentives';

/**
 * The project the page opens on when none was chosen: the running one with
 * the most farms taking part (the first of the list among equals), as the
 * workbook follows the program's main project; every project when none runs.
 * The first running project of the list could have one farm, or none yet,
 * and the page then looked empty.
 */
export const mainProject = (projects: Project[]): string => {
    let main: Project | null = null;
    let most = -1;
    for (const project of projects) {
        const farms = takingPart(project.farms).length;
        if (project.status === 'active' && farms > most) {
            main = project;
            most = farms;
        }
    }
    return main ? String(main.id) : ALL_PROJECTS;
};

/** Field practices only use "Champs" and "Superficie"; the others show NA. */
export const isFieldPractice = (practice: FarmPractice) => practice.practice?.scope === 'fields';

/**
 * What "Suivi du programme" shows: the farms of one project (or every farm
 * the program follows), their assessments and their practices, and the
 * years the project's columns cover. `projectId` is the project asked for
 * (ALL_PROJECTS for all of them); empty, or a project this reader no longer
 * has, gives the program's main project.
 */
export const useTracking = (projectId: string) => {
    const projects = useGetList<Project>('projects', { ...MANY, sort: { field: 'start_date', order: 'DESC' } });
    const farms = useGetList<Farm>('farms', { ...MANY, sort: { field: 'name', order: 'ASC' } });
    const producers = useGetList<Producer>('producers', { ...MANY, sort: { field: 'display_name', order: 'ASC' } });
    const assessments = useGetList<Assessment>('farm_carbon_assessments', { ...MANY, sort: { field: 'year', order: 'ASC' } });
    const practices = useGetList<FarmPractice>('farm_practices', { ...MANY, sort: { field: 'created_at', order: 'ASC' } });

    const projectList = projects.data ?? NONE;
    const known = projectId === ALL_PROJECTS || projectList.some((entry) => String(entry.id) === projectId);
    const selectedId = known ? projectId : mainProject(projectList);
    const project = projectList.find((entry) => String(entry.id) === selectedId) ?? null;

    const farmRows = farms.data ?? NONE;
    const producerRows = producers.data ?? NONE;
    const assessmentRows = assessments.data ?? NONE;
    const practiceRows = practices.data ?? NONE;
    const derived = useMemo(() => {
        const names = new Map(producerRows.map((producer) => [String(producer.id), producer.display_name]));
        const byFarm = new Map<string, FarmAssessments>();
        for (const row of assessmentRows) {
            const entry = byFarm.get(row.farm_id) ?? { years: new Map<number, Assessment>() };
            if (row.kind === 'reference') {
                if (!entry.reference || row.year > entry.reference.year) entry.reference = row;
            } else {
                entry.years.set(row.year, row);
            }
            byFarm.set(row.farm_id, entry);
        }

        // The farms listed, and among them those that have withdrawn: they keep their line (their bilans and
        // their practices stay readable), after the others and marked, and are left out of the figures, as
        // on the overview (src/projects/participation.ts). Over every project, "withdrawn" means from each
        // one the farm was enrolled in.
        const enrollments = project ? (project.farms ?? []) : projectList.flatMap((entry) => entry.farms ?? []);
        const enrolled = new Set(enrollments.map((row) => row.farm_id));
        const active = new Set(takingPart(enrollments).map((row) => row.farm_id));
        let listed: Farm[];
        if (project) {
            listed = farmRows.filter((farm) => enrolled.has(String(farm.id)));
        } else {
            // Every farm the program deals with: enrolled in a project, assessed, or with practices or program answers.
            const followed = new Set([...assessmentRows.map((row) => row.farm_id), ...practiceRows.map((row) => row.farm_id)]);
            listed = farmRows.filter(
                (farm) => followed.has(String(farm.id)) || enrolled.has(String(farm.id)) || farm.cooperative || farm.reduction_practices || farm.decarbonization_plan,
            );
        }
        const withdrawn = new Set([...enrolled].filter((id) => !active.has(id)));
        const counted = listed.filter((farm) => !withdrawn.has(String(farm.id)));
        const shown = [...counted, ...listed.filter((farm) => withdrawn.has(String(farm.id)))];

        const perFarm = new Map<string, FarmPractice[]>();
        for (const practice of practiceRows) {
            if (project && practice.project_id !== String(project.id)) continue;
            perFarm.set(practice.farm_id, [...(perFarm.get(practice.farm_id) ?? []), practice]);
        }
        const groups: FarmGroup[] = shown
            .map((farm) => ({ farm, practices: (perFarm.get(String(farm.id)) ?? []).sort(byCode) }))
            .filter((group) => group.practices.length > 0);

        const shownIds = new Set(shown.map((farm) => String(farm.id)));
        const sortedYears = (years: number[]) => [...new Set(years)].sort((a, b) => a - b);
        const projectYears = project ? countedYears(project) : null;
        return {
            /** Every farm listed: those taking part, then those that have withdrawn. */
            farms: shown,
            /** The farms taking part: what the figures count. */
            counted,
            isWithdrawn: (farm: Farm) => withdrawn.has(String(farm.id)),
            groups,
            dashboardYears:
                projectYears ?? sortedYears(assessmentRows.filter((row) => row.kind === 'follow_up' && shownIds.has(row.farm_id)).map((row) => row.year)),
            practiceYears: projectYears ?? sortedYears(groups.flatMap((group) => group.practices.flatMap((practice) => (practice.years ?? []).map((row) => row.year)))),
            producerName: (producerId: string) => names.get(producerId) ?? '',
            assessmentsOf: (farm: Farm) => byFarm.get(String(farm.id)) ?? NO_ASSESSMENTS,
        };
    }, [project, projectList, farmRows, producerRows, assessmentRows, practiceRows]);

    return {
        projects: projectList,
        project,
        selectedId,
        isPending: projects.isPending || farms.isPending || producers.isPending || assessments.isPending || practices.isPending,
        /** Every practice the user may see, whatever the project (to open one from a link). */
        allPractices: practiceRows,
        ...derived,
    };
};

export type Tracking = ReturnType<typeof useTracking>;
