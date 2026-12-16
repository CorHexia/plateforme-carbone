import type { ReactNode } from 'react';
import { Box, ButtonBase, Chip, LinearProgress, Stack, Tooltip, Typography } from '@mui/material';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import { useLocaleState, useTranslate } from 'react-admin';
import { ToneChip, TriStateDot } from '../common/fields';
import { PRACTICE_STATUS_COLORS, PRACTICE_STEPS, TRI_STATE_COLORS, type PracticeStatus } from '../domain';
import { formatMoney, formatNumber, formatPercent } from '../lib/format';
import { PracticeChip } from '../practices/PracticeChip';
import { tint, tokens } from '../theme';
import { asNumber, farmIncentives, observedTotal, practiceTotals, type FarmPractice, type ProjectIncentives } from './incentives';
import { PerformanceButton } from './PerformanceDialog';

export const PracticeStatusChip = ({ status, size }: { status: PracticeStatus; size?: 'small' | 'medium' }) => {
    const translate = useTranslate();
    return <ToneChip color={PRACTICE_STATUS_COLORS[status]} label={translate(`app.practice_status.${status}`)} size={size} />;
};

/** Planned → in progress → implemented → verified, as four segments; abandoned greys them out. */
export const PracticeSteps = ({
    status,
    onChange,
}: {
    status: PracticeStatus;
    /** Given when the user may change the progress: the steps become buttons. */
    onChange?: (status: PracticeStatus) => void;
}) => {
    const translate = useTranslate();
    const reached = PRACTICE_STEPS.indexOf(status as (typeof PRACTICE_STEPS)[number]);
    return (
        <Stack direction="row" gap={0.5} sx={{ width: '100%' }} role="list">
            {PRACTICE_STEPS.map((step, index) => {
                const done = status !== 'abandoned' && index <= reached;
                const color = PRACTICE_STATUS_COLORS[step];
                const content = (
                    <Box sx={{ width: '100%', textAlign: 'left' }}>
                        <Box sx={{ height: 6, borderRadius: 3, bgcolor: done ? color : tokens.surfaceSunken, transition: 'background-color 0.2s' }} />
                        <Typography
                            variant="caption"
                            sx={{ display: 'block', mt: 0.5, fontWeight: index === reached && status !== 'abandoned' ? 800 : 600, color: done ? 'text.primary' : 'text.secondary' }}
                            noWrap
                        >
                            {translate(`app.practice_status.${step}`)}
                        </Typography>
                    </Box>
                );
                return (
                    <Box key={step} role="listitem" sx={{ flex: 1, minWidth: 0 }}>
                        {onChange ? (
                            <ButtonBase
                                onClick={() => onChange(step)}
                                aria-pressed={step === status}
                                sx={{ width: '100%', borderRadius: 1, p: 0.25, '&:hover .MuiBox-root': { opacity: 0.9 } }}
                            >
                                {content}
                            </ButtonBase>
                        ) : (
                            content
                        )}
                    </Box>
                );
            })}
        </Stack>
    );
};

const Figure = ({ label, value, unit }: { label: string; value: ReactNode; unit?: string }) => (
    <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }} noWrap>
            {label}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 800 }}>
            {value}
            {unit && (
                <Box component="span" sx={{ fontWeight: 600, color: 'text.secondary', ml: 0.5, fontSize: 12 }}>
                    {unit}
                </Box>
            )}
        </Typography>
    </Box>
);

/**
 * One practice of a farm, as a row of the sheet made readable: what, how far,
 * when, the estimated and the observed reduction, and the program's flags.
 */
export const PracticeSummary = ({
    practice,
    notes,
    documents,
    onClick,
    showFarm = false,
    showProject = false,
}: {
    practice: FarmPractice;
    notes?: number;
    documents?: number;
    onClick?: () => void;
    showFarm?: boolean;
    showProject?: boolean;
}) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const observed = observedTotal(practice);
    const estimated = asNumber(practice.estimated_total_t);
    const progress = estimated > 0 ? Math.min(100, (observed / estimated) * 100) : 0;
    const when = [
        practice.planned_year ? translate('app.farm_practices.planned', { year: practice.planned_year }) : null,
        practice.implemented_year ? translate('app.farm_practices.implemented', { year: practice.implemented_year }) : null,
        practice.duration_years ? translate('app.farm_practices.years', { smart_count: practice.duration_years }) : null,
    ].filter(Boolean);

    const body = (
        <Box sx={{ p: 2, width: '100%', textAlign: 'left', opacity: practice.status === 'abandoned' ? 0.65 : 1 }}>
            <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                <Box sx={{ flex: 1, minWidth: 200 }}>
                    <PracticeChip practice={practice.practice} />
                </Box>
                {showFarm && practice.farm && <Chip size="small" variant="outlined" label={`🏡 ${practice.farm.name}`} />}
                {showProject && (
                    <Chip size="small" variant="outlined" label={practice.project ? practice.project.code || practice.project.name : translate('app.farm_practices.no_project')} />
                )}
                <PracticeStatusChip status={practice.status} />
            </Stack>
            {when.length > 0 && (
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.75 }}>
                    {when.join(' · ')}
                    {practice.fields ? ` · ${translate('resources.farm_practices.fields.fields')} : ${practice.fields}` : ''}
                </Typography>
            )}
            <Box
                sx={{
                    mt: 1.25,
                    display: 'grid',
                    gap: 1.5,
                    gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' },
                    alignItems: 'end',
                }}
            >
                <Figure
                    label={translate('app.farm_practices.estimated')}
                    value={practice.estimated_reduction_t != null ? formatNumber(asNumber(practice.estimated_reduction_t), locale, 2) : '—'}
                    unit={practice.estimated_reduction_t != null ? `${translate('app.units.t_co2e')}${practice.estimated_reduction_pct != null ? ` · ${formatNumber(asNumber(practice.estimated_reduction_pct), locale, 1)} %` : ''}` : undefined}
                />
                <Figure
                    label={translate('app.farm_practices.estimated_total')}
                    value={practice.estimated_total_t != null ? formatNumber(estimated, locale, 1) : '—'}
                    unit={practice.estimated_total_t != null ? 't CO₂e' : undefined}
                />
                <Figure label={translate('app.farm_practices.observed_total')} value={formatNumber(observed, locale, 1)} unit="t CO₂e" />
                <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                        {estimated > 0 ? formatPercent(observed / estimated, locale) : '—'}
                    </Typography>
                    <LinearProgress
                        variant="determinate"
                        value={progress}
                        sx={{ mt: 0.5, height: 8, borderRadius: 4, bgcolor: tokens.surfaceSunken, '& .MuiLinearProgress-bar': { borderRadius: 4 } }}
                        aria-label={translate('app.projects.achievement')}
                    />
                </Box>
            </Box>
            <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 1.25, typography: 'caption', color: 'text.secondary' }}>
                <span>
                    {translate('resources.farm_practices.fields.follow_up')} : <TriStateDot value={practice.follow_up} />
                </span>
                <span>
                    {translate('resources.farm_practices.fields.cost_level')} :{' '}
                    <b>{practice.cost_level ? translate(`app.cost_level.${practice.cost_level}`) : '—'}</b>
                </span>
                <span>
                    {translate('resources.farm_practices.fields.subsidy')} : <TriStateDot value={practice.subsidy} />
                </span>
                {(notes ?? 0) > 0 && (
                    <Tooltip title={translate('app.farm_practices.notes')}>
                        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4, ml: 'auto' }}>
                            <ChatBubbleOutlineIcon sx={{ fontSize: 15 }} /> {notes}
                        </Box>
                    </Tooltip>
                )}
                {(documents ?? 0) > 0 && (
                    <Tooltip title={translate('app.tabs.documents')}>
                        <Box component="span" sx={{ ml: (notes ?? 0) > 0 ? 0 : 'auto' }}>
                            📎 {documents}
                        </Box>
                    </Tooltip>
                )}
            </Stack>
        </Box>
    );

    return (
        <Box sx={{ border: `1px solid ${tokens.divider}`, borderRadius: 3, bgcolor: 'background.paper', overflow: 'hidden' }}>
            {onClick ? (
                <ButtonBase onClick={onClick} sx={{ width: '100%', display: 'block', '&:hover': { bgcolor: tint(tokens.primary, 4) } }}>
                    {body}
                </ButtonBase>
            ) : (
                body
            )}
        </Box>
    );
};

/**
 * The sheet's total row for a farm in a project: estimated and observed
 * reductions, and the two incentives with their arithmetic. The performance
 * incentive says whether it is confirmed, and opens its calculation (and its
 * confirmation, for those who manage projects).
 */
export const IncentivesCard = ({ practices, project }: { practices: FarmPractice[]; project: ProjectIncentives | null }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const totals = practiceTotals(practices);
    const incentives = farmIncentives(practices, project);
    return (
        <Box
            sx={{
                p: 2,
                borderRadius: 3,
                bgcolor: tokens.surface,
                border: `1px solid ${tokens.divider}`,
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: project ? 'repeat(3, minmax(0, 1fr))' : 'minmax(0, 1fr)' },
            }}
        >
            <Box>
                <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                    {translate('app.farm_practices.totals')}
                </Typography>
                <Typography sx={{ fontSize: 20, fontWeight: 800 }}>
                    {formatNumber(totals.observed, locale, 1)}
                    <Box component="span" sx={{ fontSize: 13, color: 'text.secondary', fontWeight: 600 }}>
                        {' '}/ {formatNumber(totals.estimated, locale, 1)} t CO₂e
                    </Box>
                </Typography>
                <Typography variant="caption" color="text.secondary">
                    {translate('app.farm_practices.observed_total')} / {translate('app.farm_practices.estimated_total').toLowerCase()}
                    {totals.ratio !== null ? ` · ${formatPercent(totals.ratio, locale)}` : ''}
                </Typography>
            </Box>
            {project && (
                <>
                    <Box>
                        <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                            {translate('app.farm_practices.adoption_incentive')}
                        </Typography>
                        <Typography sx={{ fontSize: 20, fontWeight: 800 }}>{formatMoney(incentives.adoption, locale)}</Typography>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.farm_practices.adoption_years', { smart_count: incentives.adoptionYears.length })}
                            {incentives.adoptionYears.length > 0 ? ` (${incentives.adoptionYears.join(', ')})` : ''}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.farm_practices.adoption_formula', { amount: formatMoney(incentives.adoptionAmount, locale) })}
                        </Typography>
                    </Box>
                    <Box>
                        <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                            {translate('app.farm_practices.performance_incentive')}
                        </Typography>
                        {incentives.confirmable ? (
                            <Stack direction="row" alignItems="baseline" columnGap={1} flexWrap="wrap">
                                <Typography sx={{ fontSize: 20, fontWeight: 800, color: incentives.confirmation ? 'text.primary' : 'text.secondary' }}>
                                    {incentives.confirmation
                                        ? formatMoney(incentives.confirmation.amount, locale, Number.isInteger(incentives.confirmation.amount) ? 0 : 2)
                                        : formatMoney(incentives.proposed, locale)}
                                </Typography>
                                <Typography variant="caption" sx={{ fontWeight: 700, color: incentives.confirmation ? 'success.main' : TRI_STATE_COLORS.pending }}>
                                    {translate(incentives.confirmation ? 'app.performance.state_confirmed' : 'app.performance.state_pending')}
                                </Typography>
                            </Stack>
                        ) : (
                            <Typography sx={{ fontSize: 20, fontWeight: 800 }}>{formatMoney(incentives.performance, locale)}</Typography>
                        )}
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.farm_practices.performance_formula', {
                                amount: formatMoney(incentives.performanceAmount, locale),
                                observed: formatNumber(incentives.observed, locale, 1),
                                estimated: formatNumber(incentives.estimated, locale, 1),
                            })}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {translate('app.farm_practices.performance_basis')}
                        </Typography>
                        {incentives.confirmable && incentives.performanceAmount > 0 && <PerformanceButton practices={practices} project={project} sx={{ mt: 1 }} />}
                    </Box>
                </>
            )}
        </Box>
    );
};
