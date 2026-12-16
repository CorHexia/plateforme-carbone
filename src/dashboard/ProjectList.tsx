import { useId, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, ButtonBase, Card, Collapse, Stack, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { useLocaleState, useTranslate } from 'react-admin';
import { ProjectsIcon } from '../icons';
import { formatPercent } from '../lib/format';
import { ProjectStatusChip, usePeriodText } from '../projects/ProjectCard';
import { areaTint, tokens } from '../theme';
import type { ProjectFigures } from './figures';
import { Meter, Turning } from './parts';
import { ProjectProgressDetails, useTimeText } from './ProjectProgressCard';

const ProjectLine = ({ figures, first, open, onToggle }: { figures: ProjectFigures; first: boolean; open: boolean; onToggle: () => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const timeText = useTimeText();
    const period = usePeriodText();
    const panel = useId();
    const { project } = figures;
    const share = figures.estimated > 0 ? figures.observed / figures.estimated : null;
    // A closed project's time ("Terminé") would only repeat its status.
    const when = figures.time.state === 'ended' && figures.time.closed ? null : timeText(figures.time);
    return (
        <Box sx={{ borderTop: first ? 0 : `1px solid ${tokens.divider}` }}>
            <ButtonBase
                onClick={onToggle}
                aria-expanded={open}
                aria-controls={panel}
                sx={{ width: '100%', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 1.25, px: 1.5, py: 1.25, textAlign: 'left' }}
            >
                <Box aria-hidden sx={{ width: 36, height: 36, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: areaTint('projects'), flexShrink: 0 }}>
                    <ProjectsIcon size={20} />
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: 15, lineHeight: 1.3 }}>{project.name}</Typography>
                    <Stack direction="row" alignItems="center" gap={0.75} sx={{ mt: 0.5, minWidth: 0 }}>
                        <ProjectStatusChip status={project.status} />
                        {when && (
                            <Typography variant="caption" color="text.secondary" noWrap>
                                {when}
                            </Typography>
                        )}
                    </Stack>
                    {/* The reductions in one bar; opened, the card's own rows say it in full. */}
                    <Collapse in={!open}>
                        {share !== null ? (
                            <Stack direction="row" alignItems="center" gap={1} sx={{ pt: 1 }}>
                                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 500 }}>
                                    {translate('app.dashboard.reductions')}
                                </Typography>
                                <Meter value={share} label={translate('app.dashboard.reductions')} sx={{ flex: 1, height: 6 }} />
                                <Typography variant="caption" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                    {formatPercent(share, locale)}
                                </Typography>
                            </Stack>
                        ) : (
                            <Typography variant="caption" color="text.secondary" component="p" sx={{ pt: 0.75 }}>
                                {translate(figures.farms.length === 0 ? 'app.project_empty.no_farm_enrolled' : 'app.dashboard.no_practices')}
                            </Typography>
                        )}
                    </Collapse>
                </Box>
                <Turning open={open} sx={{ mt: 0.75 }} />
            </ButtonBase>
            <Collapse in={open} id={panel} unmountOnExit>
                <Stack gap={1.75} sx={{ px: 1.5, pb: 1.75, pt: 0.25 }}>
                    <Typography variant="caption" color="text.secondary">
                        {[project.code, period(project.start_date, project.end_date)].filter(Boolean).join(' · ')}
                    </Typography>
                    <ProjectProgressDetails figures={figures} />
                    <Button
                        variant="outlined"
                        size="small"
                        component={RouterLink}
                        to={`/projects/${project.id}/show`}
                        endIcon={<ChevronRightRoundedIcon />}
                        sx={{ alignSelf: 'flex-start' }}
                    >
                        {translate('app.dashboard.open_project')}
                    </Button>
                </Stack>
            </Collapse>
        </Box>
    );
};

/**
 * The projects on a phone, in one card: a line each (its name, where it
 * stands, its reductions in one bar). A tapped line opens in place to the
 * whole card (time, reductions, incentives, who takes part) and a link to
 * the project; one open at a time.
 */
export const ProjectList = ({ projects }: { projects: ProjectFigures[] }) => {
    const [open, setOpen] = useState<string | null>(null);
    return (
        <Card>
            {projects.map((entry, index) => {
                const id = String(entry.project.id);
                return <ProjectLine key={id} figures={entry} first={index === 0} open={open === id} onToggle={() => setOpen(open === id ? null : id)} />;
            })}
        </Card>
    );
};
