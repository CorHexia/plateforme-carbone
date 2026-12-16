import type { ReactNode } from 'react';
import { Box, Card, CardActionArea, Stack, Typography } from '@mui/material';
import { useLocaleState, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { ProjectsIcon } from '../icons';
import { formatMoney, formatNumber, formatPercent, timeAgo } from '../lib/format';
import { ProjectPeople, ProjectStatusChip, usePeriodText } from '../projects/ProjectCard';
import { areaTint, tokens } from '../theme';
import type { ProjectFigures, ProjectTime } from './figures';
import { Meter, PROGRESS_COLOR, TIME_COLOR } from './parts';

/** "Année 2 sur 5", "Commence dans 5 semaines", "Terminé". */
export const useTimeText = () => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    return (time: ProjectTime) => {
        switch (time.state) {
            case 'upcoming':
                return translate('app.dashboard.time.upcoming', { when: timeAgo(`${time.start}T00:00:00`, locale) });
            case 'running':
                return time.years
                    ? translate('app.dashboard.time.running', { year: time.year, years: time.years })
                    : translate('app.dashboard.time.running_open', { year: time.year });
            case 'ended':
                return translate(time.closed ? 'app.dashboard.time.closed' : 'app.dashboard.time.over');
            default:
                return translate('app.projects.no_dates');
        }
    };
};

const timeShare = (time: ProjectTime) => (time.state === 'running' ? time.share : time.state === 'ended' ? 1 : time.state === 'upcoming' ? 0 : null);

const Row = ({ label, figure, share, color, showShare = true }: { label: string; figure: string; share: number | null; color: string; showShare?: boolean }) => {
    const [locale] = useLocaleState();
    return (
        <Box>
            <Stack direction="row" alignItems="baseline" gap={1}>
                <Typography variant="caption" sx={{ fontWeight: 500, color: 'text.secondary', flex: 1, minWidth: 0 }} noWrap>
                    {label}
                </Typography>
                <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }} noWrap>
                    {figure}
                </Typography>
                {showShare && share !== null && (
                    <Typography variant="caption" color="text.secondary" sx={{ minWidth: 34, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {formatPercent(share, locale)}
                    </Typography>
                )}
            </Stack>
            {share !== null && <Meter value={share} color={color} label={`${label} : ${figure}`} sx={{ mt: 0.5 }} />}
        </Box>
    );
};

/** A project's time, reductions and incentives, then who takes part: the body of its card (and of its line on a phone, opened). */
export const ProjectProgressDetails = ({ figures }: { figures: ProjectFigures }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const timeText = useTimeText();
    const { project, time } = figures;
    const earned = figures.adoption + figures.performance;
    const tonnes = (value: number) => formatNumber(value, locale, value < 100 ? 1 : 0);
    return (
        <>
            <Stack gap={1.25}>
                <Row label={translate('app.dashboard.time.label')} figure={timeText(time)} share={timeShare(time)} color={TIME_COLOR} showShare={false} />
                <Row
                    label={translate('app.dashboard.reductions')}
                    figure={
                        figures.estimated > 0
                            ? `${tonnes(figures.observed)} / ${tonnes(figures.estimated)} t CO₂e`
                            : // A project may have no farm yet: said rather than "no practice".
                              translate(figures.farms.length === 0 ? 'app.project_empty.no_farm_enrolled' : 'app.dashboard.no_practices')
                    }
                    share={figures.estimated > 0 ? figures.observed / figures.estimated : null}
                    color={PROGRESS_COLOR}
                />
                {figures.hasIncentives && (
                    <Row
                        label={translate('app.dashboard.incentives')}
                        figure={figures.max ? `${formatMoney(earned, locale)} / ${formatMoney(figures.max, locale)}` : formatMoney(earned, locale)}
                        share={figures.max ? earned / figures.max : null}
                        color={PROGRESS_COLOR}
                    />
                )}
            </Stack>
            <Stack direction="row" alignItems="flex-end" gap={2} sx={{ mt: 'auto', pt: 1.25, borderTop: `1px solid ${tokens.divider}` }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <ProjectPeople project={project} size={28} linked={false} />
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }}>
                        {translate('app.dashboard.farms')}
                    </Typography>
                    <Typography sx={{ fontWeight: 700, lineHeight: 1.4 }}>{formatNumber(figures.farms.length, locale)}</Typography>
                </Box>
            </Stack>
        </>
    );
};

/**
 * A project at a glance, as the program follows it: how far along its years
 * it is, the reductions observed against those planned, and the incentives
 * earned against what its farms could earn at most. `to` replaces the
 * project's page (the partner portal has its own), `extra` adds a line.
 */
export const ProjectProgressCard = ({ figures, to, extra }: { figures: ProjectFigures; to?: string; extra?: ReactNode }) => {
    const navigate = useNavigate();
    const period = usePeriodText();
    const { project } = figures;
    return (
        <Card sx={{ height: '100%' }}>
            <CardActionArea
                onClick={() => navigate(to ?? `/projects/${project.id}/show`)}
                sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', gap: 1.75 }}
            >
                <Stack direction="row" gap={1.25} alignItems="flex-start">
                    <Box sx={{ width: 42, height: 42, borderRadius: '12px', display: 'grid', placeItems: 'center', bgcolor: areaTint('projects'), flexShrink: 0 }}>
                        <ProjectsIcon />
                    </Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography sx={{ fontWeight: 700, lineHeight: 1.3 }}>{project.name}</Typography>
                        <Stack direction="row" columnGap={1} rowGap={0.25} alignItems="center" flexWrap="wrap" sx={{ mt: 0.5 }}>
                            <ProjectStatusChip status={project.status} />
                            <Typography variant="caption" color="text.secondary" component="span">
                                {[project.code, period(project.start_date, project.end_date)].filter(Boolean).join(' · ')}
                            </Typography>
                        </Stack>
                    </Box>
                </Stack>
                {extra}
                <ProjectProgressDetails figures={figures} />
            </CardActionArea>
        </Card>
    );
};
