import { useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
    Alert,
    Avatar,
    Box,
    Button,
    Checkbox,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    InputAdornment,
    LinearProgress,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import LinkOffRoundedIcon from '@mui/icons-material/LinkOffRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import {
    RecordContextProvider,
    useCanAccess,
    useDataProvider,
    useGetList,
    useGetManyAggregate,
    useLocaleState,
    useNotify,
    useRecordContext,
    useRefresh,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { DocumentThumbnail, type DocumentRecord } from '../documents/fields';
import { DocumentsIcon, FarmsIcon, OverviewIcon, ProducersIcon, ProjectsIcon, TeamIcon } from '../icons';
import { formatDate, formatNumber } from '../lib/format';
import { MIN_TEMPORARY_PASSWORD_LENGTH, generateTemporaryPassword } from '../lib/passwords';
import { colorFor, initials } from '../lib/people';
import { supabase } from '../lib/supabase';
import { AccessChoice, InvitationResult, afterAdding, type Access, type Added } from '../members/access';
import { Credentials } from '../members/Credentials';
import { ResetPasswordButton } from '../members/ResetPasswordButton';
import { useTemporaryPasswordLife } from '../members/temporaryPassword';
import type { MemberRecord } from '../members/types';
import { activeFarmCount } from '../portal/PortalHome';
import { usePortal } from '../portal/portalData';
import { callRpc, raise } from '../providers/dataProvider';
import { containsAll, searchWords } from '../search/text';
import { SharingDefaultLine } from '../sharing/SharingDefault';
import { tint, tokens } from '../theme';
import type { PartnerLike } from './PartnerLogo';
import { useOrgList } from '../orgLists/orgLists';

type ShareRow = RaRecord & {
    document_id: string;
    partner_id: string;
    created_at: string;
    document: (DocumentRecord & { farm: { id: string; name: string } | null; producer: { id: string; display_name: string } | null }) | null;
};
type PartnerProject = RaRecord & { project_id: string; project: { id: string; name: string; code: string | null } | null };
type DocumentGroup = { key: string; title: string; subtitle: string; icon: ReactNode; documents: DocumentRecord[] };
type Enrollment = RaRecord & {
    project_id: string;
    farm_id: string;
    producer_id: string;
    farm: { id: string; name: string } | null;
    producer: { id: string; display_name: string } | null;
};

const MANY = { page: 1, perPage: 1000 };

const useManagesPartners = () => useCanAccess({ resource: 'partners', action: 'edit' }).canAccess ?? false;

const SeeItem = ({ yes, children }: { yes: boolean; children: ReactNode }) => (
    <Stack component="li" direction="row" gap={1} alignItems="flex-start" sx={{ fontSize: 13.5, lineHeight: 1.45 }}>
        {yes ? (
            <CheckRoundedIcon sx={{ fontSize: 18, color: 'success.main', mt: '1px' }} />
        ) : (
            <CloseRoundedIcon sx={{ fontSize: 18, color: 'error.main', mt: '1px' }} />
        )}
        <span>{children}</span>
    </Stack>
);

const Figure = ({ label, value }: { label: string; value: ReactNode }) => (
    <Box sx={{ px: 2, py: 1.25, borderRadius: 3, border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper', minWidth: 120 }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }}>
            {label}
        </Typography>
        <Typography sx={{ fontSize: 21, fontWeight: 800, lineHeight: 1.25 }}>{value}</Typography>
    </Box>
);

/** What the partner's users see in their portal (and what they never see), with the way in to see it as they do. */
const AccessCard = ({ partner }: { partner: PartnerLike }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const manages = useManagesPartners();
    // Only those who manage partners may open its portal.
    const { data, isPending } = usePortal(String(partner.id), manages);
    const upcoming = (data?.events ?? []).filter((event) => Date.parse(event.ends_at) >= Date.now() && event.status !== 'cancelled').length;
    return (
        <SectionCard
            title="app.partners.portal_title"
            icon={<OverviewIcon />}
            subtitle={translate('app.partners.portal_subtitle', { partner: partner.name })}
            action={
                manages ? (
                    <Button variant="contained" startIcon={<VisibilityRoundedIcon />} component={RouterLink} to={`/partners/${partner.id}/portal`}>
                        {translate('app.partners.portal_preview')}
                    </Button>
                ) : undefined
            }
        >
            {manages && (
                <Box sx={{ mb: 2 }}>
                    {isPending || !data ? (
                        <LinearProgress sx={{ my: 2 }} />
                    ) : (
                        <Stack direction="row" gap={1} flexWrap="wrap">
                            <Figure label={translate('app.portal.projects')} value={formatNumber(data.projects.length, locale)} />
                            <Figure label={translate('app.portal.farms')} value={formatNumber(activeFarmCount(data), locale)} />
                            <Figure label={translate('app.partners.portal_documents')} value={formatNumber(data.documents.length, locale)} />
                            <Figure label={translate('app.partners.portal_meetings')} value={formatNumber(upcoming, locale)} />
                        </Stack>
                    )}
                </Box>
            )}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.75 }}>
                        {translate('app.partners.portal_sees')}
                    </Typography>
                    <Stack component="ul" gap={0.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {['projects', 'farms', 'follow_up', 'documents', 'meetings'].map((key) => (
                            <SeeItem key={key} yes>
                                {translate(`app.partners.portal_yes.${key}`)}
                            </SeeItem>
                        ))}
                    </Stack>
                </Box>
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.75 }}>
                        {translate('app.partners.portal_never')}
                    </Typography>
                    <Stack component="ul" gap={0.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {['notes', 'producers', 'other_farms', 'records', 'calendar'].map((key) => (
                            <SeeItem key={key} yes={false}>
                                {translate(`app.partners.portal_no.${key}`)}
                            </SeeItem>
                        ))}
                    </Stack>
                </Box>
            </Box>
        </SectionCard>
    );
};

/** The documents of the partner's projects: the projects' own, those of their farms, and the producers' own. */
const useShareableDocuments = (partnerId: string, enabled: boolean) => {
    const { data: links = [], isPending: linksPending } = useGetList<PartnerProject>(
        'project_partners',
        { filter: { partner_id: partnerId }, pagination: MANY, sort: { field: 'created_at', order: 'ASC' } },
        { enabled },
    );
    const projectIds = [...new Set(links.map((row) => row.project_id))];
    const { data: projectDocuments = [], isPending: projectPending } = useGetList<DocumentRecord>(
        'documents',
        { filter: { project_id: projectIds }, pagination: MANY, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: enabled && projectIds.length > 0 },
    );
    const { data: enrollments = [], isPending: enrollmentsPending } = useGetList<Enrollment>(
        'project_farms',
        { filter: { project_id: projectIds }, pagination: MANY, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: enabled && projectIds.length > 0 },
    );
    const farmIds = [...new Set(enrollments.map((row) => row.farm_id))];
    const producerIds = [...new Set(enrollments.map((row) => row.producer_id))];
    const { data: farmDocuments = [], isPending: farmPending } = useGetList<DocumentRecord>(
        'documents',
        { filter: { farm_id: farmIds }, pagination: MANY, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: enabled && farmIds.length > 0 },
    );
    const { data: ownDocuments = [], isPending: ownPending } = useGetList<DocumentRecord>(
        'documents',
        { filter: { producer_id: producerIds, 'farm_id@is': 'null' }, pagination: MANY, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: enabled && producerIds.length > 0 },
    );
    const translate = useTranslate();
    const ownLabel = translate('app.sharing.producer_documents');
    const projectLabel = translate('app.sharing.project_documents');
    const groups = useMemo(() => {
        const farmNames = new Map(enrollments.map((row) => [row.farm_id, { farm: row.farm?.name ?? '', producer: row.producer?.display_name ?? '' }]));
        const producerNames = new Map(enrollments.map((row) => [row.producer_id, row.producer?.display_name ?? '']));
        const result: DocumentGroup[] = [];
        for (const [farmId, names] of farmNames) {
            const documents = farmDocuments.filter((document) => document.farm_id === farmId);
            if (documents.length > 0) result.push({ key: `farm-${farmId}`, title: names.farm, subtitle: names.producer, icon: <FarmsIcon size={18} />, documents });
        }
        for (const [producerId, name] of producerNames) {
            const documents = ownDocuments.filter((document) => document.producer_id === producerId);
            if (documents.length > 0) {
                result.push({ key: `producer-${producerId}`, title: name, subtitle: ownLabel, icon: <ProducersIcon size={18} />, documents });
            }
        }
        result.sort((a, b) => a.title.localeCompare(b.title));
        // First, each project's own documents: those not already under one of its farms or producers.
        const listed = new Set(result.flatMap((group) => group.documents.map((document) => String(document.id))));
        const projects: DocumentGroup[] = [];
        for (const link of links) {
            const documents = projectDocuments.filter((document) => document.project_id === link.project_id && !listed.has(String(document.id)));
            if (documents.length > 0) {
                const title = link.project ? (link.project.code ? `${link.project.code} · ${link.project.name}` : link.project.name) : '';
                projects.push({ key: `project-${link.project_id}`, title, subtitle: projectLabel, icon: <ProjectsIcon size={18} />, documents });
            }
        }
        return [...projects.sort((a, b) => a.title.localeCompare(b.title)), ...result];
    }, [links, enrollments, projectDocuments, farmDocuments, ownDocuments, ownLabel, projectLabel]);
    const isPending =
        linksPending ||
        (projectIds.length > 0 && (enrollmentsPending || projectPending)) ||
        (farmIds.length > 0 && farmPending) ||
        (producerIds.length > 0 && ownPending);
    return { groups, isPending, hasProjects: projectIds.length > 0 };
};

/** Picks documents of the partner's projects to share with it, several at once (its users get one notification). */
const ShareDocumentsDialog = ({ partner, shared, onClose }: { partner: PartnerLike; shared: Set<string>; onClose: () => void }) => {
    const translate = useTranslate();
    const categories = useOrgList('document_categories');
    const notify = useNotify();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const { groups, isPending, hasProjects } = useShareableDocuments(String(partner.id), true);
    const [query, setQuery] = useState('');
    const [picked, setPicked] = useState<Set<string>>(() => new Set());
    const [saving, setSaving] = useState(false);
    const words = searchWords(query);
    const visible = groups
        .map((group) => ({
            ...group,
            documents: group.documents.filter((document) =>
                containsAll([document.title, document.description, document.file_name, group.title, group.subtitle, categories.label(document.category)], words),
            ),
        }))
        .filter((group) => group.documents.length > 0);

    const toggle = (ids: string[], on: boolean) =>
        setPicked((current) => {
            const next = new Set(current);
            for (const id of ids) {
                if (on) next.add(id);
                else next.delete(id);
            }
            return next;
        });

    const submit = async () => {
        setSaving(true);
        try {
            const { error, status } = await supabase
                .from('document_shares')
                .insert([...picked].map((document_id) => ({ document_id, partner_id: partner.id })));
            if (error) raise(error, status);
            notify('app.sharing.shared_many', { type: 'success', messageArgs: { smart_count: picked.size, partner: partner.name } });
            refresh();
            onClose();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="md">
            <DialogTitle>
                {translate('app.sharing.dialog_title', { partner: partner.name })}
                <Typography variant="body2" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
                    {translate('app.sharing.dialog_hint')}
                </Typography>
            </DialogTitle>
            <DialogContent dividers sx={{ minHeight: 360 }}>
                {isPending ? (
                    <LinearProgress />
                ) : groups.length === 0 ? (
                    <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                        {translate(hasProjects ? 'app.sharing.nothing_to_share' : 'app.sharing.no_projects')}
                    </Typography>
                ) : (
                    <Stack gap={2}>
                        <TextField
                            size="small"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={translate('app.portal.search_documents')}
                            sx={{ m: 0 }}
                            slotProps={{
                                input: {
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <SearchRoundedIcon fontSize="small" />
                                        </InputAdornment>
                                    ),
                                },
                            }}
                        />
                        {visible.map((group) => {
                            const open = group.documents.filter((document) => !shared.has(String(document.id))).map((document) => String(document.id));
                            const all = open.length > 0 && open.every((id) => picked.has(id));
                            return (
                                <Box key={group.key}>
                                    <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 0.5 }}>
                                        {group.icon}
                                        <Typography variant="body2" sx={{ fontWeight: 800 }}>
                                            {group.title}
                                        </Typography>
                                        {group.subtitle && (
                                            <Typography variant="caption" color="text.secondary">
                                                {group.subtitle}
                                            </Typography>
                                        )}
                                        <Box sx={{ flex: 1, borderTop: `1px dashed ${tokens.divider}`, mx: 1 }} />
                                        {open.length > 0 && (
                                            <Button size="small" onClick={() => toggle(open, !all)}>
                                                {translate(all ? 'app.sharing.none' : 'app.sharing.all')}
                                            </Button>
                                        )}
                                    </Stack>
                                    <Stack>
                                        {group.documents.map((document) => {
                                            const id = String(document.id);
                                            const already = shared.has(id);
                                            return (
                                                <Stack
                                                    key={id}
                                                    component="label"
                                                    direction="row"
                                                    alignItems="center"
                                                    gap={1.25}
                                                    sx={{ py: 0.5, px: 0.5, borderRadius: 2, cursor: already ? 'default' : 'pointer', '&:hover': { bgcolor: already ? undefined : tokens.surface } }}
                                                >
                                                    <Checkbox
                                                        size="small"
                                                        checked={already || picked.has(id)}
                                                        disabled={already}
                                                        onChange={(event) => toggle([id], event.target.checked)}
                                                    />
                                                    <DocumentThumbnail document={document} size={36} />
                                                    <Box sx={{ minWidth: 0, flex: 1 }}>
                                                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                                            {document.title}
                                                        </Typography>
                                                        <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                                            {[
                                                                categories.label(document.category),
                                                                document.year,
                                                                formatDate(document.created_at, locale),
                                                            ]
                                                                .filter(Boolean)
                                                                .join(' · ')}
                                                        </Typography>
                                                    </Box>
                                                    {already && <Chip size="small" label={translate('app.sharing.already')} />}
                                                </Stack>
                                            );
                                        })}
                                    </Stack>
                                </Box>
                            );
                        })}
                        {visible.length === 0 && (
                            <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 3 }}>
                                {translate('app.portal.no_match')}
                            </Typography>
                        )}
                    </Stack>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button onClick={onClose} disabled={saving} color="inherit">
                    {translate('ra.action.cancel')}
                </Button>
                <Button
                    variant="contained"
                    onClick={submit}
                    disabled={saving || picked.size === 0}
                    startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                >
                    {translate('app.sharing.share_count', { smart_count: picked.size })}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/** The documents shared with the partner: where each belongs, since when, and a way to stop sharing it. */
const SharedDocumentsCard = ({ partner }: { partner: PartnerLike }) => {
    const translate = useTranslate();
    const categories = useOrgList('document_categories');
    const notify = useNotify();
    const refresh = useRefresh();
    const dataProvider = useDataProvider();
    const [locale] = useLocaleState();
    const manages = useManagesPartners();
    const { canAccess: canShare } = useCanAccess({ resource: 'document_shares', action: 'create' });
    const { data: shares = [], isPending } = useGetList<ShareRow>('document_shares', {
        filter: { partner_id: partner.id },
        pagination: MANY,
        sort: { field: 'created_at', order: 'DESC' },
    });
    const { data: portal } = usePortal(String(partner.id), manages);
    const seen = useMemo(() => (portal ? new Set(portal.documents.map((document) => String(document.id))) : null), [portal]);
    // A project's document is placed by its project.
    const projectIds = [...new Set(shares.map((share) => share.document?.project_id).filter((id): id is string => Boolean(id)))];
    const { data: projects = [] } = useGetManyAggregate<RaRecord & { name: string }>('projects', { ids: projectIds }, { enabled: projectIds.length > 0 });
    const projectName = (id: string | null | undefined) => (id ? projects.find((project) => String(project.id) === String(id))?.name : undefined);
    const [sharing, setSharing] = useState(false);
    const [removing, setRemoving] = useState<string | null>(null);

    const remove = async (share: ShareRow) => {
        setRemoving(String(share.id));
        try {
            await dataProvider.delete('document_shares', { id: share.id, previousData: share });
            notify('app.sharing.unshared', { type: 'info' });
            refresh();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setRemoving(null);
        }
    };

    return (
        <SectionCard
            title="app.partners.shared_documents"
            icon={<DocumentsIcon />}
            subtitle={translate('app.partners.shared_documents_hint')}
            action={
                canShare ? (
                    <Button variant="outlined" startIcon={<AddRoundedIcon />} onClick={() => setSharing(true)}>
                        {translate('app.sharing.share_documents')}
                    </Button>
                ) : undefined
            }
        >
            {isPending ? (
                <LinearProgress />
            ) : shares.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {translate('app.partners.no_shared_documents')}
                </Typography>
            ) : (
                <Stack divider={<Box sx={{ borderTop: `1px solid ${tokens.divider}` }} />}>
                    {shares.map((share) => {
                        const document = share.document;
                        if (!document) return null;
                        const hidden = seen !== null && !seen.has(share.document_id);
                        return (
                            <Stack key={share.id} direction="row" gap={1.25} alignItems="center" sx={{ py: 1 }}>
                                <DocumentThumbnail document={document} size={40} />
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Typography
                                        variant="body2"
                                        component={RouterLink}
                                        to={`/documents/${document.id}/show`}
                                        sx={{ fontWeight: 700, color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                                        noWrap
                                    >
                                        {document.title}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                        {[
                                            document.farm?.name ?? document.producer?.display_name ?? projectName(document.project_id),
                                            categories.label(document.category),
                                            translate('app.portal.shared_on', { date: formatDate(share.created_at, locale) }),
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </Typography>
                                    {hidden && (
                                        <Typography variant="caption" color="warning.main" component="p">
                                            {translate('app.sharing.stale')}
                                        </Typography>
                                    )}
                                </Box>
                                {canShare && (
                                    <Tooltip title={translate('app.sharing.remove')} disableInteractive>
                                        <span>
                                            <IconButton size="small" onClick={() => remove(share)} disabled={removing !== null} aria-label={translate('app.sharing.remove')}>
                                                {removing === String(share.id) ? <CircularProgress size={18} /> : <LinkOffRoundedIcon fontSize="small" />}
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                )}
                            </Stack>
                        );
                    })}
                </Stack>
            )}
            <SharingDefaultLine />
            {sharing && <ShareDocumentsDialog partner={partner} shared={new Set(shares.map((share) => share.document_id))} onClose={() => setSharing(false)} />}
        </SectionCard>
    );
};

/** Gives someone of the partner access to its portal (a partner user tied to this partner). */
const InviteDialog = ({ partner, members, onClose }: { partner: PartnerLike; members: MemberRecord[]; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [access, setAccess] = useState<Access>('email');
    const [password, setPassword] = useState(generateTemporaryPassword);
    const life = useTemporaryPasswordLife();
    const [saving, setSaving] = useState(false);
    const [result, setResult] = useState<Added | null>(null);
    const normalized = email.trim().toLowerCase();
    const validEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized);
    // add_member would turn a colleague into a partner user: the team's own accounts are refused here.
    const colleague = members.find((member) => member.profile?.email?.toLowerCase() === normalized && member.role !== 'partner');
    const elsewhere = members.find((member) => member.profile?.email?.toLowerCase() === normalized && member.role === 'partner' && member.partner_id !== partner.id);

    const submit = async () => {
        setSaving(true);
        try {
            // An invitation by e-mail gives no password: the person chooses theirs from the link.
            const given = access === 'temporary' ? password : null;
            const outcome = await callRpc<{ created: boolean; needs_password?: boolean }>('add_member', {
                p_organization_id: partner.organization_id,
                p_email: normalized,
                p_full_name: name.trim(),
                p_role: 'partner',
                p_temporary_password: given,
                p_partner_id: partner.id,
            });
            setResult(await afterAdding(outcome, normalized, given, translate));
            refresh();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>{translate('app.partners.invite_title', { partner: partner.name })}</DialogTitle>
            <DialogContent>
                {result ? (
                    <Stack gap={2} sx={{ pt: 1 }}>
                        {result.kind === 'temporary' && <Credentials email={result.email} password={result.password} />}
                        {result.kind === 'existing' && <Alert severity="success">{translate('app.partners.invite_existing')}</Alert>}
                        {(result.kind === 'invited' || result.kind === 'not_sent') && <InvitationResult added={result} />}
                    </Stack>
                ) : (
                    <Stack gap={0.5} sx={{ pt: 1 }}>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                            {translate('app.partners.invite_intro', { partner: partner.name })}
                        </Typography>
                        <TextField label={translate('app.members.name')} value={name} onChange={(event) => setName(event.target.value)} slotProps={{ htmlInput: { maxLength: 200 } }} />
                        <TextField
                            label={translate('app.members.email')}
                            type="email"
                            required
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            error={Boolean(colleague || elsewhere)}
                            helperText={
                                colleague
                                    ? translate('app.partners.invite_colleague')
                                    : elsewhere
                                      ? translate('app.partners.invite_elsewhere', { partner: elsewhere.partner?.name ?? '' })
                                      : undefined
                            }
                        />
                        <AccessChoice value={access} onChange={setAccess} disabled={saving} />
                        {/* One slot of constant height: the dialog does not jump when the choice changes. */}
                        <Box sx={{ minHeight: 116 }}>
                            {access === 'email' && (
                                <Typography variant="body2" color="text.secondary" sx={{ pt: 0.5 }}>
                                    {translate('app.members.invite_note')}
                                </Typography>
                            )}
                            {access === 'temporary' && (
                                <TextField
                                    fullWidth
                                    label={translate('app.members.password')}
                                    value={password}
                                    onChange={(event) => setPassword(event.target.value)}
                                    helperText={`${translate('app.members.password_hint')} ${life}`}
                                    error={password.length < MIN_TEMPORARY_PASSWORD_LENGTH}
                                    slotProps={{
                                        input: {
                                            sx: { fontFamily: 'ui-monospace, monospace' },
                                            endAdornment: (
                                                <InputAdornment position="end">
                                                    <Tooltip title={translate('app.members.regenerate')}>
                                                        <IconButton edge="end" onClick={() => setPassword(generateTemporaryPassword())}>
                                                            <AutorenewIcon fontSize="small" />
                                                        </IconButton>
                                                    </Tooltip>
                                                </InputAdornment>
                                            ),
                                        },
                                    }}
                                />
                            )}
                        </Box>
                    </Stack>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} color="inherit" disabled={saving}>
                    {translate(result ? 'ra.action.close' : 'ra.action.cancel')}
                </Button>
                {!result && (
                    <Button
                        variant="contained"
                        onClick={submit}
                        disabled={saving || !validEmail || Boolean(colleague || elsewhere) || (access === 'temporary' && password.length < MIN_TEMPORARY_PASSWORD_LENGTH)}
                        startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                    >
                        {translate('app.partners.invite_submit')}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
};

/** The partner's users: who can open its portal, and (for those who manage users) inviting, suspending, new passwords. */
const UsersCard = ({ partner }: { partner: PartnerLike }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const dataProvider = useDataProvider();
    const { canAccess: canManageUsers } = useCanAccess({ resource: 'memberships', action: 'list' });
    const { data: everyone = [], isPending } = useGetList<MemberRecord>('memberships', {
        pagination: MANY,
        sort: { field: 'created_at', order: 'ASC' },
    });
    const members = everyone.filter((member) => member.partner_id === partner.id);
    const [inviting, setInviting] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);

    const setStatus = async (member: MemberRecord, status: 'active' | 'disabled') => {
        setBusy(String(member.id));
        try {
            await dataProvider.update('memberships', { id: member.id, data: { status }, previousData: member });
            notify(status === 'active' ? 'app.partners.user_enabled' : 'app.partners.user_disabled', { type: 'info' });
            refresh();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(null);
        }
    };

    return (
        <SectionCard
            title="app.partners.users"
            icon={<TeamIcon />}
            subtitle={translate('app.partners.users_hint')}
            action={
                canManageUsers ? (
                    <Button size="small" variant="outlined" startIcon={<AddRoundedIcon />} onClick={() => setInviting(true)} sx={{ flexShrink: 0 }}>
                        {translate('app.partners.invite_short')}
                    </Button>
                ) : undefined
            }
        >
            {isPending ? (
                <LinearProgress />
            ) : members.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
                    {translate('app.partners.no_users')}
                </Typography>
            ) : (
                <Stack divider={<Box sx={{ borderTop: `1px solid ${tokens.divider}` }} />}>
                    {members.map((member) => {
                        const label = member.profile?.full_name || member.profile?.email || '?';
                        const active = member.status === 'active';
                        return (
                            <Box key={member.id} sx={{ py: 1 }}>
                                <Stack direction="row" gap={1.25} alignItems="center" sx={{ opacity: active ? 1 : 0.65 }}>
                                    <Avatar sx={{ width: 34, height: 34, fontSize: 13, fontWeight: 700, bgcolor: colorFor(member.user_id), color: '#fff' }}>
                                        {initials(label)}
                                    </Avatar>
                                    <Box sx={{ minWidth: 0, flex: 1 }}>
                                        <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                                            {label}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary" component="p" sx={{ wordBreak: 'break-all' }}>
                                            {member.profile?.email}
                                        </Typography>
                                    </Box>
                                    {!active && <Chip size="small" label={translate('app.member_status.disabled')} />}
                                </Stack>
                                {canManageUsers && (
                                    <Stack direction="row" gap={0.5} alignItems="center" flexWrap="wrap" sx={{ pl: 5.5, mt: 0.25 }}>
                                        {active && (
                                            <RecordContextProvider value={member}>
                                                <ResetPasswordButton />
                                            </RecordContextProvider>
                                        )}
                                        <Button
                                            size="small"
                                            color={active ? 'error' : 'primary'}
                                            disabled={busy !== null}
                                            onClick={() => setStatus(member, active ? 'disabled' : 'active')}
                                        >
                                            {translate(active ? 'app.partners.disable_user' : 'app.partners.enable_user')}
                                        </Button>
                                    </Stack>
                                )}
                            </Box>
                        );
                    })}
                </Stack>
            )}
            {inviting && <InviteDialog partner={partner} members={everyone} onClose={() => setInviting(false)} />}
        </SectionCard>
    );
};

/**
 * The partner's portal, for the team: what its users see (and never see), the
 * way in to see it as they do, the documents shared with it, and its users.
 */
export const PartnerPortalTab = () => {
    const partner = useRecordContext<PartnerLike>();
    if (!partner) return null;
    return (
        <Stack gap={2.5}>
            <AccessCard partner={partner} />
            <Box sx={{ display: 'grid', gap: 2.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 3fr) minmax(0, 2fr)' } }}>
                <SharedDocumentsCard partner={partner} />
                <UsersCard partner={partner} />
            </Box>
        </Stack>
    );
};

/** On the partner's profile: who has access and how much is shared, with the way to the portal tab. */
export const PortalSummaryCard = () => {
    const partner = useRecordContext<PartnerLike>();
    const translate = useTranslate();
    const { data: members = [] } = useGetList<MemberRecord>(
        'memberships',
        { filter: { partner_id: partner?.id, status: 'active' }, pagination: { page: 1, perPage: 100 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(partner) },
    );
    const { total: shared = 0 } = useGetList(
        'document_shares',
        { filter: { partner_id: partner?.id }, pagination: { page: 1, perPage: 1 }, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: Boolean(partner) },
    );
    if (!partner) return null;
    return (
        <SectionCard
            title="app.partners.portal_title"
            icon={<OverviewIcon />}
            action={
                <Button size="small" component={RouterLink} to={`/partners/${partner.id}/show/portal`}>
                    {translate('app.partners.portal_manage')}
                </Button>
            }
        >
            <Stack gap={0.75}>
                <Typography variant="body2">
                    {translate('app.sharing.users', { smart_count: members.length })} · {translate('app.sharing.shared_documents', { smart_count: shared })}
                </Typography>
                {members.length === 0 && (
                    <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: tint(tokens.primary, 6, tokens.paper), fontSize: 13 }}>{translate('app.partners.no_users')}</Box>
                )}
            </Stack>
        </SectionCard>
    );
};
