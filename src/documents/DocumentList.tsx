import { Box, Typography } from '@mui/material';
import { Pagination, useTranslate } from 'react-admin';
import { ListPage } from '../common/ListPage';
import { SectionCard } from '../common/SectionCard';
import { DocumentsIcon } from '../icons';
import { DocumentFilterBar } from './DocumentFilterBar';
import { DocumentsView } from './DocumentsGrid';
import { UploadDocumentsButton } from './UploadDocumentsButton';

/** Nothing yet: what the page is for, and the way to add the first documents. */
const NoDocuments = () => {
    const translate = useTranslate();
    return (
        <SectionCard title="app.documents.library" icon={<DocumentsIcon />} action={<UploadDocumentsButton />} sx={{ width: '100%' }}>
            <Box sx={{ py: 5, textAlign: 'center' }}>
                <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                    🗂️
                </Typography>
                <Typography variant="body2" sx={{ mt: 1, fontWeight: 600 }}>
                    {translate('app.documents.empty')}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 460, mx: 'auto' }}>
                    {translate('app.documents.empty_hint')}
                </Typography>
            </Box>
        </SectionCard>
    );
};

/**
 * Every document the user can see: the producers' and farms', those of
 * projects, partners and external parties, and the organization's own
 * (linked to nothing).
 * Any document can be added here, with optional links.
 */
export const DocumentList = () => {
    const translate = useTranslate();
    return (
        <ListPage
            // The library's files (Bibliothèque) are its entries' own: they are read there, not filed with the documents.
            filter={{ 'library_entry_id@is': 'null' }}
            sort={{ field: 'created_at', order: 'DESC' }}
            perPage={25}
            actions={false}
            component="div"
            pagination={false}
            empty={<NoDocuments />}
            title="app.menu.documents"
        >
            <SectionCard
                title="app.documents.library"
                icon={<DocumentsIcon />}
                subtitle={translate('app.documents.library_hint')}
                action={<UploadDocumentsButton />}
            >
                <DocumentFilterBar showLinks />
                <DocumentsView showProducer showFarm showProject showPartner showExternalParty />
                <Pagination rowsPerPageOptions={[25, 50, 100]} />
            </SectionCard>
        </ListPage>
    );
};
