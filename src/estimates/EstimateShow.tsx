import { Alert, Box, Card, Chip, Stack, Table, TableBody, TableCell, TableRow, Typography } from '@mui/material';
import { Show, useGetOne, useLocaleState, useRecordContext, useTranslate, type RaRecord } from 'react-admin';
import { Link } from 'react-router-dom';
import { whenUnreadable } from '../common/RecordMissing';
import { IconTile, SectionCard } from '../common/SectionCard';
import { CATEGORY_EMOJI, FARM_INPUT_FIELDS, type LivestockCategory } from '../domain';
import { EmissionsIcon, FarmsIcon, InputsIcon, LivestockIcon, ProducersIcon } from '../icons';
import { formatDateTime, formatNumber } from '../lib/format';
import { EmissionBreakdown } from './EmissionBreakdown';
import { resultFromV1, type EmissionResult } from './formulas';

type Estimate = RaRecord & {
    producer_id: string;
    farm_id: string;
    year: number;
    method_code: string;
    method_version: number;
    gwp_set_code: string;
    inputs: {
        temperature_c?: number | null;
        wet_climate?: boolean;
        livestock?: { category: string; head_count: number; manure_system?: string }[];
        inputs?: Record<string, number | null>;
    } | null;
    results: (EmissionResult & { breakdown?: unknown[] }) | null;
    notes: string | null;
    supersedes_id: string | null;
    created_by: string | null;
    created_at: string;
};

const EstimateTitle = () => {
    const record = useRecordContext<Estimate>();
    const translate = useTranslate();
    return <span>{record ? translate('app.estimate.title', { year: record.year }) : ''}</span>;
};

/** What went into the calculation: climate, animals and yearly inputs. */
const InputsCard = ({ estimate, result }: { estimate: Estimate; result: EmissionResult }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const livestock = estimate.inputs?.livestock ?? [];
    const inputs = estimate.inputs?.inputs ?? {};
    const usedInputs = FARM_INPUT_FIELDS.filter((field) => Number(inputs[field.source] ?? 0) > 0);
    return (
        <SectionCard title="app.estimate.inputs_title" icon={<InputsIcon />}>
            <Stack gap={2}>
                {result.temperature_c !== undefined && (
                    <Typography variant="body2">
                        🌡️{' '}
                        {estimate.inputs?.temperature_c == null
                            ? translate('app.estimate.temperature_default', { temperature: result.temperature_c })
                            : Number(estimate.inputs.temperature_c) === Number(result.temperature_c)
                              ? translate('app.estimate.temperature_used', { temperature: formatNumber(Number(estimate.inputs.temperature_c), locale, 1) })
                              : translate('app.estimate.temperature_clamped', {
                                    given: formatNumber(Number(estimate.inputs.temperature_c), locale, 1),
                                    used: result.temperature_c,
                                })}
                        {' · '}
                        {translate(result.wet_climate === false ? 'app.farm.dry_climate' : 'app.farm.wet_climate')}
                    </Typography>
                )}
                {livestock.length > 0 && (
                    <Box>
                        <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 0.5 }}>
                            <LivestockIcon size={18} />
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                {translate('app.tabs.livestock')}
                            </Typography>
                        </Stack>
                        <Stack component="ul" gap={1} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                            {livestock.map((row) => (
                                <Stack component="li" key={`${row.category}-${row.manure_system}`} direction="row" gap={1.25} alignItems="center">
                                    <Box sx={{ fontSize: 22, width: 30, textAlign: 'center' }} aria-hidden>
                                        {CATEGORY_EMOJI[row.category as LivestockCategory] ?? '•'}
                                    </Box>
                                    <Box sx={{ minWidth: 0, flex: 1 }}>
                                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                            {translate(`app.category_short.${row.category}`, { _: row.category })} ·{' '}
                                            {translate('app.livestock.heads', { count: formatNumber(row.head_count, locale, 2) })}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary">
                                            {row.manure_system ? translate(`app.manure_system.${row.manure_system}`, { _: row.manure_system }) : '—'}
                                        </Typography>
                                    </Box>
                                </Stack>
                            ))}
                        </Stack>
                    </Box>
                )}
                {usedInputs.length > 0 && (
                    <Box>
                        <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
                            {translate('app.tabs.inputs')}
                        </Typography>
                        <Table size="small">
                            <TableBody>
                                {usedInputs.map((field) => (
                                    <TableRow key={field.source}>
                                        <TableCell>{translate(`resources.farm_inputs.fields.${field.source}`)}</TableCell>
                                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                            {formatNumber(Number(inputs[field.source]), locale, 3)} {field.unit}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Box>
                )}
            </Stack>
        </SectionCard>
    );
};

const EstimateContent = () => {
    const estimate = useRecordContext<Estimate>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { data: farm } = useGetOne('farms', { id: estimate?.farm_id ?? '' }, { enabled: Boolean(estimate?.farm_id) });
    const { data: producer } = useGetOne('producers', { id: estimate?.producer_id ?? '' }, { enabled: Boolean(estimate?.producer_id) });
    const { data: author } = useGetOne('profiles', { id: estimate?.created_by ?? '' }, { enabled: Boolean(estimate?.created_by) });
    const { data: previous } = useGetOne('emission_estimates', { id: estimate?.supersedes_id ?? '' }, { enabled: Boolean(estimate?.supersedes_id) });
    if (!estimate) return null;

    const result: EmissionResult =
        estimate.results && Array.isArray(estimate.results.lines) ? estimate.results : resultFromV1(estimate);

    return (
        <Stack gap={2.5}>
            <Card sx={{ p: { xs: 2, md: 2.5 } }}>
                <Stack direction={{ xs: 'column', md: 'row' }} gap={2} alignItems={{ md: 'center' }}>
                    <IconTile size={56}>
                        <EmissionsIcon size={32} />
                    </IconTile>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="h5" sx={{ fontWeight: 800 }}>
                            {translate('app.estimate.title', { year: estimate.year })}
                        </Typography>
                        <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 1 }}>
                            {producer && (
                                <Chip size="small" variant="outlined" icon={<ProducersIcon size={16} />} label={producer.display_name} component={Link} to={`/producers/${producer.id}/show/estimates`} clickable />
                            )}
                            {farm && <Chip size="small" variant="outlined" icon={<FarmsIcon size={16} />} label={farm.name} component={Link} to={`/farms/${farm.id}/show/estimates`} clickable />}
                            <Chip size="small" label={translate(`app.estimate.method.${estimate.method_code}`, { _: estimate.method_code })} />
                            <Chip size="small" color="primary" variant="outlined" label={translate(`app.estimate.gwp.${estimate.gwp_set_code}`, { _: estimate.gwp_set_code })} />
                        </Stack>
                    </Box>
                    <Box sx={{ textAlign: { md: 'right' } }}>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.estimate.calculated_by', {
                                name: author?.full_name || author?.email || translate('app.history.system'),
                                date: formatDateTime(estimate.created_at, locale),
                            })}
                        </Typography>
                        {previous && (
                            <Typography variant="caption" component={Link} to={`/emission_estimates/${previous.id}/show`} sx={{ color: 'primary.main' }}>
                                {translate('app.estimate.supersedes', { date: formatDateTime(previous.created_at, locale) })}
                            </Typography>
                        )}
                    </Box>
                </Stack>
                {estimate.notes && (
                    <Typography variant="body2" sx={{ mt: 2, whiteSpace: 'pre-wrap' }}>
                        {estimate.notes}
                    </Typography>
                )}
            </Card>

            <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(min(300px, 100%), 1fr)' }, alignItems: 'start' }}>
                <SectionCard title="app.estimate.breakdown" icon={<EmissionsIcon />} subtitle={translate('app.emissions.hover_hint')}>
                    <EmissionBreakdown result={result} />
                </SectionCard>
                <Stack gap={2.5}>
                    <InputsCard estimate={estimate} result={result} />
                    <Alert severity="info" sx={{ borderRadius: 3 }}>
                        {translate('app.estimate.immutable')}
                    </Alert>
                </Stack>
            </Box>
        </Stack>
    );
};

export const EstimateShow = () => (
    <Show title={<EstimateTitle />} actions={false} component="div" {...whenUnreadable}>
        <EstimateContent />
    </Show>
);
