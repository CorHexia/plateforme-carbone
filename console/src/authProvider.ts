import type { AuthProvider } from 'react-admin';
import type { User } from '@supabase/supabase-js';
import { waitForMailLink } from '@app/auth/mailLink';
import { beginLocalSignOut, decodeClaims, endLocalSignOut, markActivity, noteSignOut, sessionEndsAt, sessionSettings } from '@app/auth/session';
import { supabase } from '@app/lib/supabase';
import { clearAccess, loadAccess } from '@app/providers/access';
import { callRpc } from './rpc';
import type { Operator } from './types';

type LoginParams = { email?: string; password?: string; totpCode?: string; enrolled?: boolean };

// The platform's sign-in (src/providers/authProvider.ts), for operators: the
// password, then the authenticator's code or its setup, then the database is
// asked whether the account is an operator (operator_me). Anyone else is
// signed out again with a word on why.

let operator: Promise<Operator> | null = null;

/** Set when the account stopped being an operator while signed in: the sign-in page says so. */
export const NOT_OPERATOR_KEY = 'plateforme-carbone-console.not-operator';
const noteNotOperator = (error: unknown) => {
    if ((error as Error)?.message === 'OPERATOR_REQUIRED') sessionStorage.setItem(NOT_OPERATOR_KEY, '1');
};
let pendingFactorId: string | null = null;

const loadOperator = (refresh = false) => {
    if (operator && !refresh) return operator;
    const request = callRpc<Operator>('operator_me');
    request.catch(() => {
        if (operator === request) operator = null;
    });
    operator = request;
    return request;
};

const verifiedTotp = (user?: User | null) =>
    user?.factors?.find((factor) => factor.factor_type === 'totp' && factor.status === 'verified')?.id ?? null;

const codeError = (code?: string, message?: string) =>
    ({ mfa_verification_failed: 'app.mfa.invalid_code', mfa_challenge_expired: 'app.mfa.invalid_code', over_request_rate_limit: 'app.mfa.too_many' })[
        code ?? ''
    ] ?? message ?? 'ra.auth.sign_in_error';

const signOutHere = async () => {
    clearAccess();
    operator = null;
    pendingFactorId = null;
    beginLocalSignOut();
    try {
        await supabase.auth.signOut({ scope: 'local' });
    } finally {
        endLocalSignOut();
    }
};

/**
 * Right after the password, before any code: only an operator goes on
 * (is_operator answers at aal1, about the caller only). Anyone else, or an
 * answer that cannot be had, ends the session here.
 */
export const requireOperator = async () => {
    let allowed = false;
    try {
        allowed = (await callRpc<boolean>('is_operator')) === true;
    } catch (error) {
        await signOutHere();
        throw new Error((error as Error)?.message || 'ra.auth.sign_in_error');
    }
    if (!allowed) {
        await signOutHere();
        throw new Error('console.auth.not_operator');
    }
};

/** With the code in: the database confirms (operator_me), or signed out again. */
const admit = async () => {
    try {
        await loadOperator(true);
    } catch (error) {
        await signOutHere();
        const message = (error as Error)?.message;
        // On a temporary password the database answers nothing yet: the reset e-mail is the way to choose one's own.
        if (message === 'PASSWORD_CHANGE_REQUIRED') throw new Error('console.auth.password_change_required');
        throw new Error(message === 'OPERATOR_REQUIRED' ? 'console.auth.not_operator' : message);
    }
    await loadAccess(true);
    markActivity();
};

// Supabase Auth's refusals at the password step. user_banned: no active access is left
// (migration 20261126200000 blocks the account when the last membership is disabled).
const SIGN_IN_ERRORS: Record<string, string> = {
    invalid_credentials: 'app.auth.invalid_credentials',
    user_banned: 'app.auth.account_disabled',
};

export const authProvider: AuthProvider = {
    async login({ email = '', password = '', totpCode, enrolled }: LoginParams) {
        if (enrolled) {
            const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (data?.currentLevel !== 'aal2') throw new Error('MFA_SETUP_REQUIRED');
            return admit();
        }

        if (!totpCode) {
            const { data, error } = await supabase.auth.signInWithPassword({ email, password });
            if (error) throw new Error(SIGN_IN_ERRORS[error.code ?? ''] ?? error.message);
            await requireOperator();
            pendingFactorId = verifiedTotp(data.user);
            const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (level?.currentLevel === 'aal2') return admit();
            throw new Error(pendingFactorId ? 'MFA_REQUIRED' : 'MFA_SETUP_REQUIRED');
        }

        const {
            data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
            const again = await supabase.auth.signInWithPassword({ email, password });
            if (again.error || !again.data.session) throw new Error('app.mfa.session_lost');
        }
        let factorId = pendingFactorId;
        if (!factorId) {
            const factors = await supabase.auth.mfa.listFactors();
            if (factors.error) throw new Error(factors.error.message);
            factorId = factors.data.totp[0]?.id ?? null;
        }
        if (!factorId) throw new Error('MFA_SETUP_REQUIRED');

        const challenge = await supabase.auth.mfa.challenge({ factorId });
        if (challenge.error) throw new Error(codeError(challenge.error.code, challenge.error.message));
        const verify = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code: totpCode });
        if (verify.error) throw new Error(codeError(verify.error.code, verify.error.message));
        pendingFactorId = null;
        return admit();
    },

    async logout() {
        await signOutHere();
    },

    async checkAuth() {
        await waitForMailLink();
        const { data } = await supabase.auth.getSession();
        if (!data.session) return Promise.reject({ message: false });
        if (decodeClaims(data.session.access_token)?.aal !== 'aal2') return Promise.reject({ message: false });
        try {
            await loadOperator();
        } catch (error) {
            noteNotOperator(error);
            return Promise.reject({ message: false });
        }
        const access = await loadAccess();
        const endsAt = sessionEndsAt(access);
        if (endsAt !== null && Date.now() >= endsAt) {
            noteSignOut('expired', sessionSettings(access).maxHours * 60);
            return Promise.reject({ message: false });
        }
    },

    // A gone session (401), a code no longer accepted, or an account no longer an operator: signed out.
    async checkError(error) {
        const asked = error?.body?.message ?? error?.message;
        if (error?.status === 401 || asked === 'MFA_REQUIRED' || asked === 'OPERATOR_REQUIRED') {
            if (asked === 'MFA_REQUIRED') noteSignOut('code_required');
            noteNotOperator({ message: asked });
            clearAccess();
            operator = null;
            return Promise.reject();
        }
    },

    async getIdentity() {
        const me = await loadOperator();
        return { id: me.user_id, fullName: me.full_name || me.email, email: me.email };
    },

    async getPermissions() {
        return [];
    },
};
