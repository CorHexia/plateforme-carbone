import { useEffect, useState, type MouseEvent } from 'react';
import { Box, Button, CircularProgress, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import IosShareRoundedIcon from '@mui/icons-material/IosShareRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { useLocaleState, useNotify, useTranslate } from 'react-admin';
import { formatBytes } from '../lib/format';
import type { DocumentRecord } from './fields';
import { FILE_KIND_COLORS, FileKindIcon } from './fileKinds';
import { canShareFiles, downloadStoredFile, openStoredFile, prefetchForShare, shareFile } from './fileTransfer';

/** Open, download and share one document, with the failures said in a notification. */
export const useFileActions = (document: DocumentRecord | undefined) => {
    const notify = useNotify();
    const [sharing, setSharing] = useState(false);
    const fail = () => notify('app.documents.open_failed', { type: 'error' });
    return {
        canShare: canShareFiles(),
        sharing,
        open: () => {
            if (document) openStoredFile(document).catch(fail);
        },
        download: () => {
            if (document) downloadStoredFile(document).catch(fail);
        },
        share: async () => {
            if (!document) return;
            setSharing(true);
            try {
                if ((await shareFile(document)) === 'retry') notify('app.documents.share_ready', { type: 'info' });
            } catch {
                fail();
            } finally {
                setSharing(false);
            }
        },
    };
};

/** A document's download as one tap, in a phone's list (the line itself opens the document's page). */
export const DownloadIconButton = ({ document }: { document: DocumentRecord }) => {
    const translate = useTranslate();
    const { download } = useFileActions(document);
    return (
        <IconButton
            aria-label={`${translate('app.documents.download')} · ${document.title}`}
            onClick={(event: MouseEvent) => {
                event.stopPropagation();
                download();
            }}
            sx={{ color: 'primary.main' }}
        >
            <DownloadRoundedIcon />
        </IconButton>
    );
};

/** The share icon beside open and download, where the browser can share files. */
export const ShareIconButton = ({ document, color }: { document: DocumentRecord; color?: string }) => {
    const translate = useTranslate();
    const { canShare, share, sharing } = useFileActions(document);
    if (!canShare) return null;
    return (
        <Tooltip title={translate('app.documents.share')}>
            <IconButton
                size="small"
                aria-label={translate('app.documents.share')}
                disabled={sharing}
                onPointerEnter={() => prefetchForShare(document)}
                onClick={(event: MouseEvent) => {
                    event.stopPropagation();
                    share();
                }}
                sx={{ color }}
            >
                {sharing ? <CircularProgress size={18} color="inherit" /> : <IosShareRoundedIcon fontSize="small" />}
            </IconButton>
        </Tooltip>
    );
};

/**
 * A document's actions on a phone, as three big buttons under its title:
 * open it in the phone's viewer, download it, hand it to the share sheet.
 */
export const FileActionBar = ({ document }: { document: DocumentRecord }) => {
    const translate = useTranslate();
    const { canShare, open, download, share, sharing } = useFileActions(document);
    // Fetched ahead, so the share sheet opens at once on the tap.
    useEffect(() => prefetchForShare(document), [document]);
    const buttonSx = { flex: 1, minWidth: 0, flexDirection: 'column', gap: 0.25, py: 1, borderRadius: '14px', fontSize: 13, '& .MuiButton-startIcon': { m: 0 } } as const;
    return (
        <Stack direction="row" gap={1}>
            <Button variant="outlined" startIcon={<OpenInNewRoundedIcon />} onClick={open} sx={buttonSx}>
                {translate('app.documents.open')}
            </Button>
            <Button variant="contained" startIcon={<DownloadRoundedIcon />} onClick={download} sx={buttonSx}>
                {translate('app.documents.download')}
            </Button>
            {canShare && (
                <Button
                    variant="outlined"
                    startIcon={sharing ? <CircularProgress size={20} color="inherit" /> : <IosShareRoundedIcon />}
                    onClick={share}
                    disabled={sharing}
                    sx={buttonSx}
                >
                    {translate('app.documents.share')}
                </Button>
            )}
        </Stack>
    );
};

/** On a phone a PDF opens in the phone's own viewer (an embedded one shows a single page, or nothing): a card to tap. */
export const PhonePdfCard = ({ document }: { document: DocumentRecord }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { open } = useFileActions(document);
    const color = FILE_KIND_COLORS.pdf;
    return (
        <Box
            component="button"
            type="button"
            onClick={open}
            sx={{
                width: '100%',
                borderRadius: 3,
                bgcolor: `${color}0f`,
                border: `1px dashed ${color}55`,
                py: 4,
                px: 2,
                textAlign: 'center',
                font: 'inherit',
                color: 'inherit',
                cursor: 'pointer',
            }}
        >
            <FileKindIcon kind="pdf" size={56} />
            <Typography sx={{ fontWeight: 700, mt: 1, wordBreak: 'break-word' }}>{document.file_name}</Typography>
            {document.size_bytes != null && (
                <Typography variant="body2" color="text.secondary">
                    {formatBytes(document.size_bytes, locale)}
                </Typography>
            )}
            <Typography sx={{ mt: 1.5, color: 'primary.main', fontWeight: 700 }}>{translate('app.documents.open_pdf')}</Typography>
        </Box>
    );
};
