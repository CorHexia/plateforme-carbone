import { useMemo, useRef, useState, type DragEvent } from 'react';
import {
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    Radio,
    RadioGroup,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import HistoryEduIcon from '@mui/icons-material/HistoryEdu';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
    useCanAccess,
    useGetList,
    useGetMany,
    useLocaleState,
    useNotify,
    useRefresh,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { useConfirm } from '../common/confirm';
import { SectionCard } from '../common/SectionCard';
import { ImageNormalizeError } from '../lib/images';
import { formatBytes, formatDateTime } from '../lib/format';
import { tint, tokens } from '../theme';
import type { DocumentRecord } from './fields';
import { openFile } from './storage';
import { UploadError, deleteVersion, uploadVersion } from './upload';

type Version = RaRecord & {
    document_id: string;
    version_number: number;
    file_path: string;
    file_name: string;
    size_bytes: number | null;
    note: string | null;
    created_by: string | null;
    created_at: string;
};

type Profile = RaRecord & { full_name: string | null; email: string };

const NewVersionDialog = ({ document, onClose }: { document: DocumentRecord; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const input = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [note, setNote] = useState('');
    const [keep, setKeep] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const describe = (failure: unknown) => {
        if (failure instanceof UploadError) return translate(failure.message);
        if (failure instanceof ImageNormalizeError) return translate(`app.documents.image_error.${failure.code}`);
        const message = failure instanceof Error ? failure.message : String(failure);
        if (/maximum allowed size|too large|413/i.test(message)) return translate('app.documents.too_large');
        if (/mime type|not supported|invalid_mime/i.test(message)) return translate('app.documents.type_not_allowed');
        return translate(message, { _: `${translate('app.documents.upload_failed')} (${message})` });
    };

    const handleUpload = async () => {
        if (!file) return;
        setBusy(true);
        setError(null);
        try {
            const result = await uploadVersion(document, file, note, keep);
            notify('app.versions.added', { type: 'success', messageArgs: { version: result.version_number } });
            refresh();
            onClose();
        } catch (failure) {
            setError(describe(failure));
        } finally {
            setBusy(false);
        }
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        const dropped = event.dataTransfer.files[0];
        if (dropped && !busy) setFile(dropped);
    };

    return (
        <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>{translate('app.versions.new_title', { title: document.title })}</DialogTitle>
            <DialogContent>
                <Box
                    role="button"
                    tabIndex={0}
                    onClick={() => !busy && input.current?.click()}
                    onKeyDown={(event) => {
                        if ((event.key === 'Enter' || event.key === ' ') && !busy) input.current?.click();
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={handleDrop}
                    sx={{
                        border: '2px dashed',
                        borderColor: file ? 'primary.main' : 'divider',
                        borderRadius: 3,
                        p: 3,
                        textAlign: 'center',
                        cursor: busy ? 'default' : 'pointer',
                        bgcolor: 'background.default',
                    }}
                >
                    <UploadFileIcon color={file ? 'primary' : 'action'} />
                    <Typography variant="body2" sx={{ fontWeight: file ? 700 : 500 }}>
                        {file ? file.name : translate('app.versions.drop_here')}
                    </Typography>
                    {file && (
                        <Typography variant="caption" color="text.secondary">
                            {formatBytes(file.size, locale)}
                        </Typography>
                    )}
                    <input
                        ref={input}
                        type="file"
                        hidden
                        onChange={(event) => {
                            const picked = event.target.files?.[0];
                            if (picked) setFile(picked);
                            event.target.value = '';
                        }}
                    />
                </Box>
                <TextField
                    label={translate('app.versions.note')}
                    helperText={translate('app.versions.note_hint')}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    multiline
                    minRows={2}
                    slotProps={{ htmlInput: { maxLength: 2000 } }}
                    sx={{ mt: 2 }}
                />
                <RadioGroup value={keep ? 'keep' : 'replace'} onChange={(event) => setKeep(event.target.value === 'keep')} sx={{ mt: 1.5, gap: 1 }}>
                    {(['keep', 'replace'] as const).map((choice) => (
                        <FormControlLabel
                            key={choice}
                            value={choice}
                            control={<Radio />}
                            sx={{
                                m: 0,
                                p: 1.25,
                                pr: 2,
                                borderRadius: 2.5,
                                border: '1px solid',
                                borderColor: (keep ? 'keep' : 'replace') === choice ? 'primary.main' : 'divider',
                                alignItems: 'flex-start',
                                '& .MuiRadio-root': { mt: -0.75 },
                            }}
                            label={
                                <Box>
                                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                        {translate(`app.versions.${choice}`)}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        {translate(`app.versions.${choice}_hint`)}
                                    </Typography>
                                </Box>
                            }
                        />
                    ))}
                </RadioGroup>
                {error && (
                    <Typography variant="body2" color="error" sx={{ mt: 1.5 }}>
                        {error}
                    </Typography>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy}>
                    {translate('ra.action.cancel')}
                </Button>
                <Button
                    variant="contained"
                    onClick={handleUpload}
                    disabled={busy || !file}
                    startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <UploadFileIcon />}
                >
                    {translate('app.versions.upload')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export const NewVersionButton = ({ document }: { document: DocumentRecord }) => {
    const translate = useTranslate();
    const [open, setOpen] = useState(false);
    // The document decides: one of no producer is for those who may keep such documents.
    const { canAccess } = useCanAccess({ resource: 'document_versions', action: 'create', record: document });
    if (!canAccess) return null;
    return (
        <>
            <Button variant="contained" startIcon={<HistoryEduIcon />} onClick={() => setOpen(true)}>
                {translate('app.versions.new')}
            </Button>
            {open && <NewVersionDialog document={document} onClose={() => setOpen(false)} />}
        </>
    );
};

/** Every version of a document, newest first; old ones can be opened or deleted. */
export const DocumentVersionsCard = ({ document }: { document: DocumentRecord }) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const [deleting, setDeleting] = useState<string | number | null>(null);
    const { canAccess: canDelete } = useCanAccess({ resource: 'document_versions', action: 'delete', record: document });

    const { data: versions = [] } = useGetList<Version>('document_versions', {
        filter: { document_id: document.id },
        pagination: { page: 1, perPage: 100 },
        sort: { field: 'version_number', order: 'DESC' },
    });
    const authorIds = useMemo(
        () => [...new Set(versions.map((version) => version.created_by).filter((id): id is string => Boolean(id)))],
        [versions],
    );
    const { data: authors = [] } = useGetMany<Profile>('profiles', { ids: authorIds }, { enabled: authorIds.length > 0 });
    const authorOf = (id: string | null) => {
        const profile = authors.find((author) => author.id === id);
        return profile?.full_name || profile?.email || null;
    };

    const run = (version: Version, download: boolean) =>
        openFile(version.file_path, version.file_name, download).catch(() => notify('app.documents.open_failed', { type: 'error' }));

    const remove = async (version: Version) => {
        if (!(await confirm(translate('app.versions.confirm_delete', { version: version.version_number }), { confirm: 'ra.action.delete', danger: true }))) return;
        setDeleting(version.id);
        try {
            await deleteVersion(version.id);
            notify('app.versions.deleted', { type: 'success' });
            refresh();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setDeleting(null);
        }
    };

    return (
        <SectionCard
            title="app.versions.title"
            icon={<HistoryEduIcon sx={{ color: 'var(--app-nav-documents)' }} />}
            subtitle={translate('app.versions.count', { smart_count: versions.length })}
            action={<NewVersionButton document={document} />}
        >
            <Stack component="ol" gap={1} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {versions.map((version) => {
                    const current = version.version_number === document.version_number;
                    const author = authorOf(version.created_by);
                    return (
                        <Box
                            component="li"
                            key={version.id}
                            sx={{
                                p: 1.25,
                                borderRadius: 2.5,
                                border: '1px solid',
                                borderColor: current ? 'primary.main' : tokens.divider,
                                bgcolor: current ? tint(tokens.primary, 4) : 'transparent',
                            }}
                        >
                            <Stack direction="row" alignItems="center" gap={1.25}>
                                <Chip
                                    size="small"
                                    label={`v${version.version_number}`}
                                    color={current ? 'primary' : 'default'}
                                    sx={{ fontWeight: 800, minWidth: 44 }}
                                />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                        {version.file_name}
                                        {current && (
                                            <Box component="span" sx={{ color: 'primary.main', fontWeight: 700, ml: 1, fontSize: 12 }}>
                                                {translate('app.versions.current')}
                                            </Box>
                                        )}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" noWrap component="p">
                                        {[
                                            formatDateTime(version.created_at, locale),
                                            version.size_bytes != null ? formatBytes(version.size_bytes, locale) : null,
                                            author,
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </Typography>
                                </Box>
                                <Tooltip title={translate('app.documents.open')}>
                                    <IconButton size="small" onClick={() => run(version, false)}>
                                        <OpenInNewIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                                <Tooltip title={translate('app.documents.download')}>
                                    <IconButton size="small" onClick={() => run(version, true)}>
                                        <DownloadIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                                {canDelete && !current && (
                                    <Tooltip title={translate('app.versions.delete')}>
                                        <span>
                                            <IconButton size="small" color="error" onClick={() => remove(version)} disabled={deleting === version.id}>
                                                {deleting === version.id ? <CircularProgress size={16} /> : <DeleteOutlineIcon fontSize="small" />}
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                )}
                            </Stack>
                            {version.note && (
                                <Typography variant="body2" sx={{ mt: 0.75, ml: 7, color: 'text.secondary', whiteSpace: 'pre-wrap' }}>
                                    {version.note}
                                </Typography>
                            )}
                        </Box>
                    );
                })}
            </Stack>
        </SectionCard>
    );
};
