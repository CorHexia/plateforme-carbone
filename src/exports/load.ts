// Reads what an export needs, and nothing else, through the same path as the
// rest of the app: the person's own session, so each table's rules (RLS)
// decide which rows come back (an advisor gets the producers assigned to
// them). Every row is read, in steps: the API's 1,000-row limit never cuts a
// file short (readAll, src/providers/dataProvider.ts).
import { readAll } from '../providers/dataProvider';
import {
    enrollmentKey,
    type AssessmentRow,
    type DeliverableRow,
    type EnrollmentRow,
    type FarmRow,
    type PartnerLink,
    type PracticeRow,
    type ProducerRow,
    type ProjectFieldRow,
    type ProjectRow,
    type TableKey,
    type World,
} from './registry';

/** `*` where the app shows a table's own columns: a column added or dropped later never breaks the read. */
const SELECT: Record<TableKey, string> = {
    projects: '*',
    project_partners: 'id, project_id, roles, partner:partners(id, name)',
    project_farms: '*',
    farms: '*',
    producers: '*',
    farm_practices: '*, practice:practices(id, code, name), years:farm_practice_years(*)',
    farm_carbon_assessments: '*',
    external_parties: 'id, name',
    // What a livrable's list reads (src/providers/dataProvider.ts): its steps, for the progress and the state,
    // and what it concerns, named (an embed the reader may not see comes back empty).
    deliverables:
        '*, steps:deliverable_steps(id, status, weight, due_date, responsible_id), links:deliverable_links(id, project_id, farm_id, producer_id, ' +
        'partner_id, external_party_id, project:projects(id, name, code, status), farm:farms(id, name), producer:producers(id, display_name), ' +
        'partner:partners(id, name), external_party:external_parties(id, name))',
    profiles: 'id, full_name, email',
    project_fields: '*',
};

/** A table this database does not have yet (a module not installed): its level and columns stay empty. */
const isMissingTable = (error: unknown) => {
    const code = (error as { body?: { code?: string } })?.body?.code;
    return code === '42P01' || code === 'PGRST205';
};

const groupBy = <T,>(rows: T[], key: (row: T) => string | null | undefined) => {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
        const value = key(row);
        if (!value) continue;
        const group = groups.get(value);
        if (group) group.push(row);
        else groups.set(value, [row]);
    }
    return groups;
};

/** One table's rows; `missing` when this database does not have the table. */
export type TableRead = { rows: unknown[]; missing: boolean };

export const readTable = async (table: TableKey): Promise<TableRead> => {
    try {
        return { rows: await readAll(table, SELECT[table]), missing: false };
    } catch (error) {
        if (!isMissingTable(error)) throw error;
        return { rows: [], missing: true };
    }
};

/** Every table named, read at once. */
export const loadWorld = async (tables: Set<TableKey>): Promise<World> => {
    const reads = await Promise.all([...tables].map(async (table) => [table, await readTable(table)] as const));
    return assembleWorld(new Map(reads));
};

/** The tables read, indexed for the columns; a table not read counts as empty. */
export const assembleWorld = (reads: Map<TableKey, TableRead>): World => {
    const missing = new Set([...reads].filter(([, read]) => read.missing).map(([table]) => table));
    const rows = <T,>(table: TableKey) => (reads.get(table)?.rows ?? []) as T[];
    const projects = rows<ProjectRow>('projects');
    const partnerRows = rows<{ project_id: string; roles: string[] | null; partner: { id: string; name: string } | null }>('project_partners');
    const enrollments = rows<EnrollmentRow>('project_farms');
    const farms = rows<FarmRow>('farms');
    const producers = rows<ProducerRow>('producers');
    const practices = rows<PracticeRow>('farm_practices');
    const assessments = rows<AssessmentRow>('farm_carbon_assessments');
    const verifiers = rows<{ id: string; name: string }>('external_parties');
    const deliverables = rows<DeliverableRow>('deliverables');
    const people = rows<{ id: string; full_name: string | null; email: string | null }>('profiles');
    const projectFields = [...rows<ProjectFieldRow>('project_fields')].sort(
        (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }),
    );

    const partners = new Map<string, PartnerLink[]>();
    for (const row of partnerRows) {
        if (!row.partner) continue;
        const links = partners.get(row.project_id) ?? [];
        links.push({ partner_id: row.partner.id, name: row.partner.name, roles: row.roles ?? [] });
        partners.set(row.project_id, links);
    }
    for (const links of partners.values()) links.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));

    // A livrable concerns any number of projects: it counts in each one's totals.
    const deliverablesByProject = new Map<string, DeliverableRow[]>();
    for (const row of deliverables) {
        for (const projectId of new Set((row.links ?? []).map((link) => link.project_id).filter((id): id is string => Boolean(id)))) {
            const group = deliverablesByProject.get(projectId);
            if (group) group.push(row);
            else deliverablesByProject.set(projectId, [row]);
        }
    }

    // A farm's latest reference assessment, and one per year followed (as "Suivi du programme" reads them).
    const byFarm: World['assessments'] = new Map();
    for (const row of assessments) {
        const entry = byFarm.get(row.farm_id) ?? { years: new Map<number, AssessmentRow>() };
        if (row.kind === 'reference') {
            if (!entry.reference || row.year > entry.reference.year) entry.reference = row;
        } else {
            entry.years.set(row.year, row);
        }
        byFarm.set(row.farm_id, entry);
    }

    return {
        projects,
        project: new Map(projects.map((row) => [row.id, row])),
        partners,
        enrollments,
        enrollment: new Map(enrollments.map((row) => [enrollmentKey(row.project_id, row.farm_id), row])),
        enrollmentsByProject: groupBy(enrollments, (row) => row.project_id),
        farms: new Map(farms.map((row) => [row.id, row])),
        producers: new Map(producers.map((row) => [row.id, row])),
        practices,
        practicesByProject: groupBy(practices, (row) => row.project_id),
        practicesByEnrollment: groupBy(practices, (row) => (row.project_id ? enrollmentKey(row.project_id, row.farm_id) : null)),
        assessments: byFarm,
        verifiers: new Map(verifiers.map((row) => [row.id, row.name])),
        deliverables,
        deliverablesByProject,
        people: new Map(people.map((row) => [row.id, row.full_name || row.email || ''])),
        projectFields,
        missing,
    };
};
