import { useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Box, Card, Chip, IconButton, Stack, Tab, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import LanguageIcon from '@mui/icons-material/Language';
import { Title, useLocaleState, useTranslate } from 'react-admin';
import { Col, DotLabel, Faint, HeadLabel, Meter, PhoneList, PhoneRow, TableFrame, widthOf } from '../common/DataTable';
import { Info, InfoGrid, SectionCard } from '../common/SectionCard';
import { COMPACT_SEL, heroStatsCompactSx } from '../compact/compactSx';
import { ResponsiveTabs } from '../compact/SectionTiles';
import { useCompact } from '../compact/useCompact';
import { DownloadIconButton } from '../documents/FileActions';
import { ENROLLMENT_STATUS_COLORS, PRODUCTION_EMOJI } from '../domain';
import type { FarmPractice } from '../farmPractices/incentives';
import { practiceColumns, PracticeStats, PracticesTable, type PracticeGroup } from '../farmPractices/PracticesTable';
import { DocumentsIcon, FarmsIcon, NotesIcon, PartnersIcon, PracticesIcon, ProjectsIcon } from '../icons';
import { formatMoney, formatNumber, formatPercent } from '../lib/format';
import { takingPart } from '../projects/participation';
import { countedYears } from '../projects/period';
import { websiteHref } from '../partners/PartnerForm';
import { PartnerLogo } from '../partners/PartnerLogo';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { RoleChips, rolesOf } from '../projects/PartnerRoles';
import { ProjectStatusChip, usePeriodText } from '../projects/ProjectCard';
import { tint, tokens } from '../theme';
import {
    DocumentDialog,
    DocumentGrid,
    DocumentLine,
    DocumentTile,
    EmptyNote,
    HeroFigure,
    NotInPortal,
    PortalGate,
    PracticeDialog,
    placeOf,
    reductionsOf,
    useDocumentPlace,
    useProjectFigures,
    useTonnes,
} from './parts';
import { PortalNotes } from './PortalNotes';
import { PortalDeliverables, usePortalDeliverables } from '../deliverables/PortalDeliverables';
import { DeliverablesIcon } from '../icons';
import { usePortalPath, type PortalData, type PortalDocument, type PortalProject } from './portalData';

const TABS = ['overview', 'farms', 'practices', 'deliverables', 'documents'] as const;
type TabKey = (typeof TABS)[number];

/** The documents of a project: its own, those of its farms, and the producers' own (no farm). */
export const projectDocuments = (data: PortalData, project: PortalProject) => {
    const farms = new Set((project.farms ?? []).map((row) => row.farm_id));
    const producers = new Set((project.farms ?? []).map((row) => row.producer_id));
    return data.documents.filter(
        (document) =>
            document.project_id === String(project.id) ||
            (document.farm_id ? farms.has(document.farm_id) : document.producer_id !== null && producers.has(document.producer_id)),
    );
};

const Hero = ({ data, project }: { data: PortalData; project: PortalProject }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const period = usePeriodText();
    const tonnes = useTonnes();
    const figures = useProjectFigures(data).get(String(project.id));
    const practices = data.practices.filter((practice) => practice.project_id === String(project.id));
    const verified = practices.filter((practice) => practice.status === 'verified').length;
    const roles = rolesOf(project);
    return (
        <Card sx={{ mb: 2.5, overflow: 'hidden', border: 0, [COMPACT_SEL]: { mb: 1.5 } }}>
            <Box
                sx={{
                    position: 'relative',
                    color: '#fff',
                    p: { xs: 2.5, md: 3 },
                    [COMPACT_SEL]: { p: 2 },
                    background: 'linear-gradient(120deg, #4a1729 0%, #a63d62 55%, #d98aa5 100%)',
                }}
            >
                <Box aria-hidden sx={{ position: 'absolute', right: 24, top: 8, opacity: 0.16 }}>
                    <ProjectsIcon size={130} />
                </Box>
                <Stack direction={{ xs: 'column', lg: 'row' }} gap={2} sx={{ position: 'relative' }} alignItems={{ lg: 'flex-end' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                            {project.code && <Chip label={project.code} size="small" sx={{ bgcolor: tint(tokens.paper, 92), fontWeight: 800 }} />}
                            <Box sx={{ '& .MuiChip-root': { bgcolor: tint(tokens.paper, 92) } }}>
                                <ProjectStatusChip status={project.status} />
                            </Box>
                        </Stack>
                        <Typography variant="h4" sx={{ fontWeight: 800, mt: 1, textShadow: '0 2px 12px rgba(0,0,0,0.25)', [COMPACT_SEL]: { fontSize: 24 } }}>
                            {project.name}
                        </Typography>
                        <Typography sx={{ opacity: 0.9, mt: 0.5, [COMPACT_SEL]: { fontSize: 14 } }}>
                            {period(project.start_date, project.end_date)}
                            {project.reference_year ? ` · ${translate('app.projects.reference_year', { year: project.reference_year })}` : ''}
                        </Typography>
                        {roles.length > 0 && (
                            <Stack direction="row" gap={0.75} alignItems="center" flexWrap="wrap" sx={{ mt: 1.25 }}>
                                <Typography variant="caption" sx={{ opacity: 0.85, fontWeight: 700 }}>
                                    {translate('app.portal.your_role')}
                                </Typography>
                                <Box sx={{ '& .MuiChip-root': { bgcolor: tint(tokens.paper, 92), borderColor: 'transparent' } }}>
                                    <RoleChips roles={roles} />
                                </Box>
                            </Stack>
                        )}
                    </Box>
                    <Stack direction="row" gap={1} flexWrap="wrap" sx={{ [COMPACT_SEL]: heroStatsCompactSx }}>
                        <HeroFigure
                            label={translate('app.portal.farms')}
                            value={formatNumber(figures?.farms.length ?? 0, locale)}
                            // A project without farms yet: no "0 producteur" under the 0.
                            hint={figures?.farms.length ? translate('app.projects.producer_count', { smart_count: figures.producers }) : undefined}
                        />
                        <HeroFigure
                            label={translate('app.portal.reductions')}
                            short={translate('app.farm.reductions_short')}
                            value={tonnes(figures?.observed ?? 0)}
                            unit="t CO₂e"
                            hint={
                                figures && figures.estimated > 0
                                    ? translate('app.portal.of_estimated', { share: formatPercent(figures.observed / figures.estimated, locale), estimated: tonnes(figures.estimated) })
                                    : undefined
                            }
                        />
                        <HeroFigure
                            label={translate('app.portal.practices')}
                            value={formatNumber(practices.length, locale)}
                            hint={translate('app.portal.verified', { smart_count: verified })}
                        />
                    </Stack>
                </Stack>
            </Box>
        </Card>
    );
};

const Overview = ({ data, project }: { data: PortalData; project: PortalProject }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const period = usePeriodText();
    return (
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 380px' }, alignItems: 'start' }}>
            <Stack gap={2.5}>
                <SectionCard title="app.portal.about_project" icon={<NotesIcon />}>
                    {project.description ? (
                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                            {project.description}
                        </Typography>
                    ) : (
                        <Typography variant="body2" color="text.disabled">
                            —
                        </Typography>
                    )}
                </SectionCard>
                <SectionCard title="app.portal.key_facts" icon={<ProjectsIcon />}>
                    <InfoGrid columns={3}>
                        <Info label="resources.projects.fields.status">{translate(`app.project_status.${project.status}`)}</Info>
                        <Info label="app.portal.period">{period(project.start_date, project.end_date)}</Info>
                        <Info label="resources.projects.fields.reference_year">{project.reference_year}</Info>
                        <Info label="resources.projects.fields.adoption_incentive">
                            {project.adoption_incentive != null
                                ? `${formatMoney(Number(project.adoption_incentive), locale)} ${translate('app.projects.per_year')}`
                                : null}
                        </Info>
                        <Info label="resources.projects.fields.performance_incentive">
                            {project.performance_incentive != null ? formatMoney(Number(project.performance_incentive), locale) : null}
                        </Info>
                        <Info label="app.portal.farms">{formatNumber(takingPart(project.farms).length, locale)}</Info>
                    </InfoGrid>
                </SectionCard>
                <PortalNotes projectId={String(project.id)} />
            </Stack>
            <SectionCard title="app.portal.project_partners" icon={<PartnersIcon />}>
                <Stack gap={1.5}>
                    {project.partners.map((row) => (
                        <Stack key={row.id} direction="row" gap={1.25} alignItems="center">
                            <PartnerLogo partner={row.partner as never} size={40} />
                            <Box sx={{ minWidth: 0, flex: 1 }}>
                                <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                                    {row.partner.name}
                                    {row.partner_id === data.partner.id && (
                                        <Box component="span" sx={{ color: 'text.secondary', fontWeight: 500 }}>
                                            {` · ${translate('app.portal.you')}`}
                                        </Box>
                                    )}
                                </Typography>
                                <Box sx={{ mt: 0.25 }}>
                                    <RoleChips roles={row.roles} />
                                </Box>
                            </Box>
                            {row.partner.website && (
                                <IconButton size="small" component="a" href={websiteHref(row.partner.website)} target="_blank" rel="noreferrer" aria-label={row.partner.website}>
                                    <LanguageIcon fontSize="small" />
                                </IconButton>
                            )}
                        </Stack>
                    ))}
                </Stack>
            </SectionCard>
        </Box>
    );
};

// Fits 1280 px with the menu open.
const W = { place: { xs: 200, xl: 240 }, status: { xs: 110, xl: 128 }, practices: { xs: 88, xl: 100 }, progress: { xs: 150, xl: 180 }, open: 44 };

const FarmsTable = ({ data, project }: { data: PortalData; project: PortalProject }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const navigate = useNavigate();
    const path = usePortalPath();
    const tonnes = useTonnes();
    const farms = useMemo(() => new Map(data.farms.map((farm) => [String(farm.id), farm])), [data.farms]);
    const rows = [...(project.farms ?? [])].sort((a, b) => Number(a.status === 'withdrawn') - Number(b.status === 'withdrawn') || (a.farm?.name ?? '').localeCompare(b.farm?.name ?? ''));
    const widths = [W.place, W.status, W.practices, W.progress, W.open];
    if (rows.length === 0) return <EmptyNote emoji="🏡" text={translate('app.portal.no_farms')} />;
    if (phone) {
        return (
            <PhoneList>
                {rows.map((row) => {
                    const farm = farms.get(row.farm_id);
                    const practices = data.practices.filter((practice) => practice.project_id === String(project.id) && practice.farm_id === row.farm_id);
                    const { observed, estimated } = reductionsOf(practices);
                    return (
                        <Box key={row.id} sx={{ opacity: row.status === 'withdrawn' ? 0.6 : 1 }}>
                            <PhoneRow
                                onClick={() => navigate(path(`/farms/${row.farm_id}`))}
                                main={
                                    <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                                        {row.producer && <ProducerAvatar producer={row.producer as never} size={34} />}
                                        <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ fontWeight: 700, fontSize: 15 }} noWrap>
                                                {row.farm?.name}
                                            </Typography>
                                            <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>
                                                {[row.producer?.display_name, placeOf(farm)].filter(Boolean).join(' · ')}
                                            </Typography>
                                        </Box>
                                    </Stack>
                                }
                                details={
                                    <>
                                        <DotLabel color={ENROLLMENT_STATUS_COLORS[row.status]} label={translate(`app.enrollment_status.${row.status}`)} />
                                        {practices.length > 0 && <span>{translate('app.tracking.organized.practices_count', { smart_count: practices.length })}</span>}
                                        {estimated > 0 && (
                                            <Box sx={{ flexBasis: '100%', fontSize: 13 }}>
                                                <Meter value={observed} total={estimated} format={tonnes} label={translate('app.tracking.organized.observed_vs_estimated')} />
                                            </Box>
                                        )}
                                    </>
                                }
                                end={<ArrowForwardRoundedIcon fontSize="small" sx={{ color: 'text.disabled', mt: 1 }} />}
                            />
                        </Box>
                    );
                })}
            </PhoneList>
        );
    }
    return (
        <TableFrame minWidth={widthOf(widths) + 220}>
            <colgroup>
                <Col />
                {widths.map((width, index) => (
                    <Col key={index} width={width} />
                ))}
            </colgroup>
            <TableHead>
                <TableRow>
                    <TableCell className="pinned">
                        <HeadLabel label={translate('app.portal.farm')} />
                    </TableCell>
                    <TableCell>
                        <HeadLabel label={translate('app.portal.place')} />
                    </TableCell>
                    <TableCell>
                        <HeadLabel label={translate('app.portal.enrollment')} />
                    </TableCell>
                    <TableCell className="num">
                        <HeadLabel label={translate('app.portal.practices')} />
                    </TableCell>
                    <TableCell className="num">
                        <HeadLabel label={translate('app.portal.reductions')} unit="t CO₂e" />
                    </TableCell>
                    <TableCell />
                </TableRow>
            </TableHead>
            <TableBody>
                {rows.map((row) => {
                    const farm = farms.get(row.farm_id);
                    const practices = data.practices.filter((practice) => practice.project_id === String(project.id) && practice.farm_id === row.farm_id);
                    const { observed, estimated } = reductionsOf(practices);
                    const to = path(`/farms/${row.farm_id}`);
                    return (
                        <TableRow
                            key={row.id}
                            onClick={() => navigate(to)}
                            sx={{ cursor: 'pointer', bgcolor: 'background.paper', '&:hover': { bgcolor: tokens.surface }, '& > td > *': row.status === 'withdrawn' ? { opacity: 0.6 } : undefined }}
                        >
                            <TableCell className="pinned">
                                <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                                    {row.producer && <ProducerAvatar producer={row.producer as never} size={32} />}
                                    <Box sx={{ minWidth: 0 }}>
                                        <Box sx={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.farm?.name}</Box>
                                        <Box sx={{ fontSize: 12.5, color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {[row.producer?.display_name, (farm?.production_types ?? []).map((code) => PRODUCTION_EMOJI[code]).join(' ')]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </Box>
                                    </Box>
                                </Stack>
                            </TableCell>
                            <TableCell>{placeOf(farm) || <Faint />}</TableCell>
                            <TableCell>
                                <DotLabel color={ENROLLMENT_STATUS_COLORS[row.status]} label={translate(`app.enrollment_status.${row.status}`)} />
                            </TableCell>
                            <TableCell className="num">{practices.length || <Faint />}</TableCell>
                            <TableCell>
                                {estimated > 0 ? (
                                    <Meter value={observed} total={estimated} format={tonnes} label={translate('app.tracking.organized.observed_vs_estimated')} />
                                ) : (
                                    <Box sx={{ textAlign: 'right' }}>
                                        <Faint />
                                    </Box>
                                )}
                            </TableCell>
                            <TableCell sx={{ px: '4px !important', textAlign: 'center' }}>
                                <IconButton size="small" component={RouterLink} to={to} aria-label={`${translate('app.portal.open_farm')} ${row.farm?.name ?? ''}`} onClick={(event) => event.stopPropagation()}>
                                    <ArrowForwardRoundedIcon fontSize="small" />
                                </IconButton>
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </TableFrame>
    );
};

/** The practices of some farms, grouped by farm, read only. */
export const PortalPractices = ({
    data,
    practices,
    years,
    linkFarms = true,
}: {
    data: PortalData;
    practices: FarmPractice[];
    years: number[];
    /** False on the farm's own page: no arrow to the page one is on. */
    linkFarms?: boolean;
}) => {
    const translate = useTranslate();
    const path = usePortalPath();
    const [open, setOpen] = useState<FarmPractice | null>(null);
    const producers = useMemo(() => new Map(data.producers.map((producer) => [producer.id, producer.display_name])), [data.producers]);
    const projects = useMemo(() => new Map(data.projects.map((project) => [String(project.id), project])), [data.projects]);
    const groups: PracticeGroup[] = useMemo(() => {
        const byGroup = new Map<string, FarmPractice[]>();
        for (const practice of practices) {
            const key = `${practice.farm_id}:${practice.project_id ?? ''}`;
            byGroup.set(key, [...(byGroup.get(key) ?? []), practice]);
        }
        return [...byGroup.entries()]
            .map(([key, rows]) => {
                const project = rows[0].project_id ? projects.get(rows[0].project_id) : undefined;
                return {
                    id: key,
                    title: rows[0].farm?.name ?? '',
                    subtitle: [producers.get(rows[0].producer_id), project && new Set(practices.map((row) => row.project_id)).size > 1 ? project.code || project.name : null]
                        .filter(Boolean)
                        .join(' · ') || undefined,
                    to: linkFarms ? path(`/farms/${rows[0].farm_id}`) : undefined,
                    toLabel: translate('app.portal.open_farm'),
                    practices: rows,
                    project: project ?? null,
                };
            })
            .sort((a, b) => a.title.localeCompare(b.title));
    }, [practices, producers, projects, path, translate, linkFarms]);
    if (practices.length === 0) return <EmptyNote emoji="🌱" text={translate('app.portal.no_practices')} />;
    return (
        <Stack gap={2.5}>
            <PracticeStats groups={groups} />
            <PracticesTable groups={groups} years={years.length > 0 ? years : practiceColumns(practices)} onOpen={setOpen} />
            {open && <PracticeDialog practice={open} onClose={() => setOpen(null)} />}
        </Stack>
    );
};

export const PortalDocumentGrid = ({ data, documents, empty }: { data: PortalData; documents: PortalDocument[]; empty: ReactNode }) => {
    const placeOfDocument = useDocumentPlace(data);
    const [open, setOpen] = useState<PortalDocument | null>(null);
    const phone = useCompact();
    if (documents.length === 0) return <>{empty}</>;
    // A phone: one line each, the download one tap away; a tap on the line shows the document.
    if (phone) {
        return (
            <>
                <PhoneList>
                    {documents.map((document) => (
                        <PhoneRow
                            key={document.id}
                            onClick={() => setOpen(document)}
                            main={<DocumentLine document={document} place={placeOfDocument(document)} />}
                            end={<DownloadIconButton document={document} />}
                        />
                    ))}
                </PhoneList>
                {open && <DocumentDialog document={open} data={data} onClose={() => setOpen(null)} />}
            </>
        );
    }
    return (
        <>
            <DocumentGrid>
                {documents.map((document) => (
                    <DocumentTile key={document.id} document={document} place={placeOfDocument(document)} onOpen={() => setOpen(document)} />
                ))}
            </DocumentGrid>
            {open && <DocumentDialog document={open} data={data} onClose={() => setOpen(null)} />}
        </>
    );
};

const ProjectPage = ({ data, projectId }: { data: PortalData; projectId: string }) => {
    const translate = useTranslate();
    const [params, setParams] = useSearchParams();
    // The deliverables the team marked "Visible aux partenaires": their tab shows only when there are some.
    const shared = usePortalDeliverables(projectId);
    const project = data.projects.find((item) => String(item.id) === projectId);
    if (!project) return <NotInPortal text={translate('app.portal.project_missing')} />;

    const asked: TabKey = TABS.includes(params.get('tab') as TabKey) ? (params.get('tab') as TabKey) : 'overview';
    const hasDeliverables = shared.deliverables.length > 0 || (shared.isPending && asked === 'deliverables');
    const tab: TabKey = asked === 'deliverables' && !hasDeliverables ? 'overview' : asked;
    const setTab = (next: TabKey) =>
        setParams(
            (current) => {
                const updated = new URLSearchParams(current);
                if (next === 'overview') updated.delete('tab');
                else updated.set('tab', next);
                return updated;
            },
            { replace: true },
        );
    const practices = data.practices.filter((practice) => practice.project_id === projectId);
    const documents = projectDocuments(data, project);
    // The farms taking part, as in the banner; one that has withdrawn stays in the list, last and dimmed.
    const farmCount = takingPart(project.farms).length;
    const icon = (node: ReactNode) => <Box sx={{ display: 'flex', mr: 0.75 }}>{node}</Box>;

    return (
        <Box>
            <Title title={project.name} />
            <Hero data={data} project={project} />
            <ResponsiveTabs
                value={tab}
                onChange={(value) => setTab(value as TabKey)}
                tiles={[
                    { value: 'overview', label: translate('app.portal.tab_overview'), icon: <ProjectsIcon size={20} /> },
                    { value: 'farms', label: translate('app.portal.farms'), icon: <FarmsIcon size={20} />, count: farmCount },
                    { value: 'practices', label: translate('app.portal.practices'), icon: <PracticesIcon size={20} />, count: practices.length },
                    ...(hasDeliverables
                        ? [{ value: 'deliverables', label: translate('app.deliverables.title'), icon: <DeliverablesIcon size={20} />, count: shared.deliverables.length }]
                        : []),
                    { value: 'documents', label: translate('app.portal.documents'), icon: <DocumentsIcon size={20} />, count: documents.length },
                ]}
                variant="scrollable"
                scrollButtons="auto"
                allowScrollButtonsMobile
                sx={{ mb: 2, borderBottom: `1px solid ${tokens.divider}` }}
            >
                <Tab value="overview" iconPosition="start" icon={icon(<ProjectsIcon size={20} />)} label={translate('app.portal.tab_overview')} />
                <Tab value="farms" iconPosition="start" icon={icon(<FarmsIcon size={20} />)} label={`${translate('app.portal.farms')} (${farmCount})`} />
                <Tab value="practices" iconPosition="start" icon={icon(<PracticesIcon size={20} />)} label={`${translate('app.portal.practices')} (${practices.length})`} />
                {hasDeliverables && (
                    <Tab
                        value="deliverables"
                        iconPosition="start"
                        icon={icon(<DeliverablesIcon size={20} />)}
                        label={`${translate('app.deliverables.title')} (${shared.deliverables.length})`}
                    />
                )}
                <Tab value="documents" iconPosition="start" icon={icon(<DocumentsIcon size={20} />)} label={`${translate('app.portal.documents')} (${documents.length})`} />
            </ResponsiveTabs>
            {tab === 'overview' && <Overview data={data} project={project} />}
            {tab === 'farms' && (
                <SectionCard title="app.portal.farms" icon={<FarmsIcon />} subtitle={translate('app.portal.farms_hint')}>
                    <FarmsTable data={data} project={project} />
                </SectionCard>
            )}
            {tab === 'practices' && (
                <SectionCard title="app.portal.practices" icon={<PracticesIcon />} subtitle={translate('app.portal.practices_hint')}>
                    <PortalPractices data={data} practices={practices} years={countedYears(project)} />
                </SectionCard>
            )}
            {tab === 'deliverables' && (
                <SectionCard title="app.deliverables.title" icon={<DeliverablesIcon />} subtitle={translate('app.deliverables.portal_hint')}>
                    <PortalDeliverables deliverables={shared.deliverables} hide={`project:${projectId}`} />
                </SectionCard>
            )}
            {tab === 'documents' && (
                <SectionCard title="app.portal.documents" icon={<DocumentsIcon />} subtitle={translate('app.portal.documents_hint', { organization: data.organization.name })}>
                    <PortalDocumentGrid
                        data={data}
                        documents={documents}
                        empty={<EmptyNote emoji="🗂️" text={translate('app.portal.no_project_documents', { organization: data.organization.name })} />}
                    />
                </SectionCard>
            )}
        </Box>
    );
};

/** One of the partner's projects: what it is, its farms, their practices, the documents shared about it. */
export const PortalProjectPage = () => {
    const { projectId = '' } = useParams();
    return <PortalGate>{(data) => <ProjectPage data={data} projectId={projectId} />}</PortalGate>;
};
