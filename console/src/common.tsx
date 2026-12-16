import { useState, type ReactNode } from 'react';
import {
    alpha,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
    Tooltip,
    Typography,
    type ButtonProps,
} from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import { useLocaleState, useLogoutIfAccessDenied, useNotify, useTranslate } from 'react-admin';
import { formatDate, formatDateTime } from '@app/lib/format';
import { useTemporaryPasswordLife } from '@app/members/temporaryPassword';
import { tokens } from '@app/theme';
import { callRpc } from './rpc';
import type { AccountSummary } from './types';

/**
 * A console query: every key starts with 'console', so one invalidation after
 * an action refreshes every list. A refused session (gone, no code, no longer
 * an operator) signs out, as react-admin does for its own queries.
 */
export const useConsoleQuery = <T,>(key: QueryKey, name: string, args?: Record<string, unknown>, enabled = true) => {
    const logoutIfAccessDenied = useLogoutIfAccessDenied();
    return useQuery({
        queryKey: ['console', ...key],
        queryFn: async () => {
            try {
                return await callRpc<T>(name, args);
            } catch (error) {
                await logoutIfAccessDenied(error);
                throw error;
            }
        },
        enabled,
    });
};

export const PageHeader = ({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) => (
    <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'flex-end' }} justifyContent="space-between" gap={2} sx={{ mb: 2.5 }}>
        <Box sx={{ minWidth: 0 }}>
            <Typography variant="h5" component="h1">
                {title}
            </Typography>
            {subtitle && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {subtitle}
                </Typography>
            )}
        </Box>
        {actions && (
            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ flexShrink: 0 }}>
                {actions}
            </Stack>
        )}
    </Stack>
);

/** Activée, configuration commencée, or to set up at the next sign-in. */
export const MfaChip = ({ account }: { account: Pick<AccountSummary, 'mfa_enabled' | 'mfa_pending'> }) => {
    const translate = useTranslate();
    if (account.mfa_enabled) return <Chip size="small" variant="outlined" color="success" label={translate('console.mfa.on')} />;
    if (account.mfa_pending)
        return <Chip size="small" variant="outlined" color="warning" label={translate('console.mfa.pending')} title={translate('console.mfa.pending_hint')} />;
    return <Chip size="small" variant="outlined" label={translate('console.mfa.off')} title={translate('console.mfa.off_hint')} />;
};

/** The password's state when it is worth a word: temporary, or not chosen yet. */
export const passwordNote = (account: Pick<AccountSummary, 'has_password' | 'temporary_password'>) =>
    !account.has_password ? 'console.password.none' : account.temporary_password ? 'console.password.temporary' : null;

export const useFormat = () => {
    const [locale] = useLocaleState();
    return {
        locale,
        date: (value?: string | null) => (value ? formatDate(value, locale) : ''),
        dateTime: (value?: string | null) => (value ? formatDateTime(value, locale) : ''),
    };
};

export const Loading = () => (
    <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
        <CircularProgress size={28} />
    </Box>
);

export const Empty = ({ children }: { children: ReactNode }) => (
    <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
        {children}
    </Typography>
);

/** A confirmation that says what will happen; the button names the action. */
export const ConfirmDialog = ({
    open,
    title,
    children,
    confirmLabel,
    color = 'primary',
    busy = false,
    disabled = false,
    onConfirm,
    onClose,
}: {
    open: boolean;
    title: ReactNode;
    children: ReactNode;
    confirmLabel: ReactNode;
    color?: ButtonProps['color'];
    busy?: boolean;
    disabled?: boolean;
    onConfirm: () => void;
    onClose: () => void;
}) => {
    const translate = useTranslate();
    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth onClick={(event) => event.stopPropagation()}>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent>
                <Stack gap={1.5}>{children}</Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button color="inherit" onClick={onClose} disabled={busy}>
                    {translate('ra.action.cancel')}
                </Button>
                <Button variant="contained" color={color} onClick={onConfirm} disabled={busy || disabled}>
                    {busy ? <CircularProgress size={22} color="inherit" /> : confirmLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/** A temporary password, large enough to read out, with copy and "another one", and how long it works. */
export const PasswordBox = ({ value, onRegenerate }: { value: string; onRegenerate?: () => void }) => {
    const translate = useTranslate();
    const life = useTemporaryPasswordLife();
    const notify = useNotify();
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            notify('console.password.copy_failed', { type: 'warning' });
        }
    };
    return (
        <Stack gap={0.75}>
            <Stack
                direction="row"
                alignItems="center"
                gap={1}
                sx={{ px: 2, py: 1.25, borderRadius: 2, bgcolor: tokens.surfaceSunken, border: `1px solid ${tokens.border}` }}
            >
                <Typography sx={{ flex: 1, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 18, fontWeight: 600, letterSpacing: 0.5 }}>
                    {value}
                </Typography>
                <Tooltip title={translate(copied ? 'app.members.copied' : 'app.members.copy')}>
                    <IconButton onClick={copy} aria-label={translate('app.members.copy')}>
                        <ContentCopyRoundedIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
                {onRegenerate && (
                    <Tooltip title={translate('app.members.regenerate')}>
                        <IconButton onClick={onRegenerate} aria-label={translate('app.members.regenerate')}>
                            <RefreshRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                )}
            </Stack>
            <Typography variant="caption" color="text.secondary">
                {life}
            </Typography>
        </Stack>
    );
};

/** A soft panel that sets a warning or a note apart from the text around it. */
export const Note = ({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' }) => (
    <Box
        sx={(theme) => {
            const color = tone === 'warning' ? theme.palette.warning.main : theme.palette.primary.main;
            return { px: 1.75, py: 1.25, borderRadius: 2, fontSize: 14, bgcolor: alpha(color, 0.08), border: `1px solid ${alpha(color, 0.28)}` };
        }}
    >
        {children}
    </Box>
);
