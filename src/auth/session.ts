// What the app knows about the signed-in session, and why it last ended.
//
// The database is the real gate (migration 20261126120000): it refuses a token
// whose session was ended or is older than private.auth_settings.session_max_hours,
// and one that is not aal2 while private.auth_settings.second_factor_required is
// on (the organization's choice, set in the console). The app signs out a little
// before that, cleanly, and says why on the sign-in page.

import type { Access } from '../providers/access';

/** The payload of an access token (Supabase Auth signs it; this only reads it). */
export type Claims = { sub?: string; aal?: 'aal1' | 'aal2'; session_id?: string; exp?: number; iat?: number };

export const decodeClaims = (token?: string | null): Claims | null => {
    if (!token) return null;
    try {
        const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return null;
    }
};

/** Defaults while the settings are unknown (they match the database's: 6 days, and 48 hours without activity). */
export const DEFAULT_MAX_HOURS = 144;
export const DEFAULT_IDLE_MINUTES = 2880;

export const sessionSettings = (access?: Access | null) => ({
    maxHours: access?.session?.max_hours ?? DEFAULT_MAX_HOURS,
    idleMinutes: access?.session?.idle_minutes ?? DEFAULT_IDLE_MINUTES,
    startedAt: access?.session?.started_at ? Date.parse(access.session.started_at) : null,
});

/**
 * Does the sign-in ask for the authenticator's code? Yes unless the database says
 * otherwise (my_access, session.second_factor_required): an older database, or
 * none yet, keeps asking.
 */
export const secondFactorRequired = (access?: Access | null) => access?.session?.second_factor_required !== false;

/** When this session must end (its start plus the maximum length), or null when unknown. */
export const sessionEndsAt = (access?: Access | null) => {
    const { maxHours, startedAt } = sessionSettings(access);
    return startedAt === null ? null : startedAt + maxHours * 3_600_000;
};

// The last click, key or scroll, shared by the app's tabs on this device. -------------

const ACTIVITY_KEY = 'plateforme-carbone.last-activity';

export const markActivity = (at = Date.now()) => {
    try {
        localStorage.setItem(ACTIVITY_KEY, String(at));
    } catch {
        // storage unavailable: each tab counts on its own clock
    }
};

/** The last activity stored, or `fallback` when there is none yet. */
export const readActivity = (fallback = Date.now()) => {
    try {
        const stored = Number(localStorage.getItem(ACTIVITY_KEY));
        return Number.isFinite(stored) && stored > 0 ? stored : fallback;
    } catch {
        return fallback;
    }
};

// Why the last session ended, for the sign-in page (this tab only). -------------------

export type SignOutReason = 'idle' | 'expired' | 'ended' | 'code_required' | 'link_expired' | 'password_changed';

const REASON_KEY = 'plateforme-carbone.signout';

export const noteSignOut = (reason: SignOutReason, minutes?: number) => {
    try {
        sessionStorage.setItem(REASON_KEY, JSON.stringify({ reason, minutes }));
    } catch {
        // storage unavailable: the sign-in page just won't say why
    }
};

export const takeSignOut = (): { reason: SignOutReason; minutes?: number } | null => {
    try {
        const raw = sessionStorage.getItem(REASON_KEY);
        sessionStorage.removeItem(REASON_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

// Our own sign-outs, so the SIGNED_OUT event they fire is not taken for one from elsewhere.
let signingOut = false;
export const beginLocalSignOut = () => {
    signingOut = true;
};
export const endLocalSignOut = () => {
    signingOut = false;
};
export const isLocalSignOut = () => signingOut;

/** "48 h", "90 min", "6 jours", for the messages. Past 48 hours, whole days read better: "6 jours", not "144 h". */
export const durationLabel = (minutes: number, translate: (key: string, options?: object) => string) => {
    if (minutes > 2880 && minutes % 1440 === 0) return translate('app.session.days', { smart_count: minutes / 1440 });
    return minutes % 60 === 0
        ? translate('app.session.hours', { smart_count: minutes / 60 })
        : translate('app.session.minutes', { smart_count: minutes });
};
