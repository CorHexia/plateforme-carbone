import { forwardRef, useRef, useState } from 'react';
import { Avatar, Box, CircularProgress, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, type AvatarProps } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded';
import { useCanAccess, useNotify, useTranslate, useUpdate, type RaRecord } from 'react-admin';
import { useSignedUrl } from '../documents/storage';
import { ImageNormalizeError, normalizeImageFile } from '../lib/images';
import { colorFor, initials } from '../lib/people';
import { supabase } from '../lib/supabase';
import { DOCUMENTS_BUCKET, removeStoredFiles } from '../providers/dataProvider';
import { tint, tokens } from '../theme';

type Producer = RaRecord & { organization_id: string; display_name: string; avatar_path: string | null };

type ProducerAvatarProps = { producer: Producer; size?: number } & Omit<AvatarProps, 'children' | 'src' | 'alt'>;

/**
 * The producer's picture, or their initials on their colour. Forwards its ref
 * and extra props, so a tooltip or an avatar group can wrap it.
 */
export const ProducerAvatar = forwardRef<HTMLDivElement, ProducerAvatarProps>(({ producer, size = 40, sx, ...props }, ref) => {
    const { data: url } = useSignedUrl(producer.avatar_path);
    return (
        <Avatar
            ref={ref}
            {...props}
            src={url ?? undefined}
            alt={producer.display_name}
            sx={[
                {
                    width: size,
                    height: size,
                    fontSize: size * 0.38,
                    fontWeight: 800,
                    bgcolor: colorFor(producer.id),
                    color: '#fff',
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {initials(producer.display_name)}
        </Avatar>
    );
});
ProducerAvatar.displayName = 'ProducerAvatar';

/**
 * The big avatar of a profile, with a camera button to set, change or remove
 * the picture. Pictures are compressed in the browser (512 px) and stored in
 * the producer's folder; the old file is removed once the new one is saved.
 */
export const EditableProducerAvatar = ({ producer, size = 112 }: { producer: Producer; size?: number }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const input = useRef<HTMLInputElement>(null);
    const [menu, setMenu] = useState<HTMLElement | null>(null);
    const [busy, setBusy] = useState(false);
    const [update] = useUpdate();
    const { canAccess } = useCanAccess({ resource: 'producers', action: 'edit', record: producer });

    const save = (avatarPath: string | null) =>
        new Promise<void>((resolve, reject) =>
            update(
                'producers',
                { id: producer.id, data: { avatar_path: avatarPath }, previousData: producer },
                { mutationMode: 'pessimistic', onSuccess: () => resolve(), onError: (error) => reject(error) },
            ),
        );

    const upload = async (file: File) => {
        setBusy(true);
        let uploadedPath: string | null = null;
        try {
            const { file: image } = await normalizeImageFile(file, { maxEdge: 512, maxBytes: 150 * 1024 });
            const extension = image.type === 'image/png' ? 'png' : 'jpg';
            uploadedPath = `${producer.organization_id}/producers/${producer.id}/avatar/${crypto.randomUUID()}.${extension}`;
            const { error } = await supabase.storage
                .from(DOCUMENTS_BUCKET)
                .upload(uploadedPath, image, { contentType: image.type, upsert: false });
            if (error) throw error;
            await save(uploadedPath);
            await removeStoredFiles([producer.avatar_path]);
            notify('app.producer.picture_saved', { type: 'success' });
        } catch (error) {
            if (uploadedPath) await removeStoredFiles([uploadedPath]);
            notify(
                error instanceof ImageNormalizeError
                    ? `app.documents.image_error.${error.code}`
                    : error instanceof Error
                      ? error.message
                      : 'ra.notification.http_error',
                { type: 'error' },
            );
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        setMenu(null);
        setBusy(true);
        try {
            const previous = producer.avatar_path;
            await save(null);
            await removeStoredFiles([previous]);
            notify('app.producer.picture_removed', { type: 'success' });
        } catch {
            notify('ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
            <Box sx={{ borderRadius: '50%', p: '4px', bgcolor: 'background.paper', boxShadow: '0 6px 20px rgba(20, 40, 24, 0.18)' }}>
                <ProducerAvatar producer={producer} size={size - 8} />
            </Box>
            {busy && (
                <Box sx={{ position: 'absolute', inset: 4, borderRadius: '50%', bgcolor: tint(tokens.paper, 60), display: 'grid', placeItems: 'center' }}>
                    <CircularProgress size={28} />
                </Box>
            )}
            {canAccess && (
                <>
                    <Tooltip title={translate(producer.avatar_path ? 'app.producer.change_picture' : 'app.producer.add_picture')}>
                        <IconButton
                            size="small"
                            disabled={busy}
                            onClick={(event) => (producer.avatar_path ? setMenu(event.currentTarget) : input.current?.click())}
                            aria-label={translate(producer.avatar_path ? 'app.producer.change_picture' : 'app.producer.add_picture')}
                            sx={{
                                position: 'absolute',
                                right: 2,
                                bottom: 2,
                                bgcolor: 'primary.main',
                                color: 'primary.contrastText',
                                border: `3px solid ${tokens.paper}`,
                                '&:hover': { bgcolor: 'primary.dark' },
                            }}
                        >
                            <PhotoCameraRoundedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                    <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
                        <MenuItem
                            onClick={() => {
                                setMenu(null);
                                input.current?.click();
                            }}
                        >
                            <ListItemIcon>
                                <PhotoCameraRoundedIcon fontSize="small" />
                            </ListItemIcon>
                            {translate('app.producer.change_picture')}
                        </MenuItem>
                        <MenuItem onClick={remove} sx={{ color: 'error.main' }}>
                            <ListItemIcon>
                                <DeleteOutlineIcon fontSize="small" color="error" />
                            </ListItemIcon>
                            {translate('app.producer.remove_picture')}
                        </MenuItem>
                    </Menu>
                    <input
                        ref={input}
                        type="file"
                        hidden
                        accept="image/*,.heic,.heif"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) upload(file);
                        }}
                    />
                </>
            )}
        </Box>
    );
};
