import { supabase } from '../lib/supabase';
import { RESET_FLAG } from './mailLink';

/**
 * Asks Supabase Auth for the "choose a password" e-mail. For an account that
 * has no password yet it reads as an invitation: the database noted who
 * invited whom (migration 20261130150000) and the e-mail's template says so
 * (supabase/templates/recovery.html). Otherwise it is the "forgot password"
 * e-mail. The link comes back to this app, flagged so that a link of the
 * older kind is still recognized (src/auth/mailLink.ts).
 */
export const sendPasswordEmail = async (email: string) => {
    const redirectTo = `${window.location.origin}${window.location.pathname}?${RESET_FLAG}=true`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
};

/** Why the e-mail did not leave, as an i18n key (null: show the error's own words). */
export const passwordEmailErrorKey = (error: unknown) => {
    const { status, code } = (error ?? {}) as { status?: number; code?: string };
    if (status === 429 || code === 'over_email_send_rate_limit') return 'app.login.reset_rate_limited';
    if (code === 'email_address_not_authorized') return 'app.members.email_not_authorized';
    return null;
};
