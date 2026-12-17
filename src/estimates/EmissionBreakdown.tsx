import type { ReactElement, ReactNode } from 'react';
import { Alert, Box, Stack, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useLocaleState, useTranslate } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { CATEGORY_EMOJI, GAS_COLORS, GASES, type Gas, type LivestockCategory } from '../domain';
import { formatNumber, formatPercent, formatTonnes } from '../lib/format';
import { tokens } from '../theme';
import { CO2E_EQUATION, FORMULAS, formulaWithNumbers, gasLabel, warningText, type EmissionLine, type EmissionResult } from './formulas';

const tooltipSx = {
    tooltip: {
        sx: {
            bgcolor: tokens.paper,
            color: tokens.text,
            border: `1px solid ${tokens.divider}`,
            boxShadow: tokens.popoverShadow,
            borderRadius: 2.5,
            p: 1.5,
            maxWidth: 420,
        },
    },
};

const Mono = ({ children }: { children: ReactNode }) => (
    <Box
        component="code"
        sx={{
            display: 'block',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 12.5,
            bgcolor: tokens.surface,
            border: `1px solid ${tokens.divider}`,
            borderRadius: 1.5,
            px: 1,
            py: 0.5,
            mt: 0.5,
            whiteSpace: 'pre-wrap',
        }}
    >
        {children}
    </Box>
);

/** How one line was calculated: the equation, its numbers, what the symbols mean, the source. */
export const FormulaTooltip = ({ line, children }: { line: EmissionLine; children: ReactElement }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const formula = FORMULAS[line.source];
    if (!formula) return children;
    return (
        <Tooltip
            placement="top-start"
            slotProps={tooltipSx}
            title={
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {translate(`app.emissions.source.${line.source}`, { _: line.source })}
                    </Typography>
                    <Mono>{formula.equation}</Mono>
                    <Mono>{formulaWithNumbers(line, locale)}</Mono>
                    <Typography variant="caption" component="p" sx={{ mt: 0.75, color: 'text.secondary', whiteSpace: 'pre-line' }}>
                        {translate(`app.emissions.legend.${line.source}`, { _: '' })}
                    </Typography>
                    <Typography variant="caption" component="p" sx={{ mt: 0.5, color: 'text.secondary', fontStyle: 'italic' }}>
                        {formula.reference}
                    </Typography>
                </Box>
            }
        >
            {children}
        </Tooltip>
    );
};

/** A small "ƒ" that explains a total or a gas on hover. */
export const ExplainTooltip = ({ title, lines }: { title: string; lines: string[] }) => (
    <Tooltip
        slotProps={tooltipSx}
        title={
            <Box>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {title}
                </Typography>
                {lines.map((line) => (
                    <Mono key={line}>{line}</Mono>
                ))}
            </Box>
        }
    >
        <InfoOutlinedIcon sx={{ fontSize: 16, color: 'text.secondary', cursor: 'help', verticalAlign: '-3px', ml: 0.5 }} tabIndex={0} />
    </Tooltip>
);

/** The mark that opens a formula: an italic ƒx. */
export const FormulaGlyph = () => (
    <Box component="span" aria-hidden sx={{ fontFamily: 'Georgia, "Times New Roman", serif', fontStyle: 'italic', fontWeight: 700, fontSize: 13, lineHeight: 1 }}>
        ƒx
    </Box>
);

/** "Vaches laitières" or "Diesel": what a line is about. */
const LineSubject = ({ line }: { line: EmissionLine }) => {
    const translate = useTranslate();
    if (!line.category) return null;
    if (line.source === 'fuel') return <>{translate(`app.emissions.fuel.${line.category}`, { _: line.category })}</>;
    return (
        <>
            <span aria-hidden>{CATEGORY_EMOJI[line.category as LivestockCategory] ?? '•'}</span>{' '}
            {translate(`app.category_short.${line.category}`, { _: line.category })}
        </>
    );
};

const GasTile = ({ gas, result }: { gas: Gas; result: EmissionResult }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const share = result.co2e.total > 0 ? result.co2e[gas] / result.co2e.total : 0;
    const factor = gas === 'CH4' ? result.gwp.ch4 : gas === 'N2O' ? result.gwp.n2o : 1;
    return (
        <Box sx={{ p: 1.75, borderRadius: 3, border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper', minWidth: 0 }}>
            <Stack direction="row" alignItems="center" gap={1}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: GAS_COLORS[gas], flexShrink: 0 }} />
                <Typography variant="body2" sx={{ fontWeight: 800 }}>
                    {gasLabel(gas)}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap>
                    {translate(`app.emissions.gas.${gas}`)}
                </Typography>
                <ExplainTooltip
                    title={translate(`app.emissions.gas_help.${gas}`)}
                    lines={[`${gasLabel(gas)} (kg CO₂e) = ${gasLabel(gas)} (kg) × ${formatNumber(factor, locale)}`]}
                />
            </Stack>
            <Typography sx={{ fontSize: 22, fontWeight: 800, mt: 0.75, lineHeight: 1.2 }}>
                {formatNumber(result.totals[gas], locale, 1)}{' '}
                <Box component="span" sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary' }}>
                    {translate('app.units.kg_year')}
                </Box>
            </Typography>
            <Typography variant="caption" color="text.secondary">
                {formatTonnes(result.co2e[gas], locale)} {translate('app.units.t_co2e')} · {formatPercent(share, locale)}
            </Typography>
        </Box>
    );
};

/** CO2e by gas as one bar; each part is named next to its colour. */
const ShareBar = ({ result }: { result: EmissionResult }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const parts = GASES.map((gas) => ({ gas, value: Math.max(0, result.co2e[gas]) })).filter((part) => part.value > 0);
    const total = parts.reduce((sum, part) => sum + part.value, 0);
    if (total <= 0) return null;
    return (
        <Box role="img" aria-label={parts.map((part) => `${gasLabel(part.gas)} ${formatPercent(part.value / total, locale)}`).join(', ')}>
            <Box sx={{ display: 'flex', gap: '2px', height: 12, borderRadius: '6px', overflow: 'hidden' }}>
                {parts.map((part) => (
                    <Tooltip
                        key={part.gas}
                        title={`${gasLabel(part.gas)} · ${formatTonnes(part.value, locale)} ${translate('app.units.t_co2e')} · ${formatPercent(part.value / total, locale)}`}
                    >
                        <Box sx={{ flexGrow: part.value, flexBasis: 0, minWidth: 4, bgcolor: GAS_COLORS[part.gas] }} />
                    </Tooltip>
                ))}
            </Box>
            <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 0.75 }}>
                {parts.map((part) => (
                    <Stack key={part.gas} direction="row" alignItems="center" gap={0.75}>
                        <Box sx={{ width: 9, height: 9, borderRadius: '2px', bgcolor: GAS_COLORS[part.gas] }} />
                        <Typography variant="caption" sx={{ fontWeight: 600 }}>
                            {gasLabel(part.gas)} {formatPercent(part.value / total, locale)}
                        </Typography>
                    </Stack>
                ))}
            </Stack>
        </Box>
    );
};

export const TotalTile = ({ result }: { result: EmissionResult }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    return (
        <Box
            sx={{
                p: 1.75,
                borderRadius: 3,
                color: '#fff',
                background: `linear-gradient(135deg, ${tokens.heroDeep}, ${tokens.heroMain})`,
                minWidth: 0,
            }}
        >
            <Stack direction="row" alignItems="center" gap={0.5}>
                <Typography variant="body2" sx={{ fontWeight: 700, opacity: 0.9 }}>
                    {translate('app.emissions.total')}
                </Typography>
                <Tooltip
                    slotProps={tooltipSx}
                    title={
                        <Box>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                {translate('app.emissions.total_help', { code: result.gwp.code })}
                            </Typography>
                            <Mono>{CO2E_EQUATION(result.gwp, locale)}</Mono>
                            <Mono>
                                {`${formatNumber(result.totals.CH4, locale, 1)} × ${formatNumber(result.gwp.ch4, locale)} + ${formatNumber(result.totals.N2O, locale, 2)} × ${formatNumber(result.gwp.n2o, locale)} + ${formatNumber(result.totals.CO2, locale, 1)} = ${formatNumber(result.co2e.total, locale, 0)} kg CO₂e`}
                            </Mono>
                        </Box>
                    }
                >
                    <InfoOutlinedIcon sx={{ fontSize: 16, opacity: 0.85, cursor: 'help' }} tabIndex={0} />
                </Tooltip>
            </Stack>
            <Typography sx={{ fontSize: 28, fontWeight: 800, lineHeight: 1.15, mt: 0.5 }}>
                {formatTonnes(result.co2e.total, locale)}
                <Box component="span" sx={{ fontSize: 14, fontWeight: 600, ml: 0.75, opacity: 0.85 }}>
                    {translate('app.units.t_co2e')}
                </Box>
            </Typography>
            <Typography variant="caption" sx={{ opacity: 0.85 }}>
                {translate(`app.estimate.gwp.${result.gwp.code}`, { _: result.gwp.code })}
            </Typography>
        </Box>
    );
};

export const EmissionWarnings = ({ warnings }: { warnings: string[] }) => {
    const translate = useTranslate();
    if (warnings.length === 0) return null;
    return (
        <Stack gap={1}>
            {[...new Set(warnings)].map((warning) => (
                <Alert key={warning} severity="warning" variant="outlined" sx={{ borderRadius: 2.5 }}>
                    {warningText(warning, translate)}
                </Alert>
            ))}
        </Stack>
    );
};

/** Every line of the calculation, grouped by gas, each with its formula on hover. */
export const EmissionLinesTable = ({ result }: { result: EmissionResult }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    // A phone: the subject under its source, the formula beside it: three columns that fit.
    const phone = useCompact();
    const factor = (gas: Gas) => (gas === 'CH4' ? result.gwp.ch4 : gas === 'N2O' ? result.gwp.n2o : 1);
    return (
        <Table size="small" sx={{ '& td, & th': { px: phone ? 0.75 : 1.25 }, '& th': { whiteSpace: 'nowrap' } }}>
            <TableHead>
                <TableRow>
                    <TableCell>{translate('app.emissions.source_column')}</TableCell>
                    {!phone && <TableCell>{translate('app.emissions.subject_column')}</TableCell>}
                    {!phone && (
                        <TableCell align="center" sx={{ width: 64 }}>
                            {translate('app.emissions.formula_column')}
                        </TableCell>
                    )}
                    <TableCell align="right">{translate('app.emissions.kg_column')}</TableCell>
                    <TableCell align="right">{translate('app.emissions.co2e_column')}</TableCell>
                </TableRow>
            </TableHead>
            <TableBody>
                {GASES.map((gas) => {
                    const lines = result.lines.filter((line) => line.gas === gas);
                    if (lines.length === 0) return null;
                    return [
                        <TableRow key={`${gas}-head`}>
                            <TableCell colSpan={phone ? 3 : 5} sx={{ bgcolor: tokens.surface, py: 0.75 }}>
                                <Stack direction="row" alignItems="center" gap={1}>
                                    <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: GAS_COLORS[gas] }} />
                                    <Typography variant="body2" sx={{ fontWeight: 800 }}>
                                        {gasLabel(gas)} · {translate(`app.emissions.gas.${gas}`)}
                                    </Typography>
                                    <Box sx={{ flex: 1 }} />
                                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                        {formatNumber(result.totals[gas], locale, 1)} kg
                                    </Typography>
                                </Stack>
                            </TableCell>
                        </TableRow>,
                        ...lines.map((line, index) => (
                            <TableRow key={`${gas}-${index}`} hover>
                                {phone ? (
                                    <TableCell>
                                        {translate(`app.emissions.source.${line.source}`, { _: line.source })}
                                        <Box sx={{ color: 'text.secondary', fontSize: 12.5 }}>
                                            <LineSubject line={line} />
                                        </Box>
                                    </TableCell>
                                ) : (
                                    <TableCell>{translate(`app.emissions.source.${line.source}`, { _: line.source })}</TableCell>
                                )}
                                {!phone && (
                                    <TableCell sx={{ color: 'text.secondary' }}>
                                        <LineSubject line={line} />
                                    </TableCell>
                                )}
                                {!phone && (
                                    <TableCell align="center">
                                        <FormulaTooltip line={line}>
                                            <Box
                                                component="span"
                                                tabIndex={0}
                                                aria-label={translate('app.emissions.show_formula')}
                                                sx={{
                                                    display: 'inline-grid',
                                                    placeItems: 'center',
                                                    width: 26,
                                                    height: 26,
                                                    borderRadius: '8px',
                                                    cursor: 'help',
                                                    color: 'var(--app-nav-calculator)',
                                                    bgcolor: 'rgba(194, 92, 54, 0.08)',
                                                    border: '1px solid rgba(194, 92, 54, 0.25)',
                                                }}
                                            >
                                                <FormulaGlyph />
                                            </Box>
                                        </FormulaTooltip>
                                    </TableCell>
                                )}
                                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {formatNumber(line.kg, locale, line.kg < 10 ? 3 : 1)}
                                </TableCell>
                                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {formatTonnes(line.kg * factor(gas), locale)}
                                </TableCell>
                            </TableRow>
                        )),
                    ];
                })}
            </TableBody>
        </Table>
    );
};

/** A typed-in result: its total, and each gas the person gave, as they gave them. Nothing is worked out from them. */
export const EnteredResult = ({ co2eKg, gases, origin }: { co2eKg: number; gases: Record<Gas, number>; origin: string | null }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const given = GASES.filter((gas) => gases[gas] > 0);
    return (
        <Stack gap={1.5}>
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)', xl: 'repeat(4, minmax(0, 1fr))' } }}>
                <Box sx={{ p: 1.75, borderRadius: 3, color: '#fff', background: `linear-gradient(135deg, ${tokens.heroDeep}, ${tokens.heroMain})`, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700, opacity: 0.9 }}>
                        {translate('app.emissions.total')}
                    </Typography>
                    <Typography sx={{ fontSize: 28, fontWeight: 800, lineHeight: 1.15, mt: 0.5 }}>
                        {formatTonnes(co2eKg, locale)}
                        <Box component="span" sx={{ fontSize: 14, fontWeight: 600, ml: 0.75, opacity: 0.85 }}>
                            {translate('app.units.t_co2e')}
                        </Box>
                    </Typography>
                    <Typography variant="caption" component="p" noWrap sx={{ opacity: 0.85 }} title={origin ?? undefined}>
                        {origin ?? translate('app.estimate.method.entered')}
                    </Typography>
                </Box>
                {given.map((gas) => (
                    <Box key={gas} sx={{ p: 1.75, borderRadius: 3, border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper', minWidth: 0 }}>
                        <Stack direction="row" alignItems="center" gap={1}>
                            <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: GAS_COLORS[gas], flexShrink: 0 }} />
                            <Typography variant="body2" sx={{ fontWeight: 800 }}>
                                {gasLabel(gas)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" noWrap>
                                {translate(`app.emissions.gas.${gas}`)}
                            </Typography>
                        </Stack>
                        <Typography sx={{ fontSize: 22, fontWeight: 800, mt: 0.75, lineHeight: 1.2 }}>
                            {formatNumber(gases[gas], locale, 1)}{' '}
                            <Box component="span" sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary' }}>
                                {translate('app.units.kg_year')}
                            </Box>
                        </Typography>
                    </Box>
                ))}
            </Box>
            {given.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                    {translate('app.estimate.gases_missing')}
                </Typography>
            )}
        </Stack>
    );
};

/** Totals by gas, their share of CO2e, and every line with its formula. */
export const EmissionBreakdown = ({ result }: { result: EmissionResult }) => (
    <Stack gap={2.5}>
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)', xl: 'repeat(4, minmax(0, 1fr))' } }}>
            <TotalTile result={result} />
            {GASES.map((gas) => (
                <GasTile key={gas} gas={gas} result={result} />
            ))}
        </Box>
        <ShareBar result={result} />
        <EmissionWarnings warnings={result.warnings ?? []} />
        {result.lines.length > 0 && (
            <Box sx={{ overflowX: 'auto' }}>
                <EmissionLinesTable result={result} />
            </Box>
        )}
    </Stack>
);
