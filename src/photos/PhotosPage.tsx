import { useMemo, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { Pagination, useGetMany, useListContext, useTranslate, type RaRecord } from 'react-admin';
import { ListPage } from '../common/ListPage';
import { SectionCard } from '../common/SectionCard';
import { DocumentFilterBar } from '../documents/DocumentFilterBar';
import type { DocumentRecord } from '../documents/fields';
import { Lightbox } from '../documents/Lightbox';
import { PhotoTile } from '../documents/PhotoCarousel';
import { PhotosIcon } from '../icons';

const Gallery = () => {
    const translate = useTranslate();
    const { data = [], isPending, filterValues } = useListContext<DocumentRecord>();
    const [open, setOpen] = useState<number | null>(null);
    // A photo may belong to no producer (one of the organization's own, a project's).
    const producerIds = useMemo(() => [...new Set(data.map((photo) => photo.producer_id).filter((id): id is string => Boolean(id)))], [data]);
    const farmIds = useMemo(() => [...new Set(data.map((photo) => photo.farm_id).filter((id): id is string => Boolean(id)))], [data]);
    const { data: producers = [] } = useGetMany<RaRecord>('producers', { ids: producerIds }, { enabled: producerIds.length > 0 });
    const { data: farms = [] } = useGetMany<RaRecord>('farms', { ids: farmIds }, { enabled: farmIds.length > 0 });

    const captionOf = (photo: DocumentRecord) =>
        [
            producers.find((producer) => producer.id === photo.producer_id)?.display_name,
            farms.find((farm) => farm.id === photo.farm_id)?.name,
        ]
            .filter(Boolean)
            .join(' · ') || null;

    if (!isPending && data.length === 0) {
        return (
            <Box sx={{ py: 6, textAlign: 'center' }}>
                <Typography sx={{ fontSize: 36, lineHeight: 1 }} aria-hidden>
                    📷
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    {translate(Object.keys(filterValues ?? {}).length > 0 ? 'app.photos.none_found' : 'app.photos.empty')}
                </Typography>
            </Box>
        );
    }

    return (
        <>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(220px, 100%), 1fr))', gap: 1.75 }}>
                {data.map((photo, index) => (
                    <Box key={photo.id}>
                        <PhotoTile document={photo} onClick={() => setOpen(index)} height={180} />
                        <Typography variant="caption" color="text.secondary" component="p" noWrap sx={{ mt: 0.5, px: 0.5 }}>
                            {captionOf(photo)}
                        </Typography>
                    </Box>
                ))}
            </Box>
            {open !== null && <Lightbox items={data} index={open} onIndexChange={setOpen} onClose={() => setOpen(null)} caption={captionOf} />}
        </>
    );
};

/** Every photo the user can see (farms, buildings, animals…), with the producer it belongs to. */
export const PhotosPage = () => {
    const translate = useTranslate();
    return (
        <ListPage
            resource="documents"
            filter={{ file_kind: 'image', 'library_entry_id@is': 'null' }}
            storeKey="photos"
            disableSyncWithLocation
            sort={{ field: 'created_at', order: 'DESC' }}
            perPage={48}
            actions={false}
            component="div"
            pagination={false}
            // No photo at all: the gallery says so itself (react-admin's page would say "document").
            empty={false}
            title="app.menu.photos"
        >
            <SectionCard title="app.photos.gallery" icon={<PhotosIcon />} subtitle={translate('app.photos.gallery_hint')}>
                <DocumentFilterBar showLinks variant="photos" />
                <Gallery />
                <Pagination rowsPerPageOptions={[48, 96]} />
            </SectionCard>
        </ListPage>
    );
};
