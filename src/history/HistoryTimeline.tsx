import { useMemo, useState } from 'react';
import { Avatar, Box, Button, Chip, CircularProgress, Stack, Tooltip, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { useGetList, useGetMany, useLocaleState, useTranslate, type RaRecord } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { HistoryIcon } from '../icons';
import { formatDateTime, timeAgo } from '../lib/format';
import { colorFor, initials } from '../lib/people';
import { tokens } from '../theme';
import { useOrgList } from '../orgLists/orgLists';
import { usePracticeCatalogue } from '../practices/usePracticeCatalogue';
import { ACTION_COLORS, describeChange, fieldChanges, type AuditRow, type HistoryLookups } from './historyText';

const TABLES = [
    'producers', 'producer_contacts', 'farms', 'farm_transfers', 'project_farms', 'farm_practices', 'farm_practice_years', 'farm_practice_notes',
    'farm_carbon_assessments', 'livestock_inventories', 'farm_inputs', 'documents', 'document_versions', 'document_shares',
    'emission_estimates', 'producer_assignments',
] as const;

/** Enrollments recorded before projects enrolled farms (public.project_producers) read as farm enrollments. */
const WITH_OLDER: Record<string, string[]> = { project_farms: ['project_farms', 'project_producers'] };

/** Names for the practice, project, farm, partner, external party and document ids the history rows hold. */
const useHistoryLookups = (rows: AuditRow[]): HistoryLookups => {
    const { practices } = usePracticeCatalogue();
    const clientTypes = useOrgList('client_types');
    const categories = useOrgList('document_categories');
    const { data: partners = [] } = useGetList<RaRecord & { name: string }>('partners', {
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'name', order: 'ASC' },
    });
    // External parties: a document can be filed under one (documents.external_party_id).
    const { data: externalParties = [] } = useGetList<RaRecord & { name: string }>('external_parties', {
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'name', order: 'ASC' },
    });
    // A share's document may be gone since: its title is then not known.
    const documentIds = useMemo(
        () => [...new Set(rows.filter((row) => row.table_name === 'document_shares').map((row) => String((row.new_data ?? row.old_data)?.document_id ?? '')))].filter(Boolean),
        [rows],
    );
    const { data: documents = [] } = useGetMany<RaRecord & { title: string }>('documents', { ids: documentIds }, { enabled: documentIds.length > 0 });
    const { data: projects = [] } = useGetList<RaRecord & { name: string; code: string | null }>('projects', {
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'name', order: 'ASC' },
    });
    const { data: farms = [] } = useGetList<RaRecord & { name: string }>('farms', {
        pagination: { page: 1, perPage: 2000 },
        sort: { field: 'name', order: 'ASC' },
    });
    return useMemo(
        () => ({
            practices: new Map(practices.map((practice) => [practice.id, { code: practice.code, name: practice.name }])),
            projects: new Map(projects.map((project) => [String(project.id), { name: project.name, code: project.code }])),
            farms: new Map(farms.map((farm) => [String(farm.id), farm.name])),
            partners: new Map(partners.map((partner) => [String(partner.id), partner.name])),
            externalParties: new Map(externalParties.map((party) => [String(party.id), party.name])),
            documents: new Map(documents.map((document) => [String(document.id), document.title])),
            options: { client_type: clientTypes.label, document_category: categories.label },
        }),
        [practices, projects, farms, partners, externalParties, documents, clientTypes, categories],
    );
};
const ACTIONS = ['insert', 'update', 'delete'] as const;

type Profile = RaRecord & { full_name: string | null; email: string };

/** Who made each change: the colleague's name when the profile is visible, else the stored email. */
const useActors = (rows: AuditRow[]) => {
    const ids = useMemo(() => [...new Set(rows.map((row) => row.actor_id).filter((id): id is string => Boolean(id)))], [rows]);
    const { data: profiles } = useGetMany<Profile>('profiles', { ids }, { enabled: ids.length > 0 });
    return (row: AuditRow) => {
        const profile = profiles?.find((item) => item.id === row.actor_id);
        return profile?.full_name || profile?.email || row.actor_email || null;
    };
};

export const ActorAvatar = ({ name, id, size = 32 }: { name: string | null; id: string | null; size?: number }) => (
    <Avatar
        sx={{
            width: size,
            height: size,
            fontSize: size * 0.4,
            fontWeight: 700,
            bgcolor: name ? colorFor(id ?? name) : tokens.surfaceSunken,
            color: name ? '#fff' : tokens.textSecondary,
        }}
    >
        {name ? initials(name) : '⚙'}
    </Avatar>
);

const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((value) => value !== item) : [...list, item]);

/** Every recorded change to a producer and its farms, documents and estimates: who, what, when. */
export const HistoryTimeline = ({ producerId }: { producerId: string }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [tables, setTables] = useState<string[]>([]);
    const [actions, setActions] = useState<string[]>([]);
    const [perPage, setPerPage] = useState(25);

    const { data: rows = [], total = 0, isPending } = useGetList<AuditRow>('audit_log', {
        filter: {
            producer_id: producerId,
            table_name: tables.length > 0 ? tables.flatMap((table) => WITH_OLDER[table] ?? [table]) : undefined,
            action: actions.length > 0 ? actions : undefined,
        },
        pagination: { page: 1, perPage },
        sort: { field: 'created_at', order: 'DESC' },
    });
    const actorOf = useActors(rows);
    const lookups = useHistoryLookups(rows);

    return (
        <SectionCard title="app.history.title" icon={<HistoryIcon />} subtitle={translate('app.history.subtitle')}>
            <Stack gap={1} sx={{ mb: 2.5 }}>
                <Stack direction="row" gap={0.75} flexWrap="wrap" alignItems="center">
                    {TABLES.map((table) => (
                        <Chip
                            key={table}
                            size="small"
                            label={translate(`app.history.table.${table}`)}
                            color={tables.includes(table) ? 'primary' : 'default'}
                            variant={tables.includes(table) ? 'filled' : 'outlined'}
                            onClick={() => setTables((current) => toggle(current, table))}
                        />
                    ))}
                </Stack>
                <Stack direction="row" gap={0.75} flexWrap="wrap" alignItems="center">
                    {ACTIONS.map((action) => (
                        <Chip
                            key={action}
                            size="small"
                            label={translate(`app.history.action.${action}`)}
                            variant={actions.includes(action) ? 'filled' : 'outlined'}
                            onClick={() => setActions((current) => toggle(current, action))}
                            sx={
                                actions.includes(action)
                                    ? { bgcolor: ACTION_COLORS[action], color: '#fff', '&:hover': { bgcolor: ACTION_COLORS[action] } }
                                    : { borderColor: ACTION_COLORS[action], color: ACTION_COLORS[action] }
                            }
                        />
                    ))}
                    {(tables.length > 0 || actions.length > 0) && (
                        <Button size="small" onClick={() => { setTables([]); setActions([]); }}>
                            {translate('app.filters.reset')}
                        </Button>
                    )}
                </Stack>
            </Stack>

            {isPending ? (
                <Box sx={{ display: 'grid', placeItems: 'center', py: 4 }}>
                    <CircularProgress size={28} />
                </Box>
            ) : rows.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
                    {translate('app.history.empty')}
                </Typography>
            ) : (
                <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, position: 'relative' }}>
                    {rows.map((row, index) => {
                        const actor = actorOf(row);
                        const changes = fieldChanges(row, translate, locale, lookups);
                        return (
                            <Box
                                component="li"
                                key={row.id}
                                sx={{ display: 'flex', gap: 1.75, position: 'relative', pb: index === rows.length - 1 ? 0 : 2.5 }}
                            >
                                {index < rows.length - 1 && (
                                    <Box sx={{ position: 'absolute', left: 17, top: 40, bottom: 4, width: 2, bgcolor: tokens.divider, borderRadius: 1 }} />
                                )}
                                <Box sx={{ position: 'relative', flexShrink: 0, alignSelf: 'flex-start' }}>
                                    <ActorAvatar name={actor} id={row.actor_id} size={36} />
                                    <Box
                                        sx={{
                                            position: 'absolute',
                                            right: -2,
                                            bottom: -2,
                                            width: 13,
                                            height: 13,
                                            borderRadius: '50%',
                                            bgcolor: ACTION_COLORS[row.action],
                                            border: `2px solid ${tokens.paper}`,
                                        }}
                                    />
                                </Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ lineHeight: 1.45 }}>
                                        <Box component="strong" sx={{ fontWeight: 700 }}>
                                            {actor ?? translate('app.history.system')}
                                        </Box>{' '}
                                        {describeChange(row, translate, locale, lookups)}
                                    </Typography>
                                    <Tooltip title={formatDateTime(row.created_at, locale)} placement="bottom-start">
                                        <Typography variant="caption" color="text.secondary">
                                            {timeAgo(row.created_at, locale)} · {translate(`app.history.table.${row.table_name}`, { _: row.table_name })}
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
                                                        {change.valueless ? (
                                                            translate('app.history.updated')
                                                        ) : (
                                                            <>
                                                                <Box component="span" sx={{ color: 'text.secondary', textDecoration: 'line-through' }}>
                                                                    {change.before}
                                                                </Box>
                                                                <Box component="span" sx={{ mx: 0.75, color: 'text.disabled' }}>
                                                                    →
                                                                </Box>
                                                                <Box component="span" sx={{ fontWeight: 700 }}>
                                                                    {change.after}
                                                                </Box>
                                                            </>
                                                        )}
                                                    </Typography>
                                                </Box>
                                            ))}
                                        </Box>
                                    )}
                                </Box>
                            </Box>
                        );
                    })}
                </Box>
            )}
            {rows.length < total && (
                <Box sx={{ textAlign: 'center', mt: 2 }}>
                    <Button variant="outlined" onClick={() => setPerPage((current) => current + 25)}>
                        {translate('app.history.more', { count: total - rows.length })}
                    </Button>
                </Box>
            )}
        </SectionCard>
    );
};

/** The right-hand block of a producer's profile: the last few changes, one line each. */
export const LatestChangesCard = ({ producerId, historyPath }: { producerId: string; historyPath: string }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { data: rows = [], isPending } = useGetList<AuditRow>('audit_log', {
        filter: { producer_id: producerId },
        pagination: { page: 1, perPage: 5 },
        sort: { field: 'created_at', order: 'DESC' },
    });
    const actorOf = useActors(rows);
    const lookups = useHistoryLookups(rows);

    return (
        <SectionCard
            title="app.history.latest"
            icon={<HistoryIcon size={20} />}
            action={
                <Button size="small" component={Link} to={historyPath}>
                    {translate('app.history.see_all')}
                </Button>
            }
        >
            {isPending ? (
                <Box sx={{ display: 'grid', placeItems: 'center', py: 2 }}>
                    <CircularProgress size={22} />
                </Box>
            ) : rows.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                    {translate('app.history.empty')}
                </Typography>
            ) : (
                <Stack component="ul" gap={1.25} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {rows.map((row) => {
                        const actor = actorOf(row);
                        return (
                            <Stack component="li" key={row.id} direction="row" gap={1.25} alignItems="flex-start">
                                <ActorAvatar name={actor} id={row.actor_id} size={26} />
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ fontSize: 13.5, lineHeight: 1.4 }}>
                                        <strong>{actor ?? translate('app.history.system')}</strong> {describeChange(row, translate, locale, lookups)}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        {timeAgo(row.created_at, locale)}
                                    </Typography>
                                </Box>
                            </Stack>
                        );
                    })}
                </Stack>
            )}
        </SectionCard>
    );
};
