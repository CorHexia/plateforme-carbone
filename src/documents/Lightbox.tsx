import { useEffect } from 'react';
import { Box, Dialog, IconButton, Skeleton, Stack, Tooltip, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import { Link } from 'react-router-dom';
import { useLocaleState, useTranslate } from 'react-admin';
import { useSwipe } from '../compact/useSwipe';
import { useCompact } from '../compact/useCompact';
import { formatCalendarDate } from '../lib/format';
import { FileButtons, type DocumentRecord } from './fields';
import { useSignedUrl } from './storage';

type Props = {
    items: DocumentRecord[];
    index: number;
    onIndexChange: (index: number) => void;
    onClose: () => void;
    /** Shown under the title, e.g. the producer and farm. */
    caption?: (document: DocumentRecord) => string | null;
};

/** Full-size photos one after the other: arrows, keyboard, the photo's details. */
export const Lightbox = ({ items, index, onIndexChange, onClose, caption }: Props) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const document = items[index];
    const { data: url } = useSignedUrl(document?.file_path);
    // Warm the next photo so the arrow feels instant.
    useSignedUrl(items[index + 1]?.file_path);

    const go = (step: number) => {
        if (items.length === 0) return;
        onIndexChange((index + step + items.length) % items.length);
    };
    // On a touch screen: a flick to the side moves to the next or the previous photo.
    const swipe = useSwipe({ onNext: () => go(1), onPrevious: () => go(-1), disabled: items.length < 2 });
    const phone = useCompact();

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'ArrowRight') go(1);
            if (event.key === 'ArrowLeft') go(-1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    if (!document) return null;
    const extra = caption?.(document);

    return (
        <Dialog
            open
            onClose={onClose}
            fullScreen
            slotProps={{ paper: { sx: { bgcolor: 'rgba(12, 18, 13, 0.96)', color: '#fff', borderRadius: 0 } } }}
        >
            <Stack direction="row" alignItems="center" gap={phone ? 0.25 : 1} sx={{ px: phone ? 1.5 : 2, py: 1.25 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700 }} noWrap>
                        {document.title}
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.7)' }} noWrap component="p">
                        {[
                            document.document_date ? formatCalendarDate(document.document_date, locale) : null,
                            extra,
                            `${index + 1} / ${items.length}`,
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                    </Typography>
                </Box>
                <Box sx={{ '& .MuiIconButton-root': { color: '#fff' } }}>
                    <FileButtons document={document} />
                </Box>
                <Tooltip title={translate('app.documents.details')}>
                    <IconButton component={Link} to={`/documents/${document.id}/show`} sx={{ color: '#fff' }} onClick={onClose}>
                        <OpenInFullIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
                <IconButton onClick={onClose} sx={{ color: '#fff' }} aria-label={translate('ra.action.close')}>
                    <CloseIcon />
                </IconButton>
            </Stack>
            <Box {...swipe} sx={{ flex: 1, minHeight: 0, position: 'relative', display: 'grid', placeItems: 'center', px: { xs: 1, md: 9 }, pb: 2, touchAction: 'pan-y pinch-zoom' }}>
                {url ? (
                    <Box
                        component="img"
                        key={url}
                        src={url}
                        alt={document.title}
                        sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 1.5, boxShadow: '0 12px 40px rgba(0,0,0,0.45)' }}
                    />
                ) : (
                    <Skeleton variant="rounded" width="70%" height="70%" sx={{ bgcolor: 'rgba(255,255,255,0.08)' }} />
                )}
                {items.length > 1 && !phone && (
                    <>
                        <IconButton
                            onClick={() => go(-1)}
                            aria-label={translate('ra.navigation.previous')}
                            sx={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#fff', bgcolor: 'rgba(255,255,255,0.1)', '&:hover': { bgcolor: 'rgba(255,255,255,0.2)' } }}
                        >
                            <ChevronLeftIcon fontSize="large" />
                        </IconButton>
                        <IconButton
                            onClick={() => go(1)}
                            aria-label={translate('ra.navigation.next')}
                            sx={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: '#fff', bgcolor: 'rgba(255,255,255,0.1)', '&:hover': { bgcolor: 'rgba(255,255,255,0.2)' } }}
                        >
                            <ChevronRightIcon fontSize="large" />
                        </IconButton>
                    </>
                )}
            </Box>
            {document.description && (
                <Typography variant="body2" sx={{ px: 3, pb: 2.5, color: 'rgba(255,255,255,0.85)', whiteSpace: 'pre-wrap', textAlign: 'center' }}>
                    {document.description}
                </Typography>
            )}
        </Dialog>
    );
};
