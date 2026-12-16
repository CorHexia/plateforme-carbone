import { useMemo } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Box, ButtonBase, Card, Chip, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { Title, useLocaleState, useTranslate } from 'react-admin';
import { DotLabel, PhoneDetail, PhoneList, PhoneRow, StateGlyph } from '../common/DataTable';
import { SectionCard } from '../common/SectionCard';
import { COMPACT_SEL, heroStatsCompactSx } from '../compact/compactSx';
import { useCompact } from '../compact/useCompact';
import { useSignedUrl } from '../documents/storage';
import { ENROLLMENT_STATUS_COLORS } from '../domain';
import { asNumber } from '../farmPractices/incentives';
import { DocumentsIcon, EmissionsIcon, PracticesIcon, ProjectsIcon } from '../icons';
import { formatCalendarDate, formatNumber } from '../lib/format';
import { countedYears } from '../projects/period';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { ASSESSMENT_INTENSITY, intensityKinds, intensityUnit, intensityValue } from '../program/intensity';
import { ProjectStatusChip } from '../projects/ProjectCard';
import { tint, tokens } from '../theme';
import { EmptyNote, HeroFigure, NotInPortal, PortalGate, ProductionChips, placeOf, reductionsOf, useTonnes } from './parts';
import { usePortalPath, type PortalData, type PortalFarm } from './portalData';
import { PortalDocumentGrid, PortalPractices } from './PortalProject';

const Hero = ({ data, farm }: { data: PortalData; farm: PortalFarm }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const tonnes = useTonnes();
    const producer = data.producers.find((item) => item.id === farm.producer_id);
    const cover = data.documents.find((document) => document.farm_id === String(farm.id) && document.file_kind === 'image');
    const { data: coverUrl } = useSignedUrl(cover?.file_path);
    const reference = data.assessments
        .filter((row) => row.farm_id === String(farm.id) && row.kind === 'reference' && row.total_t_co2e != null)
        .sort((a, b) => b.year - a.year)[0];
    const { observed } = reductionsOf(data.practices.filter((practice) => practice.farm_id === String(farm.id)));
    return (
        <Card sx={{ mb: 2.5, overflow: 'hidden', border: 0, [COMPACT_SEL]: { mb: 1.5 } }}>
            <Box
                sx={{
                    position: 'relative',
                    color: '#fff',
                    p: { xs: 2.5, md: 3 },
                    minHeight: 180,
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
                <Stack direction={{ xs: 'column', lg: 'row' }} gap={2} sx={{ width: '100%', position: 'relative' }} alignItems={{ lg: 'flex-end' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="h4" sx={{ fontWeight: 800, textShadow: '0 2px 12px rgba(0,0,0,0.35)', [COMPACT_SEL]: { fontSize: 24, pr: 6 } }}>
                            {farm.name}
                        </Typography>
                        <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 1.25, '& .MuiChip-outlined': { color: '#fff', borderColor: 'rgba(255,255,255,0.45)', bgcolor: 'rgba(255,255,255,0.12)' } }}>
                            {producer && (
                                <Chip
                                    avatar={<ProducerAvatar producer={producer as never} size={24} />}
                                    label={producer.display_name}
                                    sx={{ bgcolor: tint(tokens.paper, 92), color: 'text.primary', fontWeight: 700 }}
                                />
                            )}
                            <ProductionChips farm={farm} />
                            {placeOf(farm) && <Chip variant="outlined" size="small" label={`📍 ${placeOf(farm)}`} />}
                        </Stack>
                    </Box>
                    <Stack direction="row" gap={1} flexWrap="wrap" sx={{ [COMPACT_SEL]: heroStatsCompactSx }}>
                        <HeroFigure
                            label={translate('resources.farms.fields.total_area_ha')}
                            short={translate('app.farm.area_short')}
                            value={farm.total_area_ha != null ? formatNumber(Number(farm.total_area_ha), locale, 1) : '—'}
                            unit={farm.total_area_ha != null ? 'ha' : undefined}
                        />
                        <HeroFigure
                            label={reference ? translate('app.portal.reference_of', { year: reference.year }) : translate('app.portal.reference')}
                            short={reference ? translate('app.farm.reference_short_of', { year: reference.year }) : translate('app.farm.reference_short')}
                            value={reference ? formatNumber(asNumber(reference.total_t_co2e), locale) : '—'}
                            unit={reference ? 't CO₂e' : undefined}
                        />
                        <HeroFigure label={translate('app.portal.reductions')} short={translate('app.farm.reductions_short')} value={tonnes(observed)} unit="t CO₂e" />
                    </Stack>
                </Stack>
            </Box>
        </Card>
    );
};

const Enrollments = ({ data, farm }: { data: PortalData; farm: PortalFarm }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const path = usePortalPath();
    const rows = data.projects.flatMap((project) => (project.farms ?? []).filter((row) => row.farm_id === String(farm.id)).map((row) => ({ project, row })));
    return (
        <SectionCard title="app.portal.farm_projects" icon={<ProjectsIcon />}>
            <Stack gap={0.75}>
                {rows.map(({ project, row }) => (
                    <ButtonBase
                        key={row.id}
                        component={RouterLink}
                        to={path(`/projects/${project.id}`)}
                        sx={{ justifyContent: 'flex-start', textAlign: 'left', gap: 1.25, p: 1.25, borderRadius: 2, border: `1px solid ${tokens.divider}`, '&:hover': { bgcolor: tokens.surface } }}
                    >
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                                {project.name}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" component="div" noWrap>
                                <DotLabel color={ENROLLMENT_STATUS_COLORS[row.status]} label={translate(`app.enrollment_status.${row.status}`)} />
                                {row.enrolled_on ? ` · ${translate('app.portal.enrolled_on', { date: formatCalendarDate(row.enrolled_on, locale) })}` : ''}
                            </Typography>
                        </Box>
                        <ProjectStatusChip status={project.status} />
                    </ButtonBase>
                ))}
            </Stack>
        </SectionCard>
    );
};

const Assessments = ({ data, farm }: { data: PortalData; farm: PortalFarm }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const phone = useCompact();
    const rows = data.assessments.filter((row) => row.farm_id === String(farm.id)).sort((a, b) => b.year - a.year || a.kind.localeCompare(b.kind));
    // Per kg of corrected milk for a dairy farm, per kg of meat for beef.
    const kinds = intensityKinds(farm.production_types, rows);
    return (
        <SectionCard title="app.portal.assessments" icon={<EmissionsIcon />} subtitle={translate('app.portal.assessments_hint')}>
            {rows.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                    {translate('app.portal.no_assessments')}
                </Typography>
            ) : phone ? (
                // A phone: one line per bilan, its figures under it. The table's five columns did not fit, and the last one ("Rapport") was cut off.
                <PhoneList>
                    {rows.map((row) => (
                        <PhoneRow
                            key={row.id}
                            main={
                                <Stack direction="row" alignItems="baseline" gap={1.25}>
                                    <Box sx={{ fontWeight: 800, fontSize: 15 }}>{row.year}</Box>
                                    <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
                                        {translate(`app.assessment_kind.${row.kind}`)}
                                    </Box>
                                </Stack>
                            }
                            details={
                                <>
                                    <PhoneDetail label="t CO₂e">{row.total_t_co2e != null ? formatNumber(asNumber(row.total_t_co2e), locale, 1) : '—'}</PhoneDetail>
                                    {kinds.map((kind) => {
                                        const value = intensityValue(row[ASSESSMENT_INTENSITY[kind]]);
                                        return (
                                            <PhoneDetail key={kind} label={translate(intensityUnit(kind))}>
                                                {value !== null ? formatNumber(value, locale, 2) : '—'}
                                            </PhoneDetail>
                                        );
                                    })}
                                    <PhoneDetail label={translate('app.portal.report')}>{row.report_status ? <StateGlyph value={row.report_status} size={15} /> : '—'}</PhoneDetail>
                                </>
                            }
                        />
                    ))}
                </PhoneList>
            ) : (
                <Box sx={{ border: `1px solid ${tokens.divider}`, borderRadius: '12px', overflow: 'hidden' }}>
                    <Table size="small" sx={{ '& th': { bgcolor: tokens.surface, color: 'text.secondary', fontWeight: 600, fontSize: 12.5 }, '& td, & th': { fontVariantNumeric: 'tabular-nums' } }}>
                        <TableHead>
                            <TableRow>
                                <TableCell>{translate('app.portal.practice.year')}</TableCell>
                                <TableCell>{translate('app.portal.assessment_kind')}</TableCell>
                                <TableCell align="right">t CO₂e</TableCell>
                                {kinds.map((kind) => (
                                    <TableCell key={kind} align="right">
                                        {translate(intensityUnit(kind))}
                                    </TableCell>
                                ))}
                                <TableCell align="center">{translate('app.portal.report')}</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {rows.map((row) => (
                                <TableRow key={row.id}>
                                    <TableCell sx={{ fontWeight: 700 }}>{row.year}</TableCell>
                                    <TableCell>{translate(`app.assessment_kind.${row.kind}`)}</TableCell>
                                    <TableCell align="right">{row.total_t_co2e != null ? formatNumber(asNumber(row.total_t_co2e), locale, 1) : '—'}</TableCell>
                                    {kinds.map((kind) => {
                                        const value = intensityValue(row[ASSESSMENT_INTENSITY[kind]]);
                                        return (
                                            <TableCell key={kind} align="right">
                                                {value !== null ? formatNumber(value, locale, 2) : '—'}
                                            </TableCell>
                                        );
                                    })}
                                    <TableCell align="center">{row.report_status ? <StateGlyph value={row.report_status} /> : '—'}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </Box>
            )}
        </SectionCard>
    );
};

const FarmPage = ({ data, farmId }: { data: PortalData; farmId: string }) => {
    const translate = useTranslate();
    const farm = data.farms.find((item) => String(item.id) === farmId);
    const practices = useMemo(() => data.practices.filter((practice) => practice.farm_id === farmId), [data.practices, farmId]);
    const years = useMemo(() => {
        const all = new Set<number>();
        for (const project of data.projects) {
            if ((project.farms ?? []).some((row) => row.farm_id === farmId)) for (const year of countedYears(project)) all.add(year);
        }
        return [...all].sort((a, b) => a - b);
    }, [data.projects, farmId]);
    if (!farm) return <NotInPortal text={translate('app.portal.farm_missing')} />;
    const documents = data.documents.filter((document) => (document.farm_id ? document.farm_id === farmId : document.producer_id === farm.producer_id));

    return (
        <Box>
            <Title title={farm.name} />
            <Hero data={data} farm={farm} />
            <Stack gap={2.5}>
                <Box sx={{ display: 'grid', gap: 2.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(0, 3fr)' } }}>
                    <Enrollments data={data} farm={farm} />
                    <Assessments data={data} farm={farm} />
                </Box>
                <SectionCard title="app.portal.practices" icon={<PracticesIcon />} subtitle={translate('app.portal.farm_practices_hint')}>
                    <PortalPractices data={data} practices={practices} years={years} linkFarms={false} />
                </SectionCard>
                <SectionCard title="app.portal.documents" icon={<DocumentsIcon />} subtitle={translate('app.portal.documents_hint', { organization: data.organization.name })}>
                    <PortalDocumentGrid
                        data={data}
                        documents={documents}
                        empty={<EmptyNote emoji="🗂️" text={translate('app.portal.no_farm_documents', { organization: data.organization.name })} />}
                    />
                </SectionCard>
            </Stack>
        </Box>
    );
};

/** A farm of the partner's projects: its place in them, its carbon results, its practices, the documents shared about it. */
export const PortalFarmPage = () => {
    const { farmId = '' } = useParams();
    return <PortalGate>{(data) => <FarmPage data={data} farmId={farmId} />}</PortalGate>;
};
