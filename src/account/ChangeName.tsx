import { useState, type FormEvent } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material';
import { useGetIdentity, useNotify, useTranslate } from 'react-admin';
import { supabase } from '../lib/supabase';
import { loadAccess } from '../providers/access';

const MAX_NAME_LENGTH = 200;

/**
 * From Paramètres > Mon compte: the signed-in person changes their own name.
 * It is their profile's (the database lets them change that and nothing else's)
 * and the database carries it to the account the e-mails are written from
 * (migration 20261214140000). The app bar and the greeting follow at once.
 */
export const ChangeNameDialog = ({ onClose }: { onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity, refetch } = useGetIdentity();
    const [name, setName] = useState(String(identity?.fullName ?? '') === String(identity?.email ?? '') ? '' : String(identity?.fullName ?? ''));
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (saving) return;
        const trimmed = name.trim();
        if (!trimmed) return setError(translate('app.account.name_required'));
        if (trimmed.length > MAX_NAME_LENGTH) return setError(translate('app.account.name_too_long', { max: MAX_NAME_LENGTH }));
        setSaving(true);
        const { error: failure } = await supabase.from('profiles').update({ full_name: trimmed }).eq('id', String(identity?.id));
        if (failure) {
            setSaving(false);
            return setError(failure.message);
        }
        // What the app bar, the greeting and the account card read: the profile, loaded again.
        await loadAccess(true);
        await refetch();
        notify('app.account.name_saved', { type: 'success' });
        onClose();
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="change-name-title">
            <form onSubmit={handleSubmit} noValidate>
                <DialogTitle id="change-name-title">{translate('app.account.name_title')}</DialogTitle>
                <DialogContent sx={{ pt: '8px !important' }}>
                    {error && (
                        <Alert severity="error" sx={{ mb: 2 }}>
                            {error}
                        </Alert>
                    )}
                    <TextField
                        label={translate('app.settings.name')}
                        value={name}
                        onChange={(event) => {
                            setName(event.target.value);
                            setError(null);
                        }}
                        helperText={translate('app.account.name_hint')}
                        autoComplete="name"
                        autoFocus
                        fullWidth
                        slotProps={{ htmlInput: { maxLength: MAX_NAME_LENGTH, name: 'full_name' } }}
                    />
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button color="inherit" onClick={onClose} disabled={saving}>
                        {translate('ra.action.cancel')}
                    </Button>
                    <Button type="submit" variant="contained" disabled={saving}>
                        {translate('ra.action.save')}
                    </Button>
                </DialogActions>
            </form>
        </Dialog>
    );
};
