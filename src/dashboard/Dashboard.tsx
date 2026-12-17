import { useMemo } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, ButtonBase, Card, Link, Stack, Typography } from '@mui/material';
import { LinearProgress, Title, useCanAccess, useGetIdentity, useGetList, useLocaleState, usePermissions, useTranslate, type RaRecord } from 'react-admin';
import { COMPACT_SEL, heroRowSx, heroStatsSx, heroTextSx } from '../compact/compactSx';
import { useCompact } from '../compact/useCompact';
import type { EventType } from '../domain';
import type { FarmPractice } from '../farmPractices/incentives';
import { CalendarIcon, EmissionsIcon, FarmsIcon } from '../icons';
import { formatDate, formatNumber, formatPercent } from '../lib/format';
import type { ProjectRecord } from '../projects/ProjectCard';
import { OwnScopeNote, useOwnProducersOnly } from '../common/OwnScope';
import { SectionCard } from '../common/SectionCard';
import { PortalHome } from '../portal/PortalHome';
import { isPartnerUser } from '../providers/access';
import { EVERY_ROW, callRpc } from '../providers/dataProvider';
import { tokens } from '../theme';
import { programFigures, type OverviewAssessment, type OverviewFarm, type ProgramFigures } from './figures';
import { KeyFigures, type KeyFigure } from './KeyFigures';
import { StatTile } from './parts';
import { LeversCard, StepsCard } from './ProgramCards';
import { ProjectsCard } from './ProjectsCard';
import { DeliverablesCard } from './DeliverablesCard';
import { deliverableOverview } from './deliverables';
import { useDeliverables } from '../deliverables/data';
import { useEventTypes } from '../calendar/useEventTypes';

type Summary = { producers_total: number; farms_total: number };

// The same lists as "Suivi du programme", whole: both pages share what is loaded.
const MANY = EVERY_ROW;
const SHOWN_EVENTS_PHONE = 3;

/** The program as the overview tells it, from what the user may see (RLS decides). */
const useProgram = () => {
    const projects = useGetList<ProjectRecord>('projects', { ...MANY, sort: { field: 'start_date', order: 'DESC' } });
    const farms = useGetList<OverviewFarm>('farms', { ...MANY, sort: { field: 'name', order: 'ASC' } });
    const assessments = useGetList<OverviewAssessment>('farm_carbon_assessments', { ...MANY, sort: { field: 'year', order: 'ASC' } });
    const practices = useGetList<FarmPractice>('farm_practices', { ...MANY, sort: { field: 'created_at', order: 'ASC' } });
    const isPending = projects.isPending || farms.isPending || assessments.isPending || practices.isPending;
    const figures = useMemo(
        () =>
            isPending
                ? null
                : programFigures(
                      { projects: projects.data ?? [], farms: farms.data ?? [], assessments: assessments.data ?? [], practices: practices.data ?? [] },
                      new Date(),
                  ),
        [isPending, projects.data, farms.data, assessments.data, practices.data],
    );
    return { figures, isPending, error: projects.error ?? farms.error ?? assessments.error ?? practices.error };
};

const HeroStat = ({ label, value, to }: { label: string; value: number; to: string }) => {
    const [locale] = useLocaleState();
    return (
        <ButtonBase
            component={RouterLink}
            to={to}
            sx={{
                display: 'block',
                textAlign: 'left',
                px: 2,
                py: 1.25,
                borderRadius: 3,
                minWidth: 112,
                bgcolor: 'rgba(255,255,255,0.14)',
                '&:hover, &:focus-visible': { bgcolor: 'rgba(255,255,255,0.22)' },
                [COMPACT_SEL]: { minWidth: 0, px: 1.25, py: 0.75, borderRadius: '12px' },
            }}
        >
            <Typography variant="caption" noWrap sx={{ opacity: 0.85, fontWeight: 600, display: 'block' }}>
                {label}
            </Typography>
            <Typography sx={{ fontSize: 20, fontWeight: 800, lineHeight: 1.25, [COMPACT_SEL]: { fontSize: 18 } }}>{formatNumber(value, locale)}</Typography>
        </ButtonBase>
    );
};

const Hero = ({ summary, partners, own }: { summary: Summary; partners: number | undefined; /** The reader's own producers and farms, not all of them. */ own: boolean }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { identity } = useGetIdentity();
    return (
        <Box
            sx={{
                mb: 2.5,
                p: { xs: 2.5, md: 3 },
                borderRadius: '18px',
                color: '#fff',
                position: 'relative',
                overflow: 'hidden',
                background: tokens.hero,
                [COMPACT_SEL]: { mb: 1.5, p: 2, borderRadius: '16px' },
            }}
        >
            <Box aria-hidden sx={{ position: 'absolute', right: 24, bottom: -8, fontSize: 92, opacity: 0.16, [COMPACT_SEL]: { right: 12, top: 4, bottom: 'auto', fontSize: 56 } }}>
                🌾
            </Box>
            <Stack
                direction={{ xs: 'column', md: 'row' }}
                gap={2}
                alignItems={{ md: 'flex-end' }}
                sx={{ position: 'relative', ...heroRowSx, [COMPACT_SEL]: { gap: 1.5 } }}
            >
                <Box sx={heroTextSx}>
                    <Typography variant="h5" sx={{ fontWeight: 800, [COMPACT_SEL]: { fontSize: 20, lineHeight: 1.3, pr: 6 } }}>
                        {translate('app.dashboard.hello', { name: String(identity?.fullName ?? '') })}
                    </Typography>
                    <Typography sx={{ opacity: 0.85, mt: 0.5, '&::first-letter': { textTransform: 'uppercase' }, [COMPACT_SEL]: { fontSize: 13, mt: 0.25 } }}>
                        {formatDate(new Date(), locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                        {identity?.organizationName ? ` · ${identity.organizationName}` : ''}
                    </Typography>
                </Box>
                <Stack direction="row" gap={1} flexWrap="wrap" sx={heroStatsSx}>
                    <HeroStat label={translate(own ? 'app.dashboard.own_producers' : 'app.dashboard.producers')} value={summary.producers_total} to="/producers" />
                    <HeroStat label={translate(own ? 'app.dashboard.own_farms' : 'app.dashboard.farms')} value={summary.farms_total} to="/farms" />
                    {partners !== undefined && <HeroStat label={translate('app.dashboard.partners')} value={partners} to="/partners" />}
                </Stack>
            </Stack>
        </Box>
    );
};

/** The program in two numbers: its farms and the carbon footprint they start from. */
const useKeyFigures = (figures: ProgramFigures): KeyFigure[] => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { reference } = figures;
    const change = reference.change;
    const seeTracking = translate('app.dashboard.see_tracking');
    const count = (value: number) => formatNumber(value, locale);
    return [
        {
            key: 'farms',
            Icon: FarmsIcon,
            label: translate('app.dashboard.farms_program'),
            short: translate('app.dashboard.short.farms'),
            value: figures.farms,
            format: count,
            detail: `${translate('app.projects.producer_count', { smart_count: figures.producers })} · ${translate('app.projects.partner_count', { smart_count: figures.partners })}`,
            hint: translate('app.dashboard.farms_program_hint'),
            to: '/tracking',
            link: seeTracking,
        },
        {
            key: 'reference',
            Icon: EmissionsIcon,
            label: translate('app.dashboard.reference'),
            short: translate('app.dashboard.short.reference'),
            value: reference.total,
            format: count,
            unit: translate('app.units.t_co2e'),
            hint: translate('app.dashboard.reference_hint', { smart_count: reference.assessed, farms: figures.farms }),
            to: '/tracking',
            link: seeTracking,
            detail: change ? (
                <Box component="span" sx={{ display: 'block', fontWeight: 600, color: change.ratio <= 0 ? 'success.dark' : 'error.main' }}>
                    {change.ratio <= 0 ? '▼' : '▲'}{' '}
                    {translate('app.dashboard.reference_change', {
                        change: formatPercent(Math.abs(change.ratio), locale, 1),
                        smart_count: change.farms,
                    })}
                </Box>
            ) : undefined,
        },
    ];
};

/** The key figures: side by side on a computer, small tiles that open on a phone. */
const Headline = ({ figures }: { figures: ProgramFigures }) => {
    const compact = useCompact();
    const items = useKeyFigures(figures);
    if (compact) return <KeyFigures figures={items} />;
    return (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, mb: 3 }}>
            {items.map(({ key, Icon, label, value, format, unit, detail, hint, to, meter }) => (
                <StatTile key={key} icon={<Icon size={26} />} label={label} value={format(value)} unit={unit} detail={detail} hint={hint} to={to} meter={meter} />
            ))}
        </Box>
    );
};

type EventRow = RaRecord & { title: string; event_type: EventType; starts_at: string; all_day: boolean; producer?: { display_name?: string } | null };

const UpcomingEvents = () => {
    const translate = useTranslate();
    const eventTypes = useEventTypes();
    const [locale] = useLocaleState();
    const compact = useCompact();
    // Fixed once per visit: a window recomputed on every render would refetch forever.
    const window = useMemo(() => {
        const now = new Date();
        now.setSeconds(0, 0);
        return { from: now.toISOString(), until: new Date(now.getTime() + 14 * 86_400_000).toISOString() };
    }, []);
    const { data = [], total } = useGetList<EventRow>('calendar_events', {
        filter: { 'ends_at@gte': window.from, 'starts_at@lte': window.until, 'status@neq': 'cancelled' },
        pagination: { page: 1, perPage: 6 },
        sort: { field: 'starts_at', order: 'ASC' },
    });
    // A phone shows the next three; the calendar has the rest.
    const events = compact ? data.slice(0, SHOWN_EVENTS_PHONE) : data;
    const more = Math.max(total ?? data.length, data.length) - events.length;
    return (
        <SectionCard
            title="app.dashboard.upcoming"
            icon={<CalendarIcon />}
            sx={{ height: '100%' }}
            action={
                <Button size="small" component={RouterLink} to="/calendar">
                    {translate('app.dashboard.open_calendar')}
                </Button>
            }
        >
            {events.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                    {translate('app.dashboard.no_upcoming')}
                </Typography>
            ) : (
                <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }} gap={0.75}>
                    {events.map((event) => {
                        const color = eventTypes.swatchOf(event.event_type);
                        const start = new Date(event.starts_at);
                        return (
                            <li key={event.id}>
                                <ButtonBase
                                    component={RouterLink}
                                    to={`/calendar?event=${event.id}`}
                                    sx={{ width: '100%', justifyContent: 'flex-start', gap: 1.25, p: 1, borderRadius: 2, textAlign: 'left', '&:hover': { bgcolor: tokens.surface } }}
                                >
                                    <Box sx={{ width: 46, flexShrink: 0, textAlign: 'center', borderRadius: 2, py: 0.5, bgcolor: color.bg, color: color.text }}>
                                        <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', lineHeight: 1.2 }}>
                                            {formatDate(start, locale, { month: 'short' }).replace('.', '')}
                                        </Typography>
                                        <Typography sx={{ fontSize: 18, fontWeight: 800, lineHeight: 1.1 }}>{start.getDate()}</Typography>
                                    </Box>
                                    <Box sx={{ minWidth: 0, flex: 1 }}>
                                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                            {eventTypes.view(event.event_type).emoji} {event.title}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary" noWrap component="p">
                                            {event.all_day
                                                ? translate('app.calendar.all_day')
                                                : formatDate(start, locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                                            {event.producer?.display_name ? ` · ${event.producer.display_name}` : ''}
                                        </Typography>
                                    </Box>
                                </ButtonBase>
                            </li>
                        );
                    })}
                    {compact && more > 0 && (
                        <li>
                            <Link component={RouterLink} to="/calendar" variant="body2" underline="hover" sx={{ display: 'inline-block', px: 1, py: 0.5, fontWeight: 600 }}>
                                {translate('app.dashboard.upcoming_more', { smart_count: more })}
                            </Link>
                        </li>
                    )}
                </Stack>
            )}
        </SectionCard>
    );
};

const EmptyCard = ({ emoji, title, body, action }: { emoji: string; title: string; body: string; action?: { to: string; label: string } }) => (
    <Card sx={{ textAlign: 'center', py: 6, px: 2 }}>
        <Typography sx={{ fontSize: 40, lineHeight: 1 }} aria-hidden>
            {emoji}
        </Typography>
        <Typography variant="h6" component="h2" sx={{ mt: 1 }}>
            {title}
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 1, mb: action ? 3 : 0 }}>
            {body}
        </Typography>
        {action && (
            <Button component={RouterLink} to={action.to} variant="contained">
                {action.label}
            </Button>
        )}
    </Card>
);

/**
 * The team's overview: the program first (its projects and their farms, the
 * emissions they start from, the reductions and incentives so far, where the
 * farms stand and what is waiting), then the coming meetings.
 *
 * Every list is what the reader may see. An advisor reads the producers they
 * follow only, so each figure here is theirs, not the program's: the page
 * says so (OwnScopeNote) instead of passing a part off as the whole.
 */
const TeamDashboard = () => {
    const translate = useTranslate();
    const compact = useCompact();
    const { canAccess: canAddProducer } = useCanAccess({ resource: 'producers', action: 'create' });
    const { canAccess: canAddProject } = useCanAccess({ resource: 'projects', action: 'create' });
    const summary = useQuery({ queryKey: ['dashboard_summary'], queryFn: () => callRpc<Summary>('dashboard_summary') });
    const partners = useGetList('partners', { pagination: { page: 1, perPage: 1 }, sort: { field: 'name', order: 'ASC' } });
    const program = useProgram();
    const own = useOwnProducersOnly();
    // Livrables come on their own: until they are read, their card waits and the projects' livrables bar is empty.
    const { deliverables, isPending: deliverablesPending } = useDeliverables();
    const deliverablesOverview = useMemo(() => (deliverablesPending ? null : deliverableOverview(deliverables)), [deliverablesPending, deliverables]);

    if (summary.isPending || program.isPending) return <LinearProgress />;
    if (summary.error || !summary.data || program.error || !program.figures) return <Alert severity="error">{translate('app.dashboard.load_error')}</Alert>;

    const figures = program.figures;
    const inProgram = figures.projects.length > 0;
    return (
        <Box>
            <Title title="app.dashboard.title" />
            <Hero summary={summary.data} partners={partners.total} own={own} />

            {summary.data.producers_total === 0 ? (
                <EmptyCard
                    emoji="🌱"
                    title={translate(own ? 'app.dashboard.own_empty_title' : 'app.dashboard.empty_title')}
                    body={translate(own ? 'app.dashboard.own_empty_body' : 'app.dashboard.empty_body')}
                    action={canAddProducer ? { to: '/producers/create', label: translate('app.dashboard.add_producer') } : undefined}
                />
            ) : (
                <>
                    {own && (
                        <OwnScopeNote title={translate('app.dashboard.own_title')}>
                            {translate('app.dashboard.own_body', {
                                smart_count: summary.data.producers_total,
                                farms: translate('app.farm.count', { smart_count: summary.data.farms_total }),
                            })}
                        </OwnScopeNote>
                    )}
                    {inProgram && <Headline figures={figures} />}
                    {/*
                     * The projects and the livrables, side by side and of the same weight, then the farms, the
                     * meetings and the practices. The columns follow the room the page has (the menu open or
                     * not), not the window: cards in a row share its height.
                     */}
                    <Box sx={{ containerType: 'inline-size', mb: compact ? 2 : 2.5 }}>
                        <Box
                            sx={{
                                display: 'grid',
                                gap: compact ? 2 : 2.5,
                                gridTemplateColumns: 'minmax(0, 1fr)',
                                '@container (min-width: 940px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
                            }}
                        >
                            {inProgram ? (
                                <ProjectsCard figures={figures} deliverables={deliverablesOverview} />
                            ) : (
                                <EmptyCard
                                    emoji="🚩"
                                    title={translate('app.projects.empty_title')}
                                    body={translate('app.projects.empty_body')}
                                    action={canAddProject ? { to: '/projects/create', label: translate('app.projects.add') } : undefined}
                                />
                            )}
                            <DeliverablesCard overview={deliverablesOverview} />
                        </Box>
                    </Box>
                    <Box sx={{ containerType: 'inline-size' }}>
                        <Box
                            sx={{
                                display: 'grid',
                                gap: compact ? 2 : 2.5,
                                gridTemplateColumns: 'minmax(0, 1fr)',
                                '@container (min-width: 640px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
                                ...(inProgram && {
                                    // Two columns: the practices take the next row whole; three from 1,100 px.
                                    '& > .levers': { '@container (min-width: 640px)': { gridColumn: '1 / -1' } },
                                    '@container (min-width: 1100px)': { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', '& > .levers': { gridColumn: 'auto' } },
                                }),
                            }}
                        >
                            {inProgram && <StepsCard figures={figures} />}
                            <Box sx={{ minWidth: 0 }}>
                                <UpcomingEvents />
                            </Box>
                            {inProgram && (
                                <Box className="levers" sx={{ minWidth: 0 }}>
                                    <LeversCard figures={figures} />
                                </Box>
                            )}
                        </Box>
                    </Box>
                </>
            )}
        </Box>
    );
};

/** The home page: the partner portal's for partner users, the team's overview for everyone else. */
export const Dashboard = () => {
    const { permissions, isPending } = usePermissions<string[]>();
    if (isPending) return <LinearProgress />;
    return isPartnerUser(permissions) ? <PortalHome /> : <TeamDashboard />;
};
