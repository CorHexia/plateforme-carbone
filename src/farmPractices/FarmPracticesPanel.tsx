import { useState } from 'react';
import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material';
import {
    useCanAccess,
    useGetList,
    useGetMany,
    useNotify,
    useRecordContext,
    useRefresh,
    useTranslate,
    useUpdate,
    type RaRecord,
} from 'react-admin';
import { Link, useSearchParams } from 'react-router-dom';
import { SectionCard } from '../common/SectionCard';
import { usePracticesView, ViewToggle } from '../common/ViewToggle';
import type { TriState } from '../domain';
import { FarmsIcon, PracticesIcon, ProjectsIcon } from '../icons';
import { areaTint, tokens } from '../theme';
import { PracticePicker } from './PracticePicker';
import type { FarmPractice, ProjectIncentives } from './incentives';
import { IncentivesCard, PracticeSummary } from './parts';
import { PracticeDialog } from './PracticeDialog';
import { practiceColumns, PracticesTable, type PracticeGroup } from './PracticesTable';

type Farm = RaRecord & { producer_id: string; organization_id: string; name: string; reduction_practices: TriState | null };
type ProjectRow = RaRecord & ProjectIncentives & { name: string; code: string | null };

/** How many notes and documents each practice has, for the little counters. */
const useCounters = (filter: Record<string, unknown>, enabled: boolean) => {
    const { data: notes = [] } = useGetList<RaRecord & { farm_practice_id: string }>(
        'farm_practice_notes',
        { filter, pagination: { page: 1, perPage: 2000 }, sort: { field: 'created_at', order: 'DESC' } },
        { enabled },
    );
    // `neq` leaves out the rows without a practice (null is never "not equal" in SQL).
    const { data: documents = [] } = useGetList<RaRecord & { farm_practice_id: string | null }>(
        'documents',
        {
            filter: { ...filter, 'farm_practice_id@neq': '00000000-0000-0000-0000-000000000000' },
            pagination: { page: 1, perPage: 2000 },
            sort: { field: 'created_at', order: 'DESC' },
        },
        { enabled },
    );
    const count = (rows: { farm_practice_id: string | null }[]) => {
        const counts = new Map<string, number>();
        for (const row of rows) if (row.farm_practice_id) counts.set(row.farm_practice_id, (counts.get(row.farm_practice_id) ?? 0) + 1);
        return counts;
    };
    return { notes: count(notes), documents: count(documents) };
};

/** Practices in code order (A1, A2 … A10, B1), as the program lists them. */
const byCode = (a: FarmPractice, b: FarmPractice) => (a.practice?.code ?? '').localeCompare(b.practice?.code ?? '', 'fr', { numeric: true });

/** Practices grouped by project (those without a project last), each in code order. */
const groupByProject = (practices: FarmPractice[]) => {
    const groups = new Map<string | null, FarmPractice[]>();
    for (const practice of practices) {
        const key = practice.project_id ?? null;
        groups.set(key, [...(groups.get(key) ?? []), practice]);
    }
    for (const rows of groups.values()) rows.sort(byCode);
    return [...groups.entries()].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : 0));
};

/** The `practice` search parameter: which practice is open over the page. */
const useOpenPractice = () => {
    const [params, setParams] = useSearchParams();
    const open = (id: RaRecord['id']) =>
        setParams((current) => {
            const next = new URLSearchParams(current);
            next.set('practice', String(id));
            return next;
        });
    const close = () =>
        setParams((current) => {
            const next = new URLSearchParams(current);
            next.delete('practice');
            return next;
        });
    return { openedId: params.get('practice'), open, close };
};

/** "Pratiques de réduction: non": the farm does not follow practices yet. */
const PracticesGate = ({ farm }: { farm: Farm }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const [update, { isPending }] = useUpdate();
    const { canAccess } = useCanAccess({ resource: 'farms', action: 'edit', record: farm });
    const enable = () =>
        update(
            'farms',
            { id: farm.id, data: { reduction_practices: 'yes' }, previousData: farm },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    notify('app.farm_practices.enabled', { type: 'success' });
                    refresh();
                },
                onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
            },
        );
    return (
        <SectionCard title="app.farm_practices.title" icon={<PracticesIcon />}>
            <Box sx={{ py: 5, textAlign: 'center', maxWidth: 520, mx: 'auto' }}>
                <Typography sx={{ fontSize: 38, lineHeight: 1 }} aria-hidden>
                    🌱
                </Typography>
                <Typography variant="h6" sx={{ mt: 1 }}>
                    {translate(farm.reduction_practices === 'no' ? 'app.farm_practices.flag_off_title' : 'app.farm_practices.flag_unset_title')}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2.5 }}>
                    {translate('app.farm_practices.flag_body')}
                </Typography>
                {canAccess && (
                    <Button variant="contained" onClick={enable} disabled={isPending} startIcon={<PracticesIcon size={20} />}>
                        {translate('app.farm_practices.enable')}
                    </Button>
                )}
            </Box>
        </SectionCard>
    );
};

/**
 * The farm's reduction practices (the program's "Pratiques de réduction"
 * sheet), grouped by project with the farm's totals and incentives: a table
 * by default, one card per practice in the detailed view; a click opens
 * everything about the practice.
 */
export const FarmPracticesPanel = () => {
    const farm = useRecordContext<Farm>();
    const translate = useTranslate();
    const [view, setView] = usePracticesView();
    const { openedId, open, close } = useOpenPractice();
    const [picking, setPicking] = useState(false);
    const { canAccess: canCreate } = useCanAccess({ resource: 'farm_practices', action: 'create' });
    const { data: practices = [], isPending } = useGetList<FarmPractice>(
        'farm_practices',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 500 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(farm) },
    );
    const counters = useCounters({ farm_id: farm?.id }, Boolean(farm) && practices.length > 0);
    const projectIds = [...new Set(practices.map((practice) => practice.project_id).filter((id): id is string => Boolean(id)))];
    const { data: projects = [] } = useGetMany<ProjectRow>('projects', { ids: projectIds }, { enabled: projectIds.length > 0 });

    if (!farm || isPending) return null;
    const enabled = farm.reduction_practices === 'yes' || farm.reduction_practices === 'pending';
    if (!enabled && practices.length === 0) return <PracticesGate farm={farm} />;

    const selected = practices.find((practice) => String(practice.id) === openedId) ?? null;
    const byProject = groupByProject(practices);
    const projectOf = (projectId: string | null) => (projectId ? (projects.find((entry) => entry.id === projectId) ?? null) : null);
    const groups: PracticeGroup[] = byProject.map(([projectId, rows]) => {
        const project = projectOf(projectId);
        return {
            id: projectId ?? 'none',
            title: projectId ? (project ? (project.code ? `${project.code} · ${project.name}` : project.name) : '…') : translate('app.farm_practices.no_project'),
            to: projectId ? `/projects/${projectId}/show/practices` : undefined,
            toLabel: translate('app.farm_practices.table.open_project'),
            practices: rows,
            project,
        };
    });

    return (
        <SectionCard
            title="app.farm_practices.title"
            icon={<PracticesIcon />}
            subtitle={translate('app.farm_practices.subtitle')}
            action={
                <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" justifyContent="flex-end">
                    {practices.length > 0 && <ViewToggle value={view} views={['simple', 'detailed']} onChange={setView} />}
                    {canCreate && (
                        <Button variant="contained" startIcon={<PracticesIcon size={18} />} onClick={() => setPicking(true)}>
                            {translate('app.farm_practices.choose')}
                        </Button>
                    )}
                </Stack>
            }
        >
            {farm.reduction_practices === 'pending' && (
                <Alert severity="info" sx={{ mb: 2 }}>
                    {translate('app.farm_practices.pending_banner')}
                </Alert>
            )}
            {practices.length === 0 ? (
                <Box sx={{ py: 5, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                        🌱
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        {translate('app.farm_practices.empty')}
                    </Typography>
                </Box>
            ) : view === 'simple' ? (
                <PracticesTable
                    groups={groups}
                    years={practiceColumns(practices)}
                    counters={counters}
                    onOpen={(practice) => open(practice.id)}
                />
            ) : (
                <Stack gap={3}>
                    {byProject.map(([projectId, rows]) => {
                        const project = projectOf(projectId);
                        return (
                            <Box key={projectId ?? 'none'}>
                                <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 1.25 }}>
                                    {projectId ? (
                                        <Chip
                                            icon={<ProjectsIcon size={18} />}
                                            label={project ? (project.code ? `${project.code} · ${project.name}` : project.name) : '…'}
                                            component={Link}
                                            to={`/projects/${projectId}/show`}
                                            clickable
                                            sx={{ fontWeight: 800, bgcolor: areaTint('projects') }}
                                        />
                                    ) : (
                                        <Chip label={translate('app.farm_practices.no_project')} sx={{ fontWeight: 700 }} />
                                    )}
                                    <Box sx={{ flex: 1, borderTop: `1px dashed ${tokens.divider}` }} />
                                </Stack>
                                <Stack gap={1.25}>
                                    {rows.map((practice) => (
                                        <PracticeSummary
                                            key={practice.id}
                                            practice={practice}
                                            notes={counters.notes.get(String(practice.id))}
                                            documents={counters.documents.get(String(practice.id))}
                                            onClick={() => open(practice.id)}
                                        />
                                    ))}
                                </Stack>
                                <Box sx={{ mt: 1.25 }}>
                                    <IncentivesCard practices={rows} project={projectId ? project : null} />
                                </Box>
                            </Box>
                        );
                    })}
                </Stack>
            )}
            {picking && <PracticePicker farm={farm} onClose={() => setPicking(false)} />}
            <PracticeDialog practice={selected} onClose={close} />
        </SectionCard>
    );
};

/** All the practices of a producer's farms, by farm (a table, or cards in the detailed view); a click opens the practice. */
export const ProducerPracticesPanel = () => {
    const producer = useRecordContext();
    const translate = useTranslate();
    const [view, setView] = usePracticesView();
    const { openedId, open, close } = useOpenPractice();
    const { data: practices = [], isPending } = useGetList<FarmPractice>(
        'farm_practices',
        { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 1000 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(producer) },
    );
    const counters = useCounters({ producer_id: producer?.id }, Boolean(producer) && practices.length > 0);
    if (!producer || isPending) return null;

    const farms = new Map<string, { name: string; rows: FarmPractice[] }>();
    for (const practice of practices) {
        const entry = farms.get(practice.farm_id) ?? { name: practice.farm?.name ?? '', rows: [] };
        entry.rows.push(practice);
        farms.set(practice.farm_id, entry);
    }
    for (const farm of farms.values()) farm.rows.sort(byCode);
    const selected = practices.find((practice) => String(practice.id) === openedId) ?? null;
    // Several projects at once: the totals per farm, no incentives (they are counted per project).
    const groups: PracticeGroup[] = [...farms.entries()].map(([farmId, { name, rows }]) => ({
        id: farmId,
        title: name,
        to: `/farms/${farmId}/show/practices`,
        toLabel: translate('app.tracking.simple.open_farm'),
        practices: rows,
        project: null,
    }));

    return (
        <SectionCard
            title="app.farm_practices.title"
            icon={<PracticesIcon />}
            subtitle={translate('app.farm_practices.producer_subtitle')}
            action={practices.length > 0 ? <ViewToggle value={view} views={['simple', 'detailed']} onChange={setView} /> : undefined}
        >
            {practices.length === 0 ? (
                <Box sx={{ py: 5, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                        🌱
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        {translate('app.farm_practices.empty')}
                    </Typography>
                </Box>
            ) : view === 'simple' ? (
                <PracticesTable
                    groups={groups}
                    years={practiceColumns(practices)}
                    counters={counters}
                    showProject
                    onOpen={(practice) => open(practice.id)}
                />
            ) : (
                <Stack gap={3}>
                    {[...farms.entries()].map(([farmId, { name, rows }]) => (
                        <Box key={farmId}>
                            <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 1.25 }}>
                                <Chip
                                    icon={<FarmsIcon size={18} />}
                                    label={name}
                                    component={Link}
                                    to={`/farms/${farmId}/show/practices`}
                                    clickable
                                    sx={{ fontWeight: 800, bgcolor: areaTint('farms') }}
                                />
                                <Box sx={{ flex: 1, borderTop: `1px dashed ${tokens.divider}` }} />
                            </Stack>
                            <Stack gap={1.25}>
                                {rows.map((practice) => (
                                    <PracticeSummary
                                        key={practice.id}
                                        practice={practice}
                                        showProject
                                        notes={counters.notes.get(String(practice.id))}
                                        documents={counters.documents.get(String(practice.id))}
                                        onClick={() => open(practice.id)}
                                    />
                                ))}
                            </Stack>
                        </Box>
                    ))}
                </Stack>
            )}
            <PracticeDialog practice={selected} onClose={close} />
        </SectionCard>
    );
};
