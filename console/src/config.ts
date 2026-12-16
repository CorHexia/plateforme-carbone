// Where the people of the organizations sign in: the platform's own address.
// The "forgot password" e-mails the console sends lead there, flagged so the
// platform opens its reset page (src/auth/mailLink.ts). Without it, Supabase
// Auth uses the project's Site URL, which should be that address too.
import { RESET_FLAG } from '@app/auth/mailLink';

const platformUrl = (import.meta.env.VITE_PLATFORM_URL as string | undefined)?.trim() || (import.meta.env.DEV ? 'http://localhost:5180/' : '');

export const PLATFORM_URL = platformUrl;

export const platformResetLink = () => (platformUrl ? `${platformUrl.replace(/\/?$/, '/')}?${RESET_FLAG}=true` : undefined);

/** The console's own "forgot password": back here. */
export const consoleResetLink = () => `${window.location.origin}${window.location.pathname}?${RESET_FLAG}=true`;
