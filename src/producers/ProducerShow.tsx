import type { ReactNode } from 'react';
import { Box, Card, CardActionArea, Chip, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import BusinessIcon from '@mui/icons-material/Business';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import PersonIcon from '@mui/icons-material/Person';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import { useNavigate } from 'react-router-dom';
import {
    CreateButton,
    Show,
    TabbedShowLayout,
    useGetList,
    useLocaleState,
    useRecordContext,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { countryName } from '../address/countries';
import { COMPACT_SEL, heroRowSx, heroStatsSx, heroTextSx } from '../compact/compactSx';
import { ShowTabs } from '../compact/SectionTiles';
import { useCompact } from '../compact/useCompact';
import { StatusDot } from '../common/fields';
import { InlineEditSection } from '../common/InlineEditSection';
import { whenUnreadable } from '../common/RecordMissing';
import { Info, InfoGrid, SectionCard } from '../common/SectionCard';
import { DocumentsTab, LatestDocumentsCard, PhotoCarousel } from '../documents';
import { HandedOverFarms, useProducerHandovers } from '../farms/FarmHandovers';
import { PRODUCTION_EMOJI, STATUS_COLORS, type ProducerStatus } from '../domain';
import { ExplainTooltip } from '../estimates/EmissionBreakdown';
import { latestPerFarm } from '../estimates/formulas';
import { EstimatesTable } from '../estimates/EstimatesTable';
import { ProducerPracticesPanel } from '../farmPractices';
import { HistoryTimeline, LatestChangesCard } from '../history/HistoryTimeline';
import {
    ContactIcon,
    DeliverablesIcon,
    DocumentsIcon,
    EmissionsIcon,
    FarmsIcon,
    HistoryIcon,
    IdentityIcon,
    LocationIcon,
    NotesIcon,
    PracticesIcon,
    ProgramIcon,
    ProjectsIcon,
    TeamIcon,
} from '../icons';
import { RecordDeliverablesTab } from '../deliverables';
import { formatCalendarDate, formatNumber, formatTonnes } from '../lib/format';
import { ProducerProjectsPanel } from '../program';
import { RememberProducer } from '../search';
import { areaTint, tokens } from '../theme';
import { AssignedAdvisors } from './AssignedAdvisors';
import { EditableProducerAvatar } from './ProducerAvatar';
import { ProducerContacts } from './ProducerContacts';
import { AddressInputs, ContactInputs, IdentityInputs, NotesInputs, ProgramInputs, validateProducer } from './ProducerForm';

type Producer = RaRecord & {
    organization_id: string;
    kind: 'individual' | 'company';
    status: ProducerStatus;
    display_name: string;
    avatar_path: string | null;
    reference: string | null;
    email: string | null;
    phone: string | null;
    city: string | null;
    region: string | null;
    joined_on: string | null;
};

const ProducerTitle = () => {
    const record = useRecordContext();
    return <span>{record?.display_name ?? ''}</span>;
};

const HeroStat = ({ label, value, unit, help }: { label: string; value: string; unit?: string; help?: ReactNode }) => (
    <Box
        sx={{
            px: 2,
            py: 1.25,
            borderRadius: 3,
            bgcolor: tokens.surface,
            border: `1px solid ${tokens.divider}`,
            minWidth: 118,
            [COMPACT_SEL]: { minWidth: 0, px: 1.25, py: 0.875 },
        }}
    >
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }} component="div" noWrap>
            {label}
            {help}
        </Typography>
        <Typography sx={{ fontSize: 21, fontWeight: 800, lineHeight: 1.25, whiteSpace: 'nowrap', [COMPACT_SEL]: { fontSize: 18 } }}>
            {value}
            {unit && (
                // A phone: three figures share the width, so the unit goes under its number (as on the farm's banner).
                <Box
                    component="span"
                    sx={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'text.secondary',
                        ml: 0.5,
                        [COMPACT_SEL]: { display: 'block', ml: 0, fontSize: 11, lineHeight: 1.3, whiteSpace: 'normal' },
                    }}
                >
                    {unit}
                </Box>
            )}
        </Typography>
    </Box>
);

/** Latest estimate of each farm, summed: what the producer emits per year today. */
const useLatestEmissions = (producerId: string | number | undefined) => {
    const { data: estimates = [] } = useGetList(
        'emission_estimates',
        { filter: { producer_id: producerId }, pagination: { page: 1, perPage: 200 }, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: Boolean(producerId) },
    );
    const rows = latestPerFarm(estimates);
    return { total: rows.reduce((sum, row) => sum + Number(row.co2e_kg ?? 0), 0), farms: rows.length };
};

const ProducerHero = () => {
    const producer = useRecordContext<Producer>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const compact = useCompact();
    const { total: farmCount = 0 } = useGetList('farms', { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 1 } }, { enabled: Boolean(producer) });
    const { total: documentCount = 0 } = useGetList('documents', { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 1 } }, { enabled: Boolean(producer) });
    const emissions = useLatestEmissions(producer?.id);
    if (!producer) return null;

    const color = STATUS_COLORS[producer.status];
    return (
        <Card sx={{ mb: compact ? 1.5 : 2.5, overflow: 'visible' }}>
            <Box
                sx={{
                    height: compact ? 56 : 104,
                    borderRadius: '14px 14px 0 0',
                    position: 'relative',
                    overflow: 'hidden',
                    background: tokens.hero,
                }}
            >
                <Box aria-hidden sx={{ position: 'absolute', right: 24, top: 6, fontSize: compact ? 40 : 72, opacity: 0.2, letterSpacing: 8 }}>
                    🌾🌱
                </Box>
            </Box>
            <Stack
                direction={{ xs: 'column', md: 'row' }}
                gap={{ xs: 1.25, md: 2.5 }}
                sx={{ px: { xs: 2, md: 3 }, pb: compact ? 2 : 2.5, ...heroRowSx }}
                alignItems={{ md: 'flex-end' }}
            >
                <Box sx={{ mt: compact ? -5 : -7 }}>
                    <EditableProducerAvatar producer={producer} size={compact ? 84 : 112} />
                </Box>
                <Box sx={{ ...heroTextSx, pt: { md: 1.5 } }}>
                    <Typography variant="h4" sx={{ fontWeight: 800, lineHeight: 1.15, wordBreak: 'break-word', [COMPACT_SEL]: { fontSize: 24 } }}>
                        {producer.display_name}
                    </Typography>
                    <Stack direction="row" gap={0.75} flexWrap="wrap" alignItems="center" sx={{ mt: 1 }}>
                        <Chip
                            size="small"
                            label={<StatusDot status={producer.status} />}
                            sx={{ bgcolor: `${color}1a`, border: `1px solid ${color}66` }}
                        />
                        <Chip
                            size="small"
                            variant="outlined"
                            icon={producer.kind === 'company' ? <BusinessIcon /> : <PersonIcon />}
                            label={translate(`app.kind.${producer.kind}`)}
                        />
                        {producer.reference && <Chip size="small" variant="outlined" label={`№ ${producer.reference}`} />}
                        {(producer.city || producer.region) && (
                            <Chip size="small" variant="outlined" label={`📍 ${[producer.city, producer.region].filter(Boolean).join(', ')}`} />
                        )}
                        {producer.joined_on && (
                            <Chip
                                size="small"
                                variant="outlined"
                                label={translate('app.producer.member_since', { date: formatCalendarDate(producer.joined_on, locale) })}
                            />
                        )}
                        {producer.email && (
                            <Tooltip title={producer.email}>
                                <IconButton size="small" component="a" href={`mailto:${producer.email}`} sx={{ border: `1px solid ${tokens.divider}` }}>
                                    <MailOutlineIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                        {producer.phone && (
                            <Tooltip title={producer.phone}>
                                <IconButton size="small" component="a" href={`tel:${producer.phone}`} sx={{ border: `1px solid ${tokens.divider}` }}>
                                    <PhoneOutlinedIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                    </Stack>
                </Box>
                <Stack direction="row" gap={1} flexWrap="wrap" sx={heroStatsSx}>
                    <HeroStat label={translate('app.tabs.farms')} value={formatNumber(farmCount, locale)} />
                    <HeroStat label={translate('app.tabs.documents')} value={formatNumber(documentCount, locale)} />
                    <HeroStat
                        label={translate('app.producer.emissions')}
                        value={emissions.farms > 0 ? formatTonnes(emissions.total, locale) : '—'}
                        unit={emissions.farms > 0 ? translate('app.units.t_co2e') : undefined}
                        help={
                            <ExplainTooltip
                                title={translate('app.producer.emissions_help')}
                                lines={['CO₂e = Σ (CH₄ × PRP_CH₄ + N₂O × PRP_N₂O + CO₂)']}
                            />
                        }
                    />
                </Stack>
            </Stack>
        </Card>
    );
};

const IdentityView = () => {
    const producer = useRecordContext();
    const translate = useTranslate();
    if (!producer) return null;
    return (
        <InfoGrid>
            <Info label="resources.producers.fields.kind">{translate(`app.kind.${producer.kind}`)}</Info>
            {producer.kind === 'company' ? (
                <>
                    <Info label="resources.producers.fields.legal_name">{producer.legal_name}</Info>
                    <Info label="resources.producers.fields.trade_name">{producer.trade_name}</Info>
                    <Info label="resources.producers.fields.business_number">{producer.business_number}</Info>
                </>
            ) : (
                <>
                    <Info label="resources.producers.fields.first_name">{producer.first_name}</Info>
                    <Info label="resources.producers.fields.last_name">{producer.last_name}</Info>
                </>
            )}
        </InfoGrid>
    );
};

const ProgramView = () => {
    const producer = useRecordContext<Producer>();
    const [locale] = useLocaleState();
    if (!producer) return null;
    return (
        <InfoGrid>
            <Info label="resources.producers.fields.status">
                <StatusDot status={producer.status} />
            </Info>
            <Info label="resources.producers.fields.joined_on">{producer.joined_on ? formatCalendarDate(producer.joined_on, locale) : null}</Info>
            <Info label="resources.producers.fields.reference">{producer.reference}</Info>
        </InfoGrid>
    );
};

const ContactView = () => {
    const producer = useRecordContext();
    if (!producer) return null;
    return (
        <InfoGrid>
            <Info label="resources.producers.fields.email">
                {producer.email ? (
                    <Box component="a" href={`mailto:${producer.email}`} sx={{ color: 'primary.main' }}>
                        {producer.email}
                    </Box>
                ) : null}
            </Info>
            <Info label="resources.producers.fields.phone">
                {producer.phone ? (
                    <Box component="a" href={`tel:${producer.phone}`} sx={{ color: 'primary.main' }}>
                        {producer.phone}
                    </Box>
                ) : null}
            </Info>
        </InfoGrid>
    );
};

const AddressView = () => {
    const producer = useRecordContext();
    const [locale] = useLocaleState();
    if (!producer) return null;
    return (
        <InfoGrid>
            <Info label="resources.producers.fields.address_line1" full>
                {[producer.address_line1, producer.address_line2].filter(Boolean).join(', ') || null}
            </Info>
            <Info label="resources.producers.fields.city">{producer.city}</Info>
            <Info label="resources.producers.fields.postal_code">{producer.postal_code}</Info>
            <Info label="resources.producers.fields.region">{producer.region}</Info>
            <Info label="resources.producers.fields.country_code">
                {countryName(producer.country_code, locale) || null}
            </Info>
        </InfoGrid>
    );
};

const NotesView = () => {
    const producer = useRecordContext();
    return producer?.notes ? (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
            {producer.notes}
        </Typography>
    ) : (
        <Typography variant="body2" color="text.disabled">
            —
        </Typography>
    );
};

const ProducerProfile = () => {
    const producer = useRecordContext<Producer>();
    if (!producer) return null;
    const base = `/producers/${producer.id}/show`;
    return (
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 360px' }, alignItems: 'start' }}>
            <Stack gap={2.5}>
                <PhotoCarousel filter={{ producer_id: String(producer.id) }} upload={{ producerId: String(producer.id), organizationId: producer.organization_id }} />
                <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                    <InlineEditSection title="app.sections.identity" icon={<IdentityIcon />} view={<IdentityView />} form={<IdentityInputs />} validate={validateProducer} />
                    <InlineEditSection title="app.sections.program" icon={<ProgramIcon />} view={<ProgramView />} form={<ProgramInputs />} />
                    <InlineEditSection title="app.sections.contact" icon={<ContactIcon />} view={<ContactView />} form={<ContactInputs />} fields={['email', 'phone']} />
                    <InlineEditSection title="app.sections.address" icon={<LocationIcon />} view={<AddressView />} form={<AddressInputs />} fields={['address_line1', 'city', 'postal_code', 'region']} />
                </Box>
                <ProducerContacts />
                <InlineEditSection title="app.sections.notes" icon={<NotesIcon />} view={<NotesView />} form={<NotesInputs />} fields={['notes']} />
                <SectionCard title="app.sections.assigned" icon={<TeamIcon />}>
                    <AssignedAdvisors />
                </SectionCard>
            </Stack>
            <Stack gap={2.5}>
                <LatestDocumentsCard filter={{ producer_id: String(producer.id) }} documentsPath={`${base}/documents`} />
                <LatestChangesCard producerId={String(producer.id)} historyPath={`${base}/history`} />
            </Stack>
        </Box>
    );
};

const FarmCards = () => {
    const producer = useRecordContext();
    const translate = useTranslate();
    const navigate = useNavigate();
    const [locale] = useLocaleState();
    const { data: farms = [] } = useGetList(
        'farms',
        { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 100 }, sort: { field: 'name', order: 'ASC' } },
        { enabled: Boolean(producer) },
    );
    const { takenOver, handedOver } = useProducerHandovers(producer?.id);
    if (!producer) return null;
    return (
        <Stack gap={2.5}>
            <SectionCard
                title="app.tabs.farms"
                icon={<FarmsIcon />}
                action={<CreateButton resource="farms" label="app.farm.add" variant="contained" state={{ record: { producer_id: producer.id } }} />}
            >
                {farms.length === 0 ? (
                    <Box sx={{ py: 5, textAlign: 'center' }}>
                        <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                            🏡
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                            {translate('app.producer.no_farms')}
                        </Typography>
                    </Box>
                ) : (
                    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))' }}>
                        {farms.map((farm) => (
                            <Card key={farm.id} sx={{ boxShadow: 'none' }}>
                                <CardActionArea onClick={() => navigate(`/farms/${farm.id}/show`)} sx={{ p: 2, height: '100%', alignItems: 'flex-start', display: 'flex', flexDirection: 'column' }}>
                                    <Stack direction="row" gap={1.25} alignItems="center" sx={{ width: '100%' }}>
                                        <Box sx={{ width: 42, height: 42, borderRadius: '12px', display: 'grid', placeItems: 'center', bgcolor: areaTint('farms'), flexShrink: 0 }}>
                                            <FarmsIcon />
                                        </Box>
                                        <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ fontWeight: 700 }} noWrap>
                                                {farm.name}
                                            </Typography>
                                            <Typography variant="caption" color="text.secondary" noWrap component="p">
                                                {[farm.city, farm.region].filter(Boolean).join(', ') || '—'}
                                                {farm.total_area_ha != null ? ` · ${formatNumber(Number(farm.total_area_ha), locale, 1)} ha` : ''}
                                            </Typography>
                                            {takenOver.has(String(farm.id)) && (
                                                <Typography variant="caption" color="text.secondary" noWrap component="p">
                                                    {translate('app.farm.taken_over_from', {
                                                        name: takenOver.get(String(farm.id))?.from_name ?? '',
                                                        date: formatCalendarDate(takenOver.get(String(farm.id))?.transferred_on ?? '', locale),
                                                    })}
                                                </Typography>
                                            )}
                                        </Box>
                                    </Stack>
                                    <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ mt: 1.5 }}>
                                        {((farm.production_types as (keyof typeof PRODUCTION_EMOJI)[] | null) ?? []).map((code) => (
                                            <Chip key={code} size="small" variant="outlined" label={`${PRODUCTION_EMOJI[code] ?? ''} ${translate(`app.production_type.${code}`)}`} />
                                        ))}
                                    </Stack>
                                </CardActionArea>
                            </Card>
                        ))}
                    </Box>
                )}
            </SectionCard>
            <HandedOverFarms handovers={handedOver} />
        </Stack>
    );
};

const EstimatesPanel = () => {
    const translate = useTranslate();
    return (
        <SectionCard title="app.tabs.estimates" icon={<EmissionsIcon />} subtitle={translate('app.estimate.producer_hint')}>
            <EstimatesTable target="producer_id" />
        </SectionCard>
    );
};

const HistoryPanel = () => {
    const producer = useRecordContext();
    return producer ? <HistoryTimeline producerId={String(producer.id)} /> : null;
};

export const ProducerShow = () => (
    <Show title={<ProducerTitle />} actions={false} component="div" {...whenUnreadable}>
        <RememberProducer />
        <ProducerHero />
        <TabbedShowLayout tabs={<ShowTabs />} sx={{ p: 0 }} spacing={0}>
            <TabbedShowLayout.Tab label="app.tabs.profile" icon={<IdentityIcon size={20} />} iconPosition="start">
                <ProducerProfile />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.farms" path="farms" icon={<FarmsIcon size={20} />} iconPosition="start">
                <FarmCards />
            </TabbedShowLayout.Tab>
            {/* The livrables about this producer and their farms (src/deliverables). */}
            <TabbedShowLayout.Tab label="app.tabs.deliverables" path="deliverables" icon={<DeliverablesIcon size={20} />} iconPosition="start">
                <RecordDeliverablesTab kind="producer" />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.projects" path="projects" icon={<ProjectsIcon size={20} />} iconPosition="start">
                <ProducerProjectsPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.practices" path="practices" icon={<PracticesIcon size={20} />} iconPosition="start">
                <ProducerPracticesPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.documents" path="documents" icon={<DocumentsIcon size={20} />} iconPosition="start">
                <DocumentsTab of="producer" />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.estimates" path="estimates" icon={<EmissionsIcon size={20} />} iconPosition="start">
                <EstimatesPanel />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.history" path="history" icon={<HistoryIcon size={20} />} iconPosition="start">
                <HistoryPanel />
            </TabbedShowLayout.Tab>
        </TabbedShowLayout>
    </Show>
);
