import { useTranslate } from 'react-admin';
import { cachedAccess } from '../providers/access';

/** How long a temporary password works when the database does not say (private.temporary_password_hours). */
const DEFAULT_HOURS = 72;

/**
 * "It stops working after 3 days.": said under a temporary password while it is
 * typed, and with the credentials to pass on. The database empties a temporary
 * password nobody replaced in that time (migration 20261130140300).
 */
export const useTemporaryPasswordLife = () => {
    const translate = useTranslate();
    const hours = cachedAccess()?.session?.temporary_password_hours ?? DEFAULT_HOURS;
    return hours % 24 === 0
        ? translate('app.members.password_life', { smart_count: hours / 24 })
        : translate('app.members.password_life_hours', { smart_count: hours });
};
