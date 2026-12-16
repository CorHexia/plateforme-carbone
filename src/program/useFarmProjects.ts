import { useGetList, type RaRecord } from 'react-admin';
import type { EnrollmentStatus, ProjectStatus, TransferReason } from '../domain';
import { defaultDuration, firstCountedYear, type ProjectPeriod } from '../projects/period';

/** A handover as an enrollment embeds it (farm.transfers): enough to say who ran the farm when. */
export type HandoverSummary = {
    id: string;
    seq: number;
    transferred_on: string;
    from_name: string;
    to_name: string;
    reason: TransferReason | null;
};

/** A farm enrolled in a project (public.project_farms), with what the data provider embeds. */
export type FarmEnrollment = RaRecord & {
    project_id: string;
    farm_id: string;
    producer_id: string;
    status: EnrollmentStatus;
    enrolled_on: string | null;
    notes: string | null;
    farm: {
        id: string;
        name: string;
        city: string | null;
        region: string | null;
        production_types: string[] | null;
        transfers?: HandoverSummary[] | null;
    } | null;
    producer: {
        id: string;
        organization_id: string;
        display_name: string;
        avatar_path: string | null;
        city: string | null;
        region: string | null;
        status: string;
    } | null;
    project: {
        id: string;
        name: string;
        code: string | null;
        status: ProjectStatus;
        start_date: string | null;
        end_date: string | null;
        reference_year: number | null;
        /** The first year the project counts (follow-up, incentives, totals); empty = the year it starts. */
        incentives_start_year?: number | null;
        adoption_incentive: number | null;
        performance_incentive: number | null;
    } | null;
};

/** Current enrollments first: enrolled before withdrawn or done, running projects before planned and finished ones. */
const rank = (row: FarmEnrollment) =>
    (row.status === 'enrolled' ? 0 : 2) + (row.project?.status === 'active' ? 0 : row.project?.status === 'planned' ? 0.5 : 1);

/**
 * The projects a farm is enrolled in, current ones first: what its practices
 * can be filed under, and where the follow-up years come from.
 */
export const useFarmProjects = (farmId: RaRecord['id'] | undefined) => {
    const { data = [], isPending, refetch } = useGetList<FarmEnrollment>(
        'project_farms',
        { filter: { farm_id: farmId }, pagination: { page: 1, perPage: 100 }, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: Boolean(farmId) },
    );
    const enrollments = [...data].filter((row) => row.project).sort((a, b) => rank(a) - rank(b));
    return { enrollments, isPending, refetch };
};

/** A practice's default years from its project: it starts with the project's first counted year and runs to its end. */
export const projectDefaults = (project: ProjectPeriod | null | undefined) => {
    const planned = firstCountedYear(project) ?? new Date().getFullYear() + 1;
    return { planned_year: planned, duration_years: defaultDuration(project, planned) };
};

/** The farm's handovers since it joined the project, in order: who ran it during the project. */
export const handoversDuring = (enrollment: Pick<FarmEnrollment, 'enrolled_on' | 'farm'>) =>
    [...(enrollment.farm?.transfers ?? [])]
        .filter((transfer) => !enrollment.enrolled_on || transfer.transferred_on >= enrollment.enrolled_on)
        .sort((a, b) => a.seq - b.seq);

