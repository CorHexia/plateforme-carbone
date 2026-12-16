import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AlertTitle, Box, Button, CircularProgress, Link, Stack, Step, StepContent, StepLabel, Stepper, Typography } from '@mui/material';
import AndroidIcon from '@mui/icons-material/Android';
import AppleIcon from '@mui/icons-material/Apple';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import PhonelinkLockOutlinedIcon from '@mui/icons-material/PhonelinkLockOutlined';
import SecurityIcon from '@mui/icons-material/Security';
import { QRCodeSVG } from 'qrcode.react';
import { useNotify, useTranslate } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { supabase } from '../lib/supabase';
import { tint, tokens } from '../theme';
import { OTP_LENGTH, OtpCodeField } from './OtpCodeField';

/** The name the authenticator app shows above the account's codes. */
export const MFA_ISSUER = 'Plateforme Carbone';

// The two most common apps, by name. Their own icons are their makers' trademarks: a plain one stands in for them.
const APPS = [
    {
        name: 'Google Authenticator',
        ios: 'https://apps.apple.com/app/google-authenticator/id388497605',
        android: 'https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2',
    },
    {
        name: 'Microsoft Authenticator',
        ios: 'https://apps.apple.com/app/microsoft-authenticator/id983156458',
        android: 'https://play.google.com/store/apps/details?id=com.azure.authenticator',
    },
];

/** The steps: is an app already on the phone, getting one (skipped when it is), adding the account. */
const ASK = 0;
const INSTALL = 1;
const SCAN = 2;

type Enrollment = { id: string; qr: string; secret: string; uri: string };

// supabase-js hands the QR code as `data:image/svg+xml;utf-8,<svg…>`, the SVG unescaped:
// a "#" or a "%" in it would cut the image short. Encoded, it shows whatever it holds.
const SVG_PREFIX = 'data:image/svg+xml;utf-8,';
const qrSource = (qr: string) => (qr.startsWith(SVG_PREFIX) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.slice(SVG_PREFIX.length))}` : qr);

type MfaSetupProps = {
    /** Called once the new authenticator is verified: the session is then aal2. */
    onComplete: () => void;
    /** From Paramètres: the account's other authenticators are removed once the new one works. */
    replacing?: boolean;
    onCancel?: () => void;
};

/** An authenticator app, in the phone's rounded square: a phone with a lock, the same for every app. */
const AppIcon = ({ size }: { size: number }) => (
    <Box
        sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            width: size,
            height: size,
            borderRadius: `${Math.round(size * 0.225)}px`,
            bgcolor: tint(tokens.primary, 12, tokens.paper),
            color: tokens.primary,
            boxShadow: `0 0 0 1px ${tokens.divider}, ${tokens.cardShadow}`,
        }}
    >
        <PhonelinkLockOutlinedIcon sx={{ fontSize: Math.round(size * 0.55) }} />
    </Box>
);

/** A store link: its QR code on a computer (scanned with the phone), just the link on a phone. */
const StoreLink = ({ href, store, icon }: { href: string; store: string; icon: ReactNode }) => {
    const phone = useCompact();
    return (
        <Stack alignItems="center" gap={0.5}>
            {!phone && (
                // Scanners need dark on light, whatever the theme.
                <Box sx={{ p: 0.75, bgcolor: '#ffffff', borderRadius: 1.5, border: `1px solid ${tokens.divider}`, lineHeight: 0 }}>
                    <QRCodeSVG value={href} size={64} />
                </Box>
            )}
            <Link href={href} target="_blank" rel="noopener" underline="hover" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 13, fontWeight: 600 }}>
                {icon}
                {store}
            </Link>
        </Stack>
    );
};

/**
 * Setting up the authenticator app, from a first question: is an app already
 * on the phone (the two common ones named)?
 * If so, straight to adding the account; if not, where to get one first. Then
 * the account is added (QR code, or the key typed in) and the code it shows is
 * typed: it is checked as soon as its sixth digit is in.
 */
export const MfaSetup = ({ onComplete, replacing = false, onCancel }: MfaSetupProps) => {
    const translate = useTranslate();
    const notify = useNotify();
    const phone = useCompact();
    const [activeStep, setActiveStep] = useState(ASK);
    // "Yes, I have it": the install step is passed over, and "Back" from the QR code returns to the question.
    const [skipped, setSkipped] = useState(false);
    const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
    const [code, setCode] = useState('');
    const [loading, setLoading] = useState(false);
    const otpRef = useRef<HTMLInputElement>(null);

    const fail = (error: unknown) => {
        const known: Record<string, string> = {
            mfa_verification_failed: 'app.mfa.invalid_code',
            mfa_challenge_expired: 'app.mfa.invalid_code',
            over_request_rate_limit: 'app.mfa.too_many',
        };
        const code = (error as { code?: string })?.code ?? '';
        notify(known[code] ?? (error instanceof Error ? error.message : 'ra.notification.http_error'), { type: 'error' });
    };

    const handleEnroll = async () => {
        setLoading(true);
        try {
            // An unfinished setup (page closed at the QR code) would block a new one: clear it first.
            const { data: existing } = await supabase.auth.mfa.listFactors();
            for (const factor of existing?.all ?? []) {
                if ((factor.status as string) === 'unverified') await supabase.auth.mfa.unenroll({ factorId: factor.id });
            }
            // Each factor needs a name of its own; the app shows the issuer and the e-mail.
            const { data, error } = await supabase.auth.mfa.enroll({
                factorType: 'totp',
                friendlyName: `${MFA_ISSUER} · ${new Date().toISOString()}`,
                issuer: MFA_ISSUER,
            });
            if (error) throw error;
            setEnrollment({ id: data.id, qr: qrSource(data.totp.qr_code), secret: data.totp.secret, uri: data.totp.uri });
            setCode('');
            setActiveStep(SCAN);
        } catch (error) {
            fail(error);
        } finally {
            setLoading(false);
        }
    };

    const handleVerify = async () => {
        if (!enrollment || loading) return;
        setLoading(true);
        try {
            const challenge = await supabase.auth.mfa.challenge({ factorId: enrollment.id });
            if (challenge.error) throw challenge.error;
            const verify = await supabase.auth.mfa.verify({ factorId: enrollment.id, challengeId: challenge.data.id, code });
            if (verify.error) throw verify.error;

            if (replacing) {
                // The new one works: the old ones stop now (the session is aal2, which unenrolling needs).
                const { data: factors } = await supabase.auth.mfa.listFactors();
                for (const factor of factors?.totp ?? []) {
                    if (factor.id !== enrollment.id) await supabase.auth.mfa.unenroll({ factorId: factor.id });
                }
            }
            notify(replacing ? 'app.mfa.changed' : 'app.mfa.enabled', { type: 'success' });
            onComplete();
        } catch (error) {
            fail(error);
            setCode('');
            otpRef.current?.focus();
        } finally {
            setLoading(false);
        }
    };

    // The sixth digit sends the code (a short pause shows it typed first).
    useEffect(() => {
        if (code.length === OTP_LENGTH && activeStep === SCAN && enrollment) {
            const timer = setTimeout(() => void handleVerify(), 300);
            return () => clearTimeout(timer);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [code, activeStep, enrollment]);

    useEffect(() => {
        if (activeStep === SCAN) setTimeout(() => otpRef.current?.focus(), 50);
    }, [activeStep]);

    const answer = (hasApp: boolean) => {
        setSkipped(hasApp);
        if (hasApp) void handleEnroll();
        else setActiveStep(INSTALL);
    };

    const copyKey = async () => {
        if (!enrollment) return;
        try {
            await navigator.clipboard.writeText(enrollment.secret);
            notify('app.mfa.copied', { type: 'info' });
        } catch {
            // clipboard refused: the key stays on screen to type
        }
    };

    return (
        <Box sx={{ width: '100%' }}>
            <Stack direction="row" alignItems="center" gap={1.25} sx={{ mb: 1 }}>
                <SecurityIcon color="primary" />
                <Typography variant="h6" component="h2" fontWeight={750}>
                    {translate(replacing ? 'app.mfa.change_title' : 'app.mfa.setup_title')}
                </Typography>
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {translate(replacing ? 'app.mfa.change_body' : 'app.mfa.setup_intro')}
            </Typography>

            <Stepper activeStep={activeStep} orientation="vertical">
                <Step>
                    <StepLabel>
                        <Typography fontWeight={650}>{translate(replacing ? 'app.mfa.step_have_new' : 'app.mfa.step_have')}</Typography>
                    </StepLabel>
                    <StepContent>
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.mfa.have_examples')}
                        </Typography>
                        {/* Side by side down to the narrowest phones: the names narrow instead. */}
                        <Stack direction="row" gap={1} sx={{ mt: 1.5, mb: 1 }}>
                            {APPS.map((app) => (
                                <Stack key={app.name} alignItems="center" gap={0.75} sx={{ flex: '0 1 120px', minWidth: 0 }}>
                                    <AppIcon size={56} />
                                    <Typography variant="caption" fontWeight={650} textAlign="center" sx={{ lineHeight: 1.3 }}>
                                        {app.name}
                                    </Typography>
                                </Stack>
                            ))}
                        </Stack>
                        <Typography variant="caption" component="p" color="text.secondary" sx={{ mb: 2 }}>
                            {translate('app.mfa.have_other')}
                        </Typography>
                        <Stack direction="row" gap={1} flexWrap="wrap">
                            {onCancel && (
                                <Button color="inherit" onClick={onCancel} disabled={loading}>
                                    {translate('ra.action.cancel')}
                                </Button>
                            )}
                            <Button variant="contained" onClick={() => answer(true)} disabled={loading} sx={{ borderRadius: '10px' }}>
                                {loading ? <CircularProgress size={22} color="inherit" /> : translate('app.mfa.have_yes')}
                            </Button>
                            <Button variant="outlined" onClick={() => answer(false)} disabled={loading} sx={{ borderRadius: '10px' }}>
                                {translate('app.mfa.have_no')}
                            </Button>
                        </Stack>
                    </StepContent>
                </Step>

                {/* Passed over after "yes": not ticked as done, and says why. */}
                <Step completed={skipped ? false : undefined}>
                    <StepLabel
                        optional={
                            skipped && activeStep === SCAN ? (
                                <Typography variant="caption" color="text.secondary">
                                    {translate('app.mfa.install_skipped')}
                                </Typography>
                            ) : undefined
                        }
                    >
                        <Typography fontWeight={650}>{translate('app.mfa.step_app')}</Typography>
                    </StepLabel>
                    <StepContent>
                        <Alert severity="info" icon={<InfoOutlinedIcon />} sx={{ mb: 2, borderRadius: 2 }}>
                            <AlertTitle sx={{ fontWeight: 700 }}>{translate('app.mfa.what_title')}</AlertTitle>
                            <Typography variant="body2">{translate('app.mfa.what_body')}</Typography>
                            <Typography variant="body2" fontWeight={700} sx={{ mt: 1.5, mb: 1 }}>
                                {translate('app.mfa.download')}
                            </Typography>
                            <Stack gap={2}>
                                {APPS.map((app) => (
                                    <Box key={app.name}>
                                        <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 1 }}>
                                            <AppIcon size={32} />
                                            <Typography fontWeight={800}>{app.name}</Typography>
                                        </Stack>
                                        <Stack direction="row" gap={3} flexWrap="wrap">
                                            <StoreLink href={app.ios} store={translate('app.mfa.app_store')} icon={<AppleIcon fontSize="inherit" />} />
                                            <StoreLink href={app.android} store={translate('app.mfa.play_store')} icon={<AndroidIcon fontSize="inherit" />} />
                                        </Stack>
                                    </Box>
                                ))}
                            </Stack>
                        </Alert>
                        <Stack direction="row" gap={1} flexWrap="wrap">
                            <Button color="inherit" onClick={() => setActiveStep(ASK)} disabled={loading}>
                                {translate('app.mfa.back')}
                            </Button>
                            <Button variant="contained" onClick={handleEnroll} disabled={loading} sx={{ borderRadius: '10px' }}>
                                {loading ? <CircularProgress size={22} color="inherit" /> : translate('app.mfa.have_app')}
                            </Button>
                        </Stack>
                    </StepContent>
                </Step>

                <Step>
                    <StepLabel>
                        <Typography fontWeight={650}>{translate('app.mfa.step_scan')}</Typography>
                    </StepLabel>
                    <StepContent>
                        {enrollment && (
                            <Stack gap={2}>
                                {phone && (
                                    <Button variant="outlined" href={enrollment.uri} startIcon={<OpenInNewRoundedIcon />} sx={{ alignSelf: 'flex-start' }}>
                                        {translate('app.mfa.open_app')}
                                    </Button>
                                )}
                                <Typography variant="body2" color="text.secondary">
                                    {translate(phone ? 'app.mfa.scan_body_phone' : 'app.mfa.scan_body')}
                                </Typography>
                                <Box
                                    sx={{
                                        p: 1.5,
                                        // The QR code must stay dark on light in every theme.
                                        bgcolor: '#ffffff',
                                        borderRadius: 2,
                                        alignSelf: 'flex-start',
                                        border: `1px solid ${tokens.divider}`,
                                        lineHeight: 0,
                                    }}
                                >
                                    <img src={enrollment.qr} alt={translate('app.mfa.qr_alt')} style={{ width: 184, height: 184, display: 'block' }} />
                                </Box>
                                <Box>
                                    <Typography variant="body2" color="text.secondary">
                                        {translate('app.mfa.manual')}
                                    </Typography>
                                    <Stack direction="row" alignItems="center" gap={1} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
                                        <Box
                                            component="code"
                                            sx={{
                                                px: 1.25,
                                                py: 0.5,
                                                borderRadius: 1.5,
                                                bgcolor: tokens.surfaceSunken,
                                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                                                fontSize: 14,
                                                letterSpacing: 0.5,
                                                wordBreak: 'break-all',
                                            }}
                                        >
                                            {enrollment.secret.match(/.{1,4}/g)?.join(' ')}
                                        </Box>
                                        <Button size="small" startIcon={<ContentCopyRoundedIcon />} onClick={copyKey}>
                                            {translate('app.mfa.copy_key')}
                                        </Button>
                                    </Stack>
                                    <Typography variant="caption" color="text.secondary">
                                        {translate('app.mfa.manual_hint')}
                                    </Typography>
                                </Box>

                                <Typography variant="body2" fontWeight={700}>
                                    {translate('app.mfa.enter_code')}
                                </Typography>
                                <OtpCodeField value={code} onChange={setCode} busy={loading} inputRef={otpRef} size="small" label={translate('app.mfa.code_label')} />

                                <Stack direction="row" gap={1} alignItems="center">
                                    <Button
                                        color="inherit"
                                        onClick={() => {
                                            setActiveStep(skipped ? ASK : INSTALL);
                                            setCode('');
                                        }}
                                        disabled={loading}
                                    >
                                        {translate('app.mfa.back')}
                                    </Button>
                                    <Button variant="contained" onClick={handleVerify} disabled={loading || code.length < OTP_LENGTH} sx={{ borderRadius: '10px' }}>
                                        {loading ? <CircularProgress size={22} color="inherit" /> : translate('app.mfa.verify')}
                                    </Button>
                                </Stack>
                            </Stack>
                        )}
                    </StepContent>
                </Step>
            </Stepper>
        </Box>
    );
};
