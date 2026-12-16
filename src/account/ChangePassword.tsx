import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, Dialog, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import LockResetIcon from '@mui/icons-material/LockReset';
import { useLogout, useNotify, useTranslate } from 'react-admin';
import { OTP_LENGTH, OtpCodeField } from '../auth/OtpCodeField';
import { MIN_PASSWORD_LENGTH } from '../lib/passwords';
import { supabase } from '../lib/supabase';
import { loadAccess } from '../providers/access';

const KNOWN_ERRORS: Record<string, string> = {
    same_password: 'app.account.same_password',
    weak_password: 'app.account.weak',
    mfa_verification_failed: 'app.mfa.invalid_code',
    mfa_challenge_expired: 'app.mfa.invalid_code',
    over_request_rate_limit: 'app.mfa.too_many',
};

/**
 * Sets the signed-in user's password through Supabase Auth. With onCancel, the buttons sit side by side (dialog).
 *
 * Supabase Auth changes the password of an account that has an authenticator only in a
 * password-and-code (aal2) session. While the sign-in asks for no code (the testing
 * period), such an account is signed in with its password alone: the code is asked here.
 */
const ChangePasswordForm = ({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) => {
    const translate = useTranslate();
    const [password, setPassword] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const [factorId, setFactorId] = useState<string | null>(null);
    const [code, setCode] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const otpRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let alive = true;
        void (async () => {
            const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (!alive || !(data?.currentLevel === 'aal1' && data?.nextLevel === 'aal2')) return;
            const { data: factors } = await supabase.auth.mfa.listFactors();
            if (alive) setFactorId(factors?.totp[0]?.id ?? null);
        })();
        return () => {
            alive = false;
        };
    }, []);

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (saving) return;
        if (password.length < MIN_PASSWORD_LENGTH) {
            setError(translate('app.account.too_short', { min: MIN_PASSWORD_LENGTH }));
            return;
        }
        if (password !== confirmation) {
            setError(translate('app.account.mismatch'));
            return;
        }
        if (factorId && code.length < OTP_LENGTH) {
            otpRef.current?.focus();
            setError(translate('app.reset_password.code_needed'));
            return;
        }
        setSaving(true);
        const failed = (authError: { code?: string; message: string }) => {
            setSaving(false);
            const key = KNOWN_ERRORS[authError.code ?? ''];
            setError(key ? translate(key) : authError.message);
        };
        if (factorId) {
            const challenge = await supabase.auth.mfa.challenge({ factorId });
            if (challenge.error) return failed(challenge.error);
            const verify = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code });
            if (verify.error) {
                setCode('');
                otpRef.current?.focus();
                return failed(verify.error);
            }
            // The session is password-and-code now: a second try needs no code.
            setFactorId(null);
        }
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) return failed(authError);
        setSaving(false);
        await loadAccess(true);
        onDone();
    };

    return (
        <form onSubmit={handleSubmit} noValidate>
            <Stack gap={2}>
                {error && <Alert severity="error">{error}</Alert>}
                <TextField
                    type="password"
                    label={translate('app.account.new_password')}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    helperText={translate('app.account.too_short', { min: MIN_PASSWORD_LENGTH })}
                    autoFocus
                    fullWidth
                />
                <TextField
                    type="password"
                    label={translate('app.account.confirm')}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    autoComplete="new-password"
                    fullWidth
                />
                {factorId && (
                    <Box>
                        <Typography variant="body2" fontWeight={650} sx={{ mb: 1 }}>
                            {translate('app.reset_password.code')}
                        </Typography>
                        <OtpCodeField value={code} onChange={setCode} busy={saving} inputRef={otpRef} size="small" label={translate('app.reset_password.code')} />
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                            {translate('app.account.code_hint')}
                        </Typography>
                    </Box>
                )}
                {onCancel ? (
                    <Stack direction="row" gap={1} justifyContent="flex-end">
                        <Button color="inherit" onClick={onCancel} disabled={saving}>
                            {translate('ra.action.cancel')}
                        </Button>
                        <Button type="submit" variant="contained" disabled={saving}>
                            {translate('app.account.save')}
                        </Button>
                    </Stack>
                ) : (
                    <Button type="submit" variant="contained" disabled={saving}>
                        {translate('app.account.save')}
                    </Button>
                )}
            </Stack>
        </form>
    );
};

/** Shown instead of the app while the account still has its temporary password. */
export const ForcedPasswordChange = ({ onDone }: { onDone: () => void }) => {
    const translate = useTranslate();
    const logout = useLogout();
    return (
        <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', bgcolor: 'background.default', px: 2 }}>
            <Card sx={{ width: '100%', maxWidth: 440 }} elevation={2}>
                <CardContent sx={{ p: 4 }}>
                    <Stack alignItems="center" gap={1} sx={{ mb: 3, textAlign: 'center' }}>
                        <LockResetIcon color="primary" fontSize="large" />
                        <Typography variant="h6" component="h1">
                            {translate('app.account.forced_title')}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.account.forced_body')}
                        </Typography>
                    </Stack>
                    <ChangePasswordForm onDone={onDone} />
                    <Button fullWidth sx={{ mt: 1 }} onClick={() => logout()}>
                        {translate('ra.auth.logout')}
                    </Button>
                </CardContent>
            </Card>
        </Box>
    );
};

/** From Paramètres > Mon compte, for anyone who wants a new password. */
export const ChangePasswordDialog = ({ onClose }: { onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="change-password-title">
            <DialogTitle id="change-password-title">{translate('app.account.title')}</DialogTitle>
            <DialogContent sx={{ pt: '8px !important' }}>
                <ChangePasswordForm
                    onCancel={onClose}
                    onDone={() => {
                        notify('app.account.changed', { type: 'success' });
                        onClose();
                    }}
                />
            </DialogContent>
        </Dialog>
    );
};
