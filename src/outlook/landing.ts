// Coming back from Microsoft's sign-in page (docs/outlook-sync.md, section 8).
//
// Microsoft sends the person back to the platform's own address with `?code=…&state=outlook.…`
// (or `?error=…` when they cancelled). The address is read here once, when the app's code loads,
// before Supabase's client or the router look at it: what Microsoft sent is set aside for the
// Outlook card (Paramètres → Mon compte), and the address becomes that page's. The code is worth
// nothing without the secret and the verifier, which only the server holds.

const KEY = 'plateforme.outlook.landing';

export type OutlookLanding = { code: string | null; state: string; error: string | null; description: string | null };

const read = () => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const state = params.get('state');
    if (!state?.startsWith('outlook.')) return;
    const landing: OutlookLanding = { code: params.get('code'), state, error: params.get('error'), description: params.get('error_description') };
    try {
        sessionStorage.setItem(KEY, JSON.stringify(landing));
    } catch {
        // Storage refused (private mode): the person starts linking again.
    }
    window.history.replaceState(null, '', `${window.location.pathname}#/settings?tab=account`);
};

read();

/** What Microsoft sent, once: the next call returns null. */
export const takeOutlookLanding = (): OutlookLanding | null => {
    try {
        const raw = sessionStorage.getItem(KEY);
        if (!raw) return null;
        sessionStorage.removeItem(KEY);
        return JSON.parse(raw) as OutlookLanding;
    } catch {
        return null;
    }
};
