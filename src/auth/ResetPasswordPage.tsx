import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, CircularProgress, IconButton, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import LockResetIcon from '@mui/icons-material/LockReset';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { useTranslate } from 'react-admin';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { EmailOtpType, Session } from '@supabase/supabase-js';
import { MIN_PASSWORD_LENGTH } from '../lib/passwords';
import { supabase } from '../lib/supabase';
import { clearAccess } from '../providers/access';
import { OTP_LENGTH, OtpCodeField } from './OtpCodeField';
import { beginLocalSignOut, endLocalSignOut, noteSignOut } from './session';

type Phase = 'checking' | 'link' | 'ready' | 'no_session';

/** The kinds of e-mail link this page finishes (the `type` in its address). */
const LINK_TYPES: EmailOtpType[] = ['recovery', 'invite', 'magiclink', 'email'];

/**
 * Choosing a password from an e-mail: an invitation, or "forgot password".
 *
 * The platform's e-mails (supabase/templates) open this page with a one-time
 * token in its address. The token is spent only when the person presses
 * "Continuer": a mail filter that opens every link to scan it loads the page
 * and stops there, so the link still works for its owner. Whoever was signed
 * in on this browser is signed out first: the link is its owner's alone.
 * (Supabase's default e-mail arrives with the session already open instead:
 * src/auth/mailLink.ts brings it here.)
 *
 * The link's session is password-only: when the account has an authenticator,
 * Supabase Auth changes the password only once its code is in (aal2), so the
 * code is asked here too. Then every device is signed out and the person
 * signs in with the new password.
 */
export const ResetPasswordPage = () => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const [params] = useSearchParams();
    // Read once: the token leaves the address as soon as it is spent.
    const [link] = useState(() => {
        const tokenHash = params.get('token_hash');
        const type = params.get('type') as EmailOtpType | null;
        return tokenHash ? { tokenHash, type: type && LINK_TYPES.includes(type) ? type : ('recovery' as EmailOtpType) } : null;
    });
    const [phase, setPhase] = useState<Phase>(link ? 'link' : 'checking');
    // An invitation still open on the account: the page welcomes instead of "new password".
    const [invited, setInvited] = useState(false);
    const [factorId, setFactorId] = useState<string | null>(null);
    const [password, setPassword] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const [visible, setVisible] = useState(false);
    const [code, setCode] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const otpRef = useRef<HTMLInputElement>(null);
    const ready = useRef(false);
    const alive = useRef(true);
    // A token link: no session counts until the token itself has opened one.
    const awaitingLink = useRef(Boolean(link));

    const checkLevel = async () => {
        const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (!alive.current || !(data?.currentLevel === 'aal1' && data?.nextLevel === 'aal2')) return;
        const { data: factors } = await supabase.auth.mfa.listFactors();
        if (alive.current) setFactorId(factors?.totp[0]?.id ?? null);
    };

    const begin = (session: Session) => {
        ready.current = true;
        setInvited(Boolean(session.user.user_metadata?.invitation));
        setPhase('ready');
        // Off the auth callback: awaiting the client inside it deadlocks.
        setTimeout(() => void checkLevel(), 0);
    };

    // Without a token in the address, the session comes from the link itself (Supabase's default
    // e-mail); INITIAL_SESSION without one means the link was spent or expired.
    useEffect(() => {
        alive.current = true;
        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((event, session) => {
            if (!alive.current || awaitingLink.current) return;
            if (session) {
                if (!ready.current) begin(session);
            } else if (event === 'INITIAL_SESSION') {
                setPhase('no_session');
            }
        });
        return () => {
            alive.current = false;
            subscription.unsubscribe();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /** "Continuer": the token is spent now, by the person, not by whatever loaded the page. */
    const openLink = async () => {
        if (!link || saving) return;
        setSaving(true);
        try {
            const { data: current } = await supabase.auth.getSession();
            if (current.session) {
                clearAccess();
                beginLocalSignOut();
                try {
                    await supabase.auth.signOut({ scope: 'local' });
                } finally {
                    endLocalSignOut();
                }
            }
            const { data, error: linkError } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
            if (!alive.current) return;
            if (linkError || !data.session) {
                setPhase('no_session');
                return;
            }
            awaitingLink.current = false;
            // The token is spent: out of the address, so a reload stays on the form.
            navigate('/reset-password', { replace: true });
            begin(data.session);
        } finally {
            setSaving(false);
        }
    };

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (phase !== 'ready' || saving) return;
        if (password.length < MIN_PASSWORD_LENGTH) return setError(translate('app.account.too_short', { min: MIN_PASSWORD_LENGTH }));
        if (password !== confirmation) return setError(translate('app.account.mismatch'));
        if (factorId && code.length < OTP_LENGTH) {
            otpRef.current?.focus();
            return setError(translate('app.reset_password.code_needed'));
        }
        setError(null);
        setSaving(true);
        try {
            if (factorId) {
                const challenge = await supabase.auth.mfa.challenge({ factorId });
                if (challenge.error) throw challenge.error;
                const verify = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code });
                if (verify.error) {
                    setCode('');
                    otpRef.current?.focus();
                    throw verify.error;
                }
            }
            const { error: updateError } = await supabase.auth.updateUser({ password });
            if (updateError) throw updateError;

            // 'global' on purpose: a new password must end every other session too,
            // in case the old one was known. The password is saved: a failed
            // sign-out must not read as a failed reset.
            noteSignOut('password_changed');
            try {
                await supabase.auth.signOut({ scope: 'global' });
            } catch {
                await supabase.auth.signOut({ scope: 'local' });
            }
            navigate('/login', { replace: true });
        } catch (caught) {
            const known: Record<string, string> = {
                same_password: 'app.reset_password.same_password',
                weak_password: 'app.account.weak',
                mfa_verification_failed: 'app.mfa.invalid_code',
                mfa_challenge_expired: 'app.mfa.invalid_code',
                over_request_rate_limit: 'app.mfa.too_many',
                session_not_found: 'app.reset_password.link_invalid',
            };
            const key = known[(caught as { code?: string })?.code ?? ''];
            setError(key ? translate(key) : caught instanceof Error ? caught.message : translate('ra.notification.http_error'));
        } finally {
            setSaving(false);
        }
    };

    const visibility = (
        <InputAdornment position="end">
            <IconButton
                aria-label={translate(visible ? 'app.login.hide_password' : 'app.login.show_password')}
                onClick={() => setVisible((shown) => !shown)}
                edge="end"
            >
                {visible ? <VisibilityOffIcon /> : <VisibilityIcon />}
            </IconButton>
        </InputAdornment>
    );

    return (
        <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', bgcolor: 'background.default', px: 2, py: 4 }}>
            <Card sx={{ width: '100%', maxWidth: 440 }} elevation={2}>
                <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
                    <Stack alignItems="center" gap={1} sx={{ mb: 3, textAlign: 'center' }}>
                        <LockResetIcon color="primary" fontSize="large" />
                        <Typography variant="h6" component="h1">
                            {translate(invited ? 'app.reset_password.welcome_title' : phase === 'link' ? 'app.reset_password.link_title' : 'app.reset_password.title')}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                            {translate(
                                phase === 'no_session'
                                    ? 'app.reset_password.link_invalid'
                                    : phase === 'link'
                                      ? 'app.reset_password.link_body'
                                      : factorId
                                        ? 'app.reset_password.body_mfa'
                                        : invited
                                          ? 'app.reset_password.welcome_body'
                                          : 'app.reset_password.body',
                            )}
                        </Typography>
                    </Stack>

                    {phase === 'checking' && (
                        <Box sx={{ display: 'grid', placeItems: 'center', py: 3 }}>
                            <CircularProgress />
                        </Box>
                    )}

                    {phase === 'link' && (
                        <Button fullWidth variant="contained" size="large" onClick={openLink} disabled={saving} autoFocus>
                            {saving ? <CircularProgress size={24} color="inherit" /> : translate('app.reset_password.continue')}
                        </Button>
                    )}

                    {phase === 'no_session' && (
                        <Button fullWidth variant="outlined" size="large" onClick={() => navigate('/login', { replace: true })}>
                            {translate('app.reset_password.back_to_login')}
                        </Button>
                    )}

                    {phase === 'ready' && (
                        <form onSubmit={handleSubmit} noValidate>
                            <Stack gap={2}>
                                {error && <Alert severity="error">{error}</Alert>}
                                <TextField
                                    type={visible ? 'text' : 'password'}
                                    label={translate('app.account.new_password')}
                                    value={password}
                                    onChange={(event) => setPassword(event.target.value)}
                                    autoComplete="new-password"
                                    helperText={translate('app.account.too_short', { min: MIN_PASSWORD_LENGTH })}
                                    InputProps={{ endAdornment: visibility }}
                                    autoFocus
                                    fullWidth
                                />
                                <TextField
                                    type={visible ? 'text' : 'password'}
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
                                            {translate('app.mfa.lost_phone')}
                                        </Typography>
                                    </Box>
                                )}
                                <Button type="submit" variant="contained" size="large" disabled={saving}>
                                    {saving ? <CircularProgress size={24} color="inherit" /> : translate('app.reset_password.save')}
                                </Button>
                            </Stack>
                        </form>
                    )}
                </CardContent>
            </Card>
        </Box>
    );
};
