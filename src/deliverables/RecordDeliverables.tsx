import { useMemo, useState } from 'react';
import { Box, Button, Card, LinearProgress, Stack, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useRecordContext, useTranslate } from 'react-admin';
import { ToggleChip } from '../common/FilterBar';
import { useCompact } from '../compact/useCompact';
import { DeliverablesIcon } from '../icons';
import { areaTint } from '../theme';
import { useDeliverableActions, useDeliverableRights, useDeliverables } from './data';
import { DeliverableDialog } from './DeliverableDialog';
import { DeliverableFormDialog } from './DeliverableForm';
import { DeliverableRows } from './DeliverableRows';
import { LATE_COLOR, byUrgency, isLate, todayIso, type LinkKind } from './model';
import { QuickAdd } from './QuickAdd';

/**
 * The Livrables tab of a project, a farm, a producer, a partner or an
 * external party: the livrables linked to it (a producer's include their
 * farms'), most urgent first, done ones on demand. A livrable added here
 * (in the line, or with the form) starts linked to it.
 */
export const RecordDeliverables = ({ kind, id }: { kind: LinkKind; id: string | undefined }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const { canWrite } = useDeliverableRights();
    const { setDone } = useDeliverableActions();
    const { deliverables, isPending } = useDeliverables({ [`${kind}_id`]: id }, Boolean(id));
    const [openId, setOpenId] = useState<string | null>(null);
    const [form, setForm] = useState<{ name: string } | null>(null);
    const [showDone, setShowDone] = useState(false);
    // Added during this visit, newest first (they stay at the top of the list).
    const [added, setAdded] = useState<string[]>([]);
    const addOne = (newId: string) => setAdded((current) => [newId, ...current.filter((other) => other !== newId)]);
    const today = todayIso();
    const sorted = useMemo(() => [...deliverables].sort(byUrgency(today)), [deliverables, today]);
    const doneCount = sorted.filter((deliverable) => deliverable.done).length;
    const lateCount = sorted.filter((deliverable) => isLate(deliverable, today)).length;
    const rows = showDone ? sorted : sorted.filter((deliverable) => !deliverable.done);
    const open = openId ? (deliverables.find((deliverable) => deliverable.id === openId) ?? null) : null;
    // A livrable added here goes on this record's page; one added for a producer's farm is linked to the farm instead.
    const links = id ? [{ kind, id }] : [];

    if (!id) return null;
    if (isPending) return <LinearProgress />;

    return (
        <Box>
            <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" sx={{ mb: 1.5 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mr: 0.5 }}>
                    {translate('app.deliverables.open_count', { smart_count: sorted.length - doneCount })}
                    {lateCount > 0 && (
                        <Box component="span" sx={{ color: LATE_COLOR, fontWeight: 700 }}>
                            {` · ${translate('app.deliverables.late_count', { smart_count: lateCount })}`}
                        </Box>
                    )}
                </Typography>
                {doneCount > 0 && (
                    <ToggleChip
                        label={translate('app.deliverables.show_done', { smart_count: doneCount })}
                        on={showDone}
                        onClick={() => setShowDone((current) => !current)}
                    />
                )}
                <Box sx={{ flex: 1 }} />
                {canWrite && (
                    <Button variant="contained" size="small" startIcon={<AddRoundedIcon />} onClick={() => setForm({ name: '' })} sx={{ boxShadow: 'none' }}>
                        {translate(phone ? 'app.deliverables.new_short' : 'app.deliverables.new')}
                    </Button>
                )}
            </Stack>
            {canWrite && <QuickAdd links={links} onAdded={addOne} onMore={(name) => setForm({ name })} />}
            {rows.length > 0 ? (
                <DeliverableRows
                    rows={rows}
                    canWrite={canWrite}
                    onOpen={(deliverable) => setOpenId(deliverable.id)}
                    onToggle={(deliverable, done) => void setDone(deliverable, done)}
                    hide={`${kind}:${id}`}
                    added={added}
                />
            ) : (
                <Card variant="outlined" sx={{ p: { xs: 2.5, md: 3.5 }, textAlign: 'center' }}>
                    <Box sx={{ display: 'inline-grid', placeItems: 'center', width: 52, height: 52, borderRadius: 3, bgcolor: areaTint('projects'), mb: 1 }}>
                        <DeliverablesIcon size={30} />
                    </Box>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                        {translate(sorted.length > 0 ? 'app.deliverables.all_done_title' : 'app.deliverables.record_empty_title')}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 520, mx: 'auto' }}>
                        {translate(
                            sorted.length > 0
                                ? 'app.deliverables.all_done_body'
                                : canWrite
                                  ? `app.deliverables.record_empty_body.${kind}`
                                  : 'app.deliverables.record_empty_read',
                        )}
                    </Typography>
                </Card>
            )}
            <DeliverableDialog deliverable={open} onClose={() => setOpenId(null)} />
            {form && <DeliverableFormDialog deliverable={null} name={form.name} links={links} onClose={() => setForm(null)} onCreated={addOne} onSaved={setOpenId} />}
        </Box>
    );
};

/** The tab on a record's page, reading the record from react-admin's context. */
export const RecordDeliverablesTab = ({ kind }: { kind: LinkKind }) => {
    const record = useRecordContext();
    return <RecordDeliverables kind={kind} id={record ? String(record.id) : undefined} />;
};

/** A project's Livrables tab. */
export const ProjectDeliverablesPanel = () => <RecordDeliverablesTab kind="project" />;
