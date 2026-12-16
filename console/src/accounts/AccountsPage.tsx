import { useEffect, useState } from 'react';
import { Alert, Button, Card, InputAdornment, TextField, Typography } from '@mui/material';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import SearchIcon from '@mui/icons-material/Search';
import { Title, useTranslate } from 'react-admin';
import { Empty, Loading, PageHeader, useConsoleQuery } from '../common';
import { useOrganization } from '../organization/OrganizationPage';
import { errorKey } from '../rpc';
import type { AccountLine } from '../types';
import { AccountsTable } from './AccountsTable';
import { NewAccountDialog } from './NewAccountDialog';

/**
 * Every account of the platform: the place to start when someone calls ("I lost my phone"), and
 * where accounts are added. Right after the setup, it asks for the platform's first admin.
 */
export const AccountsPage = () => {
    const translate = useTranslate();
    const organization = useOrganization();
    const [adding, setAdding] = useState<'account' | 'first_admin' | null>(null);
    const [typed, setTyped] = useState('');
    const [search, setSearch] = useState('');
    useEffect(() => {
        const timer = setTimeout(() => setSearch(typed.trim()), 250);
        return () => clearTimeout(timer);
    }, [typed]);
    const { data, error, isPending } = useConsoleQuery<AccountLine[]>(['accounts', 'all', search], 'operator_accounts', { p_search: search || null });

    return (
        <>
            <Title title={translate('console.accounts.title')} />
            <PageHeader
                title={translate('console.accounts.title')}
                subtitle={translate('console.accounts.subtitle')}
                actions={
                    <Button variant="contained" startIcon={<PersonAddAlt1OutlinedIcon />} onClick={() => setAdding('account')}>
                        {translate('console.accounts.new')}
                    </Button>
                }
            />
            {organization.data?.admins === 0 && (
                <Alert
                    severity="info"
                    // On a phone the button goes under the text, which keeps the whole width.
                    sx={{
                        mb: 2,
                        flexWrap: { xs: 'wrap', sm: 'nowrap' },
                        '& .MuiAlert-message': { flex: { xs: '1 1 0', sm: '0 1 auto' }, minWidth: 0 },
                        '& .MuiAlert-action': { width: { xs: '100%', sm: 'auto' }, justifyContent: 'flex-end', pt: { xs: 0, sm: 0.5 } },
                    }}
                    action={
                        <Button color="inherit" size="small" onClick={() => setAdding('first_admin')} sx={{ whiteSpace: 'nowrap' }}>
                            {translate('console.accounts.first_admin_action')}
                        </Button>
                    }
                >
                    {translate('console.accounts.first_admin_notice')}
                </Alert>
            )}
            <TextField
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={translate('console.accounts.search')}
                inputProps={{ 'aria-label': translate('console.accounts.search') }}
                autoFocus
                sx={{ mb: 2, maxWidth: 480 }}
                InputProps={{
                    startAdornment: (
                        <InputAdornment position="start">
                            <SearchIcon fontSize="small" />
                        </InputAdornment>
                    ),
                }}
            />
            <Card>
                {error ? (
                    <Alert severity="error">{translate(errorKey(error), { _: (error as Error).message })}</Alert>
                ) : isPending ? (
                    <Loading />
                ) : data.length === 0 ? (
                    <Empty>{translate('console.accounts.none')}</Empty>
                ) : (
                    <>
                        <AccountsTable lines={data} />
                        {data.length >= 500 && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 2 }}>
                                {translate('console.accounts.limit')}
                            </Typography>
                        )}
                    </>
                )}
            </Card>
            {adding && <NewAccountDialog role={adding === 'first_admin' ? 'admin' : 'viewer'} firstAdmin={adding === 'first_admin'} onClose={() => setAdding(null)} />}
        </>
    );
};
