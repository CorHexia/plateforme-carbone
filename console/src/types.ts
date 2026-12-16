// What the console's functions answer (migrations 20261126180000_operator_console,
// 20261214100000_single_organization, 20261214101000_first_run_console).

export type Role = 'admin' | 'manager' | 'advisor' | 'viewer' | 'partner';
export const TEAM_ROLES = ['admin', 'manager', 'advisor', 'viewer'] as const;

/** What anyone learns before signing in (public.platform_identity). */
export type PlatformIdentity = { configured: boolean; name: string | null; logo: string | null };

/** The installation's one organization (operator_organization). */
export type Organization = {
    name: string;
    country_code: string;
    created_at: string;
    /** A data: URL, ready for an <img>. */
    logo: string | null;
    logo_updated_at: string | null;
    members: number;
    disabled: number;
    admins: number;
};

/** The platform's sign-in settings (private.auth_settings, operator_auth_settings). */
export type AuthSettings = {
    second_factor_required: boolean;
    session_max_hours: number;
    idle_minutes: number;
    updated_at: string;
    members_without_mfa: number;
};

/** One account (private.account_summary). */
export type AccountSummary = {
    user_id: string;
    email: string;
    full_name: string | null;
    created_at: string;
    last_sign_in_at: string | null;
    has_password: boolean;
    temporary_password: boolean;
    mfa_enabled: boolean;
    mfa_enabled_at: string | null;
    mfa_pending: boolean;
    live_sessions: number;
    is_operator: boolean;
};

/** A line of operator_accounts: an account, with its access to the organization if it has one. */
export type AccountLine = AccountSummary & {
    membership_id: string | null;
    role: Role | null;
    status: 'active' | 'disabled' | null;
    partner_name: string | null;
};

export type LogEntry = {
    id: number;
    created_at: string;
    actor_id: string | null;
    actor_email: string | null;
    action: LogAction;
    organization_id: string | null;
    organization_name: string | null;
    user_id: string | null;
    user_email: string | null;
    details: Record<string, unknown>;
};

export type LogAction =
    | 'organization.created'
    | 'organization.updated'
    | 'member.added'
    | 'member.updated'
    | 'mfa.reset'
    | 'sessions.ended'
    | 'password.temporary'
    | 'password.email'
    | 'release.updated'
    | 'setup.completed'
    | 'settings.updated';

/** What the platform's open pages do when a newer version is online (public.app_release). */
export type ReleaseMode = 'silent' | 'notify' | 'force';
export type Release = { mode: ReleaseMode; message: string | null; updated_at: string };

export type AccountDetail = AccountSummary & {
    email_confirmed_at: string | null;
    banned_until: string | null;
    memberships: {
        membership_id: string;
        organization_id: string;
        organization_name: string;
        role: Role;
        status: 'active' | 'disabled';
        partner_name: string | null;
        created_at: string;
    }[];
    factors: { id: string; friendly_name: string | null; factor_type: string; status: string; created_at: string; last_challenged_at: string | null }[];
    sessions: { id: string; created_at: string; refreshed_at: string | null; aal: string | null; user_agent: string | null; ip: string | null; expired: boolean }[];
    log: LogEntry[];
};

export type Operator = { user_id: string; email: string; full_name: string | null };
