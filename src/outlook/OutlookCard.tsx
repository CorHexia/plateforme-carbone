import { useEffect, useRef, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Radio,
    RadioGroup,
    Stack,
    Typography,
} from '@mui/material';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import LinkOffRoundedIcon from '@mui/icons-material/LinkOffRounded';
import RestoreRoundedIcon from '@mui/icons-material/RestoreRounded';
import SyncRoundedIcon from '@mui/icons-material/SyncRounded';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocaleState, useNotify, useTranslate } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { formatDateTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import { useOrgList } from '../orgLists/orgLists';
import { callRpc } from '../providers/dataProvider';
import { takeOutlookLanding } from './landing';

type MyLink = {
    enabled: boolean;
    details: 'full' | 'few';
    allowed: boolean;
    link: null | {
        id: string;
        status: 'active' | 'reconnect' | 'closing';
        account_email: string | null;
        excluded_types: string[];
        last_sync_at: string | null;
        last_error: string | null;
        copies: number;
        /** Copies the person deleted in Outlook: no longer sent there until put back. */
        withdrawn?: number;
        pending: number;
    };
};

const KEY = ['outlook', 'my-link'];
const KNOWN_ERRORS = ['OUTLOOK_DISABLED', 'OUTLOOK_NOT_CONFIGURED', 'OUTLOOK_NOT_ALLOWED', 'OUTLOOK_STATE_INVALID', 'OUTLOOK_CONSENT_REFUSED', 'MFA_REQUIRED'];

/** The function outlook-connect, on the platform's own server. Throws the code it answers with. */
const connect = async <T,>(body: Record<string, unknown>): Promise<T> => {
    const { data, error } = await supabase.functions.invoke('outlook-connect', { body });
    if (error) {
        let code = 'OUTLOOK_FAILED';
        try {
            const answer = (await (error as { context?: Response }).context?.json()) as { error?: string; message?: string };
            code = answer.error === 'OUTLOOK_FAILED' || !answer.error ? code : answer.error;
            if (answer.message && /MFA_REQUIRED|OUTLOOK_[A-Z_]+/.test(answer.message)) code = answer.message.match(/MFA_REQUIRED|OUTLOOK_[A-Z_]+/)![0];
        } catch {
            // no JSON body: the general message
        }
        throw new Error(code);
    }
    return data as T;
};

const errorKey = (error: unknown) => {
    const code = error instanceof Error ? error.message : String(error);
    const known = KNOWN_ERRORS.find((item) => code.includes(item));
    return `app.outlook.errors.${known ?? 'OUTLOOK_FAILED'}`;
};

/**
 * Paramètres → Mon compte: the person's own Outlook calendar (docs/outlook-sync.md). Shown only
 * when an operator has switched the sync on, to members of the team. Linking opens Microsoft's
 * sign-in page; Microsoft sends the person back here (landing.ts), and the server finishes.
 */
export const OutlookCard = () => {
    const translate = useTranslate();
    const notify = useNotify();
    const [locale] = useLocaleState();
    const queryClient = useQueryClient();
    const types = useOrgList('event_types');
    const [busy, setBusy] = useState<'connect' | 'finish' | 'disconnect' | 'restore' | null>(null);
    const [asking, setAsking] = useState(false);
    const [removeCopies, setRemoveCopies] = useState(true);
    const landed = useRef(false);

    const { data } = useQuery({
        queryKey: KEY,
        queryFn: () => callRpc<MyLink>('outlook_my_link'),
        // While there is work left, the numbers move: read again every 15 seconds.
        refetchInterval: (query) => {
            const link = (query.state.data as MyLink | undefined)?.link;
            return link && (link.pending > 0 || link.status === 'closing') ? 15_000 : false;
        },
    });
    const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });

    // Back from Microsoft: finish linking (once, even when React runs this twice).
    useEffect(() => {
        if (landed.current) return;
        landed.current = true;
        const landing = takeOutlookLanding();
        if (!landing) return;
        if (landing.error || !landing.code) {
            notify(landing.error === 'access_denied' ? 'app.outlook.errors.access_denied' : 'app.outlook.errors.OUTLOOK_CONSENT_REFUSED', { type: 'warning' });
            return;
        }
        setBusy('finish');
        connect<{ account_email: string | null }>({ action: 'finish', code: landing.code, state: landing.state })
            .then((result) => notify('app.outlook.connected', { type: 'success', messageArgs: { account: result.account_email ?? '' } }))
            .catch((error) => notify(errorKey(error), { type: 'error' }))
            .finally(() => {
                setBusy(null);
                void refresh();
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (!data?.enabled || !data.allowed) return null;
    const link = data.link;

    const startLinking = async () => {
        setBusy('connect');
        try {
            const { url } = await connect<{ url: string }>({ action: 'start' });
            window.location.assign(url);
        } catch (error) {
            notify(errorKey(error), { type: 'error' });
            setBusy(null);
        }
    };

    const disconnect = async () => {
        setBusy('disconnect');
        try {
            const result = await callRpc<{ closing: boolean }>('outlook_disconnect', { p_remove_copies: removeCopies });
            notify(result.closing ? 'app.outlook.removing' : 'app.outlook.disconnected', { type: 'info' });
            setAsking(false);
        } catch (error) {
            notify(errorKey(error), { type: 'error' });
        } finally {
            setBusy(null);
            void refresh();
        }
    };

    const restoreWithdrawn = async () => {
        setBusy('restore');
        try {
            const count = await callRpc<number>('outlook_restore_withdrawn');
            notify('app.outlook.restored', { type: 'info', messageArgs: { smart_count: count } });
        } catch (error) {
            notify(errorKey(error), { type: 'error' });
        } finally {
            setBusy(null);
            void refresh();
        }
    };

    const toggleType = async (code: string) => {
        if (!link) return;
        const excluded = link.excluded_types.includes(code) ? link.excluded_types.filter((item) => item !== code) : [...link.excluded_types, code];
        queryClient.setQueryData<MyLink>(KEY, { ...data, link: { ...link, excluded_types: excluded } });
        const { error } = await supabase.from('outlook_links').update({ excluded_types: excluded }).eq('id', link.id);
        if (error) notify(errorKey(error), { type: 'error' });
        void refresh();
    };

    const shownTypes = types.pickable(link?.excluded_types ?? []);

    return (
        <SectionCard
            title="app.outlook.card_title"
            icon={
                <Box sx={{ display: 'flex', color: 'text.secondary' }}>
                    <CalendarMonthOutlinedIcon />
                </Box>
            }
            subtitle={translate('app.outlook.card_hint')}
        >
            <Stack gap={1.75}>
                {busy === 'finish' ? (
                    <Stack direction="row" gap={1.25} alignItems="center">
                        <CircularProgress size={18} />
                        <Typography variant="body2">{translate('app.outlook.connecting')}</Typography>
                    </Stack>
                ) : !link ? (
                    <>
                        <Typography variant="body2">{translate('app.outlook.intro')}</Typography>
                        {data.details === 'few' && (
                            <Typography variant="caption" color="text.secondary">
                                {translate('app.outlook.few_details')}
                            </Typography>
                        )}
                        <Box>
                            <Button variant="contained" startIcon={<CalendarMonthOutlinedIcon />} onClick={startLinking} disabled={busy !== null}>
                                {busy === 'connect' ? <CircularProgress size={22} color="inherit" /> : translate('app.outlook.connect')}
                            </Button>
                        </Box>
                    </>
                ) : (
                    <>
                        <Box>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                {link.account_email ? translate('app.outlook.connected_to', { account: link.account_email }) : translate('app.outlook.connected_unknown')}
                            </Typography>
                            {/* One line, whatever the state, so the card does not jump. */}
                            <Typography variant="body2" color="text.secondary">
                                {link.status === 'closing'
                                    ? translate('app.outlook.closing', { smart_count: link.pending })
                                    : link.status === 'reconnect'
                                      ? translate('app.outlook.paused')
                                      : link.pending > 0
                                        ? translate('app.outlook.pending', { smart_count: link.pending })
                                        : link.last_sync_at
                                          ? translate('app.outlook.last_sync', { date: formatDateTime(link.last_sync_at, locale) })
                                          : translate('app.outlook.never_synced')}
                            </Typography>
                        </Box>

                        {link.status === 'reconnect' && <Alert severity="warning">{translate('app.outlook.reconnect_needed')}</Alert>}
                        {link.status === 'active' && link.last_error && (
                            <Typography variant="caption" color="warning.main">
                                {translate('app.outlook.last_error', { error: link.last_error })}
                            </Typography>
                        )}

                        {link.status === 'active' && (link.withdrawn ?? 0) > 0 && (
                            <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                                <Typography variant="body2" color="text.secondary" sx={{ flex: '1 1 220px' }}>
                                    {translate('app.outlook.withdrawn', { smart_count: link.withdrawn ?? 0 })}
                                </Typography>
                                <Button size="small" startIcon={<RestoreRoundedIcon />} onClick={restoreWithdrawn} disabled={busy !== null}>
                                    {busy === 'restore' ? <CircularProgress size={18} color="inherit" /> : translate('app.outlook.restore')}
                                </Button>
                            </Stack>
                        )}

                        {link.status === 'active' && shownTypes.length > 0 && (
                            <Box>
                                <Typography variant="caption" component="div" sx={{ color: 'text.secondary', fontWeight: 600, mb: 0.75 }}>
                                    {translate('app.outlook.types_title')}
                                </Typography>
                                <Stack direction="row" gap={0.75} flexWrap="wrap">
                                    {shownTypes.map((code) => {
                                        const sent = !link.excluded_types.includes(code);
                                        const view = types.view(code);
                                        return (
                                            <Chip
                                                key={code}
                                                size="small"
                                                color={sent ? 'primary' : 'default'}
                                                variant={sent ? 'filled' : 'outlined'}
                                                icon={sent ? <CheckRoundedIcon /> : undefined}
                                                label={`${view.emoji} ${view.name}`}
                                                onClick={() => void toggleType(code)}
                                                aria-pressed={sent}
                                                aria-label={translate(sent ? 'app.outlook.type_sent' : 'app.outlook.type_kept_out', { name: view.name })}
                                            />
                                        );
                                    })}
                                </Stack>
                                <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75 }}>
                                    {translate('app.outlook.types_hint')}
                                </Typography>
                            </Box>
                        )}

                        {link.status !== 'closing' && (
                            <Stack direction="row" gap={1} flexWrap="wrap">
                                {link.status === 'reconnect' && (
                                    <Button variant="contained" startIcon={<SyncRoundedIcon />} onClick={startLinking} disabled={busy !== null}>
                                        {busy === 'connect' ? <CircularProgress size={22} color="inherit" /> : translate('app.outlook.reconnect')}
                                    </Button>
                                )}
                                <Button color="inherit" startIcon={<LinkOffRoundedIcon />} onClick={() => setAsking(true)} disabled={busy !== null}>
                                    {translate('app.outlook.disconnect')}
                                </Button>
                            </Stack>
                        )}
                    </>
                )}
            </Stack>

            <Dialog open={asking} onClose={busy ? undefined : () => setAsking(false)} maxWidth="sm" fullWidth>
                <DialogTitle>{translate('app.outlook.disconnect_title')}</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" sx={{ mb: 1.5 }}>
                        {translate('app.outlook.disconnect_question')}
                    </Typography>
                    <RadioGroup value={removeCopies ? 'remove' : 'keep'} onChange={(event) => setRemoveCopies(event.target.value === 'remove')}>
                        <FormControlLabel
                            value="remove"
                            control={<Radio />}
                            sx={{ alignItems: 'flex-start', mb: 1, '& .MuiRadio-root': { pt: 0.25 } }}
                            label={
                                <Box>
                                    <Typography variant="body2">{translate('app.outlook.remove_copies')}</Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        {translate('app.outlook.remove_copies_hint')}
                                    </Typography>
                                </Box>
                            }
                        />
                        <FormControlLabel
                            value="keep"
                            control={<Radio />}
                            sx={{ alignItems: 'flex-start', '& .MuiRadio-root': { pt: 0.25 } }}
                            label={
                                <Box>
                                    <Typography variant="body2">{translate('app.outlook.keep_copies')}</Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        {translate('app.outlook.keep_copies_hint')}
                                    </Typography>
                                </Box>
                            }
                        />
                    </RadioGroup>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button color="inherit" onClick={() => setAsking(false)} disabled={busy !== null}>
                        {translate('ra.action.cancel')}
                    </Button>
                    <Button variant="contained" color="error" onClick={disconnect} disabled={busy !== null}>
                        {busy === 'disconnect' ? <CircularProgress size={22} color="inherit" /> : translate('app.outlook.disconnect')}
                    </Button>
                </DialogActions>
            </Dialog>
        </SectionCard>
    );
};
