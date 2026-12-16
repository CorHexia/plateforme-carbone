import { Card, Stack, Typography } from '@mui/material';
import {
    CreateButton,
    DatagridConfigurable,
    ExportButton,
    Pagination,
    SelectColumnsButton,
    SimpleList,
    TextField,
    useRecordContext,
    useTranslate,
} from 'react-admin';
import { IconTool, NoMatch } from '../common/FilterBar';
import { ListPage } from '../common/ListPage';
import { KindField, StatusField } from '../common/fields';
import { CalendarDateField, LocalDateField } from '../common/localized';
import { useCompact } from '../compact/useCompact';
import { ProducerAvatar } from './ProducerAvatar';
import { ProducerFilterBar } from './ProducerFilters';

/** The picture (or initials) next to the name. */
const NameField = (_props: { source: string; label?: string }) => {
    const producer = useRecordContext();
    if (!producer) return null;
    return (
        <Stack direction="row" alignItems="center" gap={1.25}>
            <ProducerAvatar producer={producer as never} size={34} />
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {producer.display_name}
            </Typography>
        </Stack>
    );
};

// Shown only once a filter is on: without any, an empty list is the "no producer yet" page.
const noMatch = <NoMatch title="app.producer.no_match_title" body="app.producer.no_match_body" />;

/** On a phone: one line per producer instead of the table. */
const PhoneList = () => {
    const translate = useTranslate();
    return (
        <SimpleList
            linkType="show"
            empty={noMatch}
            leftAvatar={(producer) => <ProducerAvatar producer={producer as never} size={40} />}
            primaryText={(producer) => producer.display_name}
            secondaryText={(producer) => [translate(`app.status.${producer.status}`), producer.city].filter(Boolean).join(' · ')}
        />
    );
};

const ProducerTable = () => (
    <DatagridConfigurable rowClick="show" bulkActionButtons={false} omit={['reference', 'region', 'updated_at']} empty={noMatch}>
        <NameField source="display_name" />
        <TextField source="reference" />
        <KindField source="kind" />
        <StatusField source="status" />
        <TextField source="city" />
        <TextField source="region" />
        <CalendarDateField source="joined_on" />
        <LocalDateField source="created_at" />
        <LocalDateField source="updated_at" />
    </DatagridConfigurable>
);

export const ProducerList = () => {
    const translate = useTranslate();
    const phone = useCompact();
    return (
        // 25 a page, as the farms and the documents: react-admin's own 10 cut a list of 14 producers in two.
        <ListPage
            sort={{ field: 'display_name', order: 'ASC' }}
            perPage={25}
            pagination={<Pagination rowsPerPageOptions={[25, 50, 100]} />}
            actions={false}
            component="div"
        >
            <ProducerFilterBar
                action={<CreateButton variant="contained" />}
                tools={
                    !phone && (
                        <>
                            <IconTool title={translate('ra.action.select_columns')}>
                                <SelectColumnsButton />
                            </IconTool>
                            <IconTool title={translate('ra.action.export')}>
                                <ExportButton />
                            </IconTool>
                        </>
                    )
                }
            />
            <Card>{phone ? <PhoneList /> : <ProducerTable />}</Card>
        </ListPage>
    );
};
