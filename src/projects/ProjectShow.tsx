import type { ReactNode } from 'react';
import { Box, Card, Chip, Stack, Typography } from '@mui/material';
import { DeleteButton, Show, TabbedShowLayout, useLocaleState, useRecordContext, useTranslate } from 'react-admin';
import { COMPACT_SEL, heroStatsCompactSx } from '../compact/compactSx';
import { ShowTabs } from '../compact/SectionTiles';
import { InlineEditSection } from '../common/InlineEditSection';
import { whenUnreadable } from '../common/RecordMissing';
import { Info, InfoGrid, SectionCard } from '../common/SectionCard';
import { DocumentsTab } from '../documents';
import { ProjectDeliverablesPanel } from '../deliverables';
import { DeliverablesIcon } from '../icons';
import { DocumentsIcon, ExternalPartiesIcon, FarmsIcon, NotesIcon, PartnersIcon, PracticesIcon, ProgramIcon, ProjectsIcon } from '../icons';
import { formatCalendarDate, formatMoney, formatNumber, formatPercent } from '../lib/format';
import { ProjectPeople, ProjectStatusChip, projectProducerIds, usePeriodText, type ProjectRecord } from './ProjectCard';
import { ProjectDescriptionInputs, ProjectGeneralInputs, ProjectIncentiveInputs } from './ProjectForm';
import { ProjectFarmsPanel, ProjectPartnersPanel } from './ProjectMembers';
import { takingPart, withdrawnCount } from './participation';
import { countedYears, firstCountedYear, preparationYears } from './period';
import { ProjectPracticesPanel, useProjectFigures } from './ProjectPractices';
import { tint, tokens } from '../theme';
import { VerifierHeroChip, VerifierInput, VerifierLink } from '../externalParties/ProjectVerifier';
import { ProjectExportButton } from '../exports/ProjectExportButton';
import { ProjectCustomFieldsSection } from '../projectFields/ProjectCustomFields';

const ProjectTitle = () => {
    const record = useRecordContext();
    return <span>{record?.name ?? ''}</span>;
};

const Stat = ({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) => (
    <Box sx={{ px: 2, py: 1.25, borderRadius: 3, bgcolor: 'rgba(255,255,255,0.14)', minWidth: 120, [COMPACT_SEL]: { minWidth: 0, px: 1.25, py: 0.875 } }}>
        <Typography variant="caption" sx={{ opacity: 0.85, fontWeight: 600 }} component="div" noWrap>
            {label}
        </Typography>
        <Typography sx={{ fontSize: 20, fontWeight: 800, lineHeight: 1.25, whiteSpace: 'nowrap', [COMPACT_SEL]: { fontSize: 17 } }}>{value}</Typography>
        {hint && (
            // On a phone the tile is half the width: its hint ("4 producteurs · 1 retirée") goes on two lines rather than being cut.
            <Typography variant="caption" component="div" noWrap sx={{ opacity: 0.8, [COMPACT_SEL]: { whiteSpace: 'normal', lineHeight: 1.35 } }}>
                {hint}
            </Typography>
        )}
    </Box>
);

const ProjectHero = () => {
    const project = useRecordContext<ProjectRecord>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const period = usePeriodText();
    const { totals, incentives } = useProjectFigures(project);
    if (!project) return null;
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
                <Stack direction={{ xs: 'column', md: 'row' }} gap={2} sx={{ position: 'relative' }} alignItems={{ md: 'flex-end' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                            {project.code && <Chip label={project.code} size="small" sx={{ bgcolor: tint(tokens.paper, 92), fontWeight: 800 }} />}
                            <Box sx={{ '& .MuiChip-root': { bgcolor: tint(tokens.paper, 92) } }}>
                                <ProjectStatusChip status={project.status} />
                            </Box>
                            {project.verifier_id && <VerifierHeroChip verifierId={project.verifier_id} sx={{ bgcolor: tint(tokens.paper, 92) }} />}
                        </Stack>
                        <Typography variant="h4" sx={{ fontWeight: 800, mt: 1, textShadow: '0 2px 12px rgba(0,0,0,0.25)', [COMPACT_SEL]: { fontSize: 24 } }}>
                            {project.name}
                        </Typography>
                        <Typography sx={{ opacity: 0.9, mt: 0.5, [COMPACT_SEL]: { fontSize: 14 } }}>
                            {period(project.start_date, project.end_date)}
                            {project.reference_year ? ` · ${translate('app.projects.reference_year', { year: project.reference_year })}` : ''}
                            {project.incentives_start_year ? ` · ${translate('app.projects.incentives_from', { year: project.incentives_start_year })}` : ''}
                        </Typography>
                    </Box>
                    <Stack direction="row" gap={1} flexWrap="wrap" sx={{ [COMPACT_SEL]: heroStatsCompactSx }}>
                        <Stat label={translate('app.tabs.partners')} value={(project.partners ?? []).length} />
                        {/* The farms taking part; those that have withdrawn are said beside, and stay listed under "Fermes". */}
                        <Stat
                            label={translate('app.tabs.farms')}
                            value={takingPart(project.farms).length}
                            hint={[
                                // A project without farms yet: no "0 producteur" under the 0.
                                takingPart(project.farms).length > 0 &&
                                    translate('app.projects.producer_count', { smart_count: projectProducerIds(project).length }),
                                withdrawnCount(project.farms) > 0 && translate('app.projects.withdrawn_count', { smart_count: withdrawnCount(project.farms) }),
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        />
                        <Stat
                            label={translate('app.farm_practices.observed_total')}
                            value={`${formatNumber(totals.observed, locale, 0)} t`}
                            hint={
                                totals.estimated > 0
                                    ? `/ ${formatNumber(totals.estimated, locale, 0)} t · ${formatPercent(totals.observed / totals.estimated, locale)}`
                                    : undefined
                            }
                        />
                        {/* What counts; the performance incentives calculated so far wait for their confirmation, said beside. */}
                        <Stat
                            label={translate('app.projects.incentives')}
                            value={formatMoney(incentives.adoption + incentives.performance, locale)}
                            hint={incentives.pending > 0 ? translate('app.performance.pending_short', { amount: formatMoney(incentives.pending, locale) }) : undefined}
                        />
                    </Stack>
                </Stack>
            </Box>
        </Card>
    );
};

const GeneralView = () => {
    const project = useRecordContext<ProjectRecord>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    if (!project) return null;
    return (
        <InfoGrid columns={3}>
            <Info label="resources.projects.fields.name">{project.name}</Info>
            <Info label="resources.projects.fields.code">{project.code}</Info>
            <Info label="resources.projects.fields.status">{translate(`app.project_status.${project.status}`)}</Info>
            <Info label="resources.projects.fields.start_date">{project.start_date ? formatCalendarDate(project.start_date, locale) : null}</Info>
            <Info label="resources.projects.fields.end_date">{project.end_date ? formatCalendarDate(project.end_date, locale) : null}</Info>
            <Info label="resources.projects.fields.reference_year">{project.reference_year}</Info>
        </InfoGrid>
    );
};

const IncentivesView = () => {
    const project = useRecordContext<ProjectRecord>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    if (!project) return null;
    // The years that count: from the first counted year (else the project's start) to its end.
    const counted = countedYears(project);
    const preparation = preparationYears(project);
    const first = firstCountedYear(project);
    const adoption = Number(project.adoption_incentive ?? 0);
    const performance = Number(project.performance_incentive ?? 0);
    return (
        <InfoGrid>
            <Info label="resources.projects.fields.adoption_incentive">
                {project.adoption_incentive != null ? (
                    <>
                        <b>{`${formatMoney(Number(project.adoption_incentive), locale)} ${translate('app.projects.per_year')}`}</b>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.projects.adoption_hint')}
                        </Typography>
                    </>
                ) : null}
            </Info>
            <Info label="resources.projects.fields.performance_incentive">
                {project.performance_incentive != null ? (
                    <>
                        <b>{translate('app.projects.up_to', { amount: formatMoney(Number(project.performance_incentive), locale) })}</b>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.projects.performance_hint')}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.projects.performance_example', { amount: formatMoney(Number(project.performance_incentive) * 0.9, locale) })}
                        </Typography>
                    </>
                ) : null}
            </Info>
            {/* From which year the project counts, and what that adds up to for a farm. */}
            <Info label="app.projects.counted_from" full>
                {first !== null ? (
                    <>
                        <b>{project.incentives_start_year ? first : translate('app.projects.counted_from_start', { year: first })}</b>
                        {counted.length > 0 && (
                            <Typography variant="caption" color="text.secondary" component="p">
                                {translate('app.projects.counted_years', { smart_count: counted.length, first: counted[0], last: counted[counted.length - 1] })}
                                {preparation.length > 0 &&
                                    ` ${translate('app.projects.preparation_years', { smart_count: preparation.length, years: preparation.join(', ') })}`}
                            </Typography>
                        )}
                        {counted.length > 0 && adoption + performance > 0 && (
                            <Typography variant="caption" color="text.secondary" component="p">
                                {translate('app.projects.farm_maximum', {
                                    years: counted.length,
                                    adoption: formatMoney(adoption, locale),
                                    performance: formatMoney(performance, locale),
                                    total: formatMoney(counted.length * adoption + performance, locale),
                                })}
                            </Typography>
                        )}
                    </>
                ) : null}
            </Info>
        </InfoGrid>
    );
};

const DescriptionView = () => {
    const project = useRecordContext<ProjectRecord>();
    if (!project) return null;
    return (
        <Stack gap={1.5}>
            {[project.description, project.notes].map((text, index) =>
                text ? (
                    <Typography key={index} variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                        {text}
                    </Typography>
                ) : null,
            )}
            {!project.description && !project.notes && (
                <Typography variant="body2" color="text.disabled">
                    —
                </Typography>
            )}
        </Stack>
    );
};

const ProjectOverview = () => {
    const project = useRecordContext<ProjectRecord>();
    if (!project) return null;
    return (
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 380px' }, alignItems: 'start' }}>
            <Stack gap={2.5}>
                <InlineEditSection title="app.projects.general" icon={<ProjectsIcon />} view={<GeneralView />} form={<ProjectGeneralInputs />} />
                <InlineEditSection title="app.projects.incentives" icon={<ProgramIcon />} view={<IncentivesView />} form={<ProjectIncentiveInputs />} />
                <InlineEditSection title="resources.projects.fields.description" icon={<NotesIcon />} view={<DescriptionView />} form={<ProjectDescriptionInputs />} fields={['description', 'notes']} />
                {/* The organization's own fields (Paramètres → Champs des projets, src/projectFields); nothing when it has none. */}
                <ProjectCustomFieldsSection />
            </Stack>
            <Stack gap={2.5}>
                <SectionCard title="app.projects.participants" icon={<PartnersIcon />}>
                    <ProjectPeople project={project} size={36} />
                </SectionCard>
                {/* With the participants, though it does not take part: the outside body that verifies the project. */}
                <InlineEditSection
                    title="resources.projects.fields.verifier_id"
                    icon={<ExternalPartiesIcon />}
                    view={<VerifierLink verifierId={project.verifier_id} size={36} />}
                    form={<VerifierInput />}
                    fields={['verifier_id']}
                />
                {/* The project's data in an Excel file, from any export template (src/exports). */}
                <ProjectExportButton projectId={String(project.id)} />
                <DeleteButton
                    mutationMode="pessimistic"
                    redirect="list"
                    confirmTitle="app.projects.delete_title"
                    confirmContent="app.projects.delete_body"
                    label="app.projects.delete"
                    sx={{ alignSelf: 'flex-start' }}
                />
            </Stack>
        </Box>
    );
};

/** The tabs. */
const ProjectTabs = () => {
    const project = useRecordContext<ProjectRecord>();
    if (!project) return null;
    return (
        <TabbedShowLayout tabs={<ShowTabs />} sx={{ p: 0 }} spacing={0}>
            <TabbedShowLayout.Tab label="app.tabs.overview" icon={<ProjectsIcon size={20} />} iconPosition="start">
                <ProjectOverview />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.partners" path="partners" icon={<PartnersIcon size={20} />} iconPosition="start">
                <ProjectPartnersPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.farms" path="farms" icon={<FarmsIcon size={20} />} iconPosition="start">
                <ProjectFarmsPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.practices" path="practices" icon={<PracticesIcon size={20} />} iconPosition="start">
                <ProjectPracticesPanel />
            </TabbedShowLayout.Tab>
            {/* The livrables that concern the project, each with its checklist's progress (src/deliverables). */}
            <TabbedShowLayout.Tab label="app.tabs.deliverables" path="deliverables" icon={<DeliverablesIcon size={20} />} iconPosition="start">
                <ProjectDeliverablesPanel />
            </TabbedShowLayout.Tab>
            {/* The project's own papers (a third-party verification, an agreement…), with any producer, farm or partner they also concern. */}
            <TabbedShowLayout.Tab label="app.tabs.documents" path="documents" icon={<DocumentsIcon size={20} />} iconPosition="start">
                <DocumentsTab of="project" />
            </TabbedShowLayout.Tab>
        </TabbedShowLayout>
    );
};

export const ProjectShow = () => (
    <Show title={<ProjectTitle />} actions={false} component="div" {...whenUnreadable}>
        <ProjectHero />
        <ProjectTabs />
    </Show>
);
