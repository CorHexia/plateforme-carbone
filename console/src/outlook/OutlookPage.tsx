import { useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    FormControlLabel,
    MenuItem,
    Radio,
    RadioGroup,
    Stack,
    Switch,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import LinkOffRoundedIcon from '@mui/icons-material/LinkOffRounded';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Title, useNotify, useTranslate } from 'react-admin';
import { supabase } from '@app/lib/supabase';
import { ConfirmDialog, Empty, Loading, Note, PageHeader, useConsoleQuery, useFormat } from '../common';
import { callRpc, errorKey } from '../rpc';

type OutlookLink = {
    user_id: string;
    full_name: string | null;
    email: string;
    status: 'active' | 'reconnect' | 'closing';
    account_email: string | null;
    last_sync_at: string | null;
    last_error: string | null;
    copies: number;
    pending: number;
};

type OutlookSettings = {
    enabled: boolean;
    details: 'full' | 'few';
    time_zone: string;
    window_past_days: number;
    window_future_days: number;
    worker_seen: boolean;
    updated_at: string;
    links: OutlookLink[];
};

const TIME_ZONES = [
    'America/St_Johns',
    'America/Halifax',
    'America/Moncton',
    'America/Toronto',
    'America/Winnipeg',
    'America/Regina',
    'America/Edmonton',
    'America/Vancouver',
    'UTC',
];

/** What the server's function says of its secrets: which are missing, and the address to give Entra ID. */
const useServerConfig = () =>
    useQuery({
        queryKey: ['console', 'outlook', 'config'],
        queryFn: async () => {
            const { data, error } = await supabase.functions.invoke('outlook-connect', { body: { action: 'config' } });
            if (error) throw error;
            return data as { missing: string[]; redirect_uri: string | null };
        },
        retry: false,
    });

/**
 * The Outlook sync (docs/outlook-sync.md): off by default; on, each member of the team may link
 * their own Outlook calendar from the platform's Paramètres. Here: the switch, what is sent, the
 * organization's time zone, whether the server's secrets are set, and who has linked.
 */
export const OutlookPage = () => {
    const translate = useTranslate();
    const notify = useNotify();
    const format = useFormat();
    const queryClient = useQueryClient();
    const { data, error, isPending } = useConsoleQuery<OutlookSettings>(['outlook'], 'operator_outlook');
    const server = useServerConfig();
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [details, setDetails] = useState<'full' | 'few' | null>(null);
    const [timeZone, setTimeZone] = useState<string | null>(null);
    const [confirming, setConfirming] = useState<'off' | 'remove' | null>(null);
    const [busy, setBusy] = useState(false);

    if (error) return <Alert severity="error">{translate(errorKey(error), { _: (error as Error).message })}</Alert>;
    if (isPending) return <Loading />;

    const chosen = { enabled: enabled ?? data.enabled, details: details ?? data.details, timeZone: timeZone ?? data.time_zone };
    const changed = chosen.enabled !== data.enabled || chosen.details !== data.details || chosen.timeZone !== data.time_zone;
    const missing = server.data?.missing ?? [];
    // Switching on needs the secrets; switching off never waits for them.
    const blocked = chosen.enabled && !data.enabled && (server.isPending || server.isError || missing.length > 0);

    const run = async (action: () => Promise<unknown>, done: string) => {
        setBusy(true);
        try {
            await action();
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            setEnabled(null);
            setDetails(null);
            setTimeZone(null);
            setConfirming(null);
            notify(done, { type: 'success' });
        } catch (failure) {
            notify(translate(errorKey(failure), { _: (failure as Error).message }), { type: 'error' });
        } finally {
            setBusy(false);
        }
    };
    const save = () =>
        run(() => callRpc('operator_set_outlook', { p_enabled: chosen.enabled, p_details: chosen.details, p_time_zone: chosen.timeZone }), 'console.outlook.saved');
    const removeAll = () => run(() => callRpc('operator_outlook_remove_copies'), 'console.outlook.removing');

    return (
        <>
            <Title title={translate('console.outlook.title')} />
            <PageHeader title={translate('console.outlook.title')} subtitle={translate('console.outlook.subtitle')} />
            <Stack gap={2.5} sx={{ maxWidth: 1080 }}>
                <Card>
                    <CardContent>
                        <Stack gap={2.5}>
                            {/* Always the same line: checking, missing secrets, or ready. */}
                            {server.isPending ? (
                                <Note>{translate('console.outlook.checking')}</Note>
                            ) : server.isError ? (
                                <Note tone="warning">{translate('console.outlook.no_function')}</Note>
                            ) : missing.length > 0 ? (
                                <Note tone="warning">{translate('console.outlook.missing', { names: missing.join(', ') })}</Note>
                            ) : (
                                <Note>{translate('console.outlook.ready', { uri: server.data?.redirect_uri ?? '' })}</Note>
                            )}

                            <FormControlLabel
                                control={<Switch checked={chosen.enabled} onChange={(event) => setEnabled(event.target.checked)} disabled={busy} />}
                                label={
                                    <Box>
                                        <Typography sx={{ fontWeight: 600 }}>{translate('console.outlook.switch')}</Typography>
                                        <Typography variant="body2" color="text.secondary">
                                            {translate(chosen.enabled ? 'console.outlook.switch_on' : 'console.outlook.switch_off')}
                                        </Typography>
                                    </Box>
                                }
                                sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
                            />

                            <Box>
                                <Typography variant="overline" color="text.secondary">
                                    {translate('console.outlook.details')}
                                </Typography>
                                <RadioGroup value={chosen.details} onChange={(event) => setDetails(event.target.value as 'full' | 'few')}>
                                    {(['full', 'few'] as const).map((value) => (
                                        <FormControlLabel
                                            key={value}
                                            value={value}
                                            control={<Radio />}
                                            disabled={busy}
                                            sx={{ alignItems: 'flex-start', mb: 0.5, '& .MuiRadio-root': { pt: 0.25 } }}
                                            label={
                                                <Box>
                                                    <Typography variant="body2">{translate(`console.outlook.details_${value}`)}</Typography>
                                                    <Typography variant="caption" color="text.secondary">
                                                        {translate(`console.outlook.details_${value}_hint`)}
                                                    </Typography>
                                                </Box>
                                            }
                                        />
                                    ))}
                                </RadioGroup>
                            </Box>

                            <TextField
                                select
                                label={translate('console.outlook.time_zone')}
                                value={chosen.timeZone}
                                onChange={(event) => setTimeZone(event.target.value)}
                                helperText={translate('console.outlook.time_zone_help')}
                                disabled={busy}
                                sx={{ maxWidth: 360 }}
                            >
                                {TIME_ZONES.map((zone) => (
                                    <MenuItem key={zone} value={zone}>
                                        {translate(`console.outlook.zones.${zone.replace('/', '_')}`)}
                                    </MenuItem>
                                ))}
                            </TextField>

                            <Stack direction="row" justifyContent="flex-end" gap={1} flexWrap="wrap">
                                <Button
                                    variant="contained"
                                    disabled={!changed || busy || blocked}
                                    onClick={() => (data.enabled && !chosen.enabled ? setConfirming('off') : void save())}
                                >
                                    {busy && !confirming ? <CircularProgress size={22} color="inherit" /> : translate('console.outlook.apply')}
                                </Button>
                            </Stack>
                        </Stack>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent sx={{ pb: 1 }}>
                        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap">
                            <Typography variant="h6">{translate('console.outlook.links', { smart_count: data.links.length })}</Typography>
                            {data.links.length > 0 && (
                                <Button color="inherit" startIcon={<LinkOffRoundedIcon />} onClick={() => setConfirming('remove')} disabled={busy}>
                                    {translate('console.outlook.remove_all')}
                                </Button>
                            )}
                        </Stack>
                    </CardContent>
                    {data.links.length === 0 ? (
                        <Empty>{translate(data.enabled ? 'console.outlook.no_links' : 'console.outlook.no_links_off')}</Empty>
                    ) : (
                        <Box sx={{ overflowX: 'auto' }}>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{translate('console.outlook.col_person')}</TableCell>
                                        <TableCell>{translate('console.outlook.col_account')}</TableCell>
                                        <TableCell>{translate('console.outlook.col_status')}</TableCell>
                                        <TableCell>{translate('console.outlook.col_sync')}</TableCell>
                                        <TableCell align="right">{translate('console.outlook.col_copies')}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {data.links.map((link) => (
                                        <TableRow key={link.user_id}>
                                            <TableCell>
                                                <Typography variant="body2">{link.full_name || link.email}</Typography>
                                                {link.full_name && (
                                                    <Typography variant="caption" color="text.secondary">
                                                        {link.email}
                                                    </Typography>
                                                )}
                                            </TableCell>
                                            <TableCell>{link.account_email ?? '—'}</TableCell>
                                            <TableCell>
                                                <Chip
                                                    size="small"
                                                    variant="outlined"
                                                    color={link.status === 'active' ? 'success' : link.status === 'reconnect' ? 'warning' : 'default'}
                                                    label={translate(`console.outlook.status.${link.status}`)}
                                                />
                                                {link.last_error && (
                                                    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5, maxWidth: 320 }}>
                                                        {link.last_error}
                                                    </Typography>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                {link.last_sync_at ? format.dateTime(link.last_sync_at) : '—'}
                                                {link.pending > 0 && (
                                                    <Typography variant="caption" color="text.secondary" component="div">
                                                        {translate('console.outlook.pending', { smart_count: link.pending })}
                                                    </Typography>
                                                )}
                                            </TableCell>
                                            <TableCell align="right">{link.copies}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </Box>
                    )}
                </Card>
            </Stack>

            <ConfirmDialog
                open={confirming === 'off'}
                title={translate('console.outlook.off_title')}
                confirmLabel={translate('console.outlook.off_confirm')}
                color="warning"
                busy={busy}
                onConfirm={() => void save()}
                onClose={() => setConfirming(null)}
            >
                <Typography>{translate('console.outlook.off_body', { smart_count: data.links.length })}</Typography>
                {data.links.length > 0 && <Note tone="warning">{translate('console.outlook.off_hint')}</Note>}
            </ConfirmDialog>
            <ConfirmDialog
                open={confirming === 'remove'}
                title={translate('console.outlook.remove_title')}
                confirmLabel={translate('console.outlook.remove_all')}
                color="warning"
                busy={busy}
                onConfirm={() => void removeAll()}
                onClose={() => setConfirming(null)}
            >
                <Typography>{translate('console.outlook.remove_body')}</Typography>
            </ConfirmDialog>
        </>
    );
};
