import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, CardContent, Chip, CircularProgress, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { Title, useNotify, useTranslate } from 'react-admin';
import { durationLabel } from '@app/auth/session';
import { ConfirmDialog, Loading, Note, PageHeader, useConsoleQuery, useFormat } from '../common';
import { callRpc, errorKey } from '../rpc';
import type { AuthSettings } from '../types';

export const useAuthSettings = () => useConsoleQuery<AuthSettings>(['auth-settings'], 'operator_auth_settings');

/** The authenticator's code at sign-in, on or off, confirmed first: either way, open sessions are affected. */
const SecondFactorCard = ({ settings }: { settings: AuthSettings }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const queryClient = useQueryClient();
    const [asking, setAsking] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const on = settings.second_factor_required;

    const apply = async (required: boolean) => {
        setBusy(true);
        setError(null);
        try {
            await callRpc('operator_set_auth_settings', { p_second_factor_required: required });
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            notify(required ? 'console.security.code_on_done' : 'console.security.code_off_done', { type: 'success' });
            setAsking(null);
        } catch (caught) {
            setError(translate(errorKey(caught), { _: (caught as Error)?.message }));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card>
            <CardContent>
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={2}>
                    <Stack gap={0.5} sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle1">{translate('console.security.code_title')}</Typography>
                        <Typography variant="body2" color="text.secondary">
                            {translate(on ? 'console.security.code_on_hint' : 'console.security.code_off_hint')}
                        </Typography>
                    </Stack>
                    <Chip size="small" variant="outlined" color={on ? 'success' : 'warning'} label={translate(on ? 'console.security.on' : 'console.security.off')} />
                </Stack>
                <FormControlLabel
                    sx={{ mt: 1.5 }}
                    control={<Switch checked={on} onChange={(event) => setAsking(event.target.checked)} disabled={busy} />}
                    label={translate('console.security.code_switch')}
                />
                {settings.members_without_mfa > 0 && (
                    <Typography variant="body2" color={on ? 'warning.main' : 'text.secondary'} sx={{ mt: 0.5 }}>
                        {translate('console.security.without_mfa', { smart_count: settings.members_without_mfa })}
                    </Typography>
                )}
                {error && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {error}
                    </Alert>
                )}
            </CardContent>
            <ConfirmDialog
                open={asking !== null}
                title={translate(asking ? 'console.security.code_on_title' : 'console.security.code_off_title')}
                confirmLabel={translate(asking ? 'console.security.code_on' : 'console.security.code_off')}
                color={asking ? 'primary' : 'warning'}
                busy={busy}
                onClose={() => setAsking(null)}
                onConfirm={() => void apply(Boolean(asking))}
            >
                <Typography variant="body2">{translate(asking ? 'console.security.code_on_body' : 'console.security.code_off_body')}</Typography>
                {asking && settings.members_without_mfa > 0 && (
                    <Note tone="warning">{translate('console.security.code_on_setup', { smart_count: settings.members_without_mfa })}</Note>
                )}
            </ConfirmDialog>
        </Card>
    );
};

const asWhole = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN);

/** How long a session lasts, and how long it survives without activity. */
const SessionCard = ({ settings }: { settings: AuthSettings }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const queryClient = useQueryClient();
    const [hours, setHours] = useState(String(settings.session_max_hours));
    const [idle, setIdle] = useState(String(settings.idle_minutes));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        setHours(String(settings.session_max_hours));
        setIdle(String(settings.idle_minutes));
    }, [settings.session_max_hours, settings.idle_minutes]);

    const hoursValue = asWhole(hours);
    const idleValue = asWhole(idle);
    const hoursError = !(hoursValue >= 1 && hoursValue <= 168) ? translate('console.errors.invalid_session_length') : null;
    const idleError = !(idleValue >= 5 && idleValue <= 10080)
        ? translate('console.errors.invalid_idle_time')
        : !hoursError && idleValue > hoursValue * 60
          ? translate('console.errors.idle_over_session')
          : null;
    const changed = hoursValue !== settings.session_max_hours || idleValue !== settings.idle_minutes;

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || !changed || hoursError || idleError) return;
        setBusy(true);
        setError(null);
        try {
            await callRpc('operator_set_auth_settings', { p_session_max_hours: hoursValue, p_idle_minutes: idleValue });
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            notify('console.security.sessions_saved', { type: 'success' });
        } catch (caught) {
            setError(translate(errorKey(caught), { _: (caught as Error)?.message }));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card component="form" onSubmit={submit} noValidate>
            <CardContent>
                <Typography variant="subtitle1">{translate('console.security.sessions_title')}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {translate('console.security.sessions_hint')}
                </Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5}>
                    <TextField
                        label={translate('console.security.max_hours')}
                        value={hours}
                        onChange={(event) => setHours(event.target.value)}
                        inputProps={{ inputMode: 'numeric', 'aria-describedby': 'max-hours-help' }}
                        error={Boolean(hoursError)}
                        helperText={hoursError ?? (Number.isFinite(hoursValue) ? durationLabel(hoursValue * 60, translate) : ' ')}
                        FormHelperTextProps={{ id: 'max-hours-help' }}
                        sx={{ flex: 1 }}
                    />
                    <TextField
                        label={translate('console.security.idle_minutes')}
                        value={idle}
                        onChange={(event) => setIdle(event.target.value)}
                        inputProps={{ inputMode: 'numeric', 'aria-describedby': 'idle-help' }}
                        error={Boolean(idleError)}
                        helperText={idleError ?? (Number.isFinite(idleValue) ? durationLabel(idleValue, translate) : ' ')}
                        FormHelperTextProps={{ id: 'idle-help' }}
                        sx={{ flex: 1 }}
                    />
                </Stack>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                    {translate('console.security.sessions_note')}
                </Typography>
                {error && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {error}
                    </Alert>
                )}
                <Stack direction="row" justifyContent="flex-end" sx={{ mt: 1 }}>
                    <Button type="submit" variant="contained" disabled={busy || !changed || Boolean(hoursError || idleError)}>
                        {busy ? <CircularProgress size={22} color="inherit" /> : translate('console.security.save')}
                    </Button>
                </Stack>
            </CardContent>
        </Card>
    );
};

/** The platform's sign-in settings (private.auth_settings), for every account at once. */
export const SecurityPage = () => {
    const translate = useTranslate();
    const format = useFormat();
    const { data, error, isPending } = useAuthSettings();
    return (
        <>
            <Title title={translate('console.security.title')} />
            <PageHeader
                title={translate('console.security.title')}
                subtitle={
                    data
                        ? `${translate('console.security.subtitle')} ${translate('console.security.changed', { date: format.dateTime(data.updated_at) })}`
                        : translate('console.security.subtitle')
                }
            />
            {error ? (
                <Alert severity="error">{translate(errorKey(error), { _: (error as Error).message })}</Alert>
            ) : isPending ? (
                <Loading />
            ) : (
                <Stack gap={2} sx={{ maxWidth: 760 }}>
                    <SecondFactorCard settings={data} />
                    <SessionCard settings={data} />
                </Stack>
            )}
        </>
    );
};
