import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, CircularProgress, IconButton, InputAdornment, Link, Stack, TextField, Typography, type AlertColor } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { LocalesMenuButton, useLogin, useNotify, useTranslate } from 'react-admin';
import { MfaSetup } from '../auth/MfaSetup';
import { mailLinkPending, RESET_FLAG } from '../auth/mailLink';
import { OTP_LENGTH, OtpCodeField } from '../auth/OtpCodeField';
import { reloadOntoNewBuild, useNewBuildWatch } from '../common/newBuild';
import { beginLocalSignOut, durationLabel, endLocalSignOut, secondFactorRequired, takeSignOut, type SignOutReason } from '../auth/session';
import { GAS_COLORS, GASES } from '../domain';
import { gasLabel } from '../estimates/formulas';
import { supabase } from '../lib/supabase';
import { CONSOLE_URL, OrganizationLogo, usePlatformIdentity } from '../organization/identity';
import { loadAccess } from '../providers/access';
import { tint, tokens } from '../theme';

/**
 * The decarbonization team's side of the page: its mission and the three gases
 * the platform accounts for. On a phone it shrinks to a band above the form.
 */
const MissionPanel = () => {
    const translate = useTranslate();
    const identity = usePlatformIdentity();
    return (
        <Box
            sx={{
                position: 'relative',
                overflow: 'hidden',
                color: '#fff',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: { xs: 2.5, md: 4 },
                px: { xs: 2, sm: 3, md: 7 },
                py: { xs: 2.5, md: 6 },
                // Text sits on the theme's two deep colours; its light one only tints the far corner.
                background: `radial-gradient(circle at 88% 92%, ${tint(tokens.heroLight, 55)} 0%, transparent 42%), linear-gradient(150deg, ${tokens.heroDeep} 0%, ${tokens.heroMain} 100%)`,
            }}
        >
            <Stack direction="row" alignItems="center" gap={1.25}>
                <Box
                    aria-hidden
                    sx={{ width: 36, height: 36, borderRadius: '10px', display: 'grid', placeItems: 'center', fontSize: 20, bgcolor: 'rgba(255, 255, 255, 0.12)' }}
                >
                    🌱
                </Box>
                <Typography sx={{ fontWeight: 800, letterSpacing: 0.3, fontSize: 20 }}>{translate('app.title')}</Typography>
            </Stack>

            <Box sx={{ maxWidth: 540, position: 'relative' }}>
                <Typography sx={{ fontSize: 13, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', color: tint(tokens.heroLight, 35, '#ffffff') }}>
                    {translate('app.tagline')}
                    {identity?.name ? ` · ${identity.name}` : ''}
                </Typography>
                <Typography component="h1" sx={{ fontSize: { xs: 24, md: 38 }, fontWeight: 800, lineHeight: 1.15, mt: 1, textWrap: 'balance' }}>
                    {translate('app.login.headline')}
                </Typography>
                <Typography sx={{ display: { xs: 'none', md: 'block' }, mt: 2, fontSize: 16.5, lineHeight: 1.55, opacity: 0.88 }}>
                    {translate('app.login.body')}
                </Typography>
                <Stack component="ul" direction="row" flexWrap="wrap" gap={1} sx={{ display: { xs: 'none', md: 'flex' }, listStyle: 'none', p: 0, m: 0, mt: 3 }}>
                    {GASES.map((gas) => (
                        <Box
                            component="li"
                            key={gas}
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 0.75,
                                px: 1.5,
                                py: 0.75,
                                borderRadius: 999,
                                bgcolor: 'rgba(255, 255, 255, 0.1)',
                                border: '1px solid rgba(255, 255, 255, 0.16)',
                                fontSize: 13.5,
                            }}
                        >
                            <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: GAS_COLORS[gas] }} />
                            <Box component="span" sx={{ fontWeight: 700 }}>
                                {gasLabel(gas)}
                            </Box>
                            <Box component="span" sx={{ opacity: 0.85 }}>
                                {translate(`app.emissions.gas.${gas}`)}
                            </Box>
                        </Box>
                    ))}
                </Stack>
            </Box>

            <Typography sx={{ display: { xs: 'none', md: 'block' }, fontSize: 13, opacity: 0.8, position: 'relative' }}>
                {translate('app.login.method')}
            </Typography>
            <Box
                aria-hidden
                sx={{ display: { xs: 'none', md: 'block' }, position: 'absolute', right: 36, bottom: 20, fontSize: 150, lineHeight: 1, opacity: 0.14, pointerEvents: 'none' }}
            >
                🌾
            </Box>
        </Box>
    );
};

type Step = 'password' | 'totp' | 'setup';

/** What the sign-in page says about the session that just ended. */
const NOTICES: Record<SignOutReason, { severity: AlertColor; key: string }> = {
    idle: { severity: 'info', key: 'app.session.idle' },
    expired: { severity: 'info', key: 'app.session.expired' },
    ended: { severity: 'info', key: 'app.session.ended' },
    code_required: { severity: 'warning', key: 'app.session.code_required' },
    link_expired: { severity: 'warning', key: 'app.session.link_expired' },
    password_changed: { severity: 'success', key: 'app.session.password_changed' },
};

/**
 * Sign-in in three steps: the e-mail and password; then the six-digit code of
 * the authenticator app (sent as soon as the sixth digit is in), or its setup
 * when the account has none yet. When the organization does not require the
 * second factor (second_factor_required off) the password is the only step.
 * "Mot de passe oublié ?" e-mails a link to the address typed above it.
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
    // The organization's name and logo; before the first-run setup, the way to the console instead.
    const identity = usePlatformIdentity();

    // A tab left open here runs the build it was loaded with: a newer one online replaces it at once, so
    // nobody signs in the old way (src/common/newBuild.tsx). Not while a sign-in is on its way, nor during
    // the authenticator's setup, where a reload would start the QR code over.
    useNewBuildWatch((found) => {
        if (found && !loading && step !== 'setup') reloadOntoNewBuild();
    });

    // Why the last session ended (idle, its maximum length, a new password…), said once.
    useEffect(() => {
        const last = takeSignOut();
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
                login({ resume: true }).catch(() => undefined);
                return;
            }
            // While no code is asked, the password step was all there was.
            const access = await loadAccess(true).catch(() => null);
            if (!alive) return;
            if (!secondFactorRequired(access)) login({ resume: true }).catch(() => undefined);
            else if (data?.nextLevel === 'aal2') setStep('totp');
            else setStep('setup');
        })();
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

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
                notify(message || 'ra.auth.sign_in_error', { type: 'error' });
                // The boxes empty; focus comes back once they are enabled again (below).
                if (step === 'totp') setCode('');
            }
        } finally {
            setLoading(false);
        }
    };

    // The sixth digit sends the code.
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

    const forgotPassword = async () => {
        const address = email.trim();
        if (!address) {
            notify('app.login.enter_email_first', { type: 'info' });
            emailRef.current?.focus();
            return;
        }
        setSending(true);
        // Back to this app, flagged so the link is recognized (src/auth/mailLink.ts).
        const redirectTo = `${window.location.origin}${window.location.pathname}?${RESET_FLAG}=true`;
        const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo });
        setSending(false);
        if (error) {
            const limited = error.status === 429 || error.code === 'over_email_send_rate_limit';
            notify(limited ? 'app.login.reset_rate_limited' : error.message, { type: 'error' });
            return;
        }
        // The same answer whether or not the address has an account.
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

    const finishSetup = () => {
        login({ resume: true }).catch((error) => notify(error instanceof Error ? error.message : 'ra.auth.sign_in_error', { type: 'error' }));
    };

    return (
        <Box
            sx={{
                minHeight: '100vh',
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1.1fr) minmax(0, 1fr)' },
                gridTemplateRows: { xs: 'auto 1fr', md: 'minmax(0, 1fr)' },
                bgcolor: 'background.default',
            }}
        >
            <MissionPanel />
            {/* On a phone the form follows the band directly; on wider screens it is centred. */}
            <Box sx={{ position: 'relative', display: 'grid', justifyItems: 'center', alignItems: { xs: 'start', md: 'center' }, px: 2, pt: 7, pb: { xs: 4, md: 7 } }}>
                <Box sx={{ position: 'absolute', top: 8, right: 8 }}>
                    <LocalesMenuButton />
                </Box>
                <Card sx={{ width: '100%', maxWidth: step === 'setup' ? 580 : 400, transition: 'max-width 0.3s ease' }} elevation={2}>
                    <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
                        {notice && (
                            <Alert severity={notice.severity} onClose={() => setNotice(null)} sx={{ mb: 2.5 }}>
                                {notice.message}
                            </Alert>
                        )}

                        {step === 'setup' ? (
                            <Stack gap={2}>
                                <MfaSetup onComplete={finishSetup} />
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
                                    <Typography variant="caption" color="text.secondary" textAlign="center">
                                        {translate('app.mfa.lost_phone')}
                                    </Typography>
                                    <Button size="small" color="inherit" onClick={otherAccount} disabled={loading}>
                                        {translate('app.mfa.other_account')}
                                    </Button>
                                </Stack>
                            </form>
                        ) : identity?.configured === false ? (
                            <Stack gap={2}>
                                <Typography variant="h5" component="h2" fontWeight={700}>
                                    {translate('app.platform_setup.title')}
                                </Typography>
                                <Typography variant="body2" color="text.secondary">
                                    {translate('app.platform_setup.body')}
                                </Typography>
                                {CONSOLE_URL && (
                                    <Button variant="contained" size="large" href={CONSOLE_URL}>
                                        {translate('app.platform_setup.open_console')}
                                    </Button>
                                )}
                            </Stack>
                        ) : (
                            <>
                                {/* The row keeps its height while the name is asked, so the form does not move. */}
                                {(identity === null || identity.name) && (
                                    <Stack direction="row" alignItems="center" gap={1.5} sx={{ minHeight: 48, mb: 2.5 }}>
                                        {identity?.logo && <OrganizationLogo src={identity.logo} name={identity.name} size={48} />}
                                        {identity?.name && (
                                            <Typography sx={{ fontWeight: 700, fontSize: 17, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{identity.name}</Typography>
                                        )}
                                    </Stack>
                                )}
                                <Typography variant="h5" component="h2" fontWeight={700}>
                                    {translate('app.login.title')}
                                </Typography>
                                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
                                    {identity?.name
                                        ? translate('app.login.restricted', { organization: identity.name })
                                        : translate('app.login.restricted_generic')}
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
