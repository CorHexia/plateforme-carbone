// What one row of the file is: a project, a farm in a project, a practice of
// a farm, a livrable. Each level says which parts its rows
// carry (and so which columns it offers), which tables it always reads,
// which filters apply to it, the columns a new export starts with, and its
// rows in the order the platform lists them.
import { stateOf } from '../deliverables/model';
import type { ExportFilters } from './definition';
import { enrollmentKey, type Entity, type ExportRecord, type ProjectRow, type TableKey, type World } from './registry';

export type FilterKey = 'projects' | 'projectStatuses' | 'partners' | 'withdrawn' | 'practices' | 'practiceStatuses' | 'deliverableStatuses';

export type LevelDef = {
    key: string;
    entities: Entity[];
    needs: TableKey[];
    filters: FilterKey[];
    defaults: string[];
    rows: (world: World, filters: ExportFilters) => ExportRecord[];
};

const PROJECT_FILTERS: FilterKey[] = ['projects', 'projectStatuses', 'partners'];

const compare = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').localeCompare(b ?? '', 'fr', { numeric: true, sensitivity: 'base' });

/** The projects the filters keep, by code then name: their place gives every level its order. */
const keptProjects = (world: World, filters: ExportFilters): Map<string, number> => {
    const ids = filters.projects?.length ? new Set(filters.projects) : null;
    const statuses = filters.projectStatuses?.length ? new Set(filters.projectStatuses) : null;
    const partners = filters.partners?.length ? new Set(filters.partners) : null;
    const kept = world.projects
        .filter(
            (project) =>
                (!ids || ids.has(project.id)) &&
                (!statuses || statuses.has(project.status)) &&
                (!partners || (world.partners.get(project.id) ?? []).some((link) => partners.has(link.partner_id))),
        )
        .sort((a: ProjectRow, b: ProjectRow) => compare(a.code ?? a.name, b.code ?? b.name) || compare(a.name, b.name));
    return new Map(kept.map((project, index) => [project.id, index]));
};

const narrowsProjects = (filters: ExportFilters) => Boolean(filters.projects?.length || filters.projectStatuses?.length || filters.partners?.length);

const LAST = Number.MAX_SAFE_INTEGER;

export const LEVELS: LevelDef[] = [
    {
        key: 'project',
        entities: ['project'],
        needs: ['projects'],
        filters: PROJECT_FILTERS,
        defaults: ['project.code', 'project.name', 'project.status', 'project.start_date', 'project.end_date', 'partners.names', 'project.farms', 'project.estimated_t'],
        rows: (world, filters) => {
            const order = keptProjects(world, filters);
            return world.projects
                .filter((project) => order.has(project.id))
                .sort((a, b) => order.get(a.id)! - order.get(b.id)!)
                .map((project) => ({ project }));
        },
    },
    {
        key: 'farm',
        entities: ['project', 'enrollment', 'farm', 'producer'],
        needs: ['projects', 'project_farms', 'farms'],
        filters: [...PROJECT_FILTERS, 'withdrawn'],
        defaults: ['project.name', 'farm.name', 'producer.name', 'farm.city', 'enrollment.status', 'enrollment.practices', 'enrollment.estimated_t'],
        rows: (world, filters) => {
            const order = keptProjects(world, filters);
            const keepWithdrawn = filters.withdrawn !== false;
            return world.enrollments
                .filter((row) => order.has(row.project_id) && (keepWithdrawn || row.status !== 'withdrawn'))
                .map((row) => ({
                    project: world.project.get(row.project_id),
                    enrollment: row,
                    farm: world.farms.get(row.farm_id),
                    producer: world.producers.get(row.producer_id),
                }))
                .sort(
                    (a, b) =>
                        order.get(a.enrollment.project_id)! - order.get(b.enrollment.project_id)! ||
                        // A withdrawn farm comes after the others, as on the project's page.
                        Number(a.enrollment.status === 'withdrawn') - Number(b.enrollment.status === 'withdrawn') ||
                        compare(a.farm?.name, b.farm?.name),
                );
        },
    },
    {
        key: 'practice',
        entities: ['project', 'enrollment', 'farm', 'producer', 'practice'],
        needs: ['projects', 'project_farms', 'farms', 'farm_practices'],
        filters: [...PROJECT_FILTERS, 'withdrawn', 'practices', 'practiceStatuses'],
        defaults: [
            'project.name',
            'farm.name',
            'producer.name',
            'practice.code',
            'practice.name',
            'practice.status',
            'practice.implemented_year',
            'practice.estimated_t',
        ],
        rows: (world, filters) => {
            const order = keptProjects(world, filters);
            // A practice outside any project is kept only while no filter asks for some projects.
            const narrowed = narrowsProjects(filters);
            const practices = filters.practices?.length ? new Set(filters.practices) : null;
            const statuses = filters.practiceStatuses?.length ? new Set(filters.practiceStatuses) : null;
            const keepWithdrawn = filters.withdrawn !== false;
            return world.practices
                .map((practice) => ({
                    practice,
                    project: practice.project_id ? world.project.get(practice.project_id) : undefined,
                    enrollment: practice.project_id ? world.enrollment.get(enrollmentKey(practice.project_id, practice.farm_id)) : undefined,
                    farm: world.farms.get(practice.farm_id),
                    producer: world.producers.get(practice.producer_id),
                }))
                .filter(
                    ({ practice, enrollment }) =>
                        (practice.project_id ? order.has(practice.project_id) : !narrowed) &&
                        (!practices || practices.has(practice.practice_id)) &&
                        (!statuses || statuses.has(practice.status)) &&
                        (keepWithdrawn || enrollment?.status !== 'withdrawn'),
                )
                .sort(
                    (a, b) =>
                        (order.get(a.practice.project_id ?? '') ?? LAST) - (order.get(b.practice.project_id ?? '') ?? LAST) ||
                        // A withdrawn farm's practices come after the others', as its rows do in the program's workbook.
                        Number(a.enrollment?.status === 'withdrawn') - Number(b.enrollment?.status === 'withdrawn') ||
                        compare(a.farm?.name, b.farm?.name) ||
                        compare(a.practice.practice?.code, b.practice.practice?.code) ||
                        compare(a.practice.created_at, b.practice.created_at),
                );
        },
    },
    {
        // A livrable that concerns two projects has a row in each; one that concerns no project has one row
        // without a project, unless the filters keep only some projects.
        key: 'deliverable',
        entities: ['project', 'enrollment', 'farm', 'producer', 'deliverable'],
        needs: ['projects', 'deliverables'],
        filters: [...PROJECT_FILTERS, 'deliverableStatuses'],
        defaults: [
            'project.name',
            'deliverable.name',
            'deliverable.status',
            'deliverable.percent',
            'deliverable.due_date',
            'deliverable.late',
            'deliverable.responsible',
            'deliverable.links',
        ],
        rows: (world, filters) => {
            const order = keptProjects(world, filters);
            const statuses = filters.deliverableStatuses?.length ? new Set(filters.deliverableStatuses) : null;
            const withoutProject = !narrowsProjects(filters);
            return world.deliverables
                .filter((row) => !statuses || statuses.has(stateOf(row)))
                .flatMap((row) => {
                    const links = row.links ?? [];
                    const projectIds = [...new Set(links.map((link) => link.project_id).filter((id): id is string => Boolean(id)))];
                    // Its farm and producer when it concerns only one: several are named in "Lié à".
                    const farmIds = [...new Set(links.map((link) => link.farm_id).filter((id): id is string => Boolean(id)))];
                    const producerIds = [...new Set(links.map((link) => link.producer_id).filter((id): id is string => Boolean(id)))];
                    const farm = farmIds.length === 1 ? world.farms.get(farmIds[0]) : undefined;
                    const producer = producerIds.length === 1 ? world.producers.get(producerIds[0]) : undefined;
                    const record = (projectId: string | null): ExportRecord => ({
                        deliverable: row,
                        project: projectId ? world.project.get(projectId) : undefined,
                        farm,
                        producer,
                        enrollment: projectId && farmIds.length === 1 ? world.enrollment.get(enrollmentKey(projectId, farmIds[0])) : undefined,
                    });
                    const kept = projectIds.filter((id) => order.has(id));
                    if (kept.length > 0) return kept.map(record);
                    return projectIds.length === 0 && withoutProject ? [record(null)] : [];
                })
                .sort(
                    (a, b) =>
                        (a.project ? order.get(a.project.id)! : LAST) - (b.project ? order.get(b.project.id)! : LAST) ||
                        (a.deliverable!.due_date ?? '9999-12-31').localeCompare(b.deliverable!.due_date ?? '9999-12-31') ||
                        compare(a.deliverable!.name, b.deliverable!.name),
                );
        },
    },
];

export const LEVEL = new Map(LEVELS.map((level) => [level.key, level]));

/** A template's level, the first one when the platform no longer has it. */
export const levelOf = (key: string): LevelDef => LEVEL.get(key) ?? LEVELS[0];
