import { useState, type MouseEvent } from 'react';
import {
    Badge,
    Box,
    Button,
    ButtonBase,
    Divider,
    IconButton,
    Popover,
    Stack,
    Tooltip,
    Typography,
} from '@mui/material';
import NotificationsNoneRoundedIcon from '@mui/icons-material/NotificationsNoneRounded';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useGetList, useLocaleState, useNotify, useTranslate, useUpdate, type RaRecord } from 'react-admin';
import { formatDateTime, timeAgo } from '../lib/format';
import { callRpc } from '../providers/dataProvider';
import { tokens } from '../theme';

type Notification = RaRecord & {
    kind: 'assigned_producer' | 'event_invitation' | 'document_added' | 'welcome' | 'document_shared' | 'project_joined' | 'outlook_reconnect' | 'outlook_refused' | 'outlook_conflict';
    data: Record<string, string | null>;
    link: string | null;
    read_at: string | null;
    created_at: string;
};

const KIND_EMOJI: Record<Notification['kind'], string> = {
    assigned_producer: '🧑‍🌾',
    event_invitation: '📅',
    document_added: '📄',
    welcome: '🌱',
    document_shared: '📎',
    project_joined: '🚩',
    outlook_reconnect: '🔌',
    outlook_refused: '↩️',
    outlook_conflict: '⚖️',
};

const POLL_MS = 60_000;

const NotificationText = ({ notification }: { notification: Notification }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const data = notification.data ?? {};
    const by = data.by || translate('app.notifications.someone');
    const detail =
        notification.kind === 'event_invitation' && data.starts_at ? formatDateTime(data.starts_at, locale) : null;
    return (
        <>
            <Typography variant="body2" sx={{ lineHeight: 1.4 }}>
                {translate(`app.notifications.kind.${notification.kind}`, { ...data, by, smart_count: Number(data.count ?? 1) })}
            </Typography>
            {detail && (
                <Typography variant="caption" color="text.secondary" component="p">
                    {detail}
                </Typography>
            )}
        </>
    );
};

/** The bell in the top bar: the latest notifications, unread ones first in weight. */
export const NotificationsBell = () => {
    const translate = useTranslate();
    const notify = useNotify();
    const navigate = useNavigate();
    const [locale] = useLocaleState();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [update] = useUpdate();
    const queryClient = useQueryClient();

    const { data: latest = [], refetch: refetchLatest } = useGetList<Notification>(
        'notifications',
        { pagination: { page: 1, perPage: 30 }, sort: { field: 'created_at', order: 'DESC' } },
        { refetchInterval: POLL_MS, refetchOnWindowFocus: true },
    );
    const { total: unread = 0, refetch: refetchUnread } = useGetList<Notification>(
        'notifications',
        { filter: { read_at: null }, pagination: { page: 1, perPage: 1 }, sort: { field: 'created_at', order: 'DESC' } },
        { refetchInterval: POLL_MS, refetchOnWindowFocus: true },
    );

    const refetch = () => {
        refetchLatest();
        refetchUnread();
    };

    const markRead = (notification: Notification) =>
        update(
            'notifications',
            { id: notification.id, data: { read_at: new Date().toISOString() }, previousData: notification },
            { onSuccess: refetch },
        );

    const open = (notification: Notification) => {
        if (!notification.read_at) markRead(notification);
        setAnchor(null);
        // A partner user's portal is read in one call: reload it, the new document or project is in it now.
        if (['document_shared', 'project_joined', 'event_invitation'].includes(notification.kind)) {
            queryClient.invalidateQueries({ queryKey: ['partner_portal'] });
        }
        if (notification.link) navigate(notification.link);
    };

    const markAll = async () => {
        try {
            await callRpc('mark_all_notifications_read');
            refetch();
        } catch {
            notify('ra.notification.http_error', { type: 'error' });
        }
    };

    return (
        <>
            <Tooltip title={translate('app.notifications.title')}>
                <IconButton
                    color="inherit"
                    aria-label={translate('app.notifications.open', { smart_count: unread })}
                    onClick={(event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget)}
                >
                    <Badge
                        badgeContent={unread}
                        max={99}
                        overlap="circular"
                        sx={{ '& .MuiBadge-badge': { bgcolor: '#f0a43a', color: '#1f2a1f', fontWeight: 800 } }}
                    >
                        <NotificationsNoneRoundedIcon />
                    </Badge>
                </IconButton>
            </Tooltip>
            <Popover
                open={Boolean(anchor)}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { width: 380, maxWidth: 'calc(100vw - 24px)', borderRadius: 3, mt: 1 } } }}
            >
                <Stack direction="row" alignItems="center" sx={{ px: 2, py: 1.5 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, flex: 1 }}>
                        {translate('app.notifications.title')}
                    </Typography>
                    <Button size="small" onClick={markAll} disabled={unread === 0}>
                        {translate('app.notifications.mark_all')}
                    </Button>
                </Stack>
                <Divider />
                {latest.length === 0 ? (
                    <Box sx={{ px: 3, py: 5, textAlign: 'center' }}>
                        <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                            🔔
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                            {translate('app.notifications.empty')}
                        </Typography>
                    </Box>
                ) : (
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0.75, maxHeight: 440, overflowY: 'auto' }}>
                        {latest.map((notification) => (
                            <Box component="li" key={notification.id}>
                                <ButtonBase
                                    onClick={() => open(notification)}
                                    sx={{
                                        width: '100%',
                                        textAlign: 'left',
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: 1.25,
                                        p: 1.25,
                                        borderRadius: 2,
                                        bgcolor: notification.read_at ? 'transparent' : tokens.surface,
                                        '&:hover': { bgcolor: tokens.surfaceSunken },
                                    }}
                                >
                                    <Box
                                        aria-hidden
                                        sx={{
                                            width: 36,
                                            height: 36,
                                            flexShrink: 0,
                                            borderRadius: '10px',
                                            display: 'grid',
                                            placeItems: 'center',
                                            fontSize: 18,
                                            bgcolor: 'background.paper',
                                            border: `1px solid ${tokens.divider}`,
                                        }}
                                    >
                                        {KIND_EMOJI[notification.kind] ?? '🔔'}
                                    </Box>
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <NotificationText notification={notification} />
                                        <Typography variant="caption" color="text.secondary">
                                            {timeAgo(notification.created_at, locale)}
                                        </Typography>
                                    </Box>
                                    {!notification.read_at && (
                                        <Box
                                            sx={{ width: 9, height: 9, mt: 0.75, borderRadius: '50%', bgcolor: 'primary.main', flexShrink: 0 }}
                                            aria-label={translate('app.notifications.unread')}
                                        />
                                    )}
                                </ButtonBase>
                            </Box>
                        ))}
                    </Box>
                )}
            </Popover>
        </>
    );
};
