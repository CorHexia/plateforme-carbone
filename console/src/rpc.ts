import { supabase } from '@app/lib/supabase';

/** A refused call, with what react-admin's checkError reads (status, message). */
export class RpcError extends Error {
    status: number;
    code?: string;
    constructor(message: string, status: number, code?: string) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

/** The database's messages the console words itself; anything else is shown as it comes. */
const KNOWN: Record<string, string> = {
    OPERATOR_REQUIRED: 'console.errors.operator_required',
    MFA_REQUIRED: 'console.errors.mfa_required',
    OWN_ACCOUNT: 'console.errors.own_account',
    ACCOUNT_NOT_FOUND: 'console.errors.account_not_found',
    ORGANIZATION_NOT_FOUND: 'console.errors.organization_not_found',
    MEMBERSHIP_NOT_FOUND: 'console.errors.membership_not_found',
    PARTNER_MEMBERSHIP: 'console.errors.partner_membership',
    // An operator's account belongs to no organization (migration 20261130140000).
    OPERATOR_ACCOUNT: 'console.errors.operator_account',
    // The caller is still on a temporary password (migration 20261130140300).
    PASSWORD_CHANGE_REQUIRED: 'console.errors.password_change_required',
    'invalid e-mail address': 'console.errors.invalid_email',
    'invalid role': 'console.errors.invalid_role',
    'the organization needs a name': 'console.errors.name_required',
    'a temporary password needs at least 14 characters': 'console.errors.temporary_too_short',
    'an organization needs at least one active admin': 'console.errors.last_admin',
    // What open pages do when a newer version is online (migration 20261209120000).
    'invalid mode': 'console.errors.invalid_mode',
    'the message is too long': 'console.errors.message_too_long',
    // One organization, its first run and its settings (migrations 20261214100000, 20261214101000).
    ONE_ORGANIZATION: 'console.errors.one_organization',
    ALREADY_SET_UP: 'console.errors.already_set_up',
    SETUP_CODE_INVALID: 'console.errors.setup_code_invalid',
    ACCOUNT_EXISTS: 'console.errors.account_exists',
    'invalid country': 'console.errors.invalid_country',
    'a password needs at least 12 characters': 'console.errors.password_too_short',
    'invalid image': 'console.errors.invalid_image',
    'the image is too large': 'console.errors.image_too_large',
    'invalid session length': 'console.errors.invalid_session_length',
    'invalid idle time': 'console.errors.invalid_idle_time',
    'the idle time is longer than the session': 'console.errors.idle_over_session',
};

/** A translation key for the error, or its own message. */
export const errorKey = (error: unknown): string => {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    return KNOWN[message] ?? (message || 'ra.notification.http_error');
};

/** Calls a function of the database (through its door in public). */
export const callRpc = async <T>(name: string, args?: Record<string, unknown>): Promise<T> => {
    const { data, error, status } = await supabase.rpc(name, args);
    if (error) throw new RpcError(error.message, status, error.code);
    return data as T;
};
