import { useState, type ReactElement } from 'react';
import { Alert, Button, Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import DevicesOtherOutlinedIcon from '@mui/icons-material/DevicesOtherOutlined';
import ForwardToInboxOutlinedIcon from '@mui/icons-material/ForwardToInboxOutlined';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import PersonOffOutlinedIcon from '@mui/icons-material/PersonOffOutlined';
import PhonelinkEraseOutlinedIcon from '@mui/icons-material/PhonelinkEraseOutlined';
import HowToRegOutlinedIcon from '@mui/icons-material/HowToRegOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { useGetIdentity, useNotify, useTranslate } from 'react-admin';
import { generateTemporaryPassword } from '@app/lib/passwords';
import { supabase } from '@app/lib/supabase';
import { ConfirmDialog, Note, PasswordBox } from '../common';
import { platformResetLink } from '../config';
import { callRpc, errorKey } from '../rpc';
import { TEAM_ROLES, type Role } from '../types';

export type ActionKind = 'mfa' | 'email' | 'temporary' | 'sessions' | 'role' | 'disable' | 'enable';

/** The account an action is about, and its access to the organization when it is about that. */
export type ActionTarget = {
    user_id: string;
    email: string;
    mfa_enabled: boolean;
    mfa_pending: boolean;
    live_sessions: number;
    membership_id?: string | null;
    role?: Role | null;
    status?: 'active' | 'disabled' | null;
};

// "Forgot password" e-mails ---------------------------------------------------------------------

/**
 * Supabase Auth's own "forgot password" e-mail, as if the person had asked on
 * the sign-in page: the link opens the platform's reset page. The database
 * never sees it, so the journal is written right after.
 */
export const sendPasswordEmail = async (userId: string, email: string) => {
    const redirectTo = platformResetLink();
    const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
    if (error) throw error;
    await callRpc('operator_password_email_sent', { p_user_id: userId, p_redirect_to: redirectTo ?? null });
};

export const emailErrorKey = (error: unknown) => {
    const { status, code } = (error ?? {}) as { status?: number; code?: string };
    if (status === 429 || code === 'over_email_send_rate_limit') return 'console.actions.email_rate_limited';
    if (code === 'email_address_not_authorized') return 'console.actions.email_not_authorized';
    return errorKey(error);
};

// The dialogs -----------------------------------------------------------------------------------------

const ActionDialog = ({ kind, target, onClose }: { kind: ActionKind; target: ActionTarget; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const queryClient = useQueryClient();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [password, setPassword] = useState(generateTemporaryPassword);
    const [saved, setSaved] = useState(false);
    const [role, setRole] = useState<Role>(target.role && target.role !== 'partner' ? target.role : 'viewer');

    const email = target.email;
    const roleLabel = translate(`app.role.${target.role ?? 'viewer'}`);

    /** The work, then its message (a key and its arguments), or null to keep the window open. */
    const run = async (work: () => Promise<[string, Record<string, unknown>?] | null>) => {
        setBusy(true);
        setError(null);
        try {
            const done = await work();
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            if (done) {
                notify(done[0], { type: 'success', messageArgs: done[1] });
                onClose();
            }
        } catch (caught) {
            setError(translate(kind === 'email' ? emailErrorKey(caught) : errorKey(caught), { _: (caught as Error)?.message }));
        } finally {
            setBusy(false);
        }
    };

    const membership = { p_user_id: target.user_id };
    const errorAlert = error && <Alert severity="error">{error}</Alert>;

    switch (kind) {
        case 'mfa':
            return (
                <ConfirmDialog
                    open
                    title={translate('console.actions.mfa_title', { email })}
                    confirmLabel={translate('console.actions.mfa')}
                    color="warning"
                    busy={busy}
                    onClose={onClose}
                    onConfirm={() =>
                        run(async () => {
                            const result = await callRpc<{ revoked_sessions: number }>('operator_reset_mfa', { p_user_id: target.user_id });
                            return ['console.actions.mfa_done', { email, sessions: result.revoked_sessions }];
                        })
                    }
                >
                    <Typography variant="body2">{translate('console.actions.mfa_body')}</Typography>
                    <Note tone="warning">{translate('console.actions.mfa_check')}</Note>
                    {errorAlert}
                </ConfirmDialog>
            );
        case 'email':
            return (
                <ConfirmDialog
                    open
                    title={translate('console.actions.email_title', { email })}
                    confirmLabel={translate('console.actions.email_send')}
                    busy={busy}
                    onClose={onClose}
                    onConfirm={() =>
                        run(async () => {
                            await sendPasswordEmail(target.user_id, email);
                            return ['console.actions.email_done', { email }];
                        })
                    }
                >
                    <Typography variant="body2">{translate('console.actions.email_body')}</Typography>
                    {errorAlert}
                </ConfirmDialog>
            );
        case 'temporary':
            return (
                <ConfirmDialog
                    open
                    title={translate('console.actions.temporary_title', { email })}
                    confirmLabel={saved ? translate('console.person.done') : translate('console.actions.temporary_save')}
                    busy={busy}
                    onClose={onClose}
                    onConfirm={() =>
                        saved
                            ? onClose()
                            : run(async () => {
                                  await callRpc('operator_set_temporary_password', { p_user_id: target.user_id, p_temporary_password: password });
                                  setSaved(true);
                                  return null;
                              })
                    }
                >
                    <Typography variant="body2">
                        {saved ? translate('console.actions.temporary_done', { email }) : translate('console.actions.temporary_body')}
                    </Typography>
                    <PasswordBox value={password} onRegenerate={saved ? undefined : () => setPassword(generateTemporaryPassword())} />
                    {errorAlert}
                </ConfirmDialog>
            );
        case 'sessions':
            return (
                <ConfirmDialog
                    open
                    title={translate('console.actions.sessions_title', { email })}
                    confirmLabel={translate('console.actions.sessions')}
                    color="warning"
                    busy={busy}
                    onClose={onClose}
                    onConfirm={() =>
                        run(async () => {
                            await callRpc('operator_end_sessions', { p_user_id: target.user_id });
                            return ['console.actions.sessions_done', { email }];
                        })
                    }
                >
                    <Typography variant="body2">{translate('console.actions.sessions_body')}</Typography>
                    {errorAlert}
                </ConfirmDialog>
            );
        case 'role':
            return (
                <ConfirmDialog
                    open
                    title={translate('console.actions.role_title', { email })}
                    confirmLabel={translate('console.actions.role_save')}
                    busy={busy}
                    disabled={role === target.role}
                    onClose={onClose}
                    onConfirm={() =>
                        run(async () => {
                            await callRpc('operator_update_member', { ...membership, p_role: role });
                            return ['console.actions.role_done'];
                        })
                    }
                >
                    <TextField select label={translate('console.person.role')} value={role} onChange={(event) => setRole(event.target.value as Role)} sx={{ mt: 1 }}>
                        {TEAM_ROLES.map((option) => (
                            <MenuItem key={option} value={option}>
                                {translate(`app.role.${option}`)}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Typography variant="caption" color="text.secondary">
                        {translate('app.members.role_hint')}
                    </Typography>
                    {errorAlert}
                </ConfirmDialog>
            );
        case 'disable':
        case 'enable':
            return (
                <ConfirmDialog
                    open
                    title={translate(`console.actions.${kind}_title`, { email })}
                    confirmLabel={translate(`console.actions.${kind}`)}
                    color={kind === 'disable' ? 'warning' : 'primary'}
                    busy={busy}
                    onClose={onClose}
                    onConfirm={() =>
                        run(async () => {
                            await callRpc('operator_update_member', { ...membership, p_status: kind === 'disable' ? 'disabled' : 'active' });
                            return [`console.actions.${kind}_done`, { email }];
                        })
                    }
                >
                    <Typography variant="body2">{translate(`console.actions.${kind}_body`, { role: roleLabel })}</Typography>
                    {errorAlert}
                </ConfirmDialog>
            );
    }
};

/** Opens the dialog of an action; render `dialog` once, anywhere under the caller. */
export const useAccountActions = () => {
    const [pending, setPending] = useState<{ kind: ActionKind; target: ActionTarget } | null>(null);
    return {
        open: (kind: ActionKind, target: ActionTarget) => setPending({ kind, target }),
        dialog: pending && <ActionDialog key={`${pending.kind}-${pending.target.user_id}`} {...pending} onClose={() => setPending(null)} />,
    };
};

// What can be done, and when ------------------------------------------------------------------

const ICONS: Record<ActionKind, ReactElement> = {
    mfa: <PhonelinkEraseOutlinedIcon fontSize="small" />,
    email: <ForwardToInboxOutlinedIcon fontSize="small" />,
    temporary: <KeyOutlinedIcon fontSize="small" />,
    sessions: <DevicesOtherOutlinedIcon fontSize="small" />,
    role: <ManageAccountsOutlinedIcon fontSize="small" />,
    disable: <PersonOffOutlinedIcon fontSize="small" />,
    enable: <HowToRegOutlinedIcon fontSize="small" />,
};

type Available = { kind: ActionKind; disabled: boolean; reason?: string };

/** The account's own actions, then the membership's when there is one. */
export const useAvailableActions = (target: ActionTarget) => {
    const translate = useTranslate();
    const { identity } = useGetIdentity();
    const own = identity?.id === target.user_id;
    const ownReason = translate('console.actions.own_account');
    const account: Available[] = [
        {
            kind: 'mfa',
            disabled: own || !(target.mfa_enabled || target.mfa_pending),
            reason: own ? ownReason : translate('console.actions.mfa_none'),
        },
        { kind: 'email', disabled: own, reason: ownReason },
        { kind: 'temporary', disabled: own, reason: ownReason },
        { kind: 'sessions', disabled: own || target.live_sessions === 0, reason: own ? ownReason : translate('console.actions.sessions_none') },
    ];
    const membership: Available[] = target.membership_id
        ? [
              { kind: 'role', disabled: target.role === 'partner', reason: translate('console.errors.partner_membership') },
              { kind: target.status === 'disabled' ? 'enable' : 'disable', disabled: false },
          ]
        : [];
    return { account, membership };
};

const actionLabel = (translate: ReturnType<typeof useTranslate>, kind: ActionKind) => translate(`console.actions.${kind}`);

/** The "⋮" of a table line: every action, named for what it does. */
export const AccountActionsMenu = ({ target, open, label }: { target: ActionTarget; open: (kind: ActionKind, target: ActionTarget) => void; label: string }) => {
    const translate = useTranslate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const { account, membership } = useAvailableActions(target);
    const item = ({ kind, disabled }: Available) => (
        <MenuItem
            key={kind}
            disabled={disabled}
            onClick={() => {
                setAnchor(null);
                open(kind, target);
            }}
        >
            <ListItemIcon>{ICONS[kind]}</ListItemIcon>
            <ListItemText>{actionLabel(translate, kind)}</ListItemText>
        </MenuItem>
    );
    return (
        <>
            {/* Not interactive: shown under the button, it would otherwise catch the next line's click. */}
            <Tooltip title={label} disableInteractive>
                <IconButton
                    aria-label={label}
                    onClick={(event) => {
                        event.stopPropagation();
                        setAnchor(event.currentTarget);
                    }}
                >
                    <MoreVertIcon />
                </IconButton>
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} onClick={(event) => event.stopPropagation()}>
                {account.map(item)}
                {membership.length > 0 && <Divider />}
                {membership.map(item)}
            </Menu>
        </>
    );
};

/** The same actions as buttons, with why one is unavailable (the account's window). */
export const AccountActionButtons = ({ target, open, kinds }: { target: ActionTarget; open: (kind: ActionKind, target: ActionTarget) => void; kinds: 'account' | 'membership' }) => {
    const translate = useTranslate();
    const available = useAvailableActions(target)[kinds];
    return (
        <Stack direction="row" gap={1} flexWrap="wrap">
            {available.map(({ kind, disabled, reason }) => (
                <Tooltip key={kind} title={disabled ? reason ?? '' : ''}>
                    <span>
                        <Button
                            size="small"
                            variant="outlined"
                            color={kind === 'mfa' || kind === 'disable' ? 'warning' : 'primary'}
                            startIcon={ICONS[kind]}
                            disabled={disabled}
                            onClick={() => open(kind, target)}
                        >
                            {actionLabel(translate, kind)}
                        </Button>
                    </span>
                </Tooltip>
            ))}
        </Stack>
    );
};
