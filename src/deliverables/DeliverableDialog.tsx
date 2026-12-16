import { useRef, useState, type ReactNode } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, IconButton, Stack, Tab, Tabs, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DoneAllRoundedIcon from '@mui/icons-material/DoneAllRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useGetOne, useLocaleState, useNotify, useTranslate } from 'react-admin';
import { useConfirm } from '../common/confirm';
import { Info, InfoGrid } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { formatCalendarDate, formatDateTime } from '../lib/format';
import { tint, tokens } from '../theme';
import { useDeliverableActions, useDeliverableRights, useDeliverableSteps } from './data';
import { DeliverableFormDialog } from './DeliverableForm';
import { DeliverableHistory } from './DeliverableHistory';
import { LATE_COLOR, STATUS_COLORS, daysLate, isLate, personName, progressOf, stateOf, targetsOf, todayIso, type Deliverable } from './model';
import { LinkChip, ProgressBar, StateLabel, progressColor } from './parts';
import { StepList } from './StepList';

type TabKey = 'steps' | 'details' | 'history';

const Details = ({ deliverable }: { deliverable: Deliverable }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { data: author } = useGetOne('profiles', { id: deliverable.created_by ?? '' }, { enabled: Boolean(deliverable.created_by) });
    const { data: finisher } = useGetOne('profiles', { id: deliverable.done_by ?? '' }, { enabled: Boolean(deliverable.done_by) });
    const targets = targetsOf(deliverable);
    return (
        <InfoGrid>
            <Info label="resources.deliverables.fields.description" full>
                {deliverable.description ? (
                    <Box component="span" sx={{ whiteSpace: 'pre-wrap' }}>
                        {deliverable.description}
                    </Box>
                ) : null}
            </Info>
            <Info label="app.deliverables.links" full>
                {targets.length > 0 ? (
                    <Stack direction="row" gap={0.75} flexWrap="wrap">
                        {targets.map((target) => (
                            <LinkChip key={`${target.kind}:${target.id}`} target={target} />
                        ))}
                    </Stack>
                ) : (
                    translate('app.deliverables.no_links')
                )}
            </Info>
            <Info label="resources.deliverables.fields.due_date">{deliverable.due_date ? formatCalendarDate(deliverable.due_date, locale) : null}</Info>
            <Info label="resources.deliverables.fields.responsible_id">{personName(deliverable.responsible)}</Info>
            <Info label="resources.deliverables.fields.shared_with_partners">
                {translate(deliverable.shared_with_partners ? 'app.deliverables.shared_yes' : 'app.deliverables.shared_no')}
            </Info>
            <Info label="app.deliverables.added">
                {[formatDateTime(deliverable.created_at, locale), personName(author as never)].filter(Boolean).join(' · ')}
            </Info>
            {deliverable.done && deliverable.done_at && (
                <Info label="app.deliverables.finished">
                    {[formatDateTime(deliverable.done_at, locale), personName(finisher as never)].filter(Boolean).join(' · ')}
                </Info>
            )}
        </InfoGrid>
    );
};

const Content = ({ deliverable, onClose, phone, startTab }: { deliverable: Deliverable; onClose: () => void; phone: boolean; startTab: TabKey }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const confirm = useConfirm();
    const notify = useNotify();
    const { canWrite, canDelete } = useDeliverableRights();
    const { setDone, remove, finishSteps } = useDeliverableActions();
    const { steps, isPending } = useDeliverableSteps(deliverable.id);
    const [tab, setTab] = useState<TabKey>(startTab);
    const [editing, setEditing] = useState(false);
    const today = todayIso();
    // The list's livrable carries a summary of its steps; the full ones, once read, say the same and more.
    const current: Deliverable = isPending ? deliverable : { ...deliverable, steps };
    const late = isLate(current, today);
    const state = stateOf(current);
    const hasSteps = (current.steps ?? []).length > 0;
    const doneCount = (current.steps ?? []).filter((step) => step.status === 'done').length;
    const targets = targetsOf(deliverable);

    const removeDeliverable = async () => {
        if (!(await confirm(translate('app.deliverables.delete_confirm', { name: deliverable.name, smart_count: steps.length }), { confirm: 'ra.action.delete', danger: true }))) return;
        if (await remove(deliverable)) {
            notify('app.deliverables.deleted', { type: 'success' });
            onClose();
        }
    };

    // The line under the progress is always there: late, due, done or nothing due.
    const notice = late
        ? translate('app.deliverables.notice_late', { smart_count: daysLate(current, today), date: formatCalendarDate(deliverable.due_date as string, locale) })
        : deliverable.done
          ? deliverable.done_at
              ? translate('app.deliverables.done_on', { date: formatCalendarDate(deliverable.done_at.slice(0, 10), locale) })
              : translate('app.deliverables.status.done')
          : deliverable.due_date
            ? translate('app.deliverables.notice_due', { date: formatCalendarDate(deliverable.due_date, locale) })
            : translate('app.deliverables.no_due');

    const progress = hasSteps ? (
        <>
            <ProgressBar value={progressOf(current)} color={progressColor(current, today)} label={translate('app.deliverables.progress_of', { name: deliverable.name })} height={10} strong />
            <Stack direction="row" alignItems="center" gap={1.25} sx={{ mt: 0.75, minHeight: 24 }}>
                <StateLabel state={state} />
                <Typography variant="caption" color="text.secondary" noWrap>
                    {translate('app.deliverables.steps_done_long', { smart_count: doneCount, total: (current.steps ?? []).length })}
                </Typography>
            </Stack>
        </>
    ) : (
        // Without steps: the livrable itself is ticked.
        <Stack direction="row" alignItems="center" gap={1.5} sx={{ minHeight: 58 }}>
            {canWrite ? (
                <Button
                    variant={deliverable.done ? 'contained' : 'outlined'}
                    color="success"
                    startIcon={<CheckRoundedIcon />}
                    onClick={() => void setDone(deliverable, !deliverable.done)}
                    sx={{ boxShadow: 'none', flexShrink: 0 }}
                >
                    {translate(deliverable.done ? 'app.deliverables.is_done' : 'app.deliverables.mark_done')}
                </Button>
            ) : (
                <StateLabel state={state} />
            )}
            <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.35 }}>
                {translate(deliverable.done && canWrite ? 'app.deliverables.undo_hint' : 'app.deliverables.no_steps_hint')}
            </Typography>
        </Stack>
    );

    const header = (
        <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2.5 }}>
            <Stack direction="row" gap={1.5} alignItems="flex-start">
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {/* Always a line's room: the title does not move whether it concerns something or not. */}
                    <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mb: 1, minHeight: 22 }}>
                        {targets.map((target) => (
                            <LinkChip key={`${target.kind}:${target.id}`} target={target} onNavigate={onClose} />
                        ))}
                        {deliverable.shared_with_partners && (
                            <Chip
                                size="small"
                                icon={<VisibilityOutlinedIcon sx={{ fontSize: 15 }} />}
                                label={translate('app.deliverables.shared_chip')}
                                sx={{ height: 22, fontSize: 12.5, bgcolor: tint(tokens.primary, 10, tokens.paper) }}
                            />
                        )}
                    </Stack>
                    <Typography id="deliverable-dialog-title" variant="h6" component="h2" sx={{ fontWeight: 800, lineHeight: 1.3, wordBreak: 'break-word' }}>
                        {deliverable.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" noWrap sx={{ minHeight: 20 }}>
                        {personName(deliverable.responsible)
                            ? translate('app.deliverables.responsible_line', { name: personName(deliverable.responsible) })
                            : translate('app.deliverables.no_responsible')}
                    </Typography>
                </Box>
                {canWrite &&
                    (phone ? (
                        <IconButton onClick={() => setEditing(true)} aria-label={translate('app.deliverables.edit')} sx={{ mt: -0.5 }}>
                            <EditOutlinedIcon />
                        </IconButton>
                    ) : (
                        <Button variant="outlined" size="small" startIcon={<EditOutlinedIcon />} onClick={() => setEditing(true)} sx={{ flexShrink: 0 }}>
                            {translate('app.deliverables.edit')}
                        </Button>
                    ))}
                <IconButton onClick={onClose} aria-label={translate('ra.action.close')} sx={{ mt: -0.5, mr: -1 }}>
                    <CloseIcon />
                </IconButton>
            </Stack>
            <Box
                sx={{
                    mt: 2,
                    px: 1.5,
                    py: 1.25,
                    borderRadius: 2.5,
                    bgcolor: late ? tint(LATE_COLOR, 7, tokens.paper) : deliverable.done ? tint(STATUS_COLORS.done, 7, tokens.paper) : tokens.surface,
                    border: `1px solid ${late ? tint(LATE_COLOR, 35, tokens.paper) : tokens.divider}`,
                }}
            >
                {progress}
                <Typography
                    variant="caption"
                    component="div"
                    noWrap={!phone}
                    sx={{
                        mt: 0.75,
                        fontWeight: late ? 700 : 500,
                        color: late ? LATE_COLOR : 'text.secondary',
                        ...(phone && { minHeight: '2lh', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }),
                    }}
                >
                    {notice}
                </Typography>
            </Box>
        </Box>
    );

    const tabBar = (
        <Tabs
            value={tab}
            onChange={(_event, value: TabKey) => setTab(value)}
            variant={phone ? 'fullWidth' : 'standard'}
            sx={{ mb: '-1px', ...(phone ? { '& .MuiTab-root': { minWidth: 0, px: 0.5, fontSize: 13.5 } } : {}) }}
        >
            <Tab value="steps" label={`${translate('app.deliverables.steps')}${hasSteps ? ` (${(current.steps ?? []).length})` : ''}`} />
            <Tab value="details" label={translate('app.deliverables.tab_details')} />
            <Tab value="history" label={translate('app.tabs.history')} />
        </Tabs>
    );

    const stepsBody: ReactNode = (
        <>
            {canWrite && hasSteps && !deliverable.done && (
                <Stack direction="row" justifyContent="flex-end" sx={{ mt: -1, mb: 1 }}>
                    <Button size="small" startIcon={<DoneAllRoundedIcon />} onClick={() => void finishSteps(steps)}>
                        {translate('app.deliverables.finish_all')}
                    </Button>
                </Stack>
            )}
            {!hasSteps && !isPending && (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                    {translate(canWrite ? 'app.deliverables.steps_empty' : 'app.deliverables.steps_empty_read')}
                </Typography>
            )}
            <StepList deliverableId={deliverable.id} steps={steps} editable={canWrite} />
        </>
    );

    const body = (
        <>
            {tab === 'steps' && stepsBody}
            {tab === 'details' && <Details deliverable={deliverable} />}
            {tab === 'history' && <DeliverableHistory deliverable={deliverable} />}
        </>
    );

    return (
        <>
            {phone ? (
                // On a phone the header scrolls away with the content; only the tabs stay on top.
                <DialogContent sx={{ p: 0 }}>
                    {header}
                    <Box sx={{ position: 'sticky', top: 0, zIndex: 2, mt: 0.5, px: 1, bgcolor: 'background.paper', borderBottom: `1px solid ${tokens.divider}` }}>{tabBar}</Box>
                    <Box sx={{ px: 2, py: 2 }}>{body}</Box>
                </DialogContent>
            ) : (
                <>
                    <Box sx={{ flexShrink: 0, borderBottom: `1px solid ${tokens.divider}` }}>
                        {header}
                        <Box sx={{ px: 3, mt: 0.5 }}>{tabBar}</Box>
                    </Box>
                    <DialogContent sx={{ px: 3, py: 2.5 }}>{body}</DialogContent>
                </>
            )}
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: `1px solid ${tokens.divider}` }}>
                {canDelete(deliverable) && (
                    <Button color="error" startIcon={<DeleteOutlineIcon />} onClick={removeDeliverable}>
                        {translate('app.deliverables.delete')}
                    </Button>
                )}
                <Box sx={{ flex: 1 }} />
                <Button onClick={onClose}>{translate('ra.action.close')}</Button>
            </DialogActions>
            {editing && <DeliverableFormDialog deliverable={deliverable} onClose={() => setEditing(false)} />}
        </>
    );
};

/**
 * Everything about one livrable, in a centred dialog over the list it was
 * opened from: what it concerns, its progress, then a tab each for its steps
 * (the checklist), its details and its history. Full screen on a phone.
 */
export const DeliverableDialog = ({ deliverable, onClose, startTab = 'steps' }: { deliverable: Deliverable | null; onClose: () => void; startTab?: TabKey }) => {
    const phone = useCompact();
    // Keeps the last one while the dialog fades out, so it does not go blank.
    const last = useRef<Deliverable | null>(deliverable);
    if (deliverable) last.current = deliverable;
    const shown = deliverable ?? last.current;
    return (
        <Dialog
            open={Boolean(deliverable)}
            onClose={onClose}
            fullWidth
            maxWidth={false}
            fullScreen={phone}
            scroll="paper"
            aria-labelledby="deliverable-dialog-title"
            slotProps={{ paper: { sx: phone ? {} : { maxWidth: 820, height: 'min(760px, calc(100% - 64px))' } } }}
        >
            {shown && <Content key={shown.id} deliverable={shown} onClose={onClose} phone={phone} startTab={startTab} />}
        </Dialog>
    );
};
