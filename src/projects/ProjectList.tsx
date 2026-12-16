import { Box, Button, Card, Stack, Typography } from '@mui/material';
import { CreateButton, Datagrid, FunctionField, List, useCanAccess, useListContext, useLocaleState, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { Bubbles, partnerBubbles, producerBubbles } from '../common/Bubbles';
import { filtersActive, NoMatch } from '../common/FilterBar';
import { useCompact } from '../compact/useCompact';
import { ProjectsIcon } from '../icons';
import { intlLocale } from '../lib/format';
import { areaTint, tokens } from '../theme';
import { ProjectCard, ProjectGrid, ProjectStatusChip, projectProducers, usePeriodText, type ProjectRecord } from './ProjectCard';
import { ProjectFilterBar } from './ProjectFilters';

const EmptyProjects = () => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const { canAccess } = useCanAccess({ resource: 'projects', action: 'create' });
    return (
        <Box sx={{ p: { xs: 3, md: 5 }, textAlign: 'center' }}>
            <Box sx={{ display: 'inline-grid', placeItems: 'center', width: 64, height: 64, borderRadius: 4, bgcolor: tokens.surface, mb: 1.5 }}>
                <ProjectsIcon size={36} />
            </Box>
            <Typography variant="h6">{translate('app.projects.empty_title')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>
                {translate('app.projects.empty_body')}
            </Typography>
            {canAccess && (
                <Button variant="contained" onClick={() => navigate('/projects/create')}>
                    {translate('app.projects.add')}
                </Button>
            )}
        </Box>
    );
};

const NoProjects = () => {
    const { filterValues } = useListContext();
    return filtersActive(filterValues) ? <NoMatch title="app.projects.no_match_title" body="app.projects.no_match_body" /> : <EmptyProjects />;
};

const ProjectNameField = (_props: { label?: string; source?: string }) => (
    <FunctionField<ProjectRecord>
        render={(project) => (
            <Stack direction="row" gap={1.25} alignItems="center">
                <Box sx={{ width: 36, height: 36, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: areaTint('projects'), flexShrink: 0 }}>
                    <ProjectsIcon size={20} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 800 }}>
                        {project.name}
                    </Typography>
                    {project.code && (
                        <Typography variant="caption" color="text.secondary">
                            {project.code}
                        </Typography>
                    )}
                </Box>
            </Stack>
        )}
    />
);

/** "janv. 2027": a SQL date's month and year, whatever the time zone. */
const monthYear = (value: string, locale: string) =>
    new Intl.DateTimeFormat(intlLocale(locale), { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));

const ProjectTable = () => {
    const period = usePeriodText();
    const [locale] = useLocaleState();
    return (
        <Datagrid rowClick="show" bulkActionButtons={false} empty={<NoProjects />}>
            <ProjectNameField source="name" label="resources.projects.fields.name" />
            <FunctionField<ProjectRecord> source="status" render={(project) => <ProjectStatusChip status={project.status} />} />
            <FunctionField<ProjectRecord>
                source="start_date"
                label="app.projects.period"
                // "janv. 2027 – déc. 2031" on one line; the exact dates on hover.
                render={(project) => (
                    <Typography variant="body2" color="text.secondary" title={period(project.start_date, project.end_date)} sx={{ whiteSpace: 'nowrap' }}>
                        {project.start_date && project.end_date
                            ? `${monthYear(project.start_date, locale)} – ${monthYear(project.end_date, locale)}`
                            : period(project.start_date, project.end_date)}
                    </Typography>
                )}
            />
            <FunctionField<ProjectRecord>
                label="resources.projects.fields.partners"
                sortable={false}
                render={(project) => <Bubbles items={partnerBubbles((project.partners ?? []).map((row) => row.partner))} />}
            />
            <FunctionField<ProjectRecord>
                label="resources.projects.fields.producers"
                sortable={false}
                render={(project) => <Bubbles items={producerBubbles(projectProducers(project))} max={5} />}
            />
        </Datagrid>
    );
};

const ProjectCards = () => {
    const { data = [], isPending } = useListContext<ProjectRecord>();
    if (isPending) return null;
    if (data.length === 0) {
        return (
            <Card>
                <NoProjects />
            </Card>
        );
    }
    return (
        <ProjectGrid>
            {data.map((project) => (
                <ProjectCard key={project.id} project={project} />
            ))}
        </ProjectGrid>
    );
};

export const ProjectList = () => {
    const phone = useCompact();
    return (
        <List title="app.projects.list_title" sort={{ field: 'start_date', order: 'DESC' }} perPage={50} exporter={false} empty={false} actions={false} component="div">
            <ProjectFilterBar action={<CreateButton variant="contained" label="app.projects.add" />} />
            {phone ? (
                <ProjectCards />
            ) : (
                <Card>
                    <ProjectTable />
                </Card>
            )}
        </List>
    );
};
