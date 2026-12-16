import { useState } from 'react';
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import CalculateIcon from '@mui/icons-material/Calculate';
import { useCanAccess, useGetList, useNotify, useRecordContext, useRedirect, useTranslate } from 'react-admin';
import { GWP_SETS } from '../domain';
import { callRpc } from '../providers/dataProvider';

/** Runs public.create_emission_estimate for this farm, then opens the new estimate. */
export const NewEstimateButton = () => {
    const farm = useRecordContext();
    const translate = useTranslate();
    const notify = useNotify();
    const redirect = useRedirect();
    const { canAccess } = useCanAccess({ resource: 'emission_estimates', action: 'create' });
    const [open, setOpen] = useState(false);
    const [pickedYear, setPickedYear] = useState<number | null>(null);
    const [gwpSet, setGwpSet] = useState<string>(GWP_SETS[0]);
    const [notes, setNotes] = useState('');
    const [saving, setSaving] = useState(false);

    const { data: livestock, isPending: livestockPending } = useGetList(
        'livestock_inventories',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 500 }, sort: { field: 'year', order: 'DESC' } },
        { enabled: open && Boolean(farm) },
    );
    const { data: inputs, isPending: inputsPending } = useGetList(
        'farm_inputs',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 100 }, sort: { field: 'year', order: 'DESC' } },
        { enabled: open && Boolean(farm) },
    );
    const isPending = livestockPending || inputsPending;

    if (!farm || !canAccess) return null;

    // A year can be estimated once it has animals or yearly inputs.
    const years = [
        ...new Set([
            ...(livestock ?? []).filter((row) => Number(row.head_count) > 0).map((row) => Number(row.year)),
            ...(inputs ?? []).map((row) => Number(row.year)),
        ]),
    ].sort((a, b) => b - a);
    const year = pickedYear ?? years[0] ?? null;

    const handleCreate = async () => {
        if (year === null) return;
        setSaving(true);
        try {
            const estimate = await callRpc<{ id: string }>('create_emission_estimate', {
                p_farm_id: farm.id,
                p_year: year,
                p_gwp_set_code: gwpSet,
                p_notes: notes.trim() || null,
            });
            notify('app.estimate.created', { type: 'success' });
            setOpen(false);
            redirect('show', 'emission_estimates', estimate.id);
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <Button variant="contained" startIcon={<CalculateIcon />} onClick={() => setOpen(true)}>
                {translate('app.estimate.new')}
            </Button>
            <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle>{translate('app.estimate.new')}</DialogTitle>
                <DialogContent>
                    {!isPending && years.length === 0 ? (
                        <Alert severity="info">{translate('app.estimate.no_livestock')}</Alert>
                    ) : (
                        <Stack gap={2} sx={{ pt: 1 }}>
                            <TextField
                                select
                                label={translate('app.estimate.year')}
                                value={year ?? ''}
                                onChange={(event) => setPickedYear(Number(event.target.value))}
                            >
                                {years.map((option) => (
                                    <MenuItem key={option} value={option}>
                                        {option}
                                    </MenuItem>
                                ))}
                            </TextField>
                            <TextField
                                select
                                label={translate('app.estimate.gwp_set')}
                                value={gwpSet}
                                onChange={(event) => setGwpSet(event.target.value)}
                            >
                                {GWP_SETS.map((code) => (
                                    <MenuItem key={code} value={code}>
                                        {translate(`app.estimate.gwp.${code}`)}
                                    </MenuItem>
                                ))}
                            </TextField>
                            <TextField
                                label={translate('app.estimate.notes')}
                                value={notes}
                                onChange={(event) => setNotes(event.target.value)}
                                multiline
                                minRows={2}
                                inputProps={{ maxLength: 2000 }}
                            />
                            <Alert severity="info" icon={false} sx={{ borderRadius: 2.5 }}>
                                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                    {translate('app.estimate.method.ipcc2006_tier1_farm')}
                                </Typography>
                                <Typography variant="caption">{translate('app.estimate.method_hint')}</Typography>
                            </Alert>
                        </Stack>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setOpen(false)}>{translate('ra.action.cancel')}</Button>
                    <Button variant="contained" onClick={handleCreate} disabled={saving || year === null}>
                        {translate('app.estimate.create')}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};
