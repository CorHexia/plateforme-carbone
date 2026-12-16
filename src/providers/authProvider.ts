import type { AuthProvider } from 'react-admin';
import type { User } from '@supabase/supabase-js';
import { waitForMailLink } from '../auth/mailLink';
import {
    beginLocalSignOut,
    decodeClaims,
    endLocalSignOut,
    markActivity,
    noteSignOut,
    secondFactorRequired,
    sessionEndsAt,
    sessionSettings,
} from '../auth/session';
import { supabase } from '../lib/supabase';
import { canWriteProducers, clearAccess, currentMembership, isPartnerUser, loadAccess } from './access';

/** The library's rule (authz.can_write_library_entry): the author, or, for a shared entry, those who manage the library. */
const canChangeLibraryEntry = (permissions: string[], userId: string, entry: { created_by?: unknown; private_to?: unknown }) =>
    (entry.created_by === userId && permissions.includes('library.write')) || (!entry.private_to && permissions.includes('library.manage'));

const READ_ACTIONS = new Set(['list', 'show', 'read', 'export']);

type LoginParams = {
    email?: string;
    password?: string;
    /** The second step: the code of the authenticator app. */
    totpCode?: string;
    /**
     * A session is already open: the authenticator was just set up (aal2), or the
     * sign-in page found one at load (a password-only one is enough while the
     * second factor is off).
     */
    resume?: boolean;
};

// Carried between the password step and the code step. Another tab can clear
// the shared auth storage in between; listFactors() would then report "not
// enrolled" instead of "no session".
let pendingFactorId: string | null = null;

const verifiedTotp = (user?: User | null) =>
    user?.factors?.find((factor) => factor.factor_type === 'totp' && factor.status === 'verified')?.id ?? null;

const codeError = (code?: string, message?: string) =>
    ({ mfa_verification_failed: 'app.mfa.invalid_code', mfa_challenge_expired: 'app.mfa.invalid_code', over_request_rate_limit: 'app.mfa.too_many' })[
        code ?? ''
    ] ?? message ?? 'ra.auth.sign_in_error';

/** Ends this device's session only (the default would sign the user out everywhere). */
const signOutHere = async () => {
    clearAccess();
    pendingFactorId = null;
    beginLocalSignOut();
    try {
        await supabase.auth.signOut({ scope: 'local' });
    } finally {
        endLocalSignOut();
    }
};

// Supabase Auth's refusals at the password step. user_banned: no active access is left
// (migration 20261126200000 blocks the account when the last membership is disabled).
const SIGN_IN_ERRORS: Record<string, string> = {
    invalid_credentials: 'app.auth.invalid_credentials',
    user_banned: 'app.auth.account_disabled',
};

export const authProvider: AuthProvider = {
    // Three steps: the password; then the authenticator's
    // code (MFA_REQUIRED), or its setup when the account has none yet
    // (MFA_SETUP_REQUIRED). The database refuses everything but a password-and-code
    // (aal2) session, partner users included (migration 20261126120000), unless
    // its switch says otherwise: when the organization does not require the second
    // factor, the password is the only step (private.auth_settings.second_factor_required).
    async login({ email = '', password = '', totpCode, resume }: LoginParams) {
        if (resume) {
            const access = await loadAccess(true);
            if (access.memberships.length === 0) {
                await signOutHere();
                throw new Error('app.auth.no_membership');
            }
            const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (data?.currentLevel !== 'aal2' && secondFactorRequired(access)) throw new Error('MFA_SETUP_REQUIRED');
            markActivity();
            return;
        }

        if (!totpCode) {
            const { data, error } = await supabase.auth.signInWithPassword({ email, password });
            if (error) {
                throw new Error(SIGN_IN_ERRORS[error.code ?? ''] ?? error.message);
            }
            // my_access answers at aal1: an account without an organization is turned away before any code.
            const access = await loadAccess(true);
            if (access.memberships.length === 0) {
                await signOutHere();
                throw new Error('app.auth.no_membership');
            }
            // Second factor not required: the password is enough, with or without an authenticator.
            if (!secondFactorRequired(access)) {
                pendingFactorId = null;
                markActivity();
                return;
            }

            pendingFactorId = verifiedTotp(data.user);
            const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (level?.currentLevel === 'aal2') {
                pendingFactorId = null;
                markActivity();
                return;
            }
            // Never fall through to success: without a factor, the setup comes first.
            throw new Error(pendingFactorId ? 'MFA_REQUIRED' : 'MFA_SETUP_REQUIRED');
        }

        let {
            data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
            // The password session went away between the two steps (another tab): sign in again.
            const again = await supabase.auth.signInWithPassword({ email, password });
            if (again.error || !again.data.session) throw new Error('app.mfa.session_lost');
            session = again.data.session;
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
        await loadAccess(true);
        // A new session starts its idle clock now, whatever an older one left behind.
        markActivity();
    },

    async logout() {
        await signOutHere();
    },

    // A session past its length is not signed in, nor a password alone while the
    // code is required: back to the sign-in page (the database would refuse every
    // request anyway).
    async checkAuth() {
        // Opened from a "forgot password" e-mail: let it reach the reset page first,
        // or react-admin would sign that session out (src/auth/mailLink.ts).
        await waitForMailLink();
        const { data } = await supabase.auth.getSession();
        if (!data.session) return Promise.reject({ message: false });

        // my_access answers a password-only session too: it says whether that is enough.
        const access = await loadAccess();
        if (secondFactorRequired(access) && decodeClaims(data.session.access_token)?.aal !== 'aal2') return Promise.reject({ message: false });
        const endsAt = sessionEndsAt(access);
        if (endsAt !== null && Date.now() >= endsAt) {
            noteSignOut('expired', sessionSettings(access).maxHours * 60);
            return Promise.reject({ message: false });
        }
    },

    // 401 means the session is gone, and MFA_REQUIRED that the database no longer
    // accepts it (ended, too old, or password only while the code is required).
    // A 403 is a refused action (RLS): the user stays signed in and sees the error.
    async checkError(error) {
        const asked = error?.body?.message ?? error?.message;
        if (error?.status === 401 || asked === 'MFA_REQUIRED') {
            if (asked === 'MFA_REQUIRED') {
                // While no code is asked (the answer cached at sign-in), the session simply ended.
                const access = await loadAccess().catch(() => null);
                noteSignOut(secondFactorRequired(access) ? 'code_required' : 'ended');
            }
            clearAccess();
            return Promise.reject();
        }
    },

    async getIdentity() {
        const access = await loadAccess();
        const membership = currentMembership(access);
        return {
            id: access.user_id,
            fullName: access.profile?.full_name || access.profile?.email || '',
            email: access.profile?.email ?? '',
            organizationId: membership?.organization_id,
            organizationName: membership?.organization_name,
            role: membership?.role,
            mustChangePassword: access.profile?.must_change_password ?? false,
        };
    },

    // Signed out: no permissions, at once. A refusal would be retried three times
    // by react-admin (after 1, 2 then 4 s), keeping its "Chargement" page on screen
    // for 7 s before the sign-in page. Sign-out clears this answer, sign-in asks again.
    async getPermissions() {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return [];
        const access = await loadAccess();
        return currentMembership(access)?.permissions ?? [];
    },

    // Hides buttons and guards routes; the database enforces the same rules.
    async canAccess({ resource, action, record }) {
        const access = await loadAccess();
        const permissions = currentMembership(access)?.permissions ?? [];

        // Partner users have their portal (public.partner_portal), no resource of the team's.
        if (isPartnerUser(permissions)) return resource === 'notifications';
        if (resource === 'memberships') return permissions.includes('members.manage');
        if (READ_ACTIONS.has(action)) return true;

        // The library (20261214150000): those who write it add; an entry (and its file) is changed by its author, and
        // a shared one by those who manage the library. A personal entry is its author's alone.
        if (resource === 'library_entries') {
            if (action === 'create' || !record) return permissions.includes('library.write');
            return canChangeLibraryEntry(permissions, access.user_id, record);
        }
        if ((resource === 'documents' || resource === 'document_versions') && record?.library_entry_id) {
            // The entry's author and whether it is personal come with the file (LibraryDialog); the file's own creator is the author otherwise.
            const entry = (record.library_entry as { created_by: string | null; private_to: string | null } | undefined) ?? {
                created_by: (record.created_by as string | null) ?? null,
                private_to: null,
            };
            return canChangeLibraryEntry(permissions, access.user_id, entry);
        }

        if (resource === 'producers') {
            if (action === 'create') return permissions.includes('producers.create');
            if (action === 'delete') return permissions.includes('producers.delete');
            return canWriteProducers(permissions);
        }
        if (resource === 'emission_estimates') {
            return action === 'create' && canWriteProducers(permissions);
        }
        // A document of no producer (the organization's own, a project's, a partner's): those who write
        // every producer's documents, or who manage its project or partner (public.documents' policies).
        if ((resource === 'documents' || resource === 'document_versions') && record && 'producer_id' in record && !record.producer_id) {
            return (
                permissions.includes('producers.write_all') ||
                (Boolean(record.project_id) && permissions.includes('projects.manage')) ||
                (Boolean(record.partner_id) && permissions.includes('partners.manage'))
            );
        }
        if (
            [
                'producer_contacts', 'farms', 'livestock_inventories', 'farm_inputs', 'documents', 'document_versions',
                'farm_practices', 'farm_practice_years', 'farm_practice_notes', 'farm_carbon_assessments',
            ].includes(resource)
        ) {
            return canWriteProducers(permissions);
        }
        if (resource === 'partners') return permissions.includes('partners.manage');
        // The outside organizations that are not partners (auditors, laboratories…): their own table and permission.
        if (resource === 'external_parties') return permissions.includes('external_parties.manage');
        // What partners see of a producer's documents is decided by those who manage partners.
        if (resource === 'document_shares') return permissions.includes('partners.manage');
        if (['projects', 'project_partners', 'project_farms'].includes(resource)) return permissions.includes('projects.manage');
        // Livrables, their steps and links: written by deliverables.write (admins, managers, advisors).
        // Deleting a livrable is for its author or deliverables.manage: the database decides, the dialog asks the same.
        if (['deliverables', 'deliverable_steps', 'deliverable_links'].includes(resource)) {
            return permissions.includes('deliverables.write') || permissions.includes('deliverables.manage');
        }
        // Handing a farm over takes both producers; the database checks it, this only shows the buttons.
        if (resource === 'farm_transfers') return canWriteProducers(permissions);
        // The practice catalogue and the organization's lists: admins (settings.manage).
        if (['practices', 'partner_types', 'external_party_types', 'client_types', 'event_types', 'document_categories'].includes(resource)) {
            return permissions.includes('settings.manage');
        }
        // Who may change a given event is decided by the database (creator,
        // participants, or calendar.manage); this only hides the buttons.
        if (resource === 'calendar_events') return permissions.includes('calendar.write');
        if (resource === 'notifications') return true; // one's own only (RLS)
        // Notes: anyone on the team writes their own; the database lets only the author change one.
        if (resource === 'notes' || resource === 'note_shares') return true;
        return false;
    },
};
