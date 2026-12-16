import { useState } from 'react';
import {
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import {
    useCanAccess,
    useDataProvider,
    useGetList,
    useGetMany,
    useLocaleState,
    useNotify,
    useRecordContext,
    useRefresh,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { SectionCard } from '../common/SectionCard';
import { ToneChip } from '../common/fields';
import { ENROLLMENT_STATUS_COLORS } from '../domain';
import { ProjectsIcon } from '../icons';
import { formatCalendarDate } from '../lib/format';
import { ProjectCard, ProjectGrid, type ProjectRecord } from '../projects/ProjectCard';
import { localToday } from './FarmProjectsCard';
import type { FarmEnrollment } from './useFarmProjects';

type FarmRow = RaRecord & { name: string; city: string | null };

/** Enrolls some of the producer's farms in a project, all on the same date (all come ticked). */
const EnrollDialog = ({
    farms,
    enrollments,
    onClose,
}: {
    farms: FarmRow[];
    enrollments: FarmEnrollment[];
    onClose: () => void;
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const dataProvider = useDataProvider();
    const [projectId, setProjectId] = useState('');
    const [date, setDate] = useState(localToday());
    const [ticked, setTicked] = useState<Set<string> | null>(null);
    const [saving, setSaving] = useState(false);
    const { data: projects = [] } = useGetList<ProjectRecord>('projects', { pagination: { page: 1, perPage: 500 }, sort: { field: 'name', order: 'ASC' } });
    const inProject = new Set(enrollments.filter((row) => row.project_id === projectId).map((row) => row.farm_id));
    const free = farms.filter((farm) => !inProject.has(String(farm.id)));
    const picked = ticked ?? new Set(free.map((farm) => String(farm.id)));
    // Projects that still have room for one of the producer's farms.
    const available = projects.filter(
        (project) =>
            project.status !== 'cancelled' &&
            project.status !== 'completed' &&
            farms.some((farm) => !enrollments.some((row) => row.project_id === String(project.id) && row.farm_id === String(farm.id))),
    );

    const save = async () => {
        setSaving(true);
        let added = 0;
        try {
            for (const farmId of picked) {
                if (inProject.has(farmId)) continue;
                await dataProvider.create('project_farms', { data: { project_id: projectId, farm_id: farmId, enrolled_on: date || null } });
                added += 1;
            }
            notify('app.projects.farms_added', { type: 'success', messageArgs: { smart_count: added } });
            onClose();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
            <DialogTitle>{translate('app.projects.enroll')}</DialogTitle>
            <DialogContent>
                <TextField
                    select
                    label={translate('resources.project_farms.fields.project_id')}
                    value={projectId}
                    onChange={(event) => {
                        setProjectId(event.target.value);
                        setTicked(null);
                    }}
                >
                    {available.map((project) => (
                        <MenuItem key={project.id} value={String(project.id)}>
                            {project.code ? `${project.code} · ${project.name}` : project.name}
                        </MenuItem>
                    ))}
                </TextField>
                {projectId && (
                    <Box sx={{ mb: 1.5 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.secondary', mb: 0.5 }}>
                            {translate('app.projects.enroll_farms_hint')}
                        </Typography>
                        {farms.map((farm) => {
                            const taken = inProject.has(String(farm.id));
                            return (
                                <FormControlLabel
                                    key={farm.id}
                                    disabled={taken}
                                    sx={{ display: 'flex', m: 0 }}
                                    control={
                                        <Checkbox
                                            size="small"
                                            checked={taken || picked.has(String(farm.id))}
                                            onChange={() => {
                                                const next = new Set(picked);
                                                if (next.has(String(farm.id))) next.delete(String(farm.id));
                                                else next.add(String(farm.id));
                                                setTicked(next);
                                            }}
                                        />
                                    }
                                    label={
                                        <Typography variant="body2">
                                            <b>{farm.name}</b>
                                            {taken ? ` · ${translate('app.projects.already_enrolled')}` : farm.city ? ` · ${farm.city}` : ''}
                                        </Typography>
                                    }
                                />
                            );
                        })}
                    </Box>
                )}
                <TextField
                    type="date"
                    label={translate('resources.project_farms.fields.enrolled_on')}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    slotProps={{ inputLabel: { shrink: true } }}
                />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} color="inherit" disabled={saving}>
                    {translate('ra.action.cancel')}
                </Button>
                <Button variant="contained" disabled={!projectId || picked.size === 0 || saving} onClick={save}>
                    {translate('app.projects.add_farms_count', { smart_count: Math.max(1, [...picked].filter((id) => !inProject.has(id)).length) })}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/**
 * The projects the producer's farms take part in, as cards with the farms in
 * each; managers enroll farms in another project, or start a new one with them.
 */
export const ProducerProjectsPanel = () => {
    const producer = useRecordContext();
    const translate = useTranslate();
    const navigate = useNavigate();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const [enrolling, setEnrolling] = useState(false);
    const { canAccess } = useCanAccess({ resource: 'projects', action: 'create' });
    const { data: enrollments = [], isPending, refetch } = useGetList<FarmEnrollment>(
        'project_farms',
        { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 500 }, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: Boolean(producer) },
    );
    const { data: farms = [] } = useGetList<FarmRow>(
        'farms',
        { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 200 }, sort: { field: 'name', order: 'ASC' } },
        { enabled: Boolean(producer) },
    );
    const ids = [...new Set(enrollments.map((enrollment) => enrollment.project_id))];
    const { data: projects = [] } = useGetMany<ProjectRecord>('projects', { ids }, { enabled: ids.length > 0 });
    if (!producer || isPending) return null;

    return (
        <SectionCard
            title="app.tabs.projects"
            icon={<ProjectsIcon />}
            subtitle={translate('app.projects.of_producer_hint')}
            action={
                canAccess && farms.length > 0 ? (
                    <Stack direction="row" gap={1}>
                        <Button
                            color="inherit"
                            onClick={() => navigate('/projects/create', { state: { record: { farm_list: farms.map((farm) => ({ farm_id: String(farm.id) })) } } })}
                            sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
                        >
                            {translate('app.projects.add')}
                        </Button>
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEnrolling(true)}>
                            {translate('app.projects.enroll')}
                        </Button>
                    </Stack>
                ) : null
            }
        >
            {ids.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {translate(farms.length === 0 ? 'app.producer.no_farms' : 'app.projects.none_for_producer')}
                </Typography>
            ) : (
                <ProjectGrid>
                    {ids.map((projectId) => {
                        const project = projects.find((entry) => String(entry.id) === projectId);
                        if (!project) return null;
                        const rows = enrollments.filter((row) => row.project_id === projectId);
                        return (
                            <ProjectCard
                                key={projectId}
                                project={project}
                                extra={
                                    <Stack gap={0.5}>
                                        {rows.map((row) => (
                                            <Stack key={row.id} direction="row" gap={1} alignItems="center" flexWrap="wrap">
                                                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                                    {row.farm?.name}
                                                </Typography>
                                                <ToneChip color={ENROLLMENT_STATUS_COLORS[row.status]} label={translate(`app.enrollment_status.${row.status}`)} />
                                                {row.enrolled_on && (
                                                    <Typography variant="caption" color="text.secondary">
                                                        {translate('app.projects.enrolled_on', { date: formatCalendarDate(row.enrolled_on, locale) })}
                                                    </Typography>
                                                )}
                                            </Stack>
                                        ))}
                                    </Stack>
                                }
                            />
                        );
                    })}
                </ProjectGrid>
            )}
            {enrolling && (
                <EnrollDialog
                    farms={farms}
                    enrollments={enrollments}
                    onClose={() => {
                        setEnrolling(false);
                        refetch();
                        refresh();
                    }}
                />
            )}
        </SectionCard>
    );
};
