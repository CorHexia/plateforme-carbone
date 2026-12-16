import { useState } from 'react';
import { Box, Button, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { useCanAccess, useGetList, useRecordContext, useTranslate } from 'react-admin';
import { Link, useSearchParams } from 'react-router-dom';
import { SectionCard } from '../common/SectionCard';
import { usePracticesView, ViewToggle } from '../common/ViewToggle';
import { addIncentives, farmIncentives, practiceTotals, type FarmPractice } from '../farmPractices/incentives';
import { IncentivesCard, PracticeSummary } from '../farmPractices/parts';
import { PracticeDialog } from '../farmPractices/PracticeDialog';
import { ProjectPracticePicker } from '../farmPractices/ProjectPracticePicker';
import { practiceColumns, PracticeStats, PracticesTable, type PracticeGroup } from '../farmPractices/PracticesTable';
import { FarmsIcon, PracticesIcon } from '../icons';
import { areaTint, tokens } from '../theme';
import { countedYears, preparationYears } from './period';
import type { ProjectRecord } from './ProjectCard';

/** Every farm's practices under the project, with each farm's totals and incentives. */
export const useProjectPractices = (projectId: ProjectRecord['id'] | undefined) =>
    useGetList<FarmPractice>(
        'farm_practices',
        { filter: { project_id: projectId }, pagination: { page: 1, perPage: 2000 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(projectId) },
    );

/** Practices in code order (A1, A2 … A10, B1), as the program lists them. */
const byCode = (a: FarmPractice, b: FarmPractice) => (a.practice?.code ?? '').localeCompare(b.practice?.code ?? '', 'fr', { numeric: true });

const byFarm = (practices: FarmPractice[]) => {
    const farms = new Map<string, { name: string; producerId: string; rows: FarmPractice[] }>();
    for (const practice of practices) {
        const entry = farms.get(practice.farm_id) ?? { name: practice.farm?.name ?? '', producerId: practice.producer_id, rows: [] };
        entry.rows.push(practice);
        farms.set(practice.farm_id, entry);
    }
    for (const farm of farms.values()) farm.rows.sort(byCode);
    return [...farms.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
};

/** The project's totals: reductions, and incentives added up over its farms (a performance incentive counts once confirmed). */
export const useProjectFigures = (project: ProjectRecord | undefined) => {
    const { data: practices = [] } = useProjectPractices(project?.id);
    const totals = practiceTotals(practices);
    const farms = byFarm(practices);
    // What counts (adoption, and the performance incentives confirmed), and the performance still to confirm.
    const incentives = addIncentives(farms.map(([, farm]) => farmIncentives(farm.rows, project ?? null)));
    return { practices, totals, farms, incentives };
};

/**
 * The project's practices, farm by farm: a table with each farm's totals and
 * incentives by default, or one card per practice ("Vue détaillée"). A
 * practice opens over the page. "Choisir les pratiques" ticks them for each
 * of the project's farms; the enrolled farms without any are named, each a
 * click away from its choice.
 */
export const ProjectPracticesPanel = () => {
    const project = useRecordContext<ProjectRecord>();
    const translate = useTranslate();
    const [view, setView] = usePracticesView();
    const [params, setParams] = useSearchParams();
    const { practices, farms } = useProjectFigures(project);
    const { canAccess: canChoose = false } = useCanAccess({ resource: 'farm_practices', action: 'create' });
    // The picker, open on a given farm or on the first one.
    const [choosing, setChoosing] = useState<{ farmId?: string } | null>(null);
    if (!project) return null;
    const hasFarms = (project.farms ?? []).length > 0;
    const withoutPractices = (project.farms ?? [])
        .filter((row) => row.status === 'enrolled' && !farms.some(([farmId]) => farmId === row.farm_id))
        .sort((a, b) => (a.farm?.name ?? '').localeCompare(b.farm?.name ?? '', 'fr'));
    const producers = new Map((project.farms ?? []).map((row) => [row.producer_id, row.producer?.display_name ?? '']));
    const groups: PracticeGroup[] = farms.map(([farmId, farm]) => ({
        id: farmId,
        title: farm.name,
        subtitle: producers.get(farm.producerId) || undefined,
        to: `/farms/${farmId}/show/practices`,
        toLabel: translate('app.tracking.simple.open_farm'),
        practices: farm.rows,
        project,
    }));
    // The years the project counts; a preparation year shows only if a follow-up was entered for it (as NA).
    const recorded = new Set(practices.flatMap((practice) => (practice.years ?? []).map((row) => row.year)));
    const projectYears = countedYears(project);
    const shownYears = [...preparationYears(project).filter((year) => recorded.has(year)), ...projectYears];
    const practiceId = params.get('practice');
    const selected = practiceId ? (practices.find((practice) => String(practice.id) === practiceId) ?? null) : null;
    const open = (practice: FarmPractice) =>
        setParams((current) => {
            const next = new URLSearchParams(current);
            next.set('practice', String(practice.id));
            return next;
        });
    const close = () =>
        setParams((current) => {
            const next = new URLSearchParams(current);
            next.delete('practice');
            return next;
        });

    return (
        <SectionCard
            title="app.tabs.practices"
            icon={<PracticesIcon />}
            subtitle={translate('app.projects.practices_hint')}
            action={
                practices.length > 0 || (canChoose && hasFarms) ? (
                    <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" justifyContent="flex-end">
                        {practices.length > 0 && <ViewToggle value={view} views={['simple', 'detailed']} onChange={setView} />}
                        {canChoose && hasFarms && (
                            <Button variant="contained" startIcon={<PracticesIcon size={18} />} onClick={() => setChoosing({})}>
                                {translate('app.farm_practices.choose')}
                            </Button>
                        )}
                    </Stack>
                ) : undefined
            }
        >
            {practices.length === 0 && !hasFarms ? (
                // No farm yet: the practices are chosen farm by farm, so the farms come first.
                <Box sx={{ py: 3, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                        🏡
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 440, mx: 'auto' }}>
                        {translate('app.project_empty.practices_need_farm')}
                    </Typography>
                    <Button component={Link} to={`/projects/${project.id}/show/farms`} variant="outlined" size="small" startIcon={<FarmsIcon size={18} />} sx={{ mt: 2 }}>
                        {translate('app.project_empty.go_to_farms')}
                    </Button>
                </Box>
            ) : practices.length === 0 ? (
                <Box sx={{ py: 3, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                        🌱
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        {translate('app.projects.no_practices')}
                    </Typography>
                    {canChoose && (
                        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
                            {translate('app.projects.no_practices_hint')}
                        </Typography>
                    )}
                </Box>
            ) : (
                <Stack gap={2.5}>
                    <PracticeStats groups={groups} />
                    {withoutPractices.length > 0 && (
                        <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                            <Typography variant="body2" color="text.secondary">
                                {translate('app.projects.farms_without_practices', { smart_count: withoutPractices.length })}
                            </Typography>
                            {withoutPractices.map((row) =>
                                canChoose ? (
                                    <Tooltip key={row.farm_id} title={translate('app.projects.choose_for_farm', { name: row.farm?.name ?? '' })}>
                                        <Chip
                                            size="small"
                                            variant="outlined"
                                            icon={<FarmsIcon size={16} />}
                                            label={row.farm?.name}
                                            onClick={() => setChoosing({ farmId: row.farm_id })}
                                        />
                                    </Tooltip>
                                ) : (
                                    <Chip
                                        key={row.farm_id}
                                        size="small"
                                        variant="outlined"
                                        icon={<FarmsIcon size={16} />}
                                        label={row.farm?.name}
                                        component={Link}
                                        to={`/farms/${row.farm_id}/show`}
                                        clickable
                                    />
                                ),
                            )}
                        </Stack>
                    )}
                    {view === 'simple' ? (
                        <PracticesTable groups={groups} years={projectYears.length > 0 ? shownYears : practiceColumns(practices)} onOpen={open} />
                    ) : (
                        farms.map(([farmId, farm]) => (
                            <Box key={farmId}>
                                <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 1.25 }} flexWrap="wrap">
                                    <Chip
                                        icon={<FarmsIcon size={18} />}
                                        label={farm.name}
                                        component={Link}
                                        to={`/farms/${farmId}/show/practices`}
                                        clickable
                                        sx={{ fontWeight: 800, bgcolor: areaTint('farms') }}
                                    />
                                    {producers.get(farm.producerId) && (
                                        <Typography variant="body2" color="text.secondary">
                                            {producers.get(farm.producerId)}
                                        </Typography>
                                    )}
                                    <Box sx={{ flex: 1, borderTop: `1px dashed ${tokens.divider}` }} />
                                </Stack>
                                <Stack gap={1.25}>
                                    {farm.rows.map((practice) => (
                                        <PracticeSummary key={practice.id} practice={practice} onClick={() => open(practice)} />
                                    ))}
                                </Stack>
                                <Box sx={{ mt: 1.25 }}>
                                    <IncentivesCard practices={farm.rows} project={project} />
                                </Box>
                            </Box>
                        ))
                    )}
                </Stack>
            )}
            <PracticeDialog practice={selected} onClose={close} />
            {choosing && <ProjectPracticePicker project={project} initialFarmId={choosing.farmId} onClose={() => setChoosing(null)} />}
        </SectionCard>
    );
};
