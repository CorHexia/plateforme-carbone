import { Alert, Card } from '@mui/material';
import { Title, useTranslate } from 'react-admin';
import { Loading, PageHeader, useConsoleQuery } from '../common';
import { errorKey } from '../rpc';
import type { LogEntry } from '../types';
import { JournalTable } from './JournalTable';

/** What operators did (private.operator_log, the last 200). */
export const JournalPage = () => {
    const translate = useTranslate();
    const { data, error, isPending } = useConsoleQuery<LogEntry[]>(['log', 'all'], 'operator_log', { p_limit: 200 });
    return (
        <>
            <Title title={translate('console.journal.title')} />
            <PageHeader title={translate('console.journal.title')} subtitle={translate('console.journal.subtitle')} />
            <Card>
                {error ? (
                    <Alert severity="error">{translate(errorKey(error), { _: (error as Error).message })}</Alert>
                ) : isPending ? (
                    <Loading />
                ) : (
                    <JournalTable entries={data} />
                )}
            </Card>
        </>
    );
};
