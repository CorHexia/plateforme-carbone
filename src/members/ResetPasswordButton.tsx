import { useState, type MouseEvent } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import KeyIcon from '@mui/icons-material/Key';
import { useNotify, useRecordContext, useTranslate } from 'react-admin';
import { MIN_TEMPORARY_PASSWORD_LENGTH, generateTemporaryPassword } from '../lib/passwords';
import { callRpc } from '../providers/dataProvider';
import { Credentials } from './Credentials';
import { useTemporaryPasswordLife } from './temporaryPassword';
import type { MemberRecord } from './types';

/** Gives a member a new temporary password; they choose their own at next sign-in. */
export const ResetPasswordButton = (_props: { label?: string }) => {
    const member = useRecordContext<MemberRecord>();
    const translate = useTranslate();
    const notify = useNotify();
    const [open, setOpen] = useState(false);
    const [password, setPassword] = useState('');
    const [done, setDone] = useState(false);
    const [saving, setSaving] = useState(false);
    const life = useTemporaryPasswordLife();

    if (!member) return null;
    const email = member.profile?.email ?? '';

    const start = (event: MouseEvent) => {
        event.stopPropagation();
        setPassword(generateTemporaryPassword());
        setDone(false);
        setOpen(true);
    };

    const confirm = async () => {
        setSaving(true);
        try {
            await callRpc('reset_member_password', {
                p_organization_id: member.organization_id,
                p_user_id: member.user_id,
                p_temporary_password: password,
            });
            setDone(true);
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <Button size="small" startIcon={<KeyIcon />} onClick={start}>
                {translate('app.members.reset')}
            </Button>
            <Dialog open={open} onClose={() => setOpen(false)} onClick={(event) => event.stopPropagation()} fullWidth maxWidth="sm">
                <DialogTitle>{translate('app.members.reset_title', { email })}</DialogTitle>
                <DialogContent>
                    {done ? (
                        <Credentials email={email} password={password} />
                    ) : (
                        <>
                            <Typography variant="body2" sx={{ mb: 2 }}>
                                {translate('app.members.reset_body')}
                            </Typography>
                            <TextField
                                fullWidth
                                label={translate('app.members.password')}
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                error={password.length < MIN_TEMPORARY_PASSWORD_LENGTH}
                                helperText={`${translate('app.members.password_hint')} ${life}`}
                                InputProps={{ sx: { fontFamily: 'ui-monospace, monospace' } }}
                            />
                        </>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setOpen(false)}>{translate(done ? 'ra.action.close' : 'ra.action.cancel')}</Button>
                    {!done && (
                        <Button variant="contained" onClick={confirm} disabled={saving || password.length < MIN_TEMPORARY_PASSWORD_LENGTH}>
                            {translate('app.members.reset')}
                        </Button>
                    )}
                </DialogActions>
            </Dialog>
        </>
    );
};
