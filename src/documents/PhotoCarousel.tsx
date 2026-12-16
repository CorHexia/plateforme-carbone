import { useRef, useState } from 'react';
import { Box, ButtonBase, IconButton, Skeleton, Stack, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useGetList, useTranslate } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { PhotosIcon } from '../icons';
import { tokens } from '../theme';
import type { DocumentRecord } from './fields';
import { Lightbox } from './Lightbox';
import { useSignedUrl } from './storage';
import { UploadDocumentsButton } from './UploadDocumentsButton';

export const PhotoTile = ({ document, onClick, height = 150 }: { document: DocumentRecord; onClick: () => void; height?: number }) => {
    const { data: url } = useSignedUrl(document.thumbnail_path ?? document.file_path);
    return (
        <ButtonBase
            onClick={onClick}
            aria-label={document.title}
            sx={{
                position: 'relative',
                display: 'block',
                width: '100%',
                height,
                borderRadius: '14px',
                overflow: 'hidden',
                bgcolor: tokens.surfaceSunken,
                '& img': { transition: 'transform 0.35s ease' },
                '&:hover img, &:focus-visible img': { transform: 'scale(1.05)' },
            }}
        >
            {url ? (
                <Box component="img" src={url} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            ) : (
                <Skeleton variant="rectangular" width="100%" height="100%" />
            )}
            <Box
                sx={{
                    position: 'absolute',
                    inset: 'auto 0 0 0',
                    p: 1,
                    pt: 3,
                    background: 'linear-gradient(transparent, rgba(0,0,0,0.62))',
                    color: '#fff',
                    textAlign: 'left',
                }}
            >
                <Typography variant="caption" sx={{ fontWeight: 700, display: 'block' }} noWrap>
                    {document.title}
                </Typography>
            </Box>
        </ButtonBase>
    );
};

type Props = {
    /** producer_id, or farm_id for a farm's page. */
    filter: Record<string, string>;
    upload?: { producerId: string; organizationId: string; farmId?: string };
};

/** Photos of a producer or a farm in a strip that scrolls sideways; a click opens them full size. */
export const PhotoCarousel = ({ filter, upload }: Props) => {
    const translate = useTranslate();
    // A phone swipes the strip: no arrows.
    const phone = useCompact();
    const strip = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState<number | null>(null);
    const { data: photos = [], total = 0, isPending } = useGetList<DocumentRecord>('documents', {
        filter: { ...filter, file_kind: 'image' },
        pagination: { page: 1, perPage: 40 },
        sort: { field: 'created_at', order: 'DESC' },
    });

    const scroll = (direction: 1 | -1) => {
        const element = strip.current;
        if (element) element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: 'smooth' });
    };

    return (
        <SectionCard
            title="app.photos.title"
            icon={<PhotosIcon />}
            // No photo yet: one line under the title rather than an empty frame.
            subtitle={total > 0 ? translate('app.photos.count', { smart_count: total }) : !isPending ? translate('app.photos.empty') : undefined}
            contentSx={!isPending && photos.length === 0 ? { p: 0, pb: 0.75 } : undefined}
            action={
                <Stack direction="row" gap={0.5} alignItems="center">
                    {photos.length > 2 && !phone && (
                        <>
                            <IconButton size="small" onClick={() => scroll(-1)} aria-label={translate('ra.navigation.previous')}>
                                <ChevronLeftIcon />
                            </IconButton>
                            <IconButton size="small" onClick={() => scroll(1)} aria-label={translate('ra.navigation.next')}>
                                <ChevronRightIcon />
                            </IconButton>
                        </>
                    )}
                    {upload && (
                        <UploadDocumentsButton
                            {...upload}
                            label="app.photos.add"
                            initialCategory="photo"
                            accept="image/*,.heic,.heif"
                            variant="outlined"
                            size="small"
                        />
                    )}
                </Stack>
            }
        >
            {isPending ? (
                <Stack direction="row" gap={1.5}>
                    {[0, 1, 2].map((key) => (
                        <Skeleton key={key} variant="rounded" width={210} height={150} sx={{ borderRadius: '14px' }} />
                    ))}
                </Stack>
            ) : photos.length === 0 ? null : (
                <Box
                    ref={strip}
                    sx={{
                        display: 'grid',
                        gridAutoFlow: 'column',
                        gridAutoColumns: { xs: '78%', sm: '42%', lg: '31%' },
                        gap: 1.5,
                        overflowX: 'auto',
                        scrollSnapType: 'x mandatory',
                        scrollbarWidth: 'thin',
                        pb: 0.5,
                        '& > *': { scrollSnapAlign: 'start' },
                    }}
                >
                    {photos.map((photo, index) => (
                        <PhotoTile key={photo.id} document={photo} onClick={() => setOpen(index)} />
                    ))}
                </Box>
            )}
            {open !== null && (
                <Lightbox items={photos} index={open} onIndexChange={setOpen} onClose={() => setOpen(null)} />
            )}
        </SectionCard>
    );
};
