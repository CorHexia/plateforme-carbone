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

export type PartnerLike = RaRecord & { organization_id: string; name: string; logo_path: string | null };

type PartnerLogoProps = { partner: PartnerLike; size?: number } & Omit<AvatarProps, 'children' | 'src' | 'alt' | 'variant'>;

/**
 * A partner's logo on white (logos are not photos: shown whole, never
 * cropped), or its initials on its colour. Rounded squares tell partners
 * apart from people, who are round. Forwards its ref, like ProducerAvatar.
 */
export const PartnerLogo = forwardRef<HTMLDivElement, PartnerLogoProps>(({ partner, size = 40, sx, ...props }, ref) => {
    const { data: url } = useSignedUrl(partner.logo_path);
    return (
        <Avatar
            ref={ref}
            {...props}
            variant="rounded"
            src={url ?? undefined}
            alt={partner.name}
            sx={[
                {
                    width: size,
                    height: size,
                    borderRadius: `${Math.round(size * 0.26)}px`,
                    fontSize: size * 0.36,
                    fontWeight: 800,
                    bgcolor: url ? '#fff' : colorFor(partner.id),
                    color: '#fff',
                    border: url ? '1px solid rgba(0, 0, 0, 0.08)' : 'none',
                    '& img': { objectFit: 'contain', p: `${Math.max(2, Math.round(size * 0.08))}px` },
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {initials(partner.name)}
        </Avatar>
    );
});
PartnerLogo.displayName = 'PartnerLogo';

/**
 * The big logo of a partner's page, with a button to set, change or remove it.
 * An external party's page passes its resource: its logo is kept the same way,
 * in its own table and folder (<organization>/<resource>/<id>/logo/).
 */
export const EditablePartnerLogo = ({
    partner,
    size = 112,
    resource = 'partners',
}: {
    partner: PartnerLike;
    size?: number;
    resource?: 'partners' | 'external_parties';
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const input = useRef<HTMLInputElement>(null);
    const [menu, setMenu] = useState<HTMLElement | null>(null);
    const [busy, setBusy] = useState(false);
    const [update] = useUpdate();
    const { canAccess } = useCanAccess({ resource, action: 'edit', record: partner });

    const save = (logoPath: string | null) =>
        new Promise<void>((resolve, reject) =>
            update(
                resource,
                { id: partner.id, data: { logo_path: logoPath }, previousData: partner },
                { mutationMode: 'pessimistic', onSuccess: () => resolve(), onError: (error) => reject(error) },
            ),
        );

    const upload = async (file: File) => {
        setBusy(true);
        let uploadedPath: string | null = null;
        try {
            const { file: image } = await normalizeImageFile(file, { maxEdge: 512, maxBytes: 200 * 1024 });
            const extension = image.type === 'image/png' ? 'png' : 'jpg';
            uploadedPath = `${partner.organization_id}/${resource}/${partner.id}/logo/${crypto.randomUUID()}.${extension}`;
            const { error } = await supabase.storage
                .from(DOCUMENTS_BUCKET)
                .upload(uploadedPath, image, { contentType: image.type, upsert: false });
            if (error) throw error;
            await save(uploadedPath);
            await removeStoredFiles([partner.logo_path]);
            notify('app.partners.logo_saved', { type: 'success' });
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
            const previous = partner.logo_path;
            await save(null);
            await removeStoredFiles([previous]);
            notify('app.partners.logo_removed', { type: 'success' });
        } catch {
            notify('ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(false);
        }
    };

    const label = translate(partner.logo_path ? 'app.partners.change_logo' : 'app.partners.add_logo');
    return (
        <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
            <Box sx={{ borderRadius: `${Math.round(size * 0.28)}px`, p: '4px', bgcolor: 'background.paper', boxShadow: '0 6px 20px rgba(20, 40, 24, 0.18)' }}>
                <PartnerLogo partner={partner} size={size - 8} />
            </Box>
            {busy && (
                <Box sx={{ position: 'absolute', inset: 4, borderRadius: 3, bgcolor: tint(tokens.paper, 60), display: 'grid', placeItems: 'center' }}>
                    <CircularProgress size={28} />
                </Box>
            )}
            {canAccess && (
                <>
                    <Tooltip title={label}>
                        <IconButton
                            size="small"
                            disabled={busy}
                            onClick={(event) => (partner.logo_path ? setMenu(event.currentTarget) : input.current?.click())}
                            aria-label={label}
                            sx={{
                                position: 'absolute',
                                right: -4,
                                bottom: -4,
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
                            {translate('app.partners.change_logo')}
                        </MenuItem>
                        <MenuItem onClick={remove} sx={{ color: 'error.main' }}>
                            <ListItemIcon>
                                <DeleteOutlineIcon fontSize="small" color="error" />
                            </ListItemIcon>
                            {translate('app.partners.remove_logo')}
                        </MenuItem>
                    </Menu>
                    <input
                        ref={input}
                        type="file"
                        hidden
                        accept="image/png,image/jpeg,image/webp,image/*"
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
