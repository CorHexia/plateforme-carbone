import { useState, type ReactElement } from 'react';
import { alpha, Alert, Box, Button, ButtonBase, Card, CardContent, Chip, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import NotificationsOffOutlinedIcon from '@mui/icons-material/NotificationsOffOutlined';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import { useQueryClient } from '@tanstack/react-query';
import { Title, useNotify, useTranslate } from 'react-admin';
import { UpdateBannerView } from '@app/common/newBuild';
import { ConfirmDialog, Loading, Note, PageHeader, useConsoleQuery, useFormat } from '../common';
import { callRpc, errorKey } from '../rpc';
import type { Release, ReleaseMode } from '../types';

const MODES: { mode: ReleaseMode; icon: ReactElement }[] = [
    { mode: 'silent', icon: <NotificationsOffOutlinedIcon /> },
    { mode: 'notify', icon: <CampaignOutlinedIcon /> },
    { mode: 'force', icon: <RestartAltRoundedIcon /> },
];
const MESSAGE_MAX = 300;

/** One of the three choices: what it does in a sentence, and whether it is the one in force. */
const ModeTile = ({ mode, icon, selected, current, onSelect }: { mode: ReleaseMode; icon: ReactElement; selected: boolean; current: boolean; onSelect: () => void }) => {
    const translate = useTranslate();
    return (
        <ButtonBase
            role="radio"
            aria-checked={selected}
            data-mode={mode}
            onClick={onSelect}
            sx={(theme) => ({
                // Top-aligned, whatever the height the longest text gives the row.
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-start',
                alignItems: 'stretch',
                textAlign: 'left',
                p: 2,
                borderRadius: 2,
                // The same border width either way, so choosing moves nothing.
                border: `2px solid ${selected ? theme.palette.primary.main : theme.palette.divider}`,
                bgcolor: selected ? alpha(theme.palette.primary.main, 0.06) : 'transparent',
                '&.Mui-focusVisible': { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 2 },
            })}
        >
            <Stack direction="row" alignItems="center" gap={1} sx={{ minHeight: 28 }}>
                <Box sx={{ display: 'flex', color: selected ? 'primary.main' : 'text.secondary' }}>{icon}</Box>
                <Typography sx={{ fontWeight: 700, flex: 1, minWidth: 0 }}>{translate(`console.release.mode.${mode}`)}</Typography>
                {current && <Chip size="small" color="success" variant="outlined" label={translate('console.release.current')} />}
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {translate(`console.release.help.${mode}`)}
            </Typography>
        </ButtonBase>
    );
};

/**
 * What the platform's pages left open do when a newer version is online
 * (private.app_release, migration 20261209120000; src/common/newBuild.tsx
 * does it). Chosen here, applied by open pages within two minutes.
 */
export const ReleasePage = () => {
    const translate = useTranslate();
    const notify = useNotify();
    const format = useFormat();
    const queryClient = useQueryClient();
    const { data, error, isPending } = useConsoleQuery<Release>(['release'], 'app_release');
    // What the operator is choosing; null until they touch it (then the saved values show).
    const [mode, setMode] = useState<ReleaseMode | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);

    if (error) return <Alert severity="error">{translate(errorKey(error), { _: (error as Error).message })}</Alert>;
    if (isPending) return <Loading />;

    const chosen = mode ?? data.mode;
    const text = message ?? data.message ?? '';
    const sentMessage = chosen === 'silent' ? null : text.trim() || null;
    const changed = chosen !== data.mode || sentMessage !== (data.message ?? null);

    const save = async () => {
        setBusy(true);
        try {
            await callRpc<Release>('operator_set_app_release', { p_mode: chosen, p_message: sentMessage });
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            setMode(null);
            setMessage(null);
            setConfirming(false);
            notify('console.release.saved', { type: 'success' });
        } catch (failure) {
            notify(translate(errorKey(failure), { _: (failure as Error).message }), { type: 'error' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <Title title={translate('console.release.title')} />
            <PageHeader title={translate('console.release.title')} subtitle={translate('console.release.subtitle')} />
            <Card sx={{ maxWidth: 1080 }}>
                <CardContent>
                    <Stack gap={2.5}>
                        <Typography variant="body2" color="text.secondary">
                            {translate('console.release.current_label')} <strong>{translate(`console.release.mode.${data.mode}`)}</strong>{' '}
                            {translate('console.release.since', { date: format.dateTime(data.updated_at) })}
                        </Typography>

                        <Box role="radiogroup" sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' } }}>
                            {MODES.map(({ mode: option, icon }) => (
                                <ModeTile key={option} mode={option} icon={icon} selected={chosen === option} current={data.mode === option} onSelect={() => setMode(option)} />
                            ))}
                        </Box>

                        <TextField
                            label={translate('console.release.message')}
                            placeholder={translate('console.release.message_placeholder')}
                            value={chosen === 'silent' ? '' : text}
                            onChange={(event) => setMessage(event.target.value)}
                            disabled={chosen === 'silent' || busy}
                            inputProps={{ maxLength: MESSAGE_MAX }}
                            helperText={
                                chosen === 'silent'
                                    ? translate('console.release.message_silent')
                                    : `${translate('console.release.message_help')} ${text.length}/${MESSAGE_MAX}`
                            }
                            fullWidth
                        />

                        <Box>
                            <Typography variant="overline" color="text.secondary">
                                {translate('console.release.preview')}
                            </Typography>
                            {/* Always the same room, with a banner or without. */}
                            <Box sx={{ minHeight: 84, display: 'flex', alignItems: 'center' }}>
                                {chosen === 'silent' ? (
                                    <Box
                                        sx={{
                                            width: '100%',
                                            maxWidth: 640,
                                            minHeight: 64,
                                            display: 'grid',
                                            placeItems: 'center',
                                            border: 1,
                                            borderStyle: 'dashed',
                                            borderColor: 'divider',
                                            borderRadius: 1,
                                            px: 2,
                                        }}
                                    >
                                        <Typography variant="body2" color="text.secondary">
                                            {translate('console.release.no_banner')}
                                        </Typography>
                                    </Box>
                                ) : (
                                    <UpdateBannerView
                                        mode={chosen}
                                        message={sentMessage}
                                        detail={translate('app.update.reloading_in', { smart_count: 10 })}
                                    />
                                )}
                            </Box>
                        </Box>

                        <Note>{translate('console.release.note')}</Note>

                        <Stack direction="row" justifyContent="flex-end">
                            <Button variant="contained" disabled={!changed || busy} onClick={() => (chosen === 'force' ? setConfirming(true) : void save())}>
                                {busy && !confirming ? <CircularProgress size={22} color="inherit" /> : translate('console.release.apply')}
                            </Button>
                        </Stack>
                    </Stack>
                </CardContent>
            </Card>

            <ConfirmDialog
                open={confirming}
                title={translate('console.release.confirm_title')}
                confirmLabel={translate('console.release.confirm')}
                color="warning"
                busy={busy}
                onConfirm={() => void save()}
                onClose={() => setConfirming(false)}
            >
                <Typography>{translate('console.release.confirm_body')}</Typography>
                <Note tone="warning">{translate('console.release.confirm_hint')}</Note>
            </ConfirmDialog>
        </>
    );
};
