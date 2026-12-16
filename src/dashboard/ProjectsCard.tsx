import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, ButtonBase, Link, Stack, Tooltip, Typography } from '@mui/material';
import { useLocaleState, useTranslate } from 'react-admin';
import { FillGrid } from '../common/FillGrid';
import { SectionCard } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { ProjectsIcon } from '../icons';
import { formatMoney, formatNumber, formatPercent } from '../lib/format';
import { ProjectStatusChip } from '../projects/ProjectCard';
import { tokens } from '../theme';
import type { DeliverableOverview } from './deliverables';
import type { ProgramFigures, ProjectFigures } from './figures';
import { Meter, SectionHeading } from './parts';
import { ProjectList } from './ProjectList';
import { useTimeText } from './ProjectProgressCard';

// The overview's projects: a small tile each on a computer (five at most, so
// many projects never push the rest of the page down), one line each on a
// phone. A tile says what the project is and where it stands in its years on
// the left, and how far its reductions, its livrables and its incentives have
// come on the right.

// As many as the Livrables card beside it lists.
const SHOWN = 5;

/**
 * A figure on one line of the tile's figures (Bars): its name, a thin bar,
 * the percentage; the whole figure on hover. Without one, an empty bar and "—".
 */
const Bar = ({ label, share, detail }: { label: string; share: number | null; detail: string }) => {
    const [locale] = useLocaleState();
    return (
        <>
            <Typography variant="caption" noWrap title={detail} sx={{ color: 'text.secondary', fontWeight: 500 }}>
                {label}
            </Typography>
            <Tooltip title={detail} placement="top" disableInteractive>
                <Box sx={{ minWidth: 0 }}>
                    <Meter value={share ?? 0} label={`${label} : ${detail}`} sx={{ height: 6 }} />
                </Box>
            </Tooltip>
            <Typography
                variant="caption"
                title={detail}
                sx={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: share === null ? 'text.disabled' : 'text.primary' }}
            >
                {share === null ? '—' : formatPercent(share, locale)}
            </Typography>
        </>
    );
};

/** The figures' lines, their names in one column as wide as the longest (it differs from one language to another). */
const Bars = ({ children }: { children: ReactNode }) => (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr) 38px', alignItems: 'center', columnGap: 1, rowGap: 0.5 }}>{children}</Box>
);

const ProjectTile = ({
    figures,
    deliverables,
    incentives,
}: {
    figures: ProjectFigures;
    deliverables: { count: number; progress: number } | undefined;
    /** Whether the tiles show an incentives line (one of them has incentives): all of them do then, to keep one height. */
    incentives: boolean;
}) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const timeText = useTimeText();
    const { project } = figures;
    const earned = figures.adoption + figures.performance;
    const tonnes = (value: number) => formatNumber(value, locale, value < 100 ? 1 : 0);
    // A closed project's time ("Terminé") would only repeat its status.
    const when = figures.time.state === 'ended' && figures.time.closed ? null : timeText(figures.time);
    const meta = [when, translate('app.farm.count', { smart_count: figures.farms.length })].filter(Boolean).join(' · ');
    return (
        <ButtonBase
            component={RouterLink}
            to={`/projects/${project.id}/show`}
            sx={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) minmax(196px, 46%)',
                alignItems: 'center',
                columnGap: 2,
                textAlign: 'left',
                minWidth: 0,
                px: 1.5,
                py: 1,
                borderRadius: '14px',
                border: `1px solid ${tokens.divider}`,
                transition: 'background-color 0.15s, border-color 0.15s',
                '&:hover, &.Mui-focusVisible': { bgcolor: tokens.surface, borderColor: tokens.borderStrong },
            }}
        >
            <Box sx={{ minWidth: 0 }}>
                <Typography noWrap title={project.name} sx={{ fontWeight: 700, lineHeight: 1.4 }}>
                    {project.name}
                </Typography>
                <Stack direction="row" alignItems="center" gap={0.75} sx={{ mt: 0.25, minWidth: 0 }}>
                    <ProjectStatusChip status={project.status} size="small" />
                    {project.code && (
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ fontWeight: 600 }}>
                            {project.code}
                        </Typography>
                    )}
                </Stack>
                <Typography variant="caption" color="text.secondary" noWrap component="p" title={meta} sx={{ mt: 0.25 }}>
                    {meta}
                </Typography>
            </Box>
            <Bars>
                <Bar
                    label={translate('app.dashboard.reductions')}
                    share={figures.estimated > 0 ? figures.observed / figures.estimated : null}
                    detail={
                        figures.estimated > 0
                            ? `${tonnes(figures.observed)} / ${tonnes(figures.estimated)} t CO₂e`
                            : translate(figures.farms.length === 0 ? 'app.project_empty.no_farm_enrolled' : 'app.dashboard.no_practices')
                    }
                />
                <Bar
                    label={translate('app.dashboard.deliverables.title')}
                    share={deliverables ? deliverables.progress / 100 : null}
                    detail={
                        deliverables
                            ? translate('app.dashboard.deliverables.project_hint', { smart_count: deliverables.count })
                            : translate('app.dashboard.deliverables.project_none')
                    }
                />
                {incentives && (
                    <Bar
                        label={translate('app.dashboard.incentives')}
                        share={figures.hasIncentives && figures.max ? earned / figures.max : null}
                        detail={
                            !figures.hasIncentives
                                ? translate('app.dashboard.no_incentives')
                                : figures.max
                                  ? `${formatMoney(earned, locale)} / ${formatMoney(figures.max, locale)}`
                                  : formatMoney(earned, locale)
                        }
                    />
                )}
            </Bars>
        </ButtonBase>
    );
};

/** The projects of the program, active first: at most five, the rest one link away. */
export const ProjectsCard = ({ figures, deliverables }: { figures: ProgramFigures; deliverables: DeliverableOverview | null }) => {
    const translate = useTranslate();
    const compact = useCompact();
    const statuses = (['active', 'planned', 'completed'] as const)
        .filter((status) => (figures.byStatus[status] ?? 0) > 0)
        .map((status) => translate(`app.dashboard.projects_${status}`, { smart_count: figures.byStatus[status] ?? 0 }));
    const shown = figures.projects.slice(0, SHOWN);
    const more = figures.projects.length - shown.length;
    const seeAll = (
        <Button size="small" component={RouterLink} to="/projects">
            {translate('app.dashboard.see_all')}
        </Button>
    );
    if (compact)
        return (
            <Box>
                <SectionHeading icon={<ProjectsIcon />} title={translate('app.dashboard.projects')} subtitle={statuses.join(' · ')} action={seeAll} />
                <ProjectList projects={shown} />
            </Box>
        );
    const incentives = shown.some((entry) => entry.hasIncentives);
    return (
        <SectionCard
            title="app.dashboard.projects"
            subtitle={statuses.join(' · ')}
            icon={<ProjectsIcon />}
            action={seeAll}
            sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}
            contentSx={{ flex: 1, display: 'flex', flexDirection: 'column' }}
        >
            <FillGrid min={420} gap={1}>
                {shown.map((entry) => (
                    <ProjectTile key={entry.project.id} figures={entry} deliverables={deliverables?.byProject.get(String(entry.project.id))} incentives={incentives} />
                ))}
            </FillGrid>
            {more > 0 && (
                <Link component={RouterLink} to="/projects" variant="body2" underline="hover" sx={{ mt: 'auto', pt: 1.5, alignSelf: 'flex-start', fontWeight: 600 }}>
                    {translate('app.dashboard.projects_more', { smart_count: figures.projects.length })}
                </Link>
            )}
        </SectionCard>
    );
};
