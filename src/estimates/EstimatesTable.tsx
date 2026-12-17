import { Box, Chip, Stack, Tooltip, Typography, type SxProps } from '@mui/material';
import {
    Datagrid,
    RecordContextProvider,
    ReferenceField,
    ReferenceManyField,
    useListContext,
    useLocaleState,
    useRecordContext,
    useTranslate,
    type Identifier,
    type RaRecord,
} from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { PhoneList, PhoneRow } from '../common/DataTable';
import { LocalDateField } from '../common/localized';
import { useCompact } from '../compact/useCompact';
import { GAS_COLORS, type Gas } from '../domain';
import { formatNumber, formatTonnes } from '../lib/format';
import { gasLabel } from './formulas';

/** Column title of a gas, with what it covers on hover. */
const GasHeader = ({ gas }: { gas: Gas }) => {
    const translate = useTranslate();
    return (
        <Tooltip title={translate(`app.emissions.gas_help.${gas}`)}>
            <Stack component="span" direction="row" alignItems="center" gap={0.75} sx={{ display: 'inline-flex' }}>
                <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: GAS_COLORS[gas] }} />
                {gasLabel(gas)} (kg)
            </Stack>
        </Tooltip>
    );
};

const KgField = ({ source }: { source: string; label?: unknown }) => {
    const record = useRecordContext();
    const [locale] = useLocaleState();
    const value = Number(record?.[source] ?? 0);
    return <span>{value ? formatNumber(value, locale, value < 10 ? 2 : 0) : '—'}</span>;
};
KgField.textAlign = 'right';

const Co2eField = (_props: { source?: string; label?: string }) => {
    const record = useRecordContext();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    if (!record) return null;
    return (
        <Typography variant="body2" component="span" sx={{ fontWeight: 800 }}>
            {formatTonnes(Number(record.co2e_kg ?? 0), locale)}{' '}
            <Box component="span" sx={{ fontWeight: 500, color: 'text.secondary', fontSize: 12 }}>
                {translate('app.units.t_co2e')}
            </Box>
        </Typography>
    );
};
Co2eField.textAlign = 'right';

/** The estimates another one has replaced: still listed, marked as such. */
const replacedIds = (estimates: RaRecord[]) => new Set<Identifier>(estimates.map((estimate) => estimate.supersedes_id).filter(Boolean));

const ReplacedTag = () => {
    const translate = useTranslate();
    return <Chip size="small" variant="outlined" label={translate('app.estimate.replaced')} sx={{ height: 20, fontSize: 11, fontWeight: 600, color: 'text.secondary' }} />;
};

/** The year, with "Remplacée" once a newer estimate of that year took its place. */
const YearField = ({ replaced }: { source: string; replaced: Set<Identifier> }) => {
    const record = useRecordContext();
    if (!record) return null;
    return (
        <Stack component="span" direction="row" alignItems="center" gap={1} sx={{ display: 'inline-flex' }}>
            {record.year}
            {replaced.has(record.id) && <ReplacedTag />}
        </Stack>
    );
};

/** How the estimate was made: "Saisie · Rapport GES 2025" or "Calculée · AR6". A long origin is cut, never the table widened. */
const SourceField = (_props: { source?: string; label?: string }) => {
    const record = useRecordContext();
    const translate = useTranslate();
    if (!record) return null;
    const entered = record.entry_mode === 'entered';
    const detail = entered ? record.origin : record.gwp_set_code;
    return (
        <Box component="span" title={detail ?? undefined} sx={{ display: 'block', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {translate(entered ? 'app.estimate.source_entered' : 'app.estimate.source_calculated')}
            {detail && (
                <Box component="span" sx={{ color: 'text.secondary' }}>
                    {' · '}
                    {detail}
                </Box>
            )}
        </Box>
    );
};

const Empty = ({ target }: { target: 'producer_id' | 'farm_id' }) => {
    const translate = useTranslate();
    return (
        <Box sx={{ py: 4, textAlign: 'center' }}>
            <Typography sx={{ fontSize: 32, lineHeight: 1 }} aria-hidden>
                🌍
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {translate(target === 'farm_id' ? 'app.estimate.empty' : 'app.producer.no_estimates')}
            </Typography>
        </Box>
    );
};

/** The estimates on a phone: one line each (the year, the CO2e, the three gases under it); a tap opens it. */
const EstimatesPhoneList = ({ target }: { target: 'producer_id' | 'farm_id' }) => {
    const { data = [], isPending } = useListContext();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    const showFarm = target === 'producer_id';
    const replaced = replacedIds(data);
    if (!isPending && data.length === 0) return <Empty target={target} />;
    return (
        <PhoneList>
            {data.map((estimate) => (
                <RecordContextProvider key={estimate.id} value={estimate}>
                    <PhoneRow
                        onClick={() => navigate(`/emission_estimates/${estimate.id}/show`)}
                        main={
                            <Stack direction="row" alignItems="baseline" gap={1.25} sx={{ minWidth: 0 }}>
                                <Box sx={{ fontWeight: 800, fontSize: 15 }}>{estimate.year}</Box>
                                <Co2eField />
                                {replaced.has(estimate.id) && <ReplacedTag />}
                                {showFarm && (
                                    <Box sx={{ fontSize: 13, color: 'text.secondary', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', '& span': { fontSize: '13px !important' } }}>
                                        <ReferenceField source="farm_id" reference="farms" link={false} />
                                    </Box>
                                )}
                            </Stack>
                        }
                        details={
                            // Typed in with its total alone: where it comes from, rather than three empty gases.
                            estimate.entry_mode === 'entered' && !Number(estimate.ch4_kg) && !Number(estimate.n2o_kg) && !Number(estimate.co2_kg)
                                ? estimate.origin || undefined
                                : (['CH4', 'N2O', 'CO2'] as Gas[]).map((gas) => {
                                      const value = Number(estimate[`${gas.toLowerCase()}_kg`] ?? 0);
                                      return (
                                          <Box key={gas} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                              <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: GAS_COLORS[gas] }} />
                                              {gasLabel(gas)} {value ? formatNumber(value, locale, value < 10 ? 2 : 0) : '—'} kg
                                          </Box>
                                      );
                                  })
                        }
                        end={
                            <Box sx={{ fontSize: 12, color: 'text.secondary', pt: 0.5 }}>
                                {estimate.entry_mode === 'entered' ? translate('app.estimate.source_entered') : (estimate.gwp_set_code ?? translate('app.common.none'))}
                            </Box>
                        }
                    />
                </RecordContextProvider>
            ))}
        </PhoneList>
    );
};

/** A replaced estimate stays readable, a step back from the current ones. */
const REPLACED_ROW: SxProps = { '& td': { color: 'text.secondary' }, '& td *': { fontWeight: '500 !important' } };

const EstimatesGrid = ({ target }: { target: 'producer_id' | 'farm_id' }) => {
    const { data = [] } = useListContext();
    const replaced = replacedIds(data);
    return (
        <Datagrid
            rowClick="show"
            bulkActionButtons={false}
            empty={<Empty target={target} />}
            rowSx={(record): SxProps => (replaced.has(record.id) ? REPLACED_ROW : {})}
        >
            {target === 'producer_id' && <ReferenceField source="farm_id" reference="farms" link={false} />}
            <YearField source="year" replaced={replaced} />
            <KgField source="ch4_kg" label={<GasHeader gas="CH4" />} />
            <KgField source="n2o_kg" label={<GasHeader gas="N2O" />} />
            <KgField source="co2_kg" label={<GasHeader gas="CO2" />} />
            <Co2eField source="co2e_kg" />
            <SourceField source="entry_mode" label="app.estimate.source" />
            <LocalDateField source="created_at" showTime />
        </Datagrid>
    );
};

/** A producer's or a farm's estimates, newest first: typed in or calculated, with the three gases and CO2e. */
export const EstimatesTable = ({ target }: { target: 'producer_id' | 'farm_id' }) => {
    const phone = useCompact();
    return (
        <ReferenceManyField reference="emission_estimates" target={target} sort={{ field: 'created_at', order: 'DESC' }} perPage={50} label={false}>
            {phone ? <EstimatesPhoneList target={target} /> : <EstimatesGrid target={target} />}
        </ReferenceManyField>
    );
};
