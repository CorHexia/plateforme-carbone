import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Card, Stack, Typography } from '@mui/material';
import { Title, useGetIdentity, useLocaleState, useTranslate } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { COMPACT_SEL, heroStatsCompactSx } from '../compact/compactSx';
import { useCompact } from '../compact/useCompact';
import { SectionHeading } from '../dashboard/parts';
import { ProjectProgressCard } from '../dashboard/ProjectProgressCard';
import type { ProjectStatus } from '../domain';
import { PortalDeliverables, usePartnerDeliverables } from '../deliverables';
import { CalendarIcon, DeliverablesIcon, DocumentsIcon, ProjectsIcon } from '../icons';
import { formatDate, formatNumber } from '../lib/format';
import { PartnerLogo } from '../partners/PartnerLogo';
import { takingPart } from '../projects/participation';
import { RoleChips, rolesOf } from '../projects/PartnerRoles';
import { ProjectGrid } from '../projects/ProjectCard';
import { tokens } from '../theme';
import {
    DocumentDialog,
    DocumentLine,
    EmptyNote,
    EventDialog,
    EventLine,
    HeroFigure,
    PortalGate,
    reductionsOf,
    useProjectFigures,
    useTonnes,
} from './parts';
import { usePortalPath, type PortalData, type PortalDocument, type PortalEvent } from './portalData';

const ORDER: Record<ProjectStatus, number> = { active: 0, planned: 1, completed: 2, cancelled: 3 };

/** The farms taking part (not withdrawn) in the partner's projects. */
export const activeFarmCount = (data: PortalData) =>
    new Set(data.projects.flatMap((project) => takingPart(project.farms).map((row) => row.farm_id))).size;

const Hero = ({ data }: { data: PortalData }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { identity } = useGetIdentity();
    const tonnes = useTonnes();
    const { observed } = reductionsOf(data.practices);
    const firstName = String(identity?.fullName ?? '').split(' ')[0];
    const phone = useCompact();
    return (
        <Box sx={{ mb: 3, p: { xs: 2.5, md: 3 }, borderRadius: '18px', color: '#fff', position: 'relative', overflow: 'hidden', background: tokens.hero, [COMPACT_SEL]: { mb: 2, p: 2 } }}>
            <Box aria-hidden sx={{ position: 'absolute', right: 24, bottom: -10, fontSize: 96, opacity: 0.14, lineHeight: 1 }}>
                🤝
            </Box>
            <Stack direction={{ xs: 'column', lg: 'row' }} gap={2.5} alignItems={{ lg: 'center' }} sx={{ position: 'relative' }}>
                <Stack direction="row" gap={2} alignItems="center" sx={{ flex: 1, minWidth: 0 }}>
                    <PartnerLogo partner={data.partner as never} size={phone ? 52 : 68} sx={{ boxShadow: '0 0 0 3px rgba(255,255,255,0.45)', flexShrink: 0 }} />
                    <Box sx={{ minWidth: 0 }}>
                        <Typography variant="h5" sx={{ fontWeight: 800, lineHeight: 1.2 }}>
                            {data.preview || !firstName ? data.partner.name : translate('app.portal.hello', { name: firstName })}
                        </Typography>
                        <Typography sx={{ opacity: 0.9, mt: 0.5 }}>
                            {data.preview
                                ? translate('app.portal.subtitle_preview', { organization: data.organization.name })
                                : translate('app.portal.subtitle', { partner: data.partner.name, organization: data.organization.name })}
                        </Typography>
                        <Typography variant="caption" sx={{ opacity: 0.75, display: 'block', mt: 0.25, '&::first-letter': { textTransform: 'uppercase' } }}>
                            {formatDate(new Date(), locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                        </Typography>
                    </Box>
                </Stack>
                <Stack direction="row" gap={1} flexWrap="wrap" sx={{ [COMPACT_SEL]: heroStatsCompactSx }}>
                    <HeroFigure label={translate('app.portal.projects')} value={formatNumber(data.projects.length, locale)} />
                    <HeroFigure label={translate('app.portal.farms')} value={formatNumber(activeFarmCount(data), locale)} />
                    <HeroFigure label={translate('app.portal.reductions')} value={tonnes(observed)} unit="t CO₂e" />
                    <HeroFigure label={translate('app.portal.documents')} value={formatNumber(data.documents.length, locale)} />
                </Stack>
            </Stack>
        </Box>
    );
};

const Home = ({ data }: { data: PortalData }) => {
    const translate = useTranslate();
    const path = usePortalPath();
    const figures = useProjectFigures(data);
    const [openDocument, setOpenDocument] = useState<PortalDocument | null>(null);
    const [openEvent, setOpenEvent] = useState<PortalEvent | null>(null);
    // The livrables the team shares with this partner: about its running projects or about the partner itself.
    const runningProjects = useMemo(() => data.projects.filter((project) => project.status !== 'cancelled').map((project) => String(project.id)), [data.projects]);
    const shared = usePartnerDeliverables(String(data.partner.id), runningProjects);

    const projects = useMemo(
        () => [...data.projects].sort((a, b) => ORDER[a.status] - ORDER[b.status] || (b.start_date ?? '').localeCompare(a.start_date ?? '')),
        [data.projects],
    );
    const upcoming = useMemo(() => {
        const now = Date.now();
        return data.events.filter((event) => Date.parse(event.ends_at) >= now && event.status !== 'cancelled').slice(0, 5);
    }, [data.events]);
    const statuses = (['active', 'planned', 'completed'] as const)
        .map((status) => [status, data.projects.filter((project) => project.status === status).length] as const)
        .filter(([, count]) => count > 0)
        .map(([status, count]) => translate(`app.dashboard.projects_${status}`, { smart_count: count }));

    return (
        <Box>
            <Title title="app.portal.home_title" />
            <Hero data={data} />

            <SectionHeading icon={<ProjectsIcon />} title={translate('app.portal.your_projects')} subtitle={statuses.join(' · ')} />
            {projects.length === 0 ? (
                <Card>
                    <EmptyNote emoji="🚩" text={translate('app.portal.no_projects', { organization: data.organization.name })} />
                </Card>
            ) : (
                <ProjectGrid>
                    {projects.map((project) => {
                        const entry = figures.get(String(project.id));
                        if (!entry) return null;
                        const roles = rolesOf(project);
                        return (
                            <ProjectProgressCard
                                key={project.id}
                                figures={entry}
                                to={path(`/projects/${project.id}`)}
                                extra={
                                    roles.length > 0 ? (
                                        <Box>
                                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 600, mb: 0.5 }}>
                                                {translate('app.portal.your_role')}
                                            </Typography>
                                            <RoleChips roles={roles} />
                                        </Box>
                                    ) : undefined
                                }
                            />
                        );
                    })}
                </ProjectGrid>
            )}

            <Box sx={{ display: 'grid', gap: 2.5, mt: 3, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
                <SectionCard
                    title="app.portal.upcoming"
                    icon={<CalendarIcon />}
                    action={
                        <Button size="small" component={RouterLink} to={path('/calendar')}>
                            {translate('app.portal.open_calendar')}
                        </Button>
                    }
                >
                    {upcoming.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.portal.no_upcoming')}
                        </Typography>
                    ) : (
                        <Stack gap={0.5}>
                            {upcoming.map((event) => (
                                <EventLine key={event.id} event={event} onOpen={() => setOpenEvent(event)} />
                            ))}
                        </Stack>
                    )}
                </SectionCard>
                <SectionCard
                    title="app.portal.recent_documents"
                    icon={<DocumentsIcon />}
                    action={
                        <Button size="small" component={RouterLink} to={path('/documents')}>
                            {translate('app.portal.all_documents')}
                        </Button>
                    }
                >
                    {data.documents.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.portal.no_documents', { organization: data.organization.name })}
                        </Typography>
                    ) : (
                        <Stack gap={0.5}>
                            {data.documents.slice(0, 5).map((document) => (
                                <DocumentLine key={document.id} document={document} onOpen={() => setOpenDocument(document)} />
                            ))}
                        </Stack>
                    )}
                </SectionCard>
            </Box>

            {shared.deliverables.length > 0 && (
                <Box sx={{ mt: 2.5 }}>
                    <SectionCard title="app.deliverables.title" icon={<DeliverablesIcon />} subtitle={translate('app.deliverables.portal_home_hint')}>
                        <PortalDeliverables deliverables={shared.deliverables} />
                    </SectionCard>
                </Box>
            )}

            {openDocument && <DocumentDialog document={openDocument} data={data} onClose={() => setOpenDocument(null)} />}
            {openEvent && <EventDialog event={openEvent} onClose={() => setOpenEvent(null)} />}
        </Box>
    );
};

/** A partner's home: their projects, their next meetings, the latest documents shared with them. */
export const PortalHome = () => <PortalGate>{(data) => <Home data={data} />}</PortalGate>;
