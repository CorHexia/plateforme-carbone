import { useState } from 'react';
import { Box, Chip, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useGetIdentity, useTranslate } from 'react-admin';
import { MfaChip, passwordNote, useFormat } from '../common';
import type { AccountLine } from '../types';
import { AccountActionsMenu, useAccountActions } from './actions';
import { AccountDialog } from './AccountDialog';

// Narrow screens keep the person and the actions (the authenticator under the person on a phone); no sideways scroll.
const wide = { display: { xs: 'none', md: 'table-cell' } } as const;
const notPhone = { display: { xs: 'none', sm: 'table-cell' } } as const;
// Read by screen readers only (in px: MUI takes `width: 1` for 100 %).
const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', p: 0, m: '-1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 } as const;

/**
 * Accounts, one line each, with their role in the organization (none for the
 * console's own). A click opens the account; the "⋮" holds every action,
 * named for what it does.
 */
export const AccountsTable = ({ lines }: { lines: AccountLine[] }) => {
    const translate = useTranslate();
    const format = useFormat();
    const { identity } = useGetIdentity();
    const actions = useAccountActions();
    const [opened, setOpened] = useState<string | null>(null);

    return (
        <>
            <Table size="small" sx={{ tableLayout: 'fixed', '& td, & th': { px: 1.5 } }}>
                <TableHead>
                    <TableRow>
                        <TableCell>{translate('console.accounts.person')}</TableCell>
                        <TableCell sx={{ ...wide, width: 150 }}>{translate('console.accounts.role')}</TableCell>
                        <TableCell sx={{ ...notPhone, width: 190 }}>{translate('console.accounts.mfa')}</TableCell>
                        <TableCell sx={{ ...wide, width: 210 }}>{translate('console.accounts.last_sign_in')}</TableCell>
                        <TableCell sx={{ width: { xs: 52, sm: 64 } }} align="right">
                            <Box component="span" sx={visuallyHidden}>
                                {translate('console.accounts.actions')}
                            </Box>
                        </TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {lines.map((line) => {
                        const name = line.full_name || line.email;
                        const note = passwordNote(line);
                        return (
                            <TableRow
                                key={`${line.user_id}-${line.membership_id ?? 'none'}`}
                                hover
                                onClick={() => setOpened(line.user_id)}
                                sx={{ cursor: 'pointer', opacity: line.status === 'disabled' ? 0.6 : 1 }}
                            >
                                <TableCell sx={{ overflowWrap: 'anywhere' }}>
                                    <Stack direction="row" gap={0.75} alignItems="center" flexWrap="wrap">
                                        <Typography variant="body2" fontWeight={650}>
                                            {name}
                                        </Typography>
                                        {identity?.id === line.user_id && <Chip size="small" label={translate('console.accounts.you')} />}
                                        {line.is_operator && <Chip size="small" color="secondary" variant="outlined" label={translate('console.accounts.operator')} />}
                                        {line.status === 'disabled' && <Chip size="small" variant="outlined" label={translate('console.accounts.disabled')} />}
                                    </Stack>
                                    {line.full_name && (
                                        <Typography variant="caption" color="text.secondary" component="div">
                                            {line.email}
                                        </Typography>
                                    )}
                                    <Box sx={{ display: { xs: 'block', sm: 'none' }, mt: 0.5 }}>
                                        <MfaChip account={line} />
                                    </Box>
                                </TableCell>
                                <TableCell sx={wide}>
                                    {!line.role ? (
                                        <Typography variant="body2" color="text.secondary">
                                            {translate(line.is_operator ? 'console.accounts.console_only' : 'console.accounts.no_access')}
                                        </Typography>
                                    ) : (
                                        <>
                                            <Typography variant="body2">{translate(`app.role.${line.role}`)}</Typography>
                                            {line.partner_name && (
                                                <Typography variant="caption" color="text.secondary" component="div">
                                                    {line.partner_name}
                                                </Typography>
                                            )}
                                        </>
                                    )}
                                </TableCell>
                                <TableCell sx={notPhone}>
                                    <MfaChip account={line} />
                                </TableCell>
                                <TableCell sx={wide}>
                                    <Typography variant="body2" color={line.last_sign_in_at ? 'text.primary' : 'text.secondary'}>
                                        {line.last_sign_in_at ? format.dateTime(line.last_sign_in_at) : translate('console.accounts.never')}
                                    </Typography>
                                    {note && (
                                        <Typography variant="caption" color="warning.main" component="div">
                                            {translate(note)}
                                        </Typography>
                                    )}
                                </TableCell>
                                <TableCell align="right" onClick={(event) => event.stopPropagation()}>
                                    <AccountActionsMenu target={line} open={actions.open} label={translate('console.accounts.actions_for', { name })} />
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
            {actions.dialog}
            {opened && <AccountDialog userId={opened} onClose={() => setOpened(null)} />}
        </>
    );
};
