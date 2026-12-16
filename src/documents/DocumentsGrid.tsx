import type { ReactNode } from 'react';
import { Box, Card, CardActionArea, Stack, Typography } from '@mui/material';
import {
    Datagrid,
    Pagination,
    RecordContextProvider,
    ReferenceManyField,
    useGetList,
    useListContext,
    useLocaleState,
    useRecordContext,
    useTranslate,
} from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { PhoneList, PhoneRow } from '../common/DataTable';
import { CalendarDateField, LocalDateField } from '../common/localized';
import { SectionCard } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { DocumentsIcon } from '../icons';
import { formatBytes, formatCalendarDate, formatDate } from '../lib/format';
import { tokens } from '../theme';
import { SharedField, SharedMark } from '../sharing/SharedMark';
import { DocumentFilterBar, useDocumentsView } from './DocumentFilterBar';
import { DownloadIconButton } from './FileActions';
import {
    DocumentThumbnail,
    DocumentThumbnailField,
    FILE_KIND_COLORS,
    FileButtonsField,
    FileKindIcon,
    FileSizeField,
    TitleField,
    type DocumentRecord,
} from './fields';
import { LINK_KINDS, LinkItems, LinksCell, type LinkKind } from './links';
import { useSignedUrl } from './storage';
import { UploadDocumentsButton } from './UploadDocumentsButton';
import { OptionValue, useOrgList } from '../orgLists/orgLists';

const EmptyDocuments = () => {
    const translate = useTranslate();
    return (
        <Box sx={{ py: 5, textAlign: 'center' }}>
            <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                🗂️
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {translate('app.documents.empty')}
            </Typography>
        </Box>
    );
};

/** A document's category as the chip of its colour (sorted and titled by its source, in a table). */
const CategoryField = (_props: { source: string; label?: string }) => {
    const record = useRecordContext<DocumentRecord>();
    return <OptionValue list="document_categories" code={record?.category} />;
};

/**
 * Which links a list shows ("Lié à"): all of them on the Documents page; on
 * a producer's page not the producer, on a project's not the project…
 */
export type DocumentsViewProps = { showProducer?: boolean; showFarm?: boolean; showProject?: boolean; showPartner?: boolean; showExternalParty?: boolean };

const shownLinks = ({ showProducer, showFarm, showProject, showPartner, showExternalParty }: DocumentsViewProps): LinkKind[] => {
    const shown: Record<LinkKind, boolean | undefined> = {
        producer: showProducer,
        farm: showFarm,
        project: showProject,
        partner: showPartner,
        external_party: showExternalParty,
    };
    return LINK_KINDS.filter((kind) => shown[kind]);
};

/** What a document is about, as one column (sorted by nothing: it holds several links). */
const LinksField = ({ kinds }: { kinds: LinkKind[]; label?: string; sortable?: boolean }) => {
    const record = useRecordContext<DocumentRecord>();
    return <LinksCell record={record} kinds={kinds} />;
};

/**
 * The table fits the room it is given, never the page's width: the title
 * takes what the other columns leave (cut short, whole on hover), and a
 * narrow room (a laptop with the menu open, a dialog) drops the size, then
 * the upload date, which the sort and the document's page still give.
 */
const TABLE_SX = {
    '& .MuiTableCell-root': { px: 1.25 },
    '& .MuiTableCell-root:first-of-type': { pl: 2 },
    '& .MuiTableCell-root:last-of-type': { pr: 2 },
    '& td.column-title': { width: '100%', maxWidth: 0, minWidth: 140 },
    // Dates, sizes and headers on one line: the title is the one that gives way.
    '& th, & td.column-document_date, & td.column-created_at, & td.column-size_bytes': { whiteSpace: 'nowrap' },
    '@container (max-width: 1080px)': { '& .column-size_bytes': { display: 'none' } },
    '@container (max-width: 980px)': { '& .column-created_at': { display: 'none' } },
};

export const DocumentsTable = (props: DocumentsViewProps) => {
    const kinds = shownLinks(props);
    return (
        <Box sx={{ containerType: 'inline-size' }}>
            <Datagrid rowClick="show" bulkActionButtons={false} empty={<EmptyDocuments />} resource="documents" sx={TABLE_SX}>
                <DocumentThumbnailField label="" />
                <TitleField source="title" />
                {kinds.length > 0 && <LinksField label="app.documents.links" sortable={false} kinds={kinds} />}
                <CategoryField source="category" />
                <SharedField label="app.sharing.column" />
                <CalendarDateField source="document_date" emptyText="—" />
                <FileSizeField source="size_bytes" />
                <LocalDateField source="created_at" />
                <FileButtonsField label="" />
            </Datagrid>
        </Box>
    );
};

const DocumentCard = ({ kinds }: { kinds: LinkKind[] }) => {
    const document = useRecordContext<DocumentRecord>();
    const categories = useOrgList('document_categories');
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    const { data: url } = useSignedUrl(document?.thumbnail_path);
    if (!document) return null;
    const color = FILE_KIND_COLORS[document.file_kind] ?? FILE_KIND_COLORS.other;
    return (
        <Card sx={{ height: '100%' }}>
            <CardActionArea onClick={() => navigate(`/documents/${document.id}/show`)} sx={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
                <Box sx={{ height: 128, bgcolor: `${color}12`, display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                    {url ? (
                        <Box component="img" src={url} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                        <FileKindIcon kind={document.file_kind} size={46} />
                    )}
                </Box>
                <Box sx={{ p: 1.5, flex: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                        {document.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                        {categories.label(document.category)}
                        {document.version_number > 1 ? ` · v${document.version_number}` : ''}
                    </Typography>
                    {kinds.length > 0 && (
                        <Box sx={{ mt: 0.25, color: 'text.secondary', '& *': { fontSize: '12px !important' } }}>
                            <LinkItems record={document} kinds={kinds} noWrap />
                        </Box>
                    )}
                    {(document.shares?.length ?? 0) > 0 && (
                        <Box sx={{ mt: 0.5 }}>
                            <SharedMark count={document.shares?.length ?? 0} />
                        </Box>
                    )}
                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                        {formatDate(document.created_at, locale)}
                        {document.size_bytes ? ` · ${formatBytes(document.size_bytes, locale)}` : ''}
                    </Typography>
                </Box>
            </CardActionArea>
        </Card>
    );
};

export const DocumentCards = (props: DocumentsViewProps) => {
    const { data = [], isPending } = useListContext<DocumentRecord>();
    const kinds = shownLinks(props);
    if (!isPending && data.length === 0) return <EmptyDocuments />;
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(190px, 100%), 1fr))', gap: 1.5 }}>
            {data.map((document) => (
                <ReferenceRecord key={document.id} record={document} kinds={kinds} />
            ))}
        </Box>
    );
};

// A record context per card, so the card reads like any field.
const ReferenceRecord = ({ record, kinds }: { record: DocumentRecord; kinds: LinkKind[] }) => (
    <RecordContextProvider value={record}>
        <DocumentCard kinds={kinds} />
    </RecordContextProvider>
);

/** One document on a phone: its thumbnail, title and details; a tap opens its page, the arrow downloads it. */
const PhoneDocumentRow = ({ document, kinds }: { document: DocumentRecord; kinds: LinkKind[] }) => {
    const categories = useOrgList('document_categories');
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    return (
        <RecordContextProvider value={document}>
            <PhoneRow
                onClick={() => navigate(`/documents/${document.id}/show`)}
                main={
                    <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                        <Box onClick={(event) => event.stopPropagation()} sx={{ flexShrink: 0 }}>
                            <DocumentThumbnail document={document} size={46} />
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                                {document.title}
                            </Typography>
                            <Typography component="div" sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.25 }}>
                                {[
                                    categories.label(document.category),
                                    document.document_date ? formatCalendarDate(document.document_date, locale) : formatDate(document.created_at, locale),
                                    document.size_bytes ? formatBytes(document.size_bytes, locale) : null,
                                    document.version_number > 1 ? `v${document.version_number}` : null,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </Typography>
                            {(kinds.length > 0 || (document.shares?.length ?? 0) > 0) && (
                                <Stack
                                    direction="row"
                                    columnGap={1}
                                    flexWrap="wrap"
                                    alignItems="center"
                                    sx={{ fontSize: 12.5, color: 'text.secondary', '& span': { fontSize: '12.5px !important', color: `${tokens.textSecondary} !important` } }}
                                >
                                    <LinkItems record={document} kinds={kinds} />
                                    {(document.shares?.length ?? 0) > 0 && <SharedMark count={document.shares?.length ?? 0} />}
                                </Stack>
                            )}
                        </Box>
                    </Stack>
                }
                end={<DownloadIconButton document={document} />}
            />
        </RecordContextProvider>
    );
};

/** The documents on a phone: one line each, nothing that scrolls sideways. */
export const DocumentsPhoneList = (props: DocumentsViewProps) => {
    const { data = [], isPending } = useListContext<DocumentRecord>();
    const kinds = shownLinks(props);
    if (!isPending && data.length === 0) return <EmptyDocuments />;
    return (
        <PhoneList>
            {data.map((document) => (
                <PhoneDocumentRow key={document.id} document={document} kinds={kinds} />
            ))}
        </PhoneList>
    );
};

/** Table or cards, as the user last chose; on a phone, the list of lines. */
export const DocumentsView = (props: DocumentsViewProps) => {
    const [view] = useDocumentsView();
    const phone = useCompact();
    if (phone) return view === 'cards' ? <DocumentCards {...props} /> : <DocumentsPhoneList {...props} />;
    return view === 'cards' ? <DocumentCards {...props} /> : <DocumentsTable {...props} />;
};

/** Which column a tab's documents are linked by, which links its list still shows, and what the tab holds. */
const TABS = {
    producer: { target: 'producer_id', shown: { showFarm: true, showProject: true, showPartner: true, showExternalParty: true }, hint: undefined },
    farm: { target: 'farm_id', shown: { showProject: true, showPartner: true, showExternalParty: true }, hint: undefined },
    project: { target: 'project_id', shown: { showProducer: true, showFarm: true, showPartner: true, showExternalParty: true }, hint: 'app.documents.tab_hint.project' },
    partner: { target: 'partner_id', shown: { showProducer: true, showFarm: true, showProject: true, showExternalParty: true }, hint: 'app.documents.tab_hint.partner' },
    // An external party (an auditor, a laboratory): its own link, documents.external_party_id.
    external_party: {
        target: 'external_party_id',
        shown: { showProducer: true, showFarm: true, showProject: true, showPartner: true },
        hint: 'app.documents.tab_hint.external_party',
    },
} satisfies Record<string, { target: string; shown: DocumentsViewProps; hint: string | undefined }>;

/**
 * The Documents tab of a producer, a farm (files uploaded there are filed
 * under that farm), a project, a partner or an external party (files uploaded
 * there are linked to it). The record in context is the one the tab is on.
 */
export const DocumentsTab = ({ of }: { of: keyof typeof TABS }) => {
    const record = useRecordContext();
    const translate = useTranslate();
    if (!record) return null;
    const hint = TABS[of].hint;
    const id = String(record.id);
    const organizationId = String(record.organization_id);
    const upload =
        of === 'producer' || of === 'farm' ? (
            <UploadDocumentsButton producerId={String(of === 'producer' ? id : record.producer_id)} organizationId={organizationId} farmId={of === 'farm' ? id : undefined} />
        ) : (
            <UploadDocumentsButton
                organizationId={organizationId}
                projectId={of === 'project' ? id : undefined}
                partnerId={of === 'partner' ? id : undefined}
                externalPartyId={of === 'external_party' ? id : undefined}
            />
        );
    return (
        <SectionCard title="app.tabs.documents" icon={<DocumentsIcon />} subtitle={hint ? translate(hint) : undefined} action={upload}>
            <ReferenceManyField
                reference="documents"
                target={TABS[of].target}
                sort={{ field: 'created_at', order: 'DESC' }}
                perPage={25}
                pagination={<Pagination rowsPerPageOptions={[25, 50, 100]} />}
                label={false}
            >
                <DocumentFilterBar />
                <DocumentsView {...TABS[of].shown} />
            </ReferenceManyField>
        </SectionCard>
    );
};

/** Right-hand block of a profile: the latest documents, each with its title. */
export const LatestDocumentsCard = ({ filter, documentsPath }: { filter: Record<string, string>; documentsPath: string }) => {
    const translate = useTranslate();
    const categories = useOrgList('document_categories');
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    return (
        <SectionCard
            title="app.documents.latest"
            icon={<DocumentsIcon size={20} />}
            action={
                <Box component="span">
                    <Typography
                        component="button"
                        type="button"
                        onClick={() => navigate(documentsPath)}
                        sx={{ border: 0, bgcolor: 'transparent', color: 'primary.main', fontWeight: 700, cursor: 'pointer', fontSize: 13.5, p: 0.5 }}
                    >
                        {translate('app.documents.all')}
                    </Typography>
                </Box>
            }
        >
            <ReferenceList filter={filter}>
                {(documents) =>
                    documents.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.documents.empty')}
                        </Typography>
                    ) : (
                        <Stack component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }} gap={0.5}>
                            {documents.map((document) => (
                                <Box component="li" key={document.id}>
                                    <Box
                                        component="button"
                                        type="button"
                                        onClick={() => navigate(`/documents/${document.id}/show`)}
                                        sx={{
                                            width: '100%',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 1.25,
                                            p: 0.75,
                                            border: 0,
                                            borderRadius: '10px',
                                            bgcolor: 'transparent',
                                            cursor: 'pointer',
                                            textAlign: 'left',
                                            font: 'inherit',
                                            color: 'inherit',
                                            '&:hover': { bgcolor: tokens.surface },
                                        }}
                                    >
                                        <SmallThumbnail document={document} />
                                        <Box sx={{ minWidth: 0, flex: 1 }}>
                                            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                                {document.title}
                                            </Typography>
                                            <Typography variant="caption" color="text.secondary" noWrap component="p">
                                                {categories.label(document.category)} · {formatDate(document.created_at, locale)}
                                            </Typography>
                                        </Box>
                                    </Box>
                                </Box>
                            ))}
                        </Stack>
                    )
                }
            </ReferenceList>
        </SectionCard>
    );
};

const SmallThumbnail = ({ document }: { document: DocumentRecord }) => {
    const { data: url } = useSignedUrl(document.thumbnail_path);
    const color = FILE_KIND_COLORS[document.file_kind] ?? FILE_KIND_COLORS.other;
    return (
        <Box
            sx={{
                width: 40,
                height: 40,
                flexShrink: 0,
                borderRadius: '10px',
                overflow: 'hidden',
                display: 'grid',
                placeItems: 'center',
                bgcolor: `${color}14`,
                border: `1px solid ${tokens.divider}`,
            }}
        >
            {url ? (
                <Box component="img" src={url} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
                <FileKindIcon kind={document.file_kind} size={20} />
            )}
        </Box>
    );
};

const ReferenceList = ({ filter, children }: { filter: Record<string, string>; children: (documents: DocumentRecord[]) => ReactNode }) => {
    const { data = [], isPending } = useGetList<DocumentRecord>('documents', {
        filter,
        pagination: { page: 1, perPage: 5 },
        sort: { field: 'created_at', order: 'DESC' },
    });
    if (isPending) return null;
    return <>{children(data)}</>;
};
