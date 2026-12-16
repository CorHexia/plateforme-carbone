import { useState, type MouseEvent } from 'react';
import {
    Box,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    LinearProgress,
    Stack,
    Tooltip,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useLocaleState, useNotify, useRecordContext, useTranslate, type RaRecord } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import type { FileKind } from '../domain';
import { formatBytes } from '../lib/format';
import { ShareIconButton } from './FileActions';
import { FILE_KIND_COLORS, FileKindIcon } from './fileKinds';
import { openFile, useSignedUrl } from './storage';

export type DocumentRecord = RaRecord & {
    organization_id: string;
    /** What the document is about, each optional (see links.tsx); none: one of the organization's own. */
    producer_id: string | null;
    farm_id: string | null;
    project_id?: string | null;
    partner_id?: string | null;
    external_party_id?: string | null;
    /** A practice it proves (its farm and producer follow the practice). */
    farm_practice_id?: string | null;
    title: string;
    description: string | null;
    category: string;
    document_date: string | null;
    /** The follow-up year the document is about; null: the year of document_date. */
    year: number | null;
    file_path: string;
    thumbnail_path: string | null;
    file_name: string;
    file_kind: FileKind;
    mime_type: string | null;
    size_bytes: number | null;
    image_width: number | null;
    image_height: number | null;
    version_number: number;
    created_by: string | null;
    created_at: string;
    /** The partners it is shared with (embedded by the data provider). */
    shares?: { partner_id: string }[];
};

/** Categories filed under one year of the follow-up (a practice's proof, a GHG report). */
export const YEARLY_CATEGORIES = new Set(['proof', 'ghg_report']);

type FieldProps = { source?: string; label?: string };

// The colours and icons of the kinds of file live apart (fileKinds.tsx), so FileActions can use them without a cycle.
export { FILE_KIND_COLORS, FileKindIcon };

/** Open in a new tab, or download under the original name; on a phone, share too. */
export const FileButtons = ({ document, color }: { document: DocumentRecord; color?: string }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const phone = useCompact();
    const run = (event: MouseEvent, download: boolean) => {
        event.stopPropagation();
        openFile(document.file_path, document.file_name, download).catch(() =>
            notify('app.documents.open_failed', { type: 'error' }),
        );
    };
    return (
        <Stack direction="row" gap={0.5}>
            <Tooltip title={translate('app.documents.open')}>
                <IconButton size="small" onClick={(event) => run(event, false)} aria-label={translate('app.documents.open')} sx={{ color }}>
                    <OpenInNewIcon fontSize="small" />
                </IconButton>
            </Tooltip>
            <Tooltip title={translate('app.documents.download')}>
                <IconButton size="small" onClick={(event) => run(event, true)} aria-label={translate('app.documents.download')} sx={{ color }}>
                    <DownloadIcon fontSize="small" />
                </IconButton>
            </Tooltip>
            {phone && <ShareIconButton document={document} color={color} />}
        </Stack>
    );
};

export const ImagePreviewDialog = ({ document, onClose }: { document: DocumentRecord; onClose: () => void }) => {
    const translate = useTranslate();
    const { data: url } = useSignedUrl(document.file_path);
    return (
        <Dialog open onClose={onClose} maxWidth="lg" onClick={(event) => event.stopPropagation()}>
            <DialogTitle sx={{ pr: 6 }}>
                {document.title}
                <IconButton aria-label={translate('ra.action.close')} onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <DialogContent>
                {url ? (
                    <Box
                        component="img"
                        src={url}
                        alt={document.title}
                        sx={{ display: 'block', maxWidth: '100%', maxHeight: '75vh', mx: 'auto', borderRadius: 1 }}
                    />
                ) : (
                    <LinearProgress />
                )}
                {document.description && (
                    <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: 'pre-wrap' }}>
                        {document.description}
                    </Typography>
                )}
            </DialogContent>
            <DialogActions>
                <FileButtons document={document} />
            </DialogActions>
        </Dialog>
    );
};

/** A photo's thumbnail (click to enlarge) or the file type's icon (click to open). */
export const DocumentThumbnail = ({ document, size = 48 }: { document: DocumentRecord; size?: number }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { data: url } = useSignedUrl(document.thumbnail_path);
    const [previewing, setPreviewing] = useState(false);

    const handleClick = (event: MouseEvent) => {
        event.stopPropagation();
        if (document.file_kind === 'image') setPreviewing(true);
        else
            openFile(document.file_path, document.file_name, false).catch(() =>
                notify('app.documents.open_failed', { type: 'error' }),
            );
    };

    return (
        <>
            <Box
                component="button"
                type="button"
                onClick={handleClick}
                aria-label={translate(document.file_kind === 'image' ? 'app.documents.enlarge' : 'app.documents.open')}
                sx={{
                    width: size,
                    height: size,
                    p: 0,
                    display: 'grid',
                    placeItems: 'center',
                    overflow: 'hidden',
                    cursor: 'pointer',
                    borderRadius: '10px',
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: `${FILE_KIND_COLORS[document.file_kind] ?? FILE_KIND_COLORS.other}14`,
                }}
            >
                {url ? (
                    <Box component="img" src={url} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                    <FileKindIcon kind={document.file_kind} size={Math.round(size * 0.5)} />
                )}
            </Box>
            {previewing && <ImagePreviewDialog document={document} onClose={() => setPreviewing(false)} />}
        </>
    );
};

export const DocumentThumbnailField = (_props: FieldProps) => {
    const record = useRecordContext<DocumentRecord>();
    return record ? <DocumentThumbnail document={record} /> : null;
};

export const FileButtonsField = (_props: FieldProps) => {
    const record = useRecordContext<DocumentRecord>();
    return record ? <FileButtons document={record} /> : null;
};

/** The title, with the start of the note underneath. */
export const TitleField = (_props: FieldProps) => {
    const record = useRecordContext<DocumentRecord>();
    if (!record) return null;
    return (
        // As wide as its column lets it (the table gives the title the room the others leave).
        <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" fontWeight={500} noWrap title={record.title}>
                {record.title}
            </Typography>
            {record.description && (
                <Typography variant="caption" color="text.secondary" noWrap component="p">
                    {record.description}
                </Typography>
            )}
        </Box>
    );
};

export const FileSizeField = ({ source = 'size_bytes' }: FieldProps) => {
    const record = useRecordContext();
    const [locale] = useLocaleState();
    const bytes = record?.[source];
    return <span>{typeof bytes === 'number' ? formatBytes(bytes, locale) : '—'}</span>;
};
FileSizeField.textAlign = 'right';
