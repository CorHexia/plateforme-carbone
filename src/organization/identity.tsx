import { useEffect, useState } from 'react';
import { Box, type SxProps, type Theme } from '@mui/material';
import { supabase } from '../lib/supabase';

/**
 * The organization this installation serves, as anyone may learn it before signing in
 * (public.platform_identity, migration 20261214101000): whether the platform is set up yet,
 * the organization's name, and its logo as a data: URL. Set in the operator console.
 */
export type PlatformIdentity = { configured: boolean; name: string | null; logo: string | null };

// A database without the function (older than 20261214101000), or no network: the sign-in stays as it was.
const UNKNOWN: PlatformIdentity = { configured: true, name: null, logo: null };

let pending: Promise<PlatformIdentity> | null = null;
let latest: PlatformIdentity | null = null;

/** Asked once per page load; a failed answer is asked again next time. */
export const loadPlatformIdentity = (): Promise<PlatformIdentity> => {
    if (pending) return pending;
    const request: Promise<PlatformIdentity> = Promise.resolve(supabase.rpc('platform_identity')).then(({ data, error }) => {
        if (error || !data) {
            pending = null;
            return UNKNOWN;
        }
        latest = data as PlatformIdentity;
        return latest;
    });
    pending = request;
    return request;
};

/** The identity, or null until it has been asked (the first time on a page). */
export const usePlatformIdentity = (): PlatformIdentity | null => {
    const [identity, setIdentity] = useState<PlatformIdentity | null>(latest);
    useEffect(() => {
        let alive = true;
        void loadPlatformIdentity().then((answer) => alive && setIdentity(answer));
        return () => {
            alive = false;
        };
    }, []);
    return identity;
};

/** Where the operator console is, when the build says so (VITE_CONSOLE_URL): the sign-in page links to it before the setup. */
export const CONSOLE_URL = ((import.meta.env.VITE_CONSOLE_URL as string | undefined) ?? '').trim() || null;

/**
 * The organization's logo: whole, on white (a logo is not a photo, and white keeps it readable on
 * every theme, the dark one too), in a rounded square like partner logos.
 */
export const OrganizationLogo = ({ src, name, size = 40, sx }: { src: string; name: string | null; size?: number; sx?: SxProps<Theme> }) => (
    <Box
        component="img"
        src={src}
        alt={name ?? ''}
        sx={[
            {
                width: size,
                height: size,
                flexShrink: 0,
                objectFit: 'contain',
                p: `${Math.max(2, Math.round(size * 0.08))}px`,
                bgcolor: '#fff',
                borderRadius: `${Math.round(size * 0.22)}px`,
                border: '1px solid rgba(0, 0, 0, 0.08)',
            },
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    />
);
