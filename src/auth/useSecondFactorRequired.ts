import { useEffect, useState } from 'react';
import { cachedAccess, loadAccess } from '../providers/access';
import { secondFactorRequired } from './session';

/**
 * Whether the sign-in asks for the authenticator's code (off during the testing
 * period, private.auth_settings.second_factor_required). The answer loaded at
 * sign-in is there at once, so a page does not flash the wrong wording;
 * undefined until known otherwise.
 */
export const useSecondFactorRequired = () => {
    const [required, setRequired] = useState<boolean | undefined>(() => {
        const access = cachedAccess();
        return access ? secondFactorRequired(access) : undefined;
    });
    useEffect(() => {
        let alive = true;
        loadAccess()
            .then((access) => alive && setRequired(secondFactorRequired(access)))
            .catch(() => alive && setRequired(true));
        return () => {
            alive = false;
        };
    }, []);
    return required;
};
