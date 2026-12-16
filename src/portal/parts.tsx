import { useMemo, type ReactNode } from 'react';
import {
    Alert,
    Avatar,
    Box,
    Button,
    ButtonBase,
    Card,
    CardActionArea,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    LinearProgress,
    Skeleton,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded';
import { useLocaleState, useNotify, useTranslate } from 'react-admin';
import { Link as RouterLink } from 'react-router-dom';
import { CodeBadge, StateGlyph } from '../common/DataTable';
import { COMPACT_SEL } from '../compact/compactSx';
import { useCompact } from '../compact/useCompact';
import { projectFigures, type ProjectFigures } from '../dashboard/figures';
import { FileActionBar, PhonePdfCard } from '../documents/FileActions';
import { FILE_KIND_COLORS, FileKindIcon } from '../documents/fields';
import { openFile, useSignedUrl } from '../documents/storage';
import { EVENT_STATUS_COLORS, PRACTICE_STATUS_COLORS, PRODUCTION_EMOJI } from '../domain';
import { asNumber, estimatedTotal, observedTotal, type FarmPractice } from '../farmPractices/incentives';
import { FarmsIcon, ProducersIcon, ProjectsIcon } from '../icons';
import { formatBytes, formatCalendarDate, formatDate, formatNumber } from '../lib/format';
import { colorFor, initials } from '../lib/people';
import { INTENSITY_DIGITS, INTENSITY_KINDS, PRACTICE_INTENSITY, intensityUnit, intensityValue } from '../program/intensity';
import { tint, tokens } from '../theme';
import { usePortal, usePortalPath, type PortalData, type PortalDocument, type PortalEvent, type PortalFarm } from './portalData';
import { useEventTypes } from '../calendar/useEventTypes';
import { useOrgList } from '../orgLists/orgLists';

/** The portal's data once loaded; a bar while it loads, a message if it cannot. */
export const PortalGate = ({ children }: { children: (data: PortalData) => ReactNode }) => {
    const translate = useTranslate();
    const { data, isPending, error } = usePortal();
    if (isPending) return <LinearProgress />;
    if (error || !data) return <Alert severity="error">{translate('app.portal.load_error')}</Alert>;
    return <>{children(data)}</>;
};

/** A project or a farm that is not (or no longer) in the portal. */
export const NotInPortal = ({ text }: { text: string }) => {
    const translate = useTranslate();
    const path = usePortalPath();
    return (
        <Card sx={{ textAlign: 'center', py: 6, px: 2 }}>
            <Typography sx={{ fontSize: 40, lineHeight: 1 }} aria-hidden>
                🔒
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 1.5, mb: 3 }}>
                {text}
            </Typography>
            <Button component={RouterLink} to={path('/')} variant="contained">
                {translate('app.portal.back_home')}
            </Button>
        </Card>
    );
};

/** A friendly empty state inside a card. */
export const EmptyNote = ({ emoji, text }: { emoji: string; text: string }) => (
    <Box sx={{ py: 4, textAlign: 'center' }}>
        <Typography sx={{ fontSize: 30, lineHeight: 1 }} aria-hidden>
            {emoji}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 420, mx: 'auto' }}>
            {text}
        </Typography>
    </Box>
);

/**
 * A figure on a hero banner (white on its gradient). On a phone three of them share the width, and nothing there
 * can be opened to read the rest: `short` is the label to show instead, and what is still too long wraps.
 */
export const HeroFigure = ({ label, short, value, unit, hint }: { label: string; short?: string; value: ReactNode; unit?: string; hint?: ReactNode }) => {
    const phone = useCompact();
    return (
        <Box sx={{ px: 2, py: 1.25, borderRadius: 3, bgcolor: 'rgba(255,255,255,0.14)', minWidth: 112, [COMPACT_SEL]: { minWidth: 0, px: 1.25, py: 0.875 } }}>
            <Typography variant="caption" noWrap sx={{ opacity: 0.85, fontWeight: 600, display: 'block', [COMPACT_SEL]: { whiteSpace: 'normal', lineHeight: 1.3 } }}>
                {(phone && short) || label}
            </Typography>
            <Typography sx={{ fontSize: 20, fontWeight: 800, lineHeight: 1.25, whiteSpace: 'nowrap', [COMPACT_SEL]: { fontSize: 17 } }}>
                {value}
                {unit && (
                    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, ml: 0.5, opacity: 0.85 }}>
                        {unit}
                    </Box>
                )}
            </Typography>
            {hint && (
                <Typography variant="caption" sx={{ opacity: 0.8, display: 'block', [COMPACT_SEL]: { lineHeight: 1.3, mt: 0.25 } }}>
                    {hint}
                </Typography>
            )}
        </Box>
    );
};

export const placeOf = (farm: Pick<PortalFarm, 'city' | 'region'> | undefined) => [farm?.city, farm?.region].filter(Boolean).join(', ');

export const ProductionChips = ({ farm, size = 'small' }: { farm: Pick<PortalFarm, 'production_types'>; size?: 'small' | 'medium' }) => {
    const translate = useTranslate();
    return (
        <>
            {(farm.production_types ?? []).map((code) => (
                <Chip key={code} size={size} variant="outlined" label={`${PRODUCTION_EMOJI[code] ?? ''} ${translate(`app.production_type.${code}`)}`} />
            ))}
        </>
    );
};

/** Each project's figures, as the team's pages compute them. */
export const useProjectFigures = (data: PortalData | undefined) =>
    useMemo(() => {
        const figures = new Map<string, ProjectFigures>();
        if (!data) return figures;
        const today = new Date();
        for (const project of data.projects) {
            figures.set(String(project.id), projectFigures(project as never, data.farms, data.practices, today));
        }
        return figures;
    }, [data]);

/** Observed and estimated tonnes of a list of practices. */
export const reductionsOf = (practices: FarmPractice[]) => ({
    observed: practices.reduce((sum, practice) => sum + observedTotal(practice), 0),
    estimated: practices.reduce((sum, practice) => sum + estimatedTotal(practice), 0),
});

export const useTonnes = () => {
    const [locale] = useLocaleState();
    return (value: number) => formatNumber(value, locale, value < 100 ? 1 : 0);
};

// Documents ---------------------------------------------------------------------------------------

/** Where a document belongs: its farm, else its producer, else its project. */
export const useDocumentPlace = (data: PortalData) => {
    const farms = useMemo(() => new Map(data.farms.map((farm) => [String(farm.id), farm])), [data.farms]);
    const producers = useMemo(() => new Map(data.producers.map((producer) => [producer.id, producer])), [data.producers]);
    const projects = useMemo(() => new Map(data.projects.map((project) => [String(project.id), project])), [data.projects]);
    return (document: PortalDocument) => {
        const farm = document.farm_id ? farms.get(document.farm_id) : undefined;
        if (farm) return { icon: <FarmsIcon size={15} />, label: farm.name };
        const producer = document.producer_id ? producers.get(document.producer_id) : undefined;
        if (producer) return { icon: <ProducersIcon size={15} />, label: producer.display_name };
        return { icon: <ProjectsIcon size={15} />, label: (document.project_id && projects.get(document.project_id)?.name) || '' };
    };
};

const Thumbnail = ({ document, height }: { document: PortalDocument; height: number }) => {
    const { data: url } = useSignedUrl(document.thumbnail_path);
    const color = FILE_KIND_COLORS[document.file_kind] ?? FILE_KIND_COLORS.other;
    return (
        <Box sx={{ height, bgcolor: `${color}12`, display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
            {url ? (
                <Box component="img" src={url} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
                <FileKindIcon kind={document.file_kind} size={Math.round(height * 0.36)} />
            )}
        </Box>
    );
};

/** A shared document as a card: its picture or file type, title, category and where it belongs. */
export const DocumentTile = ({ document, place, onOpen }: { document: PortalDocument; place: { icon: ReactNode; label: string }; onOpen: () => void }) => {
    const translate = useTranslate();
    const categories = useOrgList('document_categories');
    const [locale] = useLocaleState();
    return (
        <Card sx={{ height: '100%' }}>
            <CardActionArea onClick={onOpen} sx={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start' }}>
                <Thumbnail document={document} height={124} />
                <Box sx={{ p: 1.5 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap title={document.title}>
                        {document.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                        {categories.label(document.category)}
                        {document.year ? ` · ${document.year}` : ''}
                    </Typography>
                    <Stack direction="row" gap={0.5} alignItems="center" sx={{ mt: 0.5, color: 'text.secondary', minWidth: 0 }}>
                        {place.icon}
                        <Typography variant="caption" noWrap sx={{ minWidth: 0 }}>
                            {place.label}
                        </Typography>
                    </Stack>
                    <Typography variant="caption" color="text.disabled" component="p" noWrap sx={{ mt: 0.25 }}>
                        {translate('app.portal.shared_on', { date: formatDate(document.shared_at, locale) })}
                    </Typography>
                </Box>
            </CardActionArea>
        </Card>
    );
};

export const DocumentGrid = ({ children }: { children: ReactNode }) => (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(200px, 100%), 1fr))', gap: 1.5 }}>{children}</Box>
);

/**
 * A shared document in a short list: a small picture, its title, its category
 * and date (and where it belongs). Without `onOpen`, the content alone (a
 * phone's line, which opens it itself).
 */
export const DocumentLine = ({ document, onOpen, place }: { document: PortalDocument; onOpen?: () => void; place?: { icon: ReactNode; label: string } }) => {
    const translate = useTranslate();
    const categories = useOrgList('document_categories');
    const [locale] = useLocaleState();
    const { data: url } = useSignedUrl(document.thumbnail_path);
    const color = FILE_KIND_COLORS[document.file_kind] ?? FILE_KIND_COLORS.other;
    const content = (
        <>
            <Box
                sx={{
                    width: 40,
                    height: 40,
                    flexShrink: 0,
                    borderRadius: '10px',
                    overflow: 'hidden',
                    display: 'grid',
                    placeItems: 'center',
                    bgcolor: `${color}14`,
                    border: `1px solid ${tokens.divider}`,
                }}
            >
                {url ? <Box component="img" src={url} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <FileKindIcon kind={document.file_kind} size={20} />}
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap={!place}>
                    {document.title}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="p">
                    {categories.label(document.category)} ·{' '}
                    {translate('app.portal.shared_on', { date: formatDate(document.shared_at, locale) })}
                </Typography>
                {place && (
                    <Stack direction="row" gap={0.5} alignItems="center" sx={{ color: 'text.secondary', minWidth: 0 }}>
                        {place.icon}
                        <Typography variant="caption" noWrap sx={{ minWidth: 0 }}>
                            {place.label}
                        </Typography>
                    </Stack>
                )}
            </Box>
        </>
    );
    if (!onOpen) {
        return (
            <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                {content}
            </Stack>
        );
    }
    return (
        <ButtonBase
            onClick={onOpen}
            sx={{ width: '100%', justifyContent: 'flex-start', gap: 1.25, p: 0.75, borderRadius: '10px', textAlign: 'left', '&:hover': { bgcolor: tokens.surface } }}
        >
            {content}
        </ButtonBase>
    );
};

const Preview = ({ document }: { document: PortalDocument }) => {
    const translate = useTranslate();
    // A phone opens a PDF in its own viewer (an embedded one shows a single page, or nothing): the buttons below.
    const phone = useCompact();
    const previewable = document.file_kind === 'image' || (document.file_kind === 'pdf' && !phone);
    const { data: url, isError } = useSignedUrl(previewable ? document.file_path : null);
    if (phone && document.file_kind === 'pdf') return <PhonePdfCard document={document} />;
    if (previewable && !url && !isError) return <Skeleton variant="rounded" height={420} sx={{ borderRadius: 3 }} />;
    if (document.file_kind === 'image' && url) {
        return (
            <Box sx={{ bgcolor: tokens.surfaceSunken, borderRadius: 3, p: 1, display: 'grid', placeItems: 'center' }}>
                <Box component="img" src={url} alt={document.title} sx={{ display: 'block', maxWidth: '100%', maxHeight: '62vh', borderRadius: 2 }} />
            </Box>
        );
    }
    if (document.file_kind === 'pdf' && url) {
        return (
            <Box component="iframe" src={url} title={document.title} sx={{ width: '100%', height: '62vh', border: 1, borderColor: 'divider', borderRadius: 3, bgcolor: '#fff' }} />
        );
    }
    const color = FILE_KIND_COLORS[document.file_kind] ?? FILE_KIND_COLORS.other;
    return (
        <Box sx={{ borderRadius: 3, bgcolor: `${color}0f`, border: `1px dashed ${color}55`, py: 6, textAlign: 'center' }}>
            <FileKindIcon kind={document.file_kind} size={56} />
            <Typography sx={{ fontWeight: 700, mt: 1 }}>{document.file_name}</Typography>
            <Typography variant="body2" color="text.secondary">
                {translate('app.documents.no_preview')}
            </Typography>
        </Box>
    );
};

/** A shared document, shown in place: the file, what it is, open or download. */
export const DocumentDialog = ({ document, data, onClose }: { document: PortalDocument; data: PortalData; onClose: () => void }) => {
    const translate = useTranslate();
    const categories = useOrgList('document_categories');
    const notify = useNotify();
    const [locale] = useLocaleState();
    const run = (download: boolean) => openFile(document.file_path, document.file_name, download).catch(() => notify('app.documents.open_failed', { type: 'error' }));
    const place = useDocumentPlace(data)(document);
    const phone = useCompact();
    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="md" fullScreen={phone}>
            <DialogTitle sx={{ pr: 7 }}>
                <Typography component="span" sx={{ display: 'block', fontWeight: 800, fontSize: 19, lineHeight: 1.3 }}>
                    {document.title}
                </Typography>
                <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 1 }}>
                    <Chip size="small" label={categories.label(document.category)} />
                    {document.year && <Chip size="small" variant="outlined" label={String(document.year)} />}
                    <Chip size="small" variant="outlined" icon={<Box sx={{ display: 'flex', pl: 0.75 }}>{place.icon}</Box>} label={place.label} />
                </Stack>
                <IconButton aria-label={translate('ra.action.close')} onClick={onClose} sx={{ position: 'absolute', right: 10, top: 10 }}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers>
                <Preview document={document} />
                {document.description && (
                    <Typography variant="body2" sx={{ mt: 2, whiteSpace: 'pre-wrap' }}>
                        {document.description}
                    </Typography>
                )}
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
                    {[
                        document.document_date ? formatCalendarDate(document.document_date, locale) : null,
                        document.file_name,
                        document.size_bytes ? formatBytes(document.size_bytes, locale) : null,
                        translate('app.portal.shared_on', { date: formatDate(document.shared_at, locale) }),
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                </Typography>
            </DialogContent>
            {phone ? (
                <DialogActions sx={{ display: 'block' }}>
                    <FileActionBar document={document} />
                </DialogActions>
            ) : (
                <DialogActions sx={{ px: 2.5, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                    <Button variant="contained" startIcon={<DownloadRoundedIcon />} onClick={() => run(true)}>
                        {translate('app.documents.download')}
                    </Button>
                    <Button variant="outlined" startIcon={<OpenInNewRoundedIcon />} onClick={() => run(false)}>
                        {translate('app.portal.open_tab')}
                    </Button>
                    <Box sx={{ flex: 1 }} />
                    <Button onClick={onClose} color="inherit">
                        {translate('ra.action.close')}
                    </Button>
                </DialogActions>
            )}
        </Dialog>
    );
};

// Meetings -------------------------------------------------------------------------------------------

/** "14 h 00 – 15 h 00", or "Toute la journée". */
export const useEventTime = () => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    return (event: PortalEvent) => {
        if (event.all_day) return translate('app.calendar.all_day');
        const start = new Date(event.starts_at);
        const end = new Date(event.ends_at);
        const time = { hour: '2-digit', minute: '2-digit' } as const;
        return `${formatDate(start, locale, time)} – ${formatDate(end, locale, time)}`;
    };
};

export const EventDateTile = ({ event, size = 46 }: { event: PortalEvent; size?: number }) => {
    const [locale] = useLocaleState();
    const color = useEventTypes().swatchOf(event.event_type);
    const start = new Date(event.starts_at);
    return (
        <Box sx={{ width: size, flexShrink: 0, textAlign: 'center', borderRadius: 2, py: 0.5, bgcolor: color.bg, color: color.text }}>
            <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', lineHeight: 1.2 }}>
                {formatDate(start, locale, { month: 'short' }).replace('.', '')}
            </Typography>
            <Typography sx={{ fontSize: 18, fontWeight: 800, lineHeight: 1.1 }}>{start.getDate()}</Typography>
        </Box>
    );
};

/** A meeting in a list: its date, its title, when and where. */
export const EventLine = ({ event, onOpen }: { event: PortalEvent; onOpen: () => void }) => {
    const [locale] = useLocaleState();
    const kind = useEventTypes().view(event.event_type);
    const timeOf = useEventTime();
    const where = event.farm_name ?? event.location ?? event.producer_name;
    return (
        <ButtonBase
            onClick={onOpen}
            sx={{ width: '100%', justifyContent: 'flex-start', gap: 1.25, p: 1, borderRadius: 2, textAlign: 'left', '&:hover': { bgcolor: tokens.surface } }}
        >
            <EventDateTile event={event} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography
                    variant="body2"
                    sx={{
                        fontWeight: 700,
                        lineHeight: 1.35,
                        textDecoration: event.status === 'cancelled' ? 'line-through' : undefined,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                    }}
                >
                    {kind.emoji} {event.title}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="p">
                    {formatDate(new Date(event.starts_at), locale, { weekday: 'long' })} · {timeOf(event)}
                    {where ? ` · ${where}` : ''}
                </Typography>
            </Box>
        </ButtonBase>
    );
};

const DetailRow = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
    <Stack direction="row" gap={1.25} alignItems="flex-start" sx={{ color: 'text.secondary', '& svg': { fontSize: 19, mt: '1px' } }}>
        {icon}
        <Box sx={{ color: 'text.primary', minWidth: 0, fontSize: 14.5 }}>{children}</Box>
    </Stack>
);

/** A meeting one is invited to: everything about it, nothing to change. */
export const EventDialog = ({ event, onClose }: { event: PortalEvent; onClose: () => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const path = usePortalPath();
    const timeOf = useEventTime();
    const eventTypes = useEventTypes();
    const color = eventTypes.swatchOf(event.event_type);
    const kind = eventTypes.view(event.event_type);
    const start = new Date(event.starts_at);
    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Box sx={{ height: 6, bgcolor: color.border }} />
            <DialogTitle sx={{ pr: 7 }}>
                <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                    <Chip
                        size="small"
                        label={`${kind.emoji} ${kind.name}`}
                        sx={{ bgcolor: color.bg, color: color.text, fontWeight: 700 }}
                    />
                    <Chip
                        size="small"
                        variant="outlined"
                        label={translate(`app.event_status.${event.status}`)}
                        sx={{ borderColor: EVENT_STATUS_COLORS[event.status], color: EVENT_STATUS_COLORS[event.status], fontWeight: 600 }}
                    />
                </Stack>
                <Typography component="span" sx={{ display: 'block', fontWeight: 800, fontSize: 20, lineHeight: 1.3, mt: 1 }}>
                    {event.title}
                </Typography>
                <IconButton aria-label={translate('ra.action.close')} onClick={onClose} sx={{ position: 'absolute', right: 10, top: 16 }}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <DialogContent>
                <Stack gap={1.5}>
                    <DetailRow icon={<ScheduleRoundedIcon />}>
                        <Box sx={{ fontWeight: 700, '&::first-letter': { textTransform: 'uppercase' } }}>
                            {formatDate(start, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                        </Box>
                        <Box sx={{ color: 'text.secondary' }}>{timeOf(event)}</Box>
                    </DetailRow>
                    {event.location && <DetailRow icon={<PlaceOutlinedIcon />}>{event.location}</DetailRow>}
                    {event.farm_name && event.farm_id && (
                        <DetailRow icon={<FarmsIcon size={19} />}>
                            <Box component={RouterLink} to={path(`/farms/${event.farm_id}`)} onClick={onClose} sx={{ color: 'primary.main', fontWeight: 600 }}>
                                {event.farm_name}
                            </Box>
                        </DetailRow>
                    )}
                    {event.producer_name && !event.farm_name && <DetailRow icon={<ProducersIcon size={19} />}>{event.producer_name}</DetailRow>}
                    {event.description && (
                        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: tokens.surface, whiteSpace: 'pre-wrap', fontSize: 14 }}>{event.description}</Box>
                    )}
                    <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
                            {translate('app.portal.participants', { smart_count: event.participants.length })}
                        </Typography>
                        <Stack direction="row" gap={0.75} flexWrap="wrap">
                            {event.participants.map((person) => (
                                <Chip
                                    key={person.id}
                                    avatar={
                                        <Avatar sx={{ bgcolor: `${colorFor(person.id)} !important`, color: '#fff !important', fontWeight: 700 }}>
                                            {initials(person.name)}
                                        </Avatar>
                                    }
                                    label={person.name}
                                    variant="outlined"
                                />
                            ))}
                        </Stack>
                    </Box>
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose}>{translate('ra.action.close')}</Button>
            </DialogActions>
        </Dialog>
    );
};

// Practices ------------------------------------------------------------------------------------------

/** One practice of a farm, read only: what it is, where it stands, its yearly follow-up. */
export const PracticeDialog = ({ practice, onClose }: { practice: FarmPractice; onClose: () => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const tonnes = useTonnes();
    const color = practice.practice?.color ?? tokens.textSecondary;
    const years = [...(practice.years ?? [])].sort((a, b) => a.year - b.year);
    const observed = observedTotal(practice);
    const estimated = estimatedTotal(practice);
    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle sx={{ pr: 7 }}>
                <Stack direction="row" gap={1} alignItems="center">
                    <CodeBadge code={practice.practice?.code ?? '?'} color={color} />
                    <Typography component="span" sx={{ fontWeight: 800, fontSize: 18, lineHeight: 1.3 }}>
                        {practice.practice?.name}
                    </Typography>
                </Stack>
                <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 1 }}>
                    <Chip
                        size="small"
                        label={translate(`app.practice_status.${practice.status}`)}
                        sx={{ bgcolor: tint(PRACTICE_STATUS_COLORS[practice.status], 16, tokens.paper), color: PRACTICE_STATUS_COLORS[practice.status], fontWeight: 700 }}
                    />
                    {practice.farm?.name && <Chip size="small" variant="outlined" icon={<Box sx={{ display: 'flex', pl: 0.75 }}><FarmsIcon size={15} /></Box>} label={practice.farm.name} />}
                    {practice.project && <Chip size="small" variant="outlined" label={practice.project.code || practice.project.name} />}
                </Stack>
                <IconButton aria-label={translate('ra.action.close')} onClick={onClose} sx={{ position: 'absolute', right: 10, top: 10 }}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <DialogContent>
                {practice.practice?.description && (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2, whiteSpace: 'pre-wrap' }}>
                        {practice.practice.description}
                    </Typography>
                )}
                <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', mb: 2 }}>
                    {[
                        [translate('app.portal.practice.since'), practice.implemented_year ?? practice.planned_year ?? '—'],
                        [translate('app.portal.practice.duration'), practice.duration_years ? translate('app.portal.practice.years', { smart_count: practice.duration_years }) : '—'],
                        [translate('app.portal.practice.yearly'), practice.estimated_reduction_t != null ? `${tonnes(asNumber(practice.estimated_reduction_t))} t` : '—'],
                        [translate('app.portal.practice.observed'), estimated > 0 ? `${tonnes(observed)} / ${tonnes(estimated)} t` : `${tonnes(observed)} t`],
                        // The estimated reduction of the intensity, per kg of corrected milk or of meat, when there is one.
                        ...INTENSITY_KINDS.flatMap((kind) => {
                            const cut = intensityValue(practice[PRACTICE_INTENSITY[kind]]);
                            return cut !== null
                                ? [[translate(`resources.farm_practices.fields.${PRACTICE_INTENSITY[kind]}`), `${formatNumber(cut, locale, INTENSITY_DIGITS)} ${translate(intensityUnit(kind))}`]]
                                : [];
                        }),
                    ].map(([label, value]) => (
                        <Box key={String(label)} sx={{ p: 1.25, borderRadius: 2, border: `1px solid ${tokens.divider}` }}>
                            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }}>
                                {label}
                            </Typography>
                            <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
                        </Box>
                    ))}
                </Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                    {translate('app.portal.practice.follow_up')}
                </Typography>
                {years.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                        {translate('app.portal.practice.no_years')}
                    </Typography>
                ) : (
                    <Box sx={{ border: `1px solid ${tokens.divider}`, borderRadius: '12px', overflow: 'hidden' }}>
                        <Table size="small" sx={{ '& th': { bgcolor: tokens.surface, color: 'text.secondary', fontWeight: 600, fontSize: 12.5 }, '& td, & th': { fontVariantNumeric: 'tabular-nums' } }}>
                            <TableHead>
                                <TableRow>
                                    <TableCell>{translate('app.portal.practice.year')}</TableCell>
                                    <TableCell align="right">{translate('app.portal.practice.reduction')}</TableCell>
                                    <TableCell align="center">{translate('app.portal.practice.proof')}</TableCell>
                                    <TableCell align="center">{translate('app.portal.practice.verified')}</TableCell>
                                    <TableCell align="center">{translate('app.portal.practice.eligible')}</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {years.map((year) => (
                                    <TableRow key={year.id}>
                                        <TableCell sx={{ fontWeight: 700 }}>{year.year}</TableCell>
                                        <TableCell align="right">{year.reduction_t != null ? `${formatNumber(asNumber(year.reduction_t), locale, 1)} t` : '—'}</TableCell>
                                        <TableCell align="center">
                                            <StateGlyph value={year.proof_received} />
                                        </TableCell>
                                        <TableCell align="center">
                                            <StateGlyph value={year.advisor_verified} />
                                        </TableCell>
                                        <TableCell align="center">
                                            <StateGlyph value={year.adoption_eligible} />
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose}>{translate('ra.action.close')}</Button>
            </DialogActions>
        </Dialog>
    );
};
