import { useState, type FormEvent } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useNotify, useTranslate } from 'react-admin';
import { callRpc, errorKey } from '../rpc';
import type { Role } from '../types';
import { AccessOutcome, finishAccess, PersonFields, usePerson, validEmail, type AccessResult } from './PersonFields';

/**
 * An account with access to the platform: a new one, or an existing account that keeps its
 * password. Then the e-mail sent, or the temporary password to pass on. `firstAdmin` words it
 * for the platform's first admin, right after the setup.
 */
export const NewAccountDialog = ({ role = 'viewer', firstAdmin = false, onClose }: { role?: Role; firstAdmin?: boolean; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const queryClient = useQueryClient();
    const [person, setPerson] = usePerson(role);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [outcome, setOutcome] = useState<AccessResult | null>(null);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            const result = await callRpc<{ user_id: string; created_account: boolean }>('operator_add_member', {
                p_email: person.email,
                p_full_name: person.fullName,
                p_role: person.role,
                p_temporary_password: person.access === 'temporary' ? person.password : null,
            });
            const done = await finishAccess(person, result, translate);
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            notify('console.person.added', { type: 'success', messageArgs: { email: done.email } });
            setOutcome(done);
        } catch (caught) {
            setError(translate(errorKey(caught), { _: (caught as Error)?.message }));
        } finally {
            setBusy(false);
        }
    };

    if (outcome)
        return (
            <Dialog open maxWidth="sm" fullWidth onClose={onClose}>
                <DialogTitle>{translate('console.person.result_title')}</DialogTitle>
                <DialogContent>
                    <AccessOutcome outcome={outcome} />
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button variant="contained" onClick={onClose}>
                        {translate('console.person.done')}
                    </Button>
                </DialogActions>
            </Dialog>
        );

    return (
        <Dialog open maxWidth="sm" fullWidth onClose={busy ? undefined : onClose} PaperProps={{ component: 'form', onSubmit: submit, noValidate: true }}>
            <DialogTitle>{translate(firstAdmin ? 'console.person.first_admin_title' : 'console.person.add_title')}</DialogTitle>
            <DialogContent>
                <Stack gap={2} sx={{ pt: 0.5 }}>
                    {firstAdmin && (
                        <Typography variant="body2" color="text.secondary">
                            {translate('console.person.first_admin_body')}
                        </Typography>
                    )}
                    <PersonFields person={person} onChange={setPerson} withRole={!firstAdmin} />
                    {error && <Alert severity="error">{error}</Alert>}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button color="inherit" onClick={onClose} disabled={busy}>
                    {translate('ra.action.cancel')}
                </Button>
                <Button type="submit" variant="contained" disabled={busy || !validEmail(person.email)}>
                    {busy ? <CircularProgress size={22} color="inherit" /> : translate('console.person.add')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
