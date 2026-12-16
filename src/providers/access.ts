import { supabase } from '../lib/supabase';

export type Role = 'admin' | 'manager' | 'advisor' | 'viewer' | 'partner';

export type Membership = {
    organization_id: string;
    organization_name: string;
    role: Role;
    /** The partner a partner user represents. */
    partner_id: string | null;
    partner_name: string | null;
    permissions: string[];
};

export type Access = {
    user_id: string;
    profile: { email: string; full_name: string | null; locale: 'fr' | 'en'; must_change_password: boolean } | null;
    memberships: Membership[];
    /**
     * How long a session may last and when this one began (private.auth_settings, auth.sessions),
     * and whether the sign-in asks for the authenticator's code (the organization's choice).
     * Also how long a temporary password works before the database empties it.
     */
    session?: {
        max_hours: number;
        idle_minutes: number;
        started_at: string | null;
        second_factor_required?: boolean;
        temporary_password_hours?: number;
    };
};

let pending: Promise<Access> | null = null;
// The last answer, for code that cannot wait (a page's first paint).
let latest: Access | null = null;

const fetchAccess = async (): Promise<Access> => {
    // Anonymous visitors may not call my_access (it would answer 401).
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) throw new Error('ra.auth.auth_check_error');

    const { data, error } = await supabase.rpc('my_access');
    if (error) throw error;
    return data as Access;
};

/**
 * Who the user is and what their role allows, from public.my_access(). Cached
 * until sign-out; RLS remains the real gate, this only shapes the UI.
 */
export const loadAccess = (refresh = false): Promise<Access> => {
    if (pending && !refresh) return pending;

    const request = fetchAccess();
    request.then(
        (access) => {
            if (pending === request) latest = access;
        },
        () => {
            if (pending === request) pending = null;  // a failed load is retried next time
        },
    );
    pending = request;
    return request;
};

export const clearAccess = () => {
    pending = null;
    latest = null;
};

/** The answer loaded last (null before the first one, and after sign-out). */
export const cachedAccess = () => latest;

/**
 * The user's place in the organization. The database holds one organization (20261214100000),
 * so an account has at most one membership; my_access lists only active ones.
 */
export const currentMembership = (access: Access): Membership | undefined => access.memberships[0];

export const canWriteProducers = (permissions: string[]) =>
    permissions.includes('producers.write_all') || permissions.includes('producers.write_assigned');

/**
 * A partner user: someone of a partner organization who follows its projects
 * in the partner portal, and sees none of the team's pages.
 */
export const isPartnerUser = (permissions: unknown) =>
    Array.isArray(permissions) && permissions.includes('projects.read_partner') && !permissions.includes('organization.read');
