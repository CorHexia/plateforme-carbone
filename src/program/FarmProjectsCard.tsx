import { useState } from 'react';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    MenuItem,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import {
    useCanAccess,
    useCreate,
    useDelete,
    useGetList,
    useLocaleState,
    useNotify,
    useRecordContext,
    useRefresh,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { Link } from 'react-router-dom';
import { Col, Faint, HeadLabel, PhoneList, PhoneRow, TableFrame } from '../common/DataTable';
import { useCompact } from '../compact/useCompact';
import { useConfirm } from '../common/confirm';
import { SectionCard } from '../common/SectionCard';
import { ProjectsIcon } from '../icons';
import { formatCalendarDate } from '../lib/format';
import { usePeriodText, type ProjectRecord } from '../projects/ProjectCard';
import { tokens } from '../theme';
import { EnrollmentStatusCell } from './EnrollmentStatus';
import { useFarmProjects } from './useFarmProjects';

/** Today as a date input wants it, in the user's time zone. */
export const localToday = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const projectLabel = (project: { code: string | null; name: string } | null | undefined) =>
    project ? (project.code ? `${project.code} · ${project.name}` : project.name) : '';

const EnrollFarmDialog = ({ farmId, enrolled, onClose }: { farmId: RaRecord['id']; enrolled: Set<string>; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [create, { isPending }] = useCreate();
    const [projectId, setProjectId] = useState('');
    const [date, setDate] = useState(localToday());
    const { data: projects = [] } = useGetList<ProjectRecord>('projects', { pagination: { page: 1, perPage: 500 }, sort: { field: 'name', order: 'ASC' } });
    const available = projects.filter((project) => !enrolled.has(String(project.id)) && project.status !== 'cancelled' && project.status !== 'completed');

    const save = () =>
        create(
            'project_farms',
            { data: { project_id: projectId, farm_id: farmId, enrolled_on: date || null } },
            {
                onSuccess: () => {
                    notify('app.projects.enrolled', { type: 'success' });
                    onClose();
                },
                onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
            },
        );

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="xs">
            <DialogTitle>{translate('app.projects.enroll_farm')}</DialogTitle>
            <DialogContent>
                {available.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                        {translate('app.projects.no_project_to_join')}
                    </Typography>
                ) : (
                    <TextField select label={translate('resources.project_farms.fields.project_id')} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                        {available.map((project) => (
                            <MenuItem key={project.id} value={String(project.id)}>
                                {projectLabel(project)}
                            </MenuItem>
                        ))}
                    </TextField>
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
                <Button onClick={onClose} color="inherit">
                    {translate('ra.action.cancel')}
                </Button>
                <Button variant="contained" disabled={!projectId || isPending} onClick={save}>
                    {translate('app.projects.enroll')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/**
 * The projects this farm takes part in, as a table: the project (a link) and
 * its period, since when, and where the farm stands in it (managers change it
 * from the line). A project enrolls farms, not producers: when the farm
 * changes hands, its enrollments go with it.
 */
export const FarmProjectsCard = () => {
    const farm = useRecordContext();
    const translate = useTranslate();
    const confirm = useConfirm();
    const refresh = useRefresh();
    const notify = useNotify();
    const [locale] = useLocaleState();
    const period = usePeriodText();
    const [remove] = useDelete();
    const [enrolling, setEnrolling] = useState(false);
    const { canAccess } = useCanAccess({ resource: 'project_farms', action: 'create' });
    const { enrollments, isPending, refetch } = useFarmProjects(farm?.id);
    const phone = useCompact();
    if (!farm || isPending) return null;
    const changed = () => {
        refetch();
        refresh();
    };
    const removeButton = (row: (typeof enrollments)[number], label: string) => (
        <Tooltip title={translate('app.projects.remove')}>
            <IconButton
                size="small"
                aria-label={`${translate('app.projects.remove')} · ${label}`}
                onClick={async () => {
                    const question = translate('app.projects.confirm_remove_farm', { name: row.farm?.name ?? '' });
                    if (!(await confirm(question, { confirm: 'app.projects.remove', danger: true }))) return;
                    remove(
                        'project_farms',
                        { id: row.id, previousData: row },
                        {
                            mutationMode: 'pessimistic',
                            onSuccess: changed,
                            onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
                        },
                    );
                }}
                sx={{ color: 'text.secondary' }}
            >
                <CloseIcon fontSize="small" />
            </IconButton>
        </Tooltip>
    );

    return (
        <SectionCard
            title="app.projects.of_farm"
            icon={<ProjectsIcon />}
            subtitle={translate('app.projects.of_farm_hint')}
            action={
                canAccess ? (
                    <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setEnrolling(true)}>
                        {translate('app.projects.enroll')}
                    </Button>
                ) : null
            }
        >
            {enrollments.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>
                    {translate('app.projects.none_for_farm')}
                </Typography>
            ) : phone ? (
                <PhoneList>
                    {enrollments.map((row) => {
                        const project = row.project;
                        if (!project) return null;
                        const label = projectLabel(project);
                        return (
                            <PhoneRow
                                key={row.id}
                                main={
                                    <>
                                        <Box component={Link} to={`/projects/${project.id}/show/farms`} sx={{ display: 'block', fontWeight: 650, color: 'text.primary', textDecoration: 'none' }}>
                                            {label}
                                        </Box>
                                        <Box sx={{ fontSize: 12.5, fontWeight: 400, color: 'text.secondary' }}>
                                            {[period(project.start_date, project.end_date), translate(`app.project_status.${project.status}`), row.notes].filter(Boolean).join(' · ')}
                                        </Box>
                                    </>
                                }
                                details={
                                    <>
                                        <EnrollmentStatusCell row={row} name={label} editable={canAccess === true} onChanged={changed} />
                                        {row.enrolled_on && <span>{translate('app.projects.enrolled_on', { date: formatCalendarDate(row.enrolled_on, locale) })}</span>}
                                    </>
                                }
                                end={canAccess ? removeButton(row, label) : undefined}
                            />
                        );
                    })}
                </PhoneList>
            ) : (
                <TableFrame minWidth={560}>
                    <colgroup>
                        <Col />
                        <Col width={{ xs: 150, xl: 170 }} />
                        <Col width={{ xs: 150, xl: 170 }} />
                        <Col width={48} />
                    </colgroup>
                    <TableHead>
                        <TableRow>
                            <TableCell className="pinned">
                                <HeadLabel label={translate('resources.project_farms.fields.project_id')} />
                            </TableCell>
                            <TableCell>
                                <HeadLabel label={translate('resources.project_farms.fields.enrolled_on')} />
                            </TableCell>
                            <TableCell>
                                <HeadLabel label={translate('resources.project_farms.fields.status')} />
                            </TableCell>
                            <TableCell />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {enrollments.map((row) => {
                            const project = row.project;
                            if (!project) return null;
                            const label = projectLabel(project);
                            return (
                                <TableRow key={row.id} sx={{ bgcolor: 'background.paper', '&:hover': { bgcolor: tokens.surface } }}>
                                    <TableCell className="pinned">
                                        <Box
                                            component={Link}
                                            to={`/projects/${project.id}/show/farms`}
                                            sx={{
                                                display: 'block',
                                                fontWeight: 600,
                                                color: 'text.primary',
                                                textDecoration: 'none',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                                '&:hover': { textDecoration: 'underline' },
                                            }}
                                        >
                                            {label}
                                        </Box>
                                        <Box sx={{ fontSize: 12.5, fontWeight: 400, color: 'text.secondary' }}>
                                            {[period(project.start_date, project.end_date), translate(`app.project_status.${project.status}`), row.notes].filter(Boolean).join(' · ')}
                                        </Box>
                                    </TableCell>
                                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.enrolled_on ? formatCalendarDate(row.enrolled_on, locale) : <Faint />}</TableCell>
                                    <TableCell sx={{ fontSize: '13.5px !important' }}>
                                        <EnrollmentStatusCell row={row} name={label} editable={canAccess === true} onChanged={changed} />
                                    </TableCell>
                                    <TableCell sx={{ px: '4px !important', textAlign: 'center' }}>{canAccess && removeButton(row, label)}</TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </TableFrame>
            )}
            {enrolling && (
                <EnrollFarmDialog
                    farmId={farm.id}
                    enrolled={new Set(enrollments.map((row) => row.project_id))}
                    onClose={() => {
                        setEnrolling(false);
                        changed();
                    }}
                />
            )}
        </SectionCard>
    );
};
