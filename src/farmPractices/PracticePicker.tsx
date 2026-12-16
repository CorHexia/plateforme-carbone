import { useEffect, useMemo, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useDataProvider, useGetList, useNotify, useRefresh, useTranslate, type RaRecord } from 'react-admin';
import { usePracticeCatalogue } from '../practices/usePracticeCatalogue';
import { projectDefaults, useFarmProjects } from '../program/useFarmProjects';
import type { FarmPractice } from './incentives';
import { PracticeTile } from './PracticeTile';

type Counted = RaRecord & { farm_practice_id: string | null };
const NONE = 'none';

/**
 * "Which practices does the farm adopt?": the catalogue as cards to tick, for
 * one project (or none), like the workbook's drop-down list. Ticked practices
 * are created with the project's years; unticked ones are removed, unless
 * they are already followed (years, notes or documents).
 */
export const PracticePicker = ({ farm, onClose }: { farm: RaRecord & { producer_id: string }; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const dataProvider = useDataProvider();
    const { practices: catalogue } = usePracticeCatalogue();
    const { enrollments, isPending: projectsPending } = useFarmProjects(farm.id);
    const { data: existing = [], isPending } = useGetList<FarmPractice>('farm_practices', {
        filter: { farm_id: farm.id },
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'created_at', order: 'ASC' },
    });
    const { data: notes = [] } = useGetList<Counted>('farm_practice_notes', { filter: { farm_id: farm.id }, pagination: { page: 1, perPage: 2000 }, sort: { field: 'created_at', order: 'DESC' } });
    const { data: documents = [] } = useGetList<Counted>('documents', {
        filter: { farm_id: farm.id, 'farm_practice_id@neq': '00000000-0000-0000-0000-000000000000' },
        pagination: { page: 1, perPage: 2000 },
        sort: { field: 'created_at', order: 'DESC' },
    });

    const enrolled = enrollments.filter((row) => row.status === 'enrolled');
    const [projectId, setProjectId] = useState<string>('');
    // Once the farm's projects are known: its current project, else none.
    useEffect(() => {
        if (!projectId && !isPending && !projectsPending) setProjectId(enrolled[0]?.project_id ?? NONE);
    }, [projectId, isPending, projectsPending, enrolled]);
    const project = enrollments.find((row) => row.project_id === projectId)?.project;

    const current = useMemo(
        () => existing.filter((practice) => (practice.project_id ?? NONE) === projectId),
        [existing, projectId],
    );
    const [picked, setPicked] = useState<Set<string> | null>(null);
    useEffect(() => setPicked(null), [projectId]);
    const selected = picked ?? new Set(current.map((practice) => practice.practice_id));
    const [saving, setSaving] = useState(false);

    // A practice already followed cannot be unticked here (delete it from its drawer).
    const followed = new Set(
        current
            .filter(
                (practice) =>
                    (practice.years ?? []).length > 0 ||
                    notes.some((note) => note.farm_practice_id === practice.id) ||
                    documents.some((document) => document.farm_practice_id === practice.id),
            )
            .map((practice) => practice.practice_id),
    );
    const offered = catalogue.filter((entry) => entry.active || selected.has(entry.id));

    const toggle = (practiceId: string) => {
        if (followed.has(practiceId)) return;
        const next = new Set(selected);
        if (next.has(practiceId)) next.delete(practiceId);
        else next.add(practiceId);
        setPicked(next);
    };

    const save = async () => {
        setSaving(true);
        const before = new Set(current.map((practice) => practice.practice_id));
        const toAdd = [...selected].filter((id) => !before.has(id));
        const toRemove = current.filter((practice) => !selected.has(practice.practice_id) && !followed.has(practice.practice_id));
        const defaults = projectDefaults(project);
        try {
            for (const practiceId of toAdd) {
                await dataProvider.create('farm_practices', {
                    data: {
                        farm_id: farm.id,
                        practice_id: practiceId,
                        project_id: projectId === NONE ? null : projectId,
                        status: 'planned',
                        ...defaults,
                    },
                });
            }
            for (const practice of toRemove) {
                await dataProvider.delete('farm_practices', { id: practice.id, previousData: practice });
            }
            notify('app.farm_practices.changes_saved', { type: 'success', messageArgs: { added: toAdd.length, removed: toRemove.length } });
            refresh();
            onClose();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="md">
            <DialogTitle>{translate('app.farm_practices.choose_title')}</DialogTitle>
            <DialogContent>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {translate('app.farm_practices.choose_hint')}
                </Typography>
                <TextField
                    select
                    label={translate('resources.farm_practices.fields.project_id')}
                    value={projectId}
                    onChange={(event) => setProjectId(event.target.value)}
                    sx={{ maxWidth: 480 }}
                >
                    {enrollments.map((row) => (
                        <MenuItem key={row.project_id} value={row.project_id}>
                            {row.project?.code ? `${row.project.code} · ${row.project.name}` : row.project?.name}
                            {row.status !== 'enrolled' ? ` (${translate(`app.enrollment_status.${row.status}`).toLowerCase()})` : ''}
                        </MenuItem>
                    ))}
                    <MenuItem value={NONE}>{translate('app.farm_practices.no_project_option')}</MenuItem>
                </TextField>
                {isPending ? (
                    <Box sx={{ py: 4, display: 'grid', placeItems: 'center' }}>
                        <CircularProgress size={26} />
                    </Box>
                ) : (
                    <Box sx={{ mt: 1.5, display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
                        {offered.map((entry) => (
                            <PracticeTile
                                key={entry.id}
                                practice={entry}
                                checked={selected.has(entry.id)}
                                locked={followed.has(entry.id)}
                                onToggle={() => toggle(entry.id)}
                            />
                        ))}
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Stack direction="row" gap={1} sx={{ ml: 'auto' }}>
                    <Button onClick={onClose} color="inherit" disabled={saving}>
                        {translate('ra.action.cancel')}
                    </Button>
                    <Button variant="contained" onClick={save} disabled={saving || isPending || !projectId}>
                        {translate('ra.action.save')}
                    </Button>
                </Stack>
            </DialogActions>
        </Dialog>
    );
};
