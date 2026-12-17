import { Box, Card, Chip, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import LanguageIcon from '@mui/icons-material/Language';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import { DeleteButton, Show, TabbedShowLayout, useGetList, useRecordContext, useTranslate, type Identifier } from 'react-admin';
import { COMPACT_SEL, heroRowSx, heroStatsSx, heroTextSx } from '../compact/compactSx';
import { ShowTabs } from '../compact/SectionTiles';
import { useCompact } from '../compact/useCompact';
import { InlineEditSection } from '../common/InlineEditSection';
import { whenUnreadable } from '../common/RecordMissing';
import { Info, InfoGrid, SectionCard } from '../common/SectionCard';
import { ToneChip } from '../common/fields';
import { DocumentsTab } from '../documents';
import { ContactIcon, DeliverablesIcon, DocumentsIcon, ExternalPartiesIcon, IdentityIcon, LocationIcon, NotesIcon, ProjectsIcon } from '../icons';
import { RecordDeliverablesTab } from '../deliverables';
import { OptionChip } from '../orgLists/orgLists';
import {
    PartnerAboutInputs,
    PartnerAddressInputs,
    PartnerContactPersonInputs,
    PartnerCoordinatesInputs,
    PartnerNotesInputs,
    websiteHref,
} from '../partners/PartnerForm';
import { EditablePartnerLogo } from '../partners/PartnerLogo';
import { AddressView, ContactPersonView, CoordinatesView, HeroStat, TextView } from '../partners/PartnerShow';
import { ProjectCard, ProjectGrid, type ProjectRecord } from '../projects/ProjectCard';
import { tokens } from '../theme';
import { ExternalPartyIdentityInputs } from './ExternalPartyForm';
import { isVerifier, useExternalPartyTypes, type ExternalParty } from './externalParty';

// An external party's page: its profile (laid out like a partner's, with its
// own types), the documents filed under it and, for a verifier, the projects
// that name it. No portal: an external party has no users, and nothing is
// shared with it.

const ExternalPartyTitle = () => {
    const record = useRecordContext();
    return <span>{record?.name ?? ''}</span>;
};

/** The projects that name this external party as their verifier (projects.verifier_id). */
const useVerifiedProjects = (partyId: Identifier | undefined) =>
    useGetList<ProjectRecord>(
        'projects',
        { filter: { verifier_id: partyId }, pagination: { page: 1, perPage: 500 }, sort: { field: 'start_date', order: 'DESC' } },
        { enabled: Boolean(partyId) },
    );

/** How many documents are filed under it. */
const useDocumentCount = (partyId: Identifier | undefined) =>
    useGetList('documents', { filter: { external_party_id: partyId }, pagination: { page: 1, perPage: 1 }, sort: { field: 'created_at', order: 'DESC' } }, { enabled: Boolean(partyId) })
        .total;

const ExternalPartyHero = () => {
    const party = useRecordContext<ExternalParty>();
    const translate = useTranslate();
    const compact = useCompact();
    const partyTypes = useExternalPartyTypes();
    const { data: projects = [] } = useVerifiedProjects(party?.id);
    const documents = useDocumentCount(party?.id);
    if (!party) return null;
    const verifier = isVerifier(party) || projects.length > 0;
    return (
        <Card sx={{ mb: compact ? 1.5 : 2.5, overflow: 'visible' }}>
            <Box
                sx={{
                    height: compact ? 56 : 104,
                    borderRadius: '14px 14px 0 0',
                    position: 'relative',
                    overflow: 'hidden',
                    background: 'linear-gradient(115deg, #1f2f57 0%, #3f5fa8 55%, #93a9dc 100%)',
                }}
            >
                <Box aria-hidden sx={{ position: 'absolute', right: 28, top: -6, opacity: 0.18 }}>
                    <ExternalPartiesIcon size={120} />
                </Box>
            </Box>
            <Stack
                direction={{ xs: 'column', md: 'row' }}
                gap={{ xs: 1.25, md: 2.5 }}
                sx={{ px: { xs: 2, md: 3 }, pb: compact ? 2 : 2.5, ...heroRowSx }}
                alignItems={{ md: 'flex-end' }}
            >
                <Box sx={{ mt: compact ? -5 : -7 }}>
                    <EditablePartnerLogo partner={party} size={compact ? 84 : 112} resource="external_parties" />
                </Box>
                <Box sx={{ ...heroTextSx, pt: { md: 1.5 } }}>
                    <Typography variant="h4" sx={{ fontWeight: 800, lineHeight: 1.15, wordBreak: 'break-word', [COMPACT_SEL]: { fontSize: 24 } }}>
                        {party.name}
                    </Typography>
                    {party.legal_name && party.legal_name !== party.name && (
                        <Typography variant="body2" color="text.secondary">
                            {party.legal_name}
                        </Typography>
                    )}
                    <Stack direction="row" gap={0.75} flexWrap="wrap" alignItems="center" sx={{ mt: 1 }}>
                        <ToneChip color={party.status === 'active' ? '#1baf7a' : '#868d96'} label={translate(`app.partner_status.${party.status}`)} />
                        {partyTypes.order(party.party_types).map((code) => (
                            <OptionChip key={code} type={partyTypes.view(code)} />
                        ))}
                        {(party.city || party.region) && <Chip size="small" variant="outlined" label={`📍 ${[party.city, party.region].filter(Boolean).join(', ')}`} />}
                        {party.website && (
                            <Tooltip title={party.website}>
                                <IconButton size="small" component="a" href={websiteHref(party.website)} target="_blank" rel="noreferrer" sx={{ border: `1px solid ${tokens.divider}` }}>
                                    <LanguageIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                        {party.email && (
                            <Tooltip title={party.email}>
                                <IconButton size="small" component="a" href={`mailto:${party.email}`} sx={{ border: `1px solid ${tokens.divider}` }}>
                                    <MailOutlineIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                        {party.phone && (
                            <Tooltip title={party.phone}>
                                <IconButton size="small" component="a" href={`tel:${party.phone}`} sx={{ border: `1px solid ${tokens.divider}` }}>
                                    <PhoneOutlinedIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                    </Stack>
                </Box>
                <Stack direction="row" gap={1} flexWrap="wrap" sx={heroStatsSx}>
                    {verifier && <HeroStat label={translate('app.external_parties.projects_verified')} value={projects.length} />}
                    <HeroStat label={translate('app.tabs.documents')} value={documents ?? '–'} />
                </Stack>
            </Stack>
        </Card>
    );
};

const IdentityView = () => {
    const party = useRecordContext<ExternalParty>();
    const partyTypes = useExternalPartyTypes();
    if (!party) return null;
    return (
        <InfoGrid>
            <Info label="resources.external_parties.fields.name">{party.name}</Info>
            <Info label="resources.external_parties.fields.legal_name">{party.legal_name}</Info>
            <Info label="resources.external_parties.fields.party_types" full>
                {partyTypes.names(party.party_types) || null}
            </Info>
            <Info label="resources.external_parties.fields.reference">{party.reference}</Info>
            <Info label="resources.external_parties.fields.business_number">{party.business_number}</Info>
        </InfoGrid>
    );
};

/** Why it is here and not among the partners, in the page's side column. */
const WhatItIsCard = () => {
    const translate = useTranslate();
    return (
        <SectionCard title="app.external_parties.one" icon={<ExternalPartiesIcon />}>
            <Typography variant="body2" color="text.secondary">
                {translate('app.external_parties.not_a_partner_hint')}
            </Typography>
        </SectionCard>
    );
};

const ExternalPartyProfile = () => {
    const party = useRecordContext<ExternalParty>();
    if (!party) return null;
    return (
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 360px' }, alignItems: 'start' }}>
            <Stack gap={2.5}>
                <InlineEditSection title="app.sections.identity" icon={<ExternalPartiesIcon />} view={<IdentityView />} form={<ExternalPartyIdentityInputs />} />
                <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                    <InlineEditSection
                        title="app.partners.contact"
                        icon={<IdentityIcon />}
                        view={<ContactPersonView />}
                        form={<PartnerContactPersonInputs />}
                        fields={['contact_name', 'contact_title', 'contact_email', 'contact_phone']}
                    />
                    <InlineEditSection title="app.sections.contact" icon={<ContactIcon />} view={<CoordinatesView />} form={<PartnerCoordinatesInputs />} fields={['website', 'email', 'phone']} />
                </Box>
                <InlineEditSection
                    title="app.sections.address"
                    icon={<LocationIcon />}
                    view={<AddressView />}
                    form={<PartnerAddressInputs />}
                    fields={['address_line1', 'city', 'postal_code', 'region']}
                />
                <InlineEditSection title="app.partners.about" icon={<NotesIcon />} view={<TextView source="description" />} form={<PartnerAboutInputs />} fields={['description']} />
                <InlineEditSection title="app.sections.notes" icon={<NotesIcon />} view={<TextView source="notes" />} form={<PartnerNotesInputs />} fields={['notes']} />
            </Stack>
            <Stack gap={2.5}>
                <WhatItIsCard />
                <DeleteButton
                    mutationMode="pessimistic"
                    redirect="list"
                    confirmTitle="app.external_parties.delete_title"
                    confirmContent="app.external_parties.delete_body"
                    label="app.external_parties.delete"
                    sx={{ alignSelf: 'flex-start' }}
                />
            </Stack>
        </Box>
    );
};

const VerifiedProjects = () => {
    const party = useRecordContext<ExternalParty>();
    const translate = useTranslate();
    const { data: projects = [], isPending } = useVerifiedProjects(party?.id);
    if (!party) return null;
    return (
        <SectionCard title="app.external_parties.projects_verified" icon={<ProjectsIcon />} subtitle={translate('app.external_parties.projects_hint')}>
            {!isPending && projects.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {translate('app.external_parties.no_projects')}
                </Typography>
            ) : (
                <ProjectGrid>
                    {projects.map((project) => (
                        <ProjectCard key={project.id} project={project} />
                    ))}
                </ProjectGrid>
            )}
        </SectionCard>
    );
};

/** The tabs: "Projets vérifiés" only for a verifier (or one still named on a project). */
const ExternalPartyTabs = () => {
    const party = useRecordContext<ExternalParty>();
    const { data: projects = [] } = useVerifiedProjects(party?.id);
    const verifier = isVerifier(party) || projects.length > 0;
    return (
        <TabbedShowLayout tabs={<ShowTabs />} sx={{ p: 0 }} spacing={0}>
            <TabbedShowLayout.Tab label="app.tabs.profile" icon={<ExternalPartiesIcon size={20} />} iconPosition="start">
                <ExternalPartyProfile />
            </TabbedShowLayout.Tab>
            {verifier ? (
                <TabbedShowLayout.Tab label="app.external_parties.projects_verified" path="projects" icon={<ProjectsIcon size={20} />} iconPosition="start">
                    <VerifiedProjects />
                </TabbedShowLayout.Tab>
            ) : null}
            {/* Verification reports, analyses, offers of service: filed under it, never shown to it (no portal). */}
            {/* The livrables about this external party (src/deliverables). */}
            <TabbedShowLayout.Tab label="app.tabs.deliverables" path="deliverables" icon={<DeliverablesIcon size={20} />} iconPosition="start">
                <RecordDeliverablesTab kind="external_party" />
            </TabbedShowLayout.Tab>
            <TabbedShowLayout.Tab label="app.tabs.documents" path="documents" icon={<DocumentsIcon size={20} />} iconPosition="start">
                <DocumentsTab of="external_party" />
            </TabbedShowLayout.Tab>
        </TabbedShowLayout>
    );
};

export const ExternalPartyShow = () => (
    <Show title={<ExternalPartyTitle />} actions={false} component="div" {...whenUnreadable}>
        <ExternalPartyHero />
        <ExternalPartyTabs />
    </Show>
);
