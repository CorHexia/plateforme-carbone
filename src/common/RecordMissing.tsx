import { Button, Card, Stack, Typography } from '@mui/material';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { Title, useLocaleState, useResourceContext, useShowContext, useTranslate } from 'react-admin';
import { Link } from 'react-router-dom';

// Where "back" leads from a record that cannot be shown: the list it belongs to (an estimate has none of its own: the farms').
const LISTS: Record<string, { to: string; label: string }> = {
    producers: { to: '/producers', label: 'app.menu.producers' },
    farms: { to: '/farms', label: 'app.menu.farms' },
    projects: { to: '/projects', label: 'app.menu.projects' },
    partners: { to: '/partners', label: 'app.menu.partners' },
    external_parties: { to: '/external_parties', label: 'app.menu.external_parties' },
    documents: { to: '/documents', label: 'app.menu.documents' },
    emission_estimates: { to: '/farms', label: 'app.menu.farms' },
};

/** "No such row" (deleted, or hidden from this account), or an id that is not one (a link cut short): the record is not there to read. */
const isMissing = (error: unknown) => {
    const { status, body } = (error ?? {}) as { status?: number; body?: { code?: string } };
    return status === 404 || body?.code === 'PGRST116' || body?.code === '22P02';
};

/**
 * In place of a record's page when its record cannot be read. Either it is
 * not there: deleted since the link was made (a notification, a bookmark,
 * "Revenir à…"), or not one this account may see (an advisor opening a
 * producer they do not follow); the page says so and leads back to the list.
 * Or the request itself failed (a weak signal on a farm): the page offers to
 * try again. The page used to stay blank for seconds, an estimate's for good.
 */
export const RecordMissing = () => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const resource = useResourceContext();
    const { error, refetch } = useShowContext();
    const missing = isMissing(error);
    const list = resource ? LISTS[resource] : undefined;
    const kind = missing ? 'missing' : 'unreadable';
    return (
        <Card sx={{ textAlign: 'center', py: 6, px: 2, mt: 1 }}>
            <Title title={`app.${kind}.title`} />
            <Typography sx={{ fontSize: 40, lineHeight: 1 }} aria-hidden>
                {missing ? '🔎' : '📡'}
            </Typography>
            <Typography variant="h6" component="h1" sx={{ mt: 1 }}>
                {translate(`app.${kind}.title`)}
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 1, mb: 3, maxWidth: 520, mx: 'auto' }}>
                {translate(`app.${kind}.body`)}
            </Typography>
            <Stack direction="row" gap={1.5} justifyContent="center" flexWrap="wrap">
                {!missing && (
                    <Button variant="contained" startIcon={<RefreshRoundedIcon />} onClick={() => refetch()}>
                        {translate('app.unreadable.retry')}
                    </Button>
                )}
                <Button component={Link} to={list?.to ?? '/'} variant={missing ? 'contained' : 'outlined'}>
                    {list ? translate('app.missing.back_list', { name: translate(list.label).toLocaleLowerCase(locale) }) : translate('app.missing.back_home')}
                </Button>
            </Stack>
        </Card>
    );
};

/**
 * What every record's page (`<Show>`) takes for a record that cannot be
 * read, spread on it: the page above in place of the record, and no toast or
 * jump to the list on top of it (react-admin's own answer): the page says it.
 */
export const whenUnreadable = { error: <RecordMissing />, queryOptions: { onError: () => undefined } };
