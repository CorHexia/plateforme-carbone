import { Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTranslate } from 'react-admin';
import { durationLabel } from '@app/auth/session';
import { Empty, useFormat } from '../common';
import type { LogEntry } from '../types';

type Translate = ReturnType<typeof useTranslate>;

const pair = (value: unknown): [string, string] | null =>
    Array.isArray(value) && value.length === 2 && value[0] !== value[1] ? [String(value[0]), String(value[1])] : null;

/** The details worth a word: a new account, a role from → to, how many sessions ended… */
export const describeDetails = (entry: LogEntry, translate: Translate) => {
    const details = entry.details ?? {};
    const parts: string[] = [];
    if (details.created_account) parts.push(translate('console.journal.detail.new_account'));
    if (details.temporary_password) parts.push(translate('console.journal.detail.temporary'));
    if (entry.action === 'member.added' && typeof details.role === 'string') parts.push(translate(`app.role.${details.role}`));
    const role = pair(details.role);
    if (role) parts.push(translate('console.journal.detail.role', { from: translate(`app.role.${role[0]}`), to: translate(`app.role.${role[1]}`) }));
    const status = pair(details.status);
    if (status)
        parts.push(
            translate('console.journal.detail.status', { from: translate(`app.member_status.${status[0]}`), to: translate(`app.member_status.${status[1]}`) }),
        );
    const renamed = pair(details.name);
    if (renamed) parts.push(translate('console.journal.detail.renamed', { from: renamed[0], to: renamed[1] }));
    if (typeof details.removed_factors === 'number') parts.push(translate('console.journal.detail.factors', { smart_count: details.removed_factors }));
    if (typeof details.revoked_sessions === 'number') parts.push(translate('console.journal.detail.sessions', { smart_count: details.revoked_sessions }));
    if (entry.action === 'password.email' && typeof details.email === 'string') parts.push(translate('console.journal.detail.sent_to', { email: details.email }));
    const country = pair(details.country_code);
    if (country) parts.push(translate('console.journal.detail.country', { from: country[0], to: country[1] }));
    if (details.logo === 'changed') parts.push(translate('console.journal.detail.logo_changed'));
    if (details.logo === 'removed') parts.push(translate('console.journal.detail.logo_removed'));
    if (entry.action === 'setup.completed') {
        if (entry.organization_name) parts.push(entry.organization_name);
        if (details.logo === true) parts.push(translate('console.journal.detail.with_logo'));
        if (typeof details.second_factor_required === 'boolean')
            parts.push(translate(details.second_factor_required ? 'console.journal.detail.code_on' : 'console.journal.detail.code_off'));
    }
    if (entry.action === 'settings.updated') {
        const code = pair(details.second_factor_required);
        if (code) parts.push(translate(code[1] === 'true' ? 'console.journal.detail.code_on' : 'console.journal.detail.code_off'));
        const hours = pair(details.session_max_hours);
        if (hours)
            parts.push(
                translate('console.journal.detail.max_hours', {
                    from: durationLabel(Number(hours[0]) * 60, translate),
                    to: durationLabel(Number(hours[1]) * 60, translate),
                }),
            );
        const idle = pair(details.idle_minutes);
        if (idle)
            parts.push(
                translate('console.journal.detail.idle', { from: durationLabel(Number(idle[0]), translate), to: durationLabel(Number(idle[1]), translate) }),
            );
    }
    if (entry.action === 'release.updated') {
        const mode = Array.isArray(details.mode) && details.mode.length === 2 ? details.mode.map(String) : null;
        if (mode) parts.push(translate('console.journal.detail.mode', { from: translate(`console.release.mode.${mode[0]}`), to: translate(`console.release.mode.${mode[1]}`) }));
        if (typeof details.message === 'string') parts.push(translate('console.journal.detail.message', { message: details.message }));
    }
    return parts.join(' · ');
};

const wide = { display: { xs: 'none', md: 'table-cell' } } as const;

export const JournalTable = ({ entries, showAccount = true }: { entries: LogEntry[]; showAccount?: boolean }) => {
    const translate = useTranslate();
    const format = useFormat();
    if (entries.length === 0) return <Empty>{translate('console.journal.none')}</Empty>;
    return (
        <Table size="small" sx={{ tableLayout: 'fixed', '& td, & th': { px: 1.5, verticalAlign: 'top' } }}>
            <TableHead>
                <TableRow>
                    <TableCell sx={{ width: { xs: 110, sm: 200 } }}>{translate('console.journal.when')}</TableCell>
                    <TableCell>{translate('console.journal.what')}</TableCell>
                    {showAccount && <TableCell sx={wide}>{translate('console.journal.account')}</TableCell>}
                    <TableCell sx={wide}>{translate('console.journal.who')}</TableCell>
                </TableRow>
            </TableHead>
            <TableBody>
                {entries.map((entry) => {
                    const details = describeDetails(entry, translate);
                    return (
                        <TableRow key={entry.id}>
                            <TableCell>
                                <Typography variant="body2">{format.dateTime(entry.created_at)}</Typography>
                            </TableCell>
                            <TableCell sx={{ overflowWrap: 'anywhere' }}>
                                <Typography variant="body2" fontWeight={600}>
                                    {translate(`console.journal.action.${entry.action}`, { _: entry.action })}
                                </Typography>
                                {details && (
                                    <Typography variant="caption" color="text.secondary" component="div">
                                        {details}
                                    </Typography>
                                )}
                            </TableCell>
                            {showAccount && (
                                <TableCell sx={{ ...wide, overflowWrap: 'anywhere' }}>
                                    <Typography variant="body2">{entry.user_email ?? ''}</Typography>
                                </TableCell>
                            )}
                            <TableCell sx={{ ...wide, overflowWrap: 'anywhere' }}>
                                <Typography variant="body2" color="text.secondary">
                                    {entry.actor_email ?? ''}
                                </Typography>
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
};
