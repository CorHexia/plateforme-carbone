import { useState, type ReactNode } from 'react';
import { Alert, Box, Chip, Dialog, DialogContent, DialogTitle, IconButton, Stack, Tab, Tabs, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslate } from 'react-admin';
import { tokens } from '@app/theme';
import { Empty, Loading, MfaChip, passwordNote, useConsoleQuery, useFormat } from '../common';
import { errorKey } from '../rpc';
import type { AccountDetail } from '../types';
import { JournalTable } from '../journal/JournalTable';
import { AccountActionButtons, useAccountActions, type ActionTarget } from './actions';

/** One labelled line; every line of the window has the same shape. */
const Row = ({ label, children }: { label: ReactNode; children: ReactNode }) => (
    <Stack
        direction={{ xs: 'column', sm: 'row' }}
        gap={{ xs: 0.25, sm: 2 }}
        sx={{ py: 1.25, borderBottom: `1px solid ${tokens.divider}`, '&:last-of-type': { borderBottom: 0 } }}
    >
        <Typography variant="body2" color="text.secondary" sx={{ width: { sm: 200 }, flexShrink: 0 }}>
            {label}
        </Typography>
        <Box sx={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>{children}</Box>
    </Stack>
);

/** A short name for a browser's user agent: "Chrome · macOS". */
const device = (agent: string | null) => {
    if (!agent) return '';
    const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : '';
    const system = /iPhone|iPad/.test(agent)
        ? 'iOS'
        : /Android/.test(agent)
          ? 'Android'
          : /Mac OS X/.test(agent)
            ? 'macOS'
            : /Windows/.test(agent)
              ? 'Windows'
              : /Linux/.test(agent)
                ? 'Linux'
                : '';
    return [browser, system].filter(Boolean).join(' · ') || agent.slice(0, 60);
};

/**
 * One account, in a centred window: its security (authenticator, password,
 * sessions) with what can be done about it, its access to the platform, its journal.
 */
export const AccountDialog = ({ userId, onClose }: { userId: string; onClose: () => void }) => {
    const translate = useTranslate();
    const format = useFormat();
    const [tab, setTab] = useState(0);
    const actions = useAccountActions();
    const { data: account, error, isPending } = useConsoleQuery<AccountDetail>(['account', userId], 'operator_account', { p_user_id: userId });

    const target: ActionTarget | null = account
        ? {
              user_id: account.user_id,
              email: account.email,
              mfa_enabled: account.mfa_enabled,
              mfa_pending: account.mfa_pending,
              live_sessions: account.live_sessions,
          }
        : null;
    const note = account && passwordNote(account);
    const liveSessions = account?.sessions.filter((session) => !session.expired) ?? [];

    return (
        <Dialog open onClose={onClose} maxWidth="md" fullWidth scroll="paper" aria-labelledby="account-title">
            <DialogTitle id="account-title" sx={{ pr: 7 }}>
                <Typography variant="h6" component="span" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                    {account ? account.full_name || account.email : translate('ra.page.loading')}
                </Typography>
                {account?.full_name && (
                    <Typography variant="body2" color="text.secondary" component="span" sx={{ display: 'block' }}>
                        {account.email}
                    </Typography>
                )}
                <IconButton aria-label={translate('ra.action.close')} onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <Tabs value={tab} onChange={(_event, value) => setTab(value)} sx={{ px: 3, borderBottom: `1px solid ${tokens.divider}` }} variant="scrollable">
                <Tab label={translate('console.account.tab_security')} />
                <Tab label={translate('console.account.tab_access')} />
                <Tab label={translate('console.account.tab_journal')} />
            </Tabs>
            <DialogContent sx={{ minHeight: 360 }}>
                {error ? (
                    <Alert severity="error">{translate(errorKey(error), { _: (error as Error).message })}</Alert>
                ) : isPending || !account || !target ? (
                    <Loading />
                ) : tab === 0 ? (
                    <Stack gap={2.5}>
                        <Box>
                            <Row label={translate('console.account.mfa')}>
                                <Stack gap={0.5} alignItems="flex-start">
                                    <MfaChip account={account} />
                                    {account.factors.map((factor) => (
                                        <Typography key={factor.id} variant="body2" color="text.secondary">
                                            {translate('console.account.factor', {
                                                name: factor.friendly_name || translate('console.account.factor_unnamed'),
                                                date: format.date(factor.created_at),
                                            })}
                                            {factor.last_challenged_at && ` · ${translate('console.account.last_used', { date: format.dateTime(factor.last_challenged_at) })}`}
                                        </Typography>
                                    ))}
                                </Stack>
                            </Row>
                            <Row label={translate('console.account.password')}>
                                <Typography variant="body2" color={note ? 'warning.main' : 'text.primary'}>
                                    {translate(note ?? 'console.account.password_set')}
                                </Typography>
                            </Row>
                            <Row label={translate('console.account.sessions')}>
                                {liveSessions.length === 0 ? (
                                    <Typography variant="body2" color="text.secondary">
                                        {translate('console.account.sessions_none')}
                                    </Typography>
                                ) : (
                                    <Stack gap={0.25}>
                                        {liveSessions.map((session) => (
                                            <Typography key={session.id} variant="body2">
                                                {translate('console.account.session_line', { date: format.dateTime(session.created_at) })}
                                                {[device(session.user_agent), session.ip].filter(Boolean).map((part) => ` · ${part}`)}
                                            </Typography>
                                        ))}
                                    </Stack>
                                )}
                            </Row>
                            {account.banned_until && new Date(account.banned_until) > new Date() && (
                                <Row label={translate('console.account.sign_in')}>
                                    <Typography variant="body2" color="error.main">
                                        {translate(
                                            account.memberships.some((membership) => membership.status === 'active')
                                                ? 'console.account.blocked_by_hand'
                                                : 'console.account.blocked_no_access',
                                        )}
                                    </Typography>
                                </Row>
                            )}
                            <Row label={translate('console.account.last_sign_in')}>
                                <Typography variant="body2">
                                    {account.last_sign_in_at ? format.dateTime(account.last_sign_in_at) : translate('console.accounts.never')}
                                </Typography>
                            </Row>
                            <Row label={translate('console.account.created')}>
                                <Typography variant="body2">{format.date(account.created_at)}</Typography>
                            </Row>
                        </Box>
                        <Box>
                            <Typography variant="subtitle1" sx={{ mb: 1 }}>
                                {translate('console.account.what_to_do')}
                            </Typography>
                            <AccountActionButtons target={target} open={actions.open} kinds="account" />
                        </Box>
                    </Stack>
                ) : tab === 1 ? (
                    account.memberships.length === 0 ? (
                        <Empty>{translate(account.is_operator ? 'console.account.console_only' : 'console.account.no_memberships')}</Empty>
                    ) : (
                        <Box>
                            {account.memberships.map((membership) => (
                                <Row key={membership.membership_id} label={translate('console.account.platform_access')}>
                                    <Stack gap={1}>
                                        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                                            <Typography variant="body2" fontWeight={600}>
                                                {translate(`app.role.${membership.role}`)}
                                                {membership.partner_name && ` · ${membership.partner_name}`}
                                            </Typography>
                                            <Chip
                                                size="small"
                                                variant="outlined"
                                                color={membership.status === 'active' ? 'success' : 'default'}
                                                label={translate(`app.member_status.${membership.status}`)}
                                            />
                                        </Stack>
                                        <AccountActionButtons
                                            target={{ ...target, ...membership }}
                                            open={actions.open}
                                            kinds="membership"
                                        />
                                    </Stack>
                                </Row>
                            ))}
                        </Box>
                    )
                ) : (
                    <JournalTable entries={account.log} showAccount={false} />
                )}
            </DialogContent>
            {actions.dialog}
        </Dialog>
    );
};
