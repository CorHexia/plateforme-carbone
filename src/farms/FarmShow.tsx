import { Box, Card, Chip, Stack, Typography } from '@mui/material';
import {
    DeleteButton,
    Show,
    TabbedShowLayout,
    useGetList,
    useGetOne,
    useLocaleState,
    useRecordContext,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { Link } from 'react-router-dom';
import { countryName } from '../address/countries';
import { COMPACT_SEL, heroRowSx, heroStatsSx, heroTextSx } from '../compact/compactSx';
import { ShowTabs } from '../compact/SectionTiles';
import { useCompact } from '../compact/useCompact';
import { InlineEditSection } from '../common/InlineEditSection';
import { whenUnreadable } from '../common/RecordMissing';
import { Info, InfoGrid, SectionCard } from '../common/SectionCard';
import { LatestDocumentsCard, PhotoCarousel, DocumentsTab } from '../documents';
import { useSignedUrl } from '../documents/storage';
import { PRODUCTION_EMOJI } from '../domain';
import { EstimatesTable } from '../estimates/EstimatesTable';
import { FarmPracticesPanel } from '../farmPractices';
import type { FarmPractice } from '../farmPractices/incentives';
import { NewEstimateButton } from '../estimates/NewEstimateButton';
import {
    ClimateIcon,
    DeliverablesIcon,
    DocumentsIcon,
    EmissionsIcon,
    FarmsIcon,
    IdentityIcon,
    InputsIcon,
    LivestockIcon,
    LocationIcon,
    NotesIcon,
    PracticesIcon,
    ProgramIcon,
} from '../icons';
import { RecordDeliverablesTab } from '../deliverables';
import { formatNumber } from '../lib/format';
import { FarmInputsPanel, LivestockPanel } from '../livestock';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { FarmProgramPanel } from '../program';
import { farmCarbon, tonnesDigits, type CarbonAssessment } from '../program/farmCarbon';
import { intensityUnit } from '../program/intensity';
import { useFarmProjects } from '../program/useFarmProjects';
import { takingPart } from '../projects/participation';
import { FarmOwnerCard } from './FarmHandovers';
import { FarmClimateInputs, FarmGeneralInputs, FarmLocationInputs, FarmNotesInputs } from './FarmForm';
import { tint, tokens } from '../theme';

type Farm = RaRecord & {
    organization_id: string;
    producer_id: string;
    name: string;
    production_types: (keyof typeof PRODUCTION_EMOJI)[] | null;
    total_area_ha: number | null;
    city: string | null;
    region: string | null;
    average_temperature_c: number | null;
    cooperative: string | null;
};

/** French farm names often start with "Ferme"; the default title would say it twice. */
const FarmTitle = () => {
    const record = useRecordContext();
    return <span>{record?.name ?? ''}</span>;
};

const Stat = ({ label, value, unit }: { label: string; value: string; unit?: string }) => (
    <Box sx={{ px: 2, py: 1.25, borderRadius: 3, bgcolor: 'rgba(255,255,255,0.14)', minWidth: 120, [COMPACT_SEL]: { minWidth: 0, px: 1.25, py: 0.875 } }}>
        <Typography variant="caption" component="div" noWrap sx={{ opacity: 0.85, fontWeight: 600 }}>
            {label}
        </Typography>
        <Typography sx={{ fontSize: 20, fontWeight: 800, lineHeight: 1.25, whiteSpace: 'nowrap', [COMPACT_SEL]: { fontSize: 17 } }}>
            {value}
            {unit && (
                // A phone: three figures share the width, so the unit goes under its number.
                <Box component="span" sx={{ fontSize: 12, fontWeight: 600, ml: 0.5, opacity: 0.85, [COMPACT_SEL]: { display: 'block', ml: 0, fontSize: 11, lineHeight: 1.3, whiteSpace: 'normal' } }}>
                    {unit}
                </Box>
            )}
        </Typography>
    </Box>
);

const FarmHero = () => {
    const farm = useRecordContext<Farm>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { data: producer } = useGetOne('producers', { id: farm?.producer_id ?? '' }, { enabled: Boolean(farm) });
    const { data: cover = [] } = useGetList(
        'documents',
        { filter: { farm_id: farm?.id, file_kind: 'image' }, pagination: { page: 1, perPage: 1 }, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: Boolean(farm) },
    );
    // The farm's carbon numbers, from the lists its Programme and Pratiques tabs read (the same requests: asked once).
    const { data: assessments = [] } = useGetList<CarbonAssessment & RaRecord>(
        'farm_carbon_assessments',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 200 }, sort: { field: 'year', order: 'ASC' } },
        { enabled: Boolean(farm) },
    );
    const { data: practices = [] } = useGetList<FarmPractice>(
        'farm_practices',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 500 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(farm) },
    );
    const { enrollments } = useFarmProjects(farm?.id);
    const { data: coverUrl } = useSignedUrl(cover[0]?.file_path);
    const phone = useCompact();
    if (!farm) return null;

    // What the program follows of the farm: the emissions it starts from, how much that is per kg produced, and
    // what its practices have reduced since (the partner's page of the farm shows the same). A farm the program
    // does not follow yet (no project, no bilan, no practice) has no figure to show: its banner keeps to its name.
    const carbon = farmCarbon(farm.production_types, assessments, practices);
    const followed = takingPart(enrollments).length > 0 || assessments.length > 0 || practices.length > 0;
    const { reference, intensity, reductions } = carbon;

    return (
        <Card sx={{ mb: 2.5, overflow: 'hidden', border: 0, [COMPACT_SEL]: { mb: 1.5 } }}>
            <Box
                sx={{
                    position: 'relative',
                    color: '#fff',
                    p: { xs: 2.5, md: 3 },
                    minHeight: 190,
                    [COMPACT_SEL]: { p: 2, minHeight: 0 },
                    display: 'flex',
                    alignItems: 'flex-end',
                    background: coverUrl
                        ? `linear-gradient(180deg, rgba(14, 28, 17, 0.15) 0%, rgba(14, 28, 17, 0.82) 100%), url("${coverUrl}") center / cover`
                        : 'linear-gradient(120deg, #3b2412 0%, #8a4a1e 48%, #c9833b 100%)',
                }}
            >
                {!coverUrl && (
                    <Box aria-hidden sx={{ position: 'absolute', right: 28, top: 10, fontSize: 96, opacity: 0.18, lineHeight: 1, [COMPACT_SEL]: { fontSize: 56, right: 12 } }}>
                        🏡
                    </Box>
                )}
                <Stack
                    direction={{ xs: 'column', md: 'row' }}
                    gap={2}
                    sx={{ width: '100%', position: 'relative', ...heroRowSx }}
                    alignItems={{ md: 'flex-end' }}
                >
                    <Box sx={heroTextSx}>
                        <Typography variant="h4" sx={{ fontWeight: 800, textShadow: '0 2px 12px rgba(0,0,0,0.35)', [COMPACT_SEL]: { fontSize: 24, pr: 6 } }}>
                            {farm.name}
                        </Typography>
                        <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 1.25, [COMPACT_SEL]: { mt: 1, '& .MuiChip-root': { height: 28 } } }}>
                            {producer && (
                                <Chip
                                    component={Link}
                                    to={`/producers/${producer.id}/show/farms`}
                                    clickable
                                    avatar={<ProducerAvatar producer={producer as never} size={24} />}
                                    label={producer.display_name}
                                    sx={{ bgcolor: tint(tokens.paper, 92), color: 'text.primary', fontWeight: 700 }}
                                />
                            )}
                            {(farm.production_types ?? []).map((code) => (
                                <Chip
                                    key={code}
                                    label={`${PRODUCTION_EMOJI[code] ?? ''} ${translate(`app.production_type.${code}`)}`}
                                    sx={{ bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', backdropFilter: 'blur(4px)' }}
                                />
                            ))}
                            {(farm.city || farm.region) && (
                                <Chip
                                    label={`📍 ${[farm.city, farm.region].filter(Boolean).join(', ')}`}
                                    sx={{ bgcolor: 'rgba(255,255,255,0.18)', color: '#fff' }}
                                />
                            )}
                            {farm.cooperative && (
                                <Chip label={`🤝 ${farm.cooperative}`} sx={{ bgcolor: 'rgba(255,255,255,0.18)', color: '#fff' }} />
                            )}
                            {farm.total_area_ha != null && (
                                <Chip
                                    label={`${formatNumber(Number(farm.total_area_ha), locale, 1)} ha`}
                                    title={translate('resources.farms.fields.total_area_ha')}
                                    sx={{ bgcolor: 'rgba(255,255,255,0.18)', color: '#fff' }}
                                />
                            )}
                        </Stack>
                    </Box>
                    {followed && (
                        <Stack direction="row" gap={1} flexWrap="wrap" className="farm-carbon" sx={heroStatsSx}>
                            <Stat
                                label={
                                    reference
                                        ? translate(phone ? 'app.farm.reference_short_of' : 'app.farm.reference_of', { year: reference.year })
                                        : translate(phone ? 'app.farm.reference_short' : 'app.farm.reference')
                                }
                                value={reference?.total != null ? formatNumber(reference.total, locale) : '—'}
                                unit={reference?.total != null ? 't CO₂e' : undefined}
                            />
                            <Stat
                                label={translate('app.farm.intensity')}
                                value={intensity ? formatNumber(intensity.value, locale, 2) : '—'}
                                unit={intensity ? translate(intensityUnit(intensity.kind)) : undefined}
                            />
                            <Stat
                                label={translate(phone ? 'app.farm.reductions_short' : 'app.farm.reductions')}
                                value={reductions ? formatNumber(reductions.observed, locale, tonnesDigits(reductions.observed)) : '—'}
                                unit={reductions ? 't CO₂e' : undefined}
                            />
                        </Stack>
                    )}
                </Stack>
            </Box>
        </Card>
    );
};

const GeneralView = () => {
    const farm = useRecordContext<Farm>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    if (!farm) return null;
    return (
        <InfoGrid>
            <Info label="resources.farms.fields.name">{farm.name}</Info>
            <Info label="resources.farms.fields.total_area_ha">
                {farm.total_area_ha != null ? `${formatNumber(Number(farm.total_area_ha), locale, 2)} ha` : null}
            </Info>
            <Info label="resources.farms.fields.production_types" full>
                {(farm.production_types ?? []).length > 0 ? (
                    <Stack direction="row" gap={0.75} flexWrap="wrap">
                        {(farm.production_types ?? []).map((code) => (
                            <Chip key={code} size="small" variant="outlined" label={`${PRODUCTION_EMOJI[code] ?? ''} ${translate(`app.production_type.${code}`)}`} />
                        ))}
                    </Stack>
                ) : null}
            </Info>
        </InfoGrid>
    );
};

const LocationView = () => {
    const farm = useRecordContext();
    const [locale] = useLocaleState();
    if (!farm) return null;
    const hasPoint = farm.latitude != null && farm.longitude != null;
    return (
        <InfoGrid>
            <Info label="resources.farms.fields.address_line1" full>
                {[farm.address_line1, [farm.postal_code, farm.city].filter(Boolean).join(' '), farm.region]
                    .filter(Boolean)
                    .join(', ') || null}
            </Info>
            <Info label="resources.farms.fields.country_code">
                {countryName(farm.country_code, locale) || null}
            </Info>
            <Info label="app.farm.coordinates">
                {hasPoint ? (
                    <Box
                        component="a"
                        href={`https://www.openstreetmap.org/?mlat=${farm.latitude}&mlon=${farm.longitude}#map=14/${farm.latitude}/${farm.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        sx={{ color: 'primary.main', fontWeight: 600 }}
                    >
                        {farm.latitude}, {farm.longitude} ↗
                    </Box>
                ) : null}
            </Info>
        </InfoGrid>
    );
};

const ClimateView = () => {
    const farm = useRecordContext<Farm>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    if (!farm) return null;
    return (
        <InfoGrid>
            <Info label="resources.farms.fields.average_temperature_c">
                {farm.average_temperature_c != null ? (
                    `${formatNumber(Number(farm.average_temperature_c), locale, 1)} °C`
                ) : (
                    <Box component="span" sx={{ color: 'text.secondary' }}>
                        {translate('app.farm.temperature_missing')}
                    </Box>
                )}
            </Info>
        </InfoGrid>
    );
};

const NotesView = () => {
    const farm = useRecordContext();
    return farm?.notes ? (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
            {farm.notes}
        </Typography>
    ) : (
        <Typography variant="body2" color="text.disabled">
            —
        </Typography>
    );
};

const FarmProfile = () => {
    const farm = useRecordContext<Farm>();
    if (!farm) return null;
    return (
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 360px' }, alignItems: 'start' }}>
            <Stack gap={2.5}>
                <PhotoCarousel
                    filter={{ farm_id: String(farm.id) }}
                    upload={{ producerId: farm.producer_id, organizationId: farm.organization_id, farmId: String(farm.id) }}
                />
                <InlineEditSection title="app.farm.general" icon={<IdentityIcon tone="farms" />} view={<GeneralView />} form={<FarmGeneralInputs />} />
                <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                    <InlineEditSection title="app.sections.location" icon={<LocationIcon />} view={<LocationView />} form={<FarmLocationInputs />} />
                    <InlineEditSection title="app.farm.climate" icon={<ClimateIcon />} view={<ClimateView />} form={<FarmClimateInputs />} />
                </Box>
                <InlineEditSection title="app.sections.notes" icon={<NotesIcon />} view={<NotesView />} form={<FarmNotesInputs />} fields={['notes']} />
            </Stack>
            <Stack gap={2.5}>
                <FarmOwnerCard />
                <LatestDocumentsCard filter={{ farm_id: String(farm.id) }} documentsPath={`/farms/${farm.id}/show/documents`} />
                <DeleteButton
                    mutationMode="pessimistic"
                    redirect={() => `/producers/${farm.producer_id}/show/farms`}
                    confirmTitle="app.farm.delete_title"
                    confirmContent="app.farm.delete_body"
                    label="app.farm.delete"
                    sx={{ alignSelf: 'flex-start' }}
                />
            </Stack>
        </Box>
    );
};

const EstimatesPanel = () => {
    const translate = useTranslate();
    return (
        <SectionCard title="app.tabs.estimates" icon={<EmissionsIcon />} subtitle={translate('app.estimate.panel_hint')} action={<NewEstimateButton />}>
            <EstimatesTable target="farm_id" />
        </SectionCard>
    );
};

const tabSx = { '& .MuiTab-root': { gap: 0.25 } };

/**
 * As in the workbook, a farm's reduction practices are only followed once its
 * "Pratiques de réduction" answer is yes or pending (asked in the Programme
 * tab); a farm that already has practices keeps the tab.
 */
const FarmTabs = () => {
    const farm = useRecordContext<Farm & { reduction_practices: string | null }>();
    const { total: practiceCount = 0 } = useGetList(
        'farm_practices',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 1 } },
        { enabled: Boolean(farm) },
    );
    const showsPractices = farm?.reduction_practices === 'yes' || farm?.reduction_practices === 'pending' || practiceCount > 0;
    return (
        <TabbedShowLayout tabs={<ShowTabs />} sx={{ p: 0, ...tabSx }} spacing={0}>
            <TabbedShowLayout.Tab label="app.tabs.profile" icon={<FarmsIcon size={20} />} iconPosition="start">
                <FarmProfile />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.program" path="program" icon={<ProgramIcon size={20} />} iconPosition="start">
                <FarmProgramPanel />
            </TabbedShowLayout.Tab>
            {/* The livrables about this farm (src/deliverables). */}
            <TabbedShowLayout.Tab label="app.tabs.deliverables" path="deliverables" icon={<DeliverablesIcon size={20} />} iconPosition="start">
                <RecordDeliverablesTab kind="farm" />
            </TabbedShowLayout.Tab>
            {showsPractices && (
                <TabbedShowLayout.Tab label="app.tabs.practices" path="practices" icon={<PracticesIcon size={20} />} iconPosition="start">
                    <FarmPracticesPanel />
                </TabbedShowLayout.Tab>
            )}
            <TabbedShowLayout.Tab label="app.tabs.livestock" path="livestock" icon={<LivestockIcon size={20} />} iconPosition="start">
                <LivestockPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.inputs" path="inputs" icon={<InputsIcon size={20} />} iconPosition="start">
                <FarmInputsPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.estimates" path="estimates" icon={<EmissionsIcon size={20} />} iconPosition="start">
                <EstimatesPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.documents" path="documents" icon={<DocumentsIcon size={20} />} iconPosition="start">
                <DocumentsTab of="farm" />
            </TabbedShowLayout.Tab>
        </TabbedShowLayout>
    );
};

export const FarmShow = () => (
    <Show title={<FarmTitle />} actions={false} component="div" {...whenUnreadable}>
        <FarmHero />
        <FarmTabs />
    </Show>
);
