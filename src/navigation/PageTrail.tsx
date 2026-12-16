import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Box, Button, ButtonBase, IconButton, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, Skeleton, Tooltip } from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { useGetIdentity, useGetList, useGetOne, useTranslate, type RaRecord } from 'react-admin';
import { Link, useLocation } from 'react-router-dom';
import { useCompact } from '../compact/useCompact';
import { DocumentsIcon, EmissionsIcon, ExternalPartiesIcon, FarmsIcon, PartnersIcon, ProjectsIcon, TeamIcon } from '../icons';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { tint, tokens } from '../theme';
import {
    PAGE_LABELS,
    enterPage,
    labelOf,
    lastPathOf,
    originOf,
    pageKey,
    parseRoute,
    recordKey,
    rememberPath,
    setStoreOwner,
    type Route,
    type Visit,
} from './trailStore';

type Crumb = {
    key: string;
    /** Missing while the record loads. */
    label?: string;
    /** Missing on the page itself. */
    to?: string;
    icon?: ReactNode;
    loading?: boolean;
    /** The page's own step can open a menu (another farm of the same producer). */
    switcher?: { farm: RaRecord; producerName: string; tab: string };
};

const OWNED = new Set(['farms', 'emission_estimates', 'documents']);

/**
 * The steps above the open page, built from its record: a farm sits under its
 * producer, an estimate or a document under its farm. Links up go back to
 * the tab that was open there, else to the tab that lists the step below.
 */
const useTrail = (route: Route, routeState: unknown): { crumbs: Crumb[]; ready: boolean } => {
    const translate = useTranslate();
    const resource = route.type === 'page' ? '' : route.resource;
    const id = route.type === 'show' || route.type === 'edit' ? route.id : '';
    const tab = route.type === 'show' ? route.tab : '';

    // No second try (as the pages themselves): three of them kept a missing record's page blank for seven seconds
    // before it could say anything. The trail only decorates the page; a failed lookup leaves a step out.
    const { data: record, isLoading: recordLoading } = useGetOne(resource || 'producers', { id }, { enabled: Boolean(resource && id), retry: false });
    const stateProducer = (routeState as { record?: { producer_id?: string } } | null)?.record?.producer_id;
    const producerId =
        route.type === 'show' && OWNED.has(resource) ? record?.producer_id : route.type === 'create' && resource === 'farms' ? stateProducer : undefined;
    const { data: producer, isLoading: producerLoading } = useGetOne('producers', { id: producerId ?? '' }, { enabled: Boolean(producerId), retry: false });
    const farmId = route.type === 'show' && (resource === 'emission_estimates' || resource === 'documents') ? record?.farm_id : undefined;
    const { data: farm, isLoading: farmLoading } = useGetOne('farms', { id: farmId ?? '' }, { enabled: Boolean(farmId), retry: false });
    // A document of no producer sits under its project, else its partner, else its external party, else the list of documents.
    const ownerOf =
        route.type === 'show' && resource === 'documents' && record && !record.producer_id
            ? record.project_id
                ? { resource: 'projects', id: String(record.project_id) }
                : record.partner_id
                  ? { resource: 'partners', id: String(record.partner_id) }
                  : record.external_party_id
                    ? { resource: 'external_parties', id: String(record.external_party_id) }
                    : null
            : null;
    const { data: owner, isLoading: ownerLoading } = useGetOne(ownerOf?.resource ?? 'projects', { id: ownerOf?.id ?? '' }, { enabled: Boolean(ownerOf), retry: false });

    return useMemo(() => {
        const list = (path: string): Crumb => ({ key: path, label: translate(PAGE_LABELS[path]), to: path });
        const own = (label: string | undefined, icon?: ReactNode, switcher?: Crumb['switcher']): Crumb => ({
            key: pageKey(route),
            label,
            icon,
            loading: recordLoading,
            switcher,
        });
        const producerStep = (below: string): Crumb[] => {
            if (!producerId) return [];
            const key = recordKey('producers', producerId);
            if (!producer) return producerLoading ? [{ key, loading: true }] : [];
            return [
                {
                    key,
                    label: producer.display_name,
                    to: lastPathOf(key, `/producers/${encodeURIComponent(producerId)}/show/${below}`),
                    icon: <ProducerAvatar producer={producer as never} size={20} sx={{ fontSize: 9 }} />,
                },
            ];
        };
        const farmStep = (below: string): Crumb[] => {
            if (!farmId) return [];
            const key = recordKey('farms', farmId);
            if (!farm) return farmLoading ? [{ key, loading: true }] : [];
            return [{ key, label: farm.name, to: lastPathOf(key, `/farms/${encodeURIComponent(farmId)}/show/${below}`), icon: <FarmsIcon size={18} /> }];
        };
        const icon = { size: 18 };

        let crumbs: Crumb[] = [];
        if (route.type === 'show') {
            if (resource === 'producers') {
                crumbs = [list('/producers'), own(record?.display_name, record ? <ProducerAvatar producer={record as never} size={20} sx={{ fontSize: 9 }} /> : undefined)];
            } else if (resource === 'farms') {
                crumbs = [
                    list('/producers'),
                    ...producerStep('farms'),
                    own(record?.name, <FarmsIcon {...icon} />, record && producer ? { farm: record, producerName: producer.display_name, tab } : undefined),
                ];
            } else if (resource === 'emission_estimates') {
                crumbs = [
                    list('/producers'),
                    ...producerStep('farms'),
                    ...farmStep('estimates'),
                    own(record ? translate('app.estimate.title', { year: record.year }) : undefined, <EmissionsIcon {...icon} />),
                ];
            } else if (resource === 'documents' && record && !record.producer_id) {
                const ownerStep = (): Crumb[] => {
                    if (!ownerOf) return [];
                    const key = recordKey(ownerOf.resource, ownerOf.id);
                    if (!owner) return ownerLoading ? [{ key, loading: true }] : [];
                    const Icon = ownerOf.resource === 'projects' ? ProjectsIcon : ownerOf.resource === 'partners' ? PartnersIcon : ExternalPartiesIcon;
                    return [{ key, label: owner.name, to: lastPathOf(key, `/${ownerOf.resource}/${encodeURIComponent(ownerOf.id)}/show/documents`), icon: <Icon size={18} /> }];
                };
                crumbs = [list(ownerOf ? `/${ownerOf.resource}` : '/documents'), ...ownerStep(), own(record.title, <DocumentsIcon {...icon} />)];
            } else if (resource === 'documents') {
                crumbs = [
                    list('/producers'),
                    ...producerStep(farmId ? 'farms' : 'documents'),
                    ...farmStep('documents'),
                    own(record?.title, <DocumentsIcon {...icon} />),
                ];
            } else if (resource === 'projects') {
                crumbs = [list('/projects'), own(record?.name, <ProjectsIcon {...icon} />)];
            } else if (resource === 'partners') {
                crumbs = [list('/partners'), own(record?.name, <PartnersIcon {...icon} />)];
            } else if (resource === 'external_parties') {
                crumbs = [list('/external_parties'), own(record?.name, <ExternalPartiesIcon {...icon} />)];
            }
        } else if (route.type === 'edit' && resource === 'memberships') {
            crumbs = [list('/memberships'), own(record?.profile?.full_name || record?.profile?.email, <TeamIcon {...icon} />)];
        } else if (route.type === 'create') {
            const form = (label: string): Crumb => ({ key: pageKey(route), label: translate(label) });
            if (resource === 'producers') crumbs = [list('/producers'), form('app.producer.create_title')];
            else if (resource === 'farms') crumbs = producerId ? [list('/producers'), ...producerStep('farms'), form('app.farm.create_title')] : [list('/farms'), form('app.farm.create_title')];
            else if (resource === 'projects') crumbs = [list('/projects'), form('app.projects.create_title')];
            else if (resource === 'partners') crumbs = [list('/partners'), form('app.partners.create_title')];
            else if (resource === 'external_parties') crumbs = [list('/external_parties'), form('app.external_parties.create_title')];
            else if (resource === 'memberships') crumbs = [list('/memberships'), form('app.members.add')];
        }
        // A step that could not be read (deleted, or out of reach) is left out;
        // a page whose own record could not be read gets no trail.
        const page = crumbs[crumbs.length - 1];
        if (page && !page.loading && !page.label) return { crumbs: [], ready: true };
        const settled = crumbs.filter((crumb) => crumb.loading || crumb.label);
        return { crumbs: settled, ready: !settled.some((crumb) => crumb.loading) };
    }, [route, resource, tab, record, recordLoading, producerId, producer, producerLoading, farmId, farm, farmLoading, ownerOf?.resource, ownerOf?.id, owner, ownerLoading, translate]);
};

const crumbSx = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.75,
    minWidth: 0,
    maxWidth: { xs: '100%', sm: 300 },
    px: 0.875,
    py: 0.375,
    borderRadius: '8px',
    fontSize: 13.5,
    fontWeight: 600,
    lineHeight: 1.45,
    color: 'text.secondary',
    textDecoration: 'none',
    '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 1 },
} as const;

const hoverSx = { '&:hover': { bgcolor: tint(tokens.primary, 10), color: 'text.primary' } } as const;

/** The step's picture: decoration only, the name says it all. */
const CrumbIcon = ({ icon }: { icon: ReactNode }) =>
    icon ? (
        <Box component="span" aria-hidden sx={{ display: 'inline-flex', flexShrink: 0 }}>
            {icon}
        </Box>
    ) : null;

const Ellipsis = ({ children }: { children: ReactNode }) => (
    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
        {children}
    </Box>
);

/** The farm's own step: a button that lists the producer's other farms, opened on the same tab. */
const FarmSwitcher = ({ crumb, farm, producerName, tab }: { crumb: Crumb; farm: RaRecord; producerName: string; tab: string }) => {
    const translate = useTranslate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const { data: farms = [] } = useGetList('farms', {
        filter: { producer_id: farm.producer_id },
        pagination: { page: 1, perPage: 100 },
        sort: { field: 'name', order: 'ASC' },
    });
    const label = (
        <>
            <CrumbIcon icon={crumb.icon} />
            <Ellipsis>{crumb.label}</Ellipsis>
        </>
    );
    if (farms.length < 2) {
        return (
            <Box component="span" aria-current="page" sx={{ ...crumbSx, color: 'text.primary', fontWeight: 700 }}>
                {label}
            </Box>
        );
    }
    // The practices tab only exists on farms that follow practices.
    const pathFor = (other: RaRecord) => {
        const keepsTab = tab && (tab !== 'practices' || other.reduction_practices === 'yes' || other.reduction_practices === 'pending');
        return `/farms/${encodeURIComponent(String(other.id))}/show${keepsTab ? `/${tab}` : ''}`;
    };
    return (
        <>
            <Tooltip title={translate('app.nav.switch_farm')}>
                <ButtonBase
                    aria-current="page"
                    aria-haspopup="menu"
                    aria-expanded={anchor ? 'true' : undefined}
                    onClick={(event) => setAnchor(event.currentTarget)}
                    sx={{ ...crumbSx, ...hoverSx, color: 'text.primary', fontWeight: 700, fontFamily: 'inherit', border: `1px solid ${tokens.divider}` }}
                >
                    {label}
                    <ExpandMoreRoundedIcon sx={{ fontSize: 18, ml: -0.25, color: 'text.secondary' }} />
                </ButtonBase>
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { minWidth: 260, maxWidth: 360 } } }}>
                <ListSubheader sx={{ lineHeight: 2.4, fontWeight: 700, bgcolor: 'transparent' }}>{translate('app.nav.farms_of', { name: producerName })}</ListSubheader>
                {farms.map((other) => {
                    const current = String(other.id) === String(farm.id);
                    return (
                        <MenuItem key={other.id} component={Link} to={pathFor(other)} selected={current} onClick={() => setAnchor(null)}>
                            <ListItemIcon>
                                <FarmsIcon size={20} />
                            </ListItemIcon>
                            <ListItemText
                                primary={other.name}
                                secondary={[other.city, other.region].filter(Boolean).join(', ') || undefined}
                                slotProps={{ primary: { noWrap: true, sx: { fontWeight: current ? 700 : 500 } }, secondary: { noWrap: true } }}
                            />
                            {current && <CheckRoundedIcon fontSize="small" sx={{ ml: 1.5, color: 'primary.main' }} />}
                        </MenuItem>
                    );
                })}
            </Menu>
        </>
    );
};

const Step = ({ crumb, current }: { crumb: Crumb; current: boolean }) => {
    if (crumb.loading) return <Skeleton variant="rounded" width={120} height={24} sx={{ mx: 0.75 }} />;
    if (current && crumb.switcher) return <FarmSwitcher crumb={crumb} {...crumb.switcher} />;
    if (current || !crumb.to) {
        return (
            <Box component="span" aria-current="page" sx={{ ...crumbSx, color: 'text.primary', fontWeight: 700 }}>
                <CrumbIcon icon={crumb.icon} />
                <Ellipsis>{crumb.label}</Ellipsis>
            </Box>
        );
    }
    return (
        <Box component={Link} to={crumb.to} sx={{ ...crumbSx, ...hoverSx }}>
            <CrumbIcon icon={crumb.icon} />
            <Ellipsis>{crumb.label}</Ellipsis>
        </Box>
    );
};

/**
 * Above every record page (producer, farm, estimate, document, project,
 * partner) and creation form: where the page sits (Producteurs › producer ›
 * farm), each step a link; an arrow up one step; and, when the page was
 * opened from elsewhere (a project, the follow-up sheet, a list), a link
 * back there. Lists, the overview and the tools have none: the menu is their
 * way around. Mounted once in the layout, so it outlives page changes.
 */
export const PageTrail = () => {
    const translate = useTranslate();
    const compact = useCompact();
    const location = useLocation();
    const { identity } = useGetIdentity();
    setStoreOwner(identity?.id);

    const route = useMemo(() => parseRoute(location.pathname), [location.pathname]);
    const key = pageKey(route);
    const { crumbs, ready } = useTrail(route, location.state);

    const tracker = useRef<{ current: Visit | null; entry: { key: string; from: Visit | null; returning: boolean } | null }>({ current: null, entry: null });
    const [entered, setEntered] = useState<string | null>(null);

    // Every move: where we are now; a new page also keeps the one it was opened from.
    useEffect(() => {
        const state = tracker.current;
        const path = route.type === 'page' ? `${location.pathname}${location.search}` : location.pathname;
        if (state.current?.key !== key) {
            const returning = Boolean((location.state as { trailReturn?: boolean } | null)?.trailReturn);
            state.entry = { key, from: state.current, returning };
            state.current = { key, path };
        } else {
            state.current.path = path;
        }
        rememberPath(key, path);
        // location.state is read only when the page changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, route.type, location.pathname, location.search]);

    // Once the page's names are known: keep them, and settle where "Revenir à" leads.
    useEffect(() => {
        const state = tracker.current;
        if (!ready || state.entry?.key !== key) return;
        enterPage({
            key,
            label: crumbs[crumbs.length - 1]?.label,
            trail: crumbs.slice(0, -1).map((crumb) => crumb.key),
            from: state.entry.from,
            returning: state.entry.returning,
        });
        state.entry = null;
        setEntered(key);
    }, [ready, key, crumbs]);

    if (crumbs.length < 2) return null;
    const parent = crumbs[crumbs.length - 2];
    // Forms have their own way out (Annuler).
    const origin = entered === key && route.type !== 'create' && route.type !== 'edit' ? originOf(key) : null;
    const originLabel = origin && !crumbs.some((crumb) => crumb.key === origin.key) ? labelOf(origin.key) : undefined;
    const originText = originLabel && (origin!.key.startsWith('/') ? translate(originLabel) : originLabel);
    // A phone's top bar has the back arrow: the trail stays only for what it
    // adds there (the farm menu, the way back to where the page was opened from).
    const switcher = Boolean(crumbs[crumbs.length - 1]?.switcher);
    if (compact && !switcher && !(origin && originText)) return null;

    return (
        <Box
            component="nav"
            aria-label={translate('app.nav.trail')}
            sx={{ display: 'flex', alignItems: 'center', flexWrap: { xs: 'nowrap', sm: 'wrap' }, columnGap: 1, rowGap: 0.75, mb: 1.75, mt: -0.5, minHeight: 34 }}
        >
            {parent.to && !compact && (
                <Tooltip title={parent.label ? translate('app.nav.back_to', { name: parent.label }) : ''}>
                    <IconButton
                        component={Link}
                        to={parent.to}
                        size="small"
                        aria-label={parent.label ? translate('app.nav.back_to', { name: parent.label }) : undefined}
                        sx={{
                            width: 32,
                            height: 32,
                            flexShrink: 0,
                            border: `1px solid ${tokens.divider}`,
                            bgcolor: tokens.paper,
                            color: 'text.primary',
                            '&:hover': { bgcolor: tint(tokens.primary, 10, tokens.paper) },
                        }}
                    >
                        <ArrowBackRoundedIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            )}
            <Box
                component="ol"
                sx={{ display: 'flex', alignItems: 'center', flexWrap: { xs: 'nowrap', sm: 'wrap' }, rowGap: 0.5, listStyle: 'none', m: 0, p: 0, minWidth: 0, flex: { xs: '1 1 0', sm: '1 1 auto' } }}
            >
                {crumbs.map((crumb, index) => {
                    const last = index === crumbs.length - 1;
                    // A phone keeps one line: the step above, and the page itself only
                    // when it opens the farm menu (its name is in the bar and the banner).
                    const hiddenOnPhone = index < crumbs.length - 2 || (last && !crumb.switcher);
                    return (
                        <Box
                            component="li"
                            key={crumb.key}
                            sx={{ display: { xs: hiddenOnPhone ? 'none' : 'flex', sm: 'flex' }, alignItems: 'center', minWidth: 0, flex: { xs: '0 1 auto', sm: 'none' } }}
                        >
                            {index > 0 && (
                                <ChevronRightRoundedIcon
                                    aria-hidden
                                    sx={{ fontSize: 18, color: 'text.disabled', mx: 0.125, display: { xs: index === crumbs.length - 2 ? 'none' : 'block', sm: 'block' } }}
                                />
                            )}
                            <Step crumb={crumb} current={last} />
                        </Box>
                    );
                })}
            </Box>
            {origin && originText && (
                <Tooltip title={translate('app.nav.return_hint')}>
                    <Button
                        component={Link}
                        to={origin.path}
                        state={{ trailReturn: true }}
                        size="small"
                        aria-label={translate('app.nav.return_to', { name: originText })}
                        startIcon={<UndoRoundedIcon />}
                        sx={{
                            ml: 'auto',
                            flexShrink: 0,
                            maxWidth: { xs: 'none', sm: 340 },
                            minWidth: { xs: 34, sm: 0 },
                            height: { xs: 32, sm: 'auto' },
                            // A phone shows the arrow only; the words are in its label.
                            '& .MuiButton-startIcon': { mx: { xs: 0, sm: undefined } },
                            '& .trail-origin-text': { display: { xs: 'none', sm: 'block' } },
                            color: 'text.secondary',
                            fontWeight: 600,
                            textTransform: 'none',
                            borderRadius: '8px',
                            px: { xs: 0.75, sm: 1.25 },
                            border: `1px solid ${tokens.divider}`,
                            bgcolor: tokens.paper,
                            '&:hover': { bgcolor: tint(tokens.primary, 10, tokens.paper), color: 'text.primary' },
                        }}
                    >
                        <Box component="span" className="trail-origin-text" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                            {translate('app.nav.return_to', { name: originText })}
                        </Box>
                    </Button>
                </Tooltip>
            )}
        </Box>
    );
};
