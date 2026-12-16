import { useMemo } from 'react';
import { Box, CircularProgress, Stack, Tooltip, Typography } from '@mui/material';
import { useGetList, useGetMany, useLocaleState, useTranslate, type RaRecord } from 'react-admin';
import { ActorAvatar } from '../history/HistoryTimeline';
import { describeChange, fieldChanges, type AuditRow, type HistoryLookups } from '../history/historyText';
import { formatDateTime, timeAgo } from '../lib/format';
import { tokens } from '../theme';
import { targetsOf, type Deliverable } from './model';

type Named = RaRecord & { name?: string; code?: string | null; display_name?: string; full_name?: string | null; email?: string };

/** Only a step's place changed (moved up or down): nothing a reader needs to see. */
const onlyMoved = (row: AuditRow) =>
    row.action === 'update' && (row.changed_fields ?? []).every((field) => ['position', 'updated_at'].includes(field));

/** The ids a set of rows names in one column, the livrable's own links first known. */
const idsIn = (rows: AuditRow[], column: string) => {
    const found = new Set<string>();
    for (const row of rows) {
        for (const side of [row.old_data, row.new_data]) {
            const value = side?.[column];
            if (value) found.add(String(value));
        }
    }
    return [...found];
};

/**
 * Every change of a livrable, its steps and its links, newest first: who,
 * what, when, and for a change the fields before and after (audit_log,
 * readable by the team).
 */
export const DeliverableHistory = ({ deliverable }: { deliverable: Deliverable }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { data = [], isPending } = useGetList<AuditRow>('audit_log', {
        filter: { deliverable_id: deliverable.id },
        sort: { field: 'created_at', order: 'DESC' },
        pagination: { page: 1, perPage: 300 },
    });
    const rows = useMemo(() => data.filter((row) => !onlyMoved(row)), [data]);

    const people = useMemo(() => [...new Set([...rows.map((row) => row.actor_id).filter((id): id is string => Boolean(id)), ...idsIn(rows, 'responsible_id')])], [rows]);
    const { data: profiles = [] } = useGetMany<Named>('profiles', { ids: people }, { enabled: people.length > 0 });
    // What links pointed to, when the livrable no longer holds them.
    const linkRows = useMemo(() => rows.filter((row) => row.table_name === 'deliverable_links'), [rows]);
    const { data: projects = [] } = useGetMany<Named>('projects', { ids: idsIn(linkRows, 'project_id') }, { enabled: linkRows.length > 0 });
    const { data: farms = [] } = useGetMany<Named>('farms', { ids: idsIn(linkRows, 'farm_id') }, { enabled: linkRows.length > 0 });
    const { data: producers = [] } = useGetMany<Named>('producers', { ids: idsIn(linkRows, 'producer_id') }, { enabled: linkRows.length > 0 });
    const { data: partners = [] } = useGetMany<Named>('partners', { ids: idsIn(linkRows, 'partner_id') }, { enabled: linkRows.length > 0 });
    const { data: parties = [] } = useGetMany<Named>('external_parties', { ids: idsIn(linkRows, 'external_party_id') }, { enabled: linkRows.length > 0 });

    const nameOf = (id: string | null) => {
        const profile = profiles.find((item) => item.id === id);
        return profile?.full_name || profile?.email || null;
    };
    const lookups: HistoryLookups = useMemo(() => {
        const own = targetsOf(deliverable);
        const named = (kind: string, list: Named[], name: (item: Named) => string) =>
            new Map([...own.filter((target) => target.kind === kind).map((target) => [target.id, target.name] as const), ...list.map((item) => [String(item.id), name(item)] as const)]);
        return {
            people: new Map(profiles.map((profile) => [String(profile.id), profile.full_name || profile.email || ''])),
            projects: new Map(projects.map((project) => [String(project.id), { name: String(project.name ?? ''), code: project.code ?? null }])),
            farms: named('farm', farms, (item) => String(item.name ?? '')),
            producers: named('producer', producers, (item) => String(item.display_name ?? '')),
            partners: named('partner', partners, (item) => String(item.name ?? '')),
            externalParties: named('external_party', parties, (item) => String(item.name ?? '')),
        };
    }, [deliverable, profiles, projects, farms, producers, partners, parties]);

    if (isPending) {
        return (
            <Box sx={{ display: 'grid', placeItems: 'center', py: 4 }}>
                <CircularProgress size={28} />
            </Box>
        );
    }
    if (rows.length === 0) {
        return (
            <Typography variant="body2" color="text.secondary">
                {translate('app.history.empty')}
            </Typography>
        );
    }
    return (
        <Stack component="ol" gap={0} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {rows.map((row, index) => {
                const actor = nameOf(row.actor_id) ?? row.actor_email;
                const changes = fieldChanges(row, translate, locale, lookups);
                return (
                    <Box component="li" key={row.id} sx={{ display: 'flex', gap: 1.5, py: 1.5, borderTop: index === 0 ? 0 : `1px solid ${tokens.divider}` }}>
                        <ActorAvatar name={actor} id={row.actor_id} size={32} />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography variant="body2" sx={{ lineHeight: 1.45 }}>
                                <Box component="strong" sx={{ fontWeight: 700 }}>
                                    {actor ?? translate('app.history.system')}
                                </Box>{' '}
                                {describeChange(row, translate, locale, lookups)}
                            </Typography>
                            <Tooltip title={formatDateTime(row.created_at, locale)} placement="bottom-start">
                                <Typography variant="caption" color="text.secondary">
                                    {timeAgo(row.created_at, locale)}
                                </Typography>
                            </Tooltip>
                            {changes.length > 0 && (
                                <Box
                                    sx={{
                                        mt: 1,
                                        p: 1.25,
                                        borderRadius: 2,
                                        bgcolor: tokens.surface,
                                        border: `1px solid ${tokens.divider}`,
                                        display: 'grid',
                                        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(120px, max-content) minmax(0, 1fr)' },
                                        columnGap: 2,
                                        rowGap: 0.75,
                                    }}
                                >
                                    {changes.map((change) => (
                                        <Box key={change.field} sx={{ display: 'contents' }}>
                                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                                                {change.label}
                                            </Typography>
                                            <Typography variant="body2" component="div" sx={{ minWidth: 0, wordBreak: 'break-word' }}>
                                                <Box component="span" sx={{ color: 'text.secondary', textDecoration: 'line-through' }}>
                                                    {change.before}
                                                </Box>
                                                <Box component="span" sx={{ mx: 0.75, color: 'text.disabled' }}>
                                                    →
                                                </Box>
                                                <Box component="span" sx={{ fontWeight: 700 }}>
                                                    {change.after}
                                                </Box>
                                            </Typography>
                                        </Box>
                                    ))}
                                </Box>
                            )}
                        </Box>
                    </Box>
                );
            })}
        </Stack>
    );
};
