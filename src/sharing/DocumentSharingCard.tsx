import { useMemo, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Switch, Tooltip, Typography } from '@mui/material';
import GroupAddOutlinedIcon from '@mui/icons-material/GroupAddOutlined';
import GroupRemoveOutlinedIcon from '@mui/icons-material/GroupRemoveOutlined';
import { Link } from 'react-router-dom';
import { useCanAccess, useDataProvider, useGetList, useNotify, useRefresh, useTranslate, type RaRecord } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import type { DocumentRecord } from '../documents/fields';
import { PartnersIcon } from '../icons';
import { supabase } from '../lib/supabase';
import { PartnerLogo, type PartnerLike } from '../partners/PartnerLogo';
import { raise } from '../providers/dataProvider';
import { tokens } from '../theme';
import { SharingDefaultLine } from './SharingDefault';

type Enrollment = RaRecord & { project_id: string; status: string; project: { id: string; status: string } | null };
type ProjectLink = RaRecord & {
    project_id: string;
    partner_id: string;
    partner: (PartnerLike & { status: string }) | null;
    project: { id: string; name: string; code: string | null; status: string } | null;
};
export type Share = RaRecord & { document_id: string; partner_id: string; created_at: string; partner?: PartnerLike | null };
type Member = RaRecord & { partner_id: string | null; status: string };
export type ShareTarget = {
    partner: PartnerLike;
    /** The projects it shares with the document: codes, then those cancelled or the farm withdrew from. */
    projects: string[];
    inactive: string[];
    /** Takes part in a running project of the document (its own, or its farm's): "share with all" and the default count it. */
    active: boolean;
};

const MANY = { page: 1, perPage: 500 };

/**
 * The partners who may receive a document: those of its project, and those of
 * the projects its farm takes part in (for a producer's own document, the
 * projects of any of its farms). The database applies the same rule
 * (private.document_share_partners). A cancelled project, or an enrollment the
 * farm withdrew from, still allows a share by hand, but not "share with all"
 * nor the default.
 */
export const useShareTargets = (document: Pick<DocumentRecord, 'farm_id' | 'producer_id' | 'project_id'>, enabled = true) => {
    const ownProject = document.project_id ?? null;
    const byFarm = enabled && Boolean(document.producer_id);
    const { data: enrollments = [], isPending: enrollmentsPending } = useGetList<Enrollment>(
        'project_farms',
        {
            filter: document.farm_id ? { farm_id: document.farm_id } : { producer_id: document.producer_id },
            pagination: MANY,
            sort: { field: 'created_at', order: 'ASC' },
        },
        { enabled: byFarm },
    );
    const projectIds = [...new Set([...(ownProject ? [ownProject] : []), ...(byFarm ? enrollments.map((row) => row.project_id) : [])])];
    const activeProjects = new Set(
        enrollments.filter((row) => row.status !== 'withdrawn' && row.project?.status !== 'cancelled').map((row) => row.project_id),
    );
    const { data: links = [], isPending: linksPending } = useGetList<ProjectLink>(
        'project_partners',
        { filter: { project_id: projectIds }, pagination: MANY, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: enabled && projectIds.length > 0 },
    );
    const activeKey = byFarm ? [...activeProjects].sort().join(',') : '';
    const targets = useMemo(() => {
        const active = new Set(activeKey.split(',').filter(Boolean));
        const byPartner = new Map<string, ShareTarget>();
        for (const link of links) {
            if (!link.partner) continue;
            const entry = byPartner.get(link.partner_id) ?? { partner: link.partner, projects: [], inactive: [], active: false };
            const label = link.project?.code || link.project?.name || '';
            // The document's own project counts while it is not cancelled; a farm's projects while the farm takes part.
            const running = (link.project_id === ownProject && link.project?.status !== 'cancelled') || active.has(link.project_id);
            if (running) {
                entry.active = true;
                if (label && !entry.projects.includes(label)) entry.projects.push(label);
            } else if (label && !entry.inactive.includes(label)) entry.inactive.push(label);
            byPartner.set(link.partner_id, entry);
        }
        return [...byPartner.values()].sort((a, b) => Number(b.active) - Number(a.active) || a.partner.name.localeCompare(b.partner.name));
    }, [links, activeKey, ownProject]);
    return { targets, isPending: enabled && ((byFarm && enrollmentsPending) || (projectIds.length > 0 && linksPending)) };
};

/**
 * Who outside the team sees this document: one switch per partner of the
 * document's projects, "share with all" and "remove from all", and the
 * organization's default for new documents. Partners' users are told of each
 * share.
 */
export const DocumentSharingCard = ({ document }: { document: DocumentRecord }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const dataProvider = useDataProvider();
    const { canAccess: canShare } = useCanAccess({ resource: 'document_shares', action: 'create' });
    // Partners see the documents of their projects: one with neither a project nor a producer has nobody to share with.
    const linked = Boolean(document.project_id || document.producer_id);
    const { targets, isPending } = useShareTargets(document, linked);
    const { data: shares = [], refetch } = useGetList<Share>('document_shares', {
        filter: { document_id: document.id },
        pagination: MANY,
        sort: { field: 'created_at', order: 'ASC' },
    });
    const partnerIds = [...new Set([...targets.map((target) => String(target.partner.id)), ...shares.map((share) => share.partner_id)])];
    const { data: members = [] } = useGetList<Member>(
        'memberships',
        { filter: { partner_id: partnerIds, status: 'active' }, pagination: MANY, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: partnerIds.length > 0 },
    );
    const [busy, setBusy] = useState<string | null>(null);

    const usersOf = (partnerId: string) => members.filter((member) => member.partner_id === partnerId).length;
    const shareOf = (partnerId: string) => shares.find((share) => share.partner_id === partnerId);
    // Shared before the partner left the document's projects: no longer seen, can be withdrawn.
    const stale = shares.filter((share) => !targets.some((target) => String(target.partner.id) === share.partner_id));
    const missing = targets.filter((target) => target.active && !shareOf(String(target.partner.id)));

    const run = async (key: string, action: () => Promise<void>) => {
        setBusy(key);
        try {
            await action();
            await refetch();
            refresh();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(null);
        }
    };

    const toggle = (partnerId: string, on: boolean) =>
        run(partnerId, async () => {
            const share = shareOf(partnerId);
            if (on && !share) {
                await dataProvider.create('document_shares', { data: { document_id: document.id, partner_id: partnerId } });
                notify(usersOf(partnerId) > 0 ? 'app.sharing.shared' : 'app.sharing.shared_no_users', { type: 'success' });
            } else if (!on && share) {
                await dataProvider.delete('document_shares', { id: share.id, previousData: share });
                notify('app.sharing.unshared', { type: 'info' });
            }
        });

    // One statement each: one notification per partner user, one history line per share.
    const shareWithAll = () =>
        run('all', async () => {
            const { error, status } = await supabase
                .from('document_shares')
                .insert(missing.map((target) => ({ document_id: document.id, partner_id: target.partner.id })));
            if (error) raise(error, status);
            notify('app.sharing.shared_all', { type: 'success', messageArgs: { smart_count: missing.length } });
        });
    const removeFromAll = () =>
        run('none', async () => {
            const { error, status } = await supabase.from('document_shares').delete().eq('document_id', document.id);
            if (error) raise(error, status);
            notify('app.sharing.removed_all', { type: 'info' });
        });

    const row = (target: ShareTarget | null, partner: PartnerLike, warning?: string) => {
        const partnerId = String(partner.id);
        const shared = Boolean(shareOf(partnerId));
        const users = usersOf(partnerId);
        const detail = target
            ? [
                  target.projects.join(', '),
                  target.inactive.length > 0 ? translate('app.sharing.inactive_projects', { projects: target.inactive.join(', ') }) : null,
                  users > 0 ? translate('app.sharing.users', { smart_count: users }) : translate('app.sharing.no_users'),
              ]
                  .filter(Boolean)
                  .join(' · ')
            : '';
        return (
            <Stack key={partnerId} direction="row" gap={1.25} alignItems="center" sx={{ py: 0.75, opacity: target && !target.active && !shared ? 0.7 : 1 }}>
                <PartnerLogo partner={partner} size={34} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography
                        variant="body2"
                        component={Link}
                        to={`/partners/${partnerId}/show/portal`}
                        sx={{ fontWeight: 700, color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                        noWrap
                    >
                        {partner.name}
                    </Typography>
                    <Typography variant="caption" color={warning ? 'warning.main' : 'text.secondary'} component="p">
                        {warning ?? detail}
                    </Typography>
                </Box>
                {busy === partnerId ? (
                    <CircularProgress size={20} sx={{ mx: 1.5 }} />
                ) : (
                    <Tooltip title={translate(shared ? 'app.sharing.switch_off' : 'app.sharing.switch_on', { partner: partner.name })} disableInteractive>
                        <span>
                            <Switch
                                checked={shared}
                                disabled={!canShare || busy !== null}
                                onChange={(event) => toggle(partnerId, event.target.checked)}
                                slotProps={{ input: { 'aria-label': translate('app.sharing.switch_label', { partner: partner.name }) } }}
                            />
                        </span>
                    </Tooltip>
                )}
            </Stack>
        );
    };

    const sharedCount = shares.length - stale.length;
    const hasTargets = targets.length > 0 || stale.length > 0;
    if (!linked && shares.length === 0) {
        return (
            <SectionCard title="app.sharing.title" icon={<PartnersIcon />} subtitle={translate('app.sharing.private')}>
                <Typography variant="body2" color="text.secondary">
                    {translate('app.sharing.no_link')}
                </Typography>
            </SectionCard>
        );
    }
    // Nobody to share with: say where the partners would have come from.
    const noPartner = document.project_id
        ? document.producer_id
            ? 'app.sharing.no_partner_any'
            : 'app.sharing.no_partner_project'
        : document.farm_id
          ? 'app.sharing.no_partner_farm'
          : 'app.sharing.no_partner_producer';
    return (
        <SectionCard
            title="app.sharing.title"
            icon={<PartnersIcon />}
            subtitle={
                sharedCount > 0
                    ? translate('app.sharing.shared_with_of', { smart_count: sharedCount, total: targets.length })
                    : translate('app.sharing.private')
            }
        >
            {isPending ? (
                <CircularProgress size={22} />
            ) : !hasTargets ? (
                <Typography variant="body2" color="text.secondary">
                    {translate(noPartner)}
                </Typography>
            ) : (
                <>
                    {canShare && (
                        <Stack direction="row" gap={1} sx={{ mb: 1 }}>
                            <Button
                                size="small"
                                variant="outlined"
                                startIcon={busy === 'all' ? <CircularProgress size={16} /> : <GroupAddOutlinedIcon />}
                                disabled={busy !== null || missing.length === 0}
                                onClick={shareWithAll}
                                sx={{ flex: 1 }}
                            >
                                {translate('app.sharing.share_all')}
                            </Button>
                            <Button
                                size="small"
                                variant="outlined"
                                color="error"
                                startIcon={busy === 'none' ? <CircularProgress size={16} /> : <GroupRemoveOutlinedIcon />}
                                disabled={busy !== null || shares.length === 0}
                                onClick={removeFromAll}
                                sx={{ flex: 1 }}
                            >
                                {translate('app.sharing.remove_all')}
                            </Button>
                        </Stack>
                    )}
                    <Stack divider={<Box sx={{ borderTop: `1px solid ${tokens.divider}` }} />}>
                        {targets.map((target) => row(target, target.partner))}
                        {stale.map((share) => (share.partner ? row(null, share.partner, translate('app.sharing.stale')) : null))}
                    </Stack>
                </>
            )}
            {!canShare && targets.length > 0 && (
                <Alert severity="info" sx={{ mt: 1.5 }}>
                    {translate('app.sharing.read_only')}
                </Alert>
            )}
            <SharingDefaultLine />
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.25 }}>
                {translate('app.sharing.hint')}
            </Typography>
        </SectionCard>
    );
};
