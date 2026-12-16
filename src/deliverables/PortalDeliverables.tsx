import { useMemo, useState } from 'react';
import { Box, ButtonBase, Collapse, Stack, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded';
import { useLocaleState, useTranslate } from 'react-admin';
import { formatCalendarDate } from '../lib/format';
import { tokens } from '../theme';
import { useDeliverableSteps, useDeliverables } from './data';
import { STATUS_COLORS, byUrgency, isLate, progressOf, stepCounts, todayIso, type Deliverable } from './model';
import { DueLine, LinkChips, ProgressRing, StateLabel, lateRowSx, progressColor } from './parts';

// What partners see of the livrables, in their portal (and in the team's
// preview of it): only those marked "Visible aux partenaires" that concern one
// of their running projects or their partner, read only, each with its steps.
// The database gives a partner user nothing else (RLS); the team's preview
// asks for the same.

/** The livrables a project shares with its partners. */
export const usePortalDeliverables = (projectId: string) => {
    const { deliverables, isPending } = useDeliverables({ project_id: projectId, shared_with_partners: true }, Boolean(projectId));
    return { deliverables, isPending };
};

/** Those a partner sees: shared, about one of the partner's projects (`projectIds`, running ones) or about the partner itself. */
export const usePartnerDeliverables = (partnerId: string | undefined, projectIds: string[]) => {
    const { deliverables, isPending } = useDeliverables({ shared_with_partners: true }, Boolean(partnerId));
    const visible = useMemo(() => {
        const projects = new Set(projectIds);
        return deliverables.filter((deliverable) =>
            (deliverable.links ?? []).some((link) => (link.partner_id && link.partner_id === partnerId) || (link.project_id && projects.has(link.project_id))),
        );
    }, [deliverables, partnerId, projectIds]);
    return { deliverables: visible, isPending };
};

const Steps = ({ deliverable }: { deliverable: Deliverable }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { steps, isPending } = useDeliverableSteps(deliverable.id);
    if (isPending) return null;
    if (steps.length === 0) {
        return (
            <Typography variant="body2" color="text.secondary" sx={{ px: 1 }}>
                {translate('app.deliverables.steps_empty_read')}
            </Typography>
        );
    }
    return (
        <Stack component="ol" gap={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {steps.map((step) => (
                <Stack component="li" key={step.id} direction="row" alignItems="center" gap={1} sx={{ px: 1, py: 0.5 }}>
                    {step.status === 'done' ? (
                        <CheckCircleRoundedIcon fontSize="small" sx={{ color: STATUS_COLORS.done }} />
                    ) : (
                        <RadioButtonUncheckedRoundedIcon fontSize="small" sx={{ color: 'text.disabled' }} />
                    )}
                    <Typography sx={{ flex: 1, minWidth: 0, fontSize: 14, ...(step.status === 'done' ? { color: 'text.secondary', textDecoration: 'line-through' } : {}) }}>
                        {step.name}
                    </Typography>
                    {step.due_date && step.status !== 'done' && (
                        <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                            {formatCalendarDate(step.due_date, locale)}
                        </Typography>
                    )}
                    {step.status !== 'done' && step.status !== 'todo' && <StateLabel state={step.status} step />}
                </Stack>
            ))}
        </Stack>
    );
};

const Line = ({ deliverable, hide }: { deliverable: Deliverable; hide?: string }) => {
    const translate = useTranslate();
    const [open, setOpen] = useState(false);
    const today = todayIso();
    const { done, total } = stepCounts(deliverable);
    const late = isLate(deliverable, today);
    return (
        <Box sx={{ borderRadius: 2.5, border: `1px solid ${tokens.divider}`, overflow: 'hidden', ...lateRowSx(late) }}>
            <ButtonBase
                onClick={() => setOpen((current) => !current)}
                aria-expanded={open}
                sx={{ width: '100%', textAlign: 'left', justifyContent: 'flex-start', gap: 1.5, px: 1.5, py: 1.25, alignItems: 'flex-start' }}
            >
                <Box sx={{ pt: 0.25 }}>
                    <ProgressRing value={progressOf(deliverable)} color={progressColor(deliverable, today)} size={26} done={deliverable.done} />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.35 }}>{deliverable.name}</Typography>
                    <Stack direction="row" columnGap={1.25} rowGap={0.5} flexWrap="wrap" alignItems="center" sx={{ mt: 0.5, fontSize: 13 }}>
                        {total > 0 && (
                            <Typography component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>
                                {translate('app.deliverables.steps_done', { done, smart_count: total })}
                            </Typography>
                        )}
                        <DueLine deliverable={deliverable} today={today} />
                        <LinkChips deliverable={deliverable} hide={hide} max={2} plain />
                    </Stack>
                </Box>
                <ExpandMoreRoundedIcon sx={{ color: 'text.secondary', transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none', mt: 0.25 }} />
            </ButtonBase>
            <Collapse in={open} unmountOnExit>
                <Box sx={{ px: 1.5, pb: 1.5, pt: 0.25 }}>
                    {deliverable.description && (
                        <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', px: 1, mb: 1 }}>
                            {deliverable.description}
                        </Typography>
                    )}
                    <Steps deliverable={deliverable} />
                </Box>
            </Collapse>
        </Box>
    );
};

/** Shared livrables, most urgent first; a line opens its steps in place. `hide` leaves out the page's own record ("project:…"). */
export const PortalDeliverables = ({ deliverables, hide }: { deliverables: Deliverable[]; hide?: string }) => {
    const today = todayIso();
    const sorted = useMemo(() => [...deliverables].sort(byUrgency(today)), [deliverables, today]);
    return (
        <Stack gap={1}>
            {sorted.map((deliverable) => (
                <Line key={deliverable.id} deliverable={deliverable} hide={hide} />
            ))}
        </Stack>
    );
};
