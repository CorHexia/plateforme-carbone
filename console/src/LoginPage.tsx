import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, CircularProgress, IconButton, InputAdornment, Link, Stack, TextField, Typography, type AlertColor } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { LocalesMenuButton, useLogin, useNotify, useTranslate } from 'react-admin';
import { MfaSetup } from '@app/auth/MfaSetup';
import { mailLinkPending } from '@app/auth/mailLink';
import { OTP_LENGTH, OtpCodeField } from '@app/auth/OtpCodeField';
import { beginLocalSignOut, durationLabel, endLocalSignOut, takeSignOut, type SignOutReason } from '@app/auth/session';
import { supabase } from '@app/lib/supabase';
import { tint, tokens } from '@app/theme';
import { NOT_OPERATOR_KEY, requireOperator } from './authProvider';
import { consoleResetLink } from './config';
import { callRpc } from './rpc';
import { SetupForm } from './setup/SetupForm';
import type { PlatformIdentity } from './types';

const Panel = ({ setup }: { setup: boolean }) => {
    const translate = useTranslate();
    return (
        <Box
            sx={{
                color: '#fff',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: { xs: 2, md: 4 },
                px: { xs: 2.5, sm: 3, md: 7 },
                py: { xs: 2.5, md: 6 },
                background: `radial-gradient(circle at 85% 90%, ${tint(tokens.heroLight, 45)} 0%, transparent 42%), linear-gradient(150deg, ${tokens.heroDeep} 0%, ${tokens.heroMain} 100%)`,
            }}
        >
            <Stack direction="row" alignItems="baseline" gap={1.25}>
                <Typography sx={{ fontWeight: 800, fontSize: 20 }}>{translate('console.brand')}</Typography>
                <Typography sx={{ fontSize: 14, opacity: 0.8 }}>{translate('console.title')}</Typography>
            </Stack>
            <Box sx={{ maxWidth: 520 }}>
                <Typography component="h1" sx={{ fontSize: { xs: 22, md: 34 }, fontWeight: 800, lineHeight: 1.2, textWrap: 'balance' }}>
                    {translate(setup ? 'console.setup.panel_title' : 'console.login.panel_title')}
                </Typography>
                <Typography sx={{ display: { xs: 'none', md: 'block' }, mt: 2, fontSize: 16, lineHeight: 1.55, opacity: 0.88 }}>
                    {translate(setup ? 'console.setup.panel_body' : 'console.login.panel_body')}
                </Typography>
            </Box>
            <Typography sx={{ display: { xs: 'none', md: 'block' }, fontSize: 13, opacity: 0.8 }}>{translate('console.login.method')}</Typography>
        </Box>
    );
};

type Step = 'password' | 'totp' | 'setup';

const NOTICES: Record<SignOutReason, { severity: AlertColor; key: string }> = {
    idle: { severity: 'info', key: 'app.session.idle' },
    expired: { severity: 'info', key: 'app.session.expired' },
    ended: { severity: 'info', key: 'app.session.ended' },
    code_required: { severity: 'warning', key: 'app.session.code_required' },
    link_expired: { severity: 'warning', key: 'app.session.link_expired' },
    password_changed: { severity: 'success', key: 'app.session.password_changed' },
};

/**
 * The platform's three sign-in steps (password; the authenticator's code, or
 * its setup on a first sign-in), for operators. Anyone else is turned away
 * once the code is in (authProvider.admit). On a new installation (nothing set
 * up, platform_identity), the first-run setup comes first.
 */
export const LoginPage = () => {
    const translate = useTranslate();
    const login = useLogin();
    const notify = useNotify();
    const [step, setStep] = useState<Step>('password');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [visible, setVisible] = useState(false);
    const [code, setCode] = useState('');
    const [loading, setLoading] = useState(false);
    const [sending, setSending] = useState(false);
    const [notice, setNotice] = useState<{ severity: AlertColor; message: string } | null>(null);
    const emailRef = useRef<HTMLInputElement>(null);
    const otpRef = useRef<HTMLInputElement>(null);
    // Unknown until asked; an answer that cannot be had leaves the sign-in as it was.
    const [identity, setIdentity] = useState<PlatformIdentity | null>(null);

    useEffect(() => {
        let alive = true;
        callRpc<PlatformIdentity>('platform_identity').then(
            (answer) => alive && setIdentity(answer),
            () => alive && setIdentity({ configured: true, name: null, logo: null }),
        );
        return () => {
            alive = false;
        };
    }, []);
    const settingUp = identity !== null && !identity.configured;

    useEffect(() => {
        const last = takeSignOut();
        if (sessionStorage.getItem(NOT_OPERATOR_KEY)) {
            sessionStorage.removeItem(NOT_OPERATOR_KEY);
            setNotice({ severity: 'error', message: translate('console.auth.not_operator') });
            return;
        }
        if (!last) return;
        const { severity, key } = NOTICES[last.reason] ?? NOTICES.ended;
        setNotice({ severity, message: translate(key, { duration: last.minutes ? durationLabel(last.minutes, translate) : '' }) });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // A reload halfway through: pick up at the step the session is at.
    useEffect(() => {
        if (mailLinkPending()) return;
        let alive = true;
        void (async () => {
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session || !alive) return;
            const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (!alive) return;
            if (data?.currentLevel === 'aal2') {
                login({ enrolled: true }).catch((error) => fail(error));
                return;
            }
            // A password-only session left from before: the same question as after the password.
            try {
                await requireOperator();
            } catch (error) {
                if (alive) await fail(error);
                return;
            }
            if (!alive) return;
            if (data?.nextLevel === 'aal2') setStep('totp');
            else setStep('setup');
        })();
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const fail = async (error: unknown) => {
        const message = error instanceof Error ? error.message : '';
        if (message === 'console.auth.not_operator') {
            setStep('password');
            setCode('');
            setPassword('');
            setNotice({ severity: 'error', message: translate(message) });
            return;
        }
        notify(message || 'ra.auth.sign_in_error', { type: 'error' });
        // The session was ended (any refusal but a wrong code): start again from the password.
        const {
            data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
            setStep('password');
            setCode('');
        }
    };

    const submit = async (event?: FormEvent<HTMLFormElement>) => {
        event?.preventDefault();
        if (loading) return;
        setLoading(true);
        setNotice(null);
        try {
            await login({ email: email.trim(), password, totpCode: step === 'totp' ? code : undefined });
        } catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message === 'MFA_REQUIRED') setStep('totp');
            else if (message === 'MFA_SETUP_REQUIRED') setStep('setup');
            else {
                if (step === 'totp') setCode('');
                await fail(error);
            }
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (step === 'totp' && code.length === OTP_LENGTH) {
            const timer = setTimeout(() => void submit(), 300);
            return () => clearTimeout(timer);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [code, step]);

    useEffect(() => {
        if (step === 'totp') setTimeout(() => otpRef.current?.focus(), 50);
    }, [step]);

    useEffect(() => {
        if (!loading && step === 'totp' && !code) otpRef.current?.focus();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading]);

    // Set up: sign in with the new account, which sets up its authenticator next.
    const afterSetup = async (address: string, secret: string) => {
        setIdentity((current) => ({ name: current?.name ?? null, logo: current?.logo ?? null, configured: true }));
        setEmail(address);
        setPassword(secret);
        setNotice({ severity: 'success', message: translate('console.setup.done') });
        setLoading(true);
        try {
            await login({ email: address, password: secret });
        } catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message === 'MFA_REQUIRED') setStep('totp');
            else if (message === 'MFA_SETUP_REQUIRED') setStep('setup');
            else await fail(error);
        } finally {
            setLoading(false);
        }
    };

    const forgotPassword = async () => {
        const address = email.trim();
        if (!address) {
            notify('app.login.enter_email_first', { type: 'info' });
            emailRef.current?.focus();
            return;
        }
        setSending(true);
        const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: consoleResetLink() });
        setSending(false);
        if (error) {
            const limited = error.status === 429 || error.code === 'over_email_send_rate_limit';
            notify(limited ? 'app.login.reset_rate_limited' : error.message, { type: 'error' });
            return;
        }
        setNotice({ severity: 'success', message: translate('app.login.reset_sent', { email: address }) });
    };

    const otherAccount = async () => {
        beginLocalSignOut();
        try {
            await supabase.auth.signOut({ scope: 'local' });
        } finally {
            endLocalSignOut();
        }
        setCode('');
        setPassword('');
        setStep('password');
    };

    return (
        <Box
            sx={{
                minHeight: '100vh',
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' },
                gridTemplateRows: { xs: 'auto 1fr', md: 'minmax(0, 1fr)' },
                bgcolor: 'background.default',
            }}
        >
            <Panel setup={settingUp} />
            <Box sx={{ position: 'relative', display: 'grid', justifyItems: 'center', alignItems: { xs: 'start', md: 'center' }, px: 2, pt: 7, pb: { xs: 4, md: 7 } }}>
                <Box sx={{ position: 'absolute', top: 8, right: 8 }}>
                    <LocalesMenuButton />
                </Box>
                <Card sx={{ width: '100%', maxWidth: settingUp ? 640 : step === 'setup' ? 580 : 400, transition: 'max-width 0.3s ease' }} elevation={2}>
                    <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
                        {notice && (
                            <Alert severity={notice.severity} onClose={() => setNotice(null)} sx={{ mb: 2.5 }}>
                                {notice.message}
                            </Alert>
                        )}
                        {identity === null ? (
                            <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
                                <CircularProgress size={28} />
                            </Box>
                        ) : settingUp ? (
                            <SetupForm onDone={(address, secret) => void afterSetup(address, secret)} />
                        ) : step === 'setup' ? (
                            <Stack gap={2}>
                                <MfaSetup onComplete={() => login({ enrolled: true }).catch(fail)} />
                                <Button size="small" color="inherit" onClick={otherAccount} sx={{ alignSelf: 'flex-start' }}>
                                    {translate('app.mfa.other_account')}
                                </Button>
                            </Stack>
                        ) : step === 'totp' ? (
                            <form onSubmit={submit} noValidate>
                                <Typography variant="h5" component="h2" fontWeight={700}>
                                    {translate('app.mfa.code_step_title')}
                                </Typography>
                                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
                                    {translate('app.mfa.code_step_body')}
                                </Typography>
                                <Stack gap={2.5} alignItems="center">
                                    <OtpCodeField value={code} onChange={setCode} busy={loading} inputRef={otpRef} label={translate('app.mfa.code_label')} />
                                    <Button type="submit" variant="contained" size="large" fullWidth disabled={loading || code.length < OTP_LENGTH}>
                                        {loading ? <CircularProgress size={24} color="inherit" /> : translate('app.mfa.verify')}
                                    </Button>
                                    <Button size="small" color="inherit" onClick={otherAccount} disabled={loading}>
                                        {translate('app.mfa.other_account')}
                                    </Button>
                                </Stack>
                            </form>
                        ) : (
                            <>
                                <Typography variant="h5" component="h2" fontWeight={700}>
                                    {translate('console.login.title')}
                                </Typography>
                                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
                                    {translate('console.login.body')}
                                </Typography>
                                <form onSubmit={submit} noValidate>
                                    <Stack gap={2}>
                                        <TextField
                                            name="email"
                                            type="email"
                                            label={translate('app.auth.email')}
                                            value={email}
                                            onChange={(event) => setEmail(event.target.value)}
                                            inputRef={emailRef}
                                            autoComplete="username"
                                            autoFocus
                                            required
                                            fullWidth
                                        />
                                        <Box>
                                            <TextField
                                                name="password"
                                                type={visible ? 'text' : 'password'}
                                                label={translate('app.auth.password')}
                                                value={password}
                                                onChange={(event) => setPassword(event.target.value)}
                                                autoComplete="current-password"
                                                required
                                                fullWidth
                                                InputProps={{
                                                    endAdornment: (
                                                        <InputAdornment position="end">
                                                            <IconButton
                                                                aria-label={translate(visible ? 'app.login.hide_password' : 'app.login.show_password')}
                                                                onClick={() => setVisible((shown) => !shown)}
                                                                edge="end"
                                                            >
                                                                {visible ? <VisibilityOffIcon /> : <VisibilityIcon />}
                                                            </IconButton>
                                                        </InputAdornment>
                                                    ),
                                                }}
                                            />
                                            <Box sx={{ textAlign: 'right', mt: 0.75 }}>
                                                <Link
                                                    component="button"
                                                    type="button"
                                                    variant="body2"
                                                    onClick={forgotPassword}
                                                    disabled={sending}
                                                    underline="hover"
                                                    sx={{ color: 'text.secondary', '&:hover': { color: 'primary.main' } }}
                                                >
                                                    {translate('app.login.forgot')}
                                                </Link>
                                            </Box>
                                        </Box>
                                        <Button type="submit" variant="contained" size="large" disabled={loading}>
                                            {loading ? <CircularProgress size={24} color="inherit" /> : translate('app.auth.sign_in')}
                                        </Button>
                                    </Stack>
                                </form>
                            </>
                        )}
                    </CardContent>
                </Card>
            </Box>
        </Box>
    );
};
