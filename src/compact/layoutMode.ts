// One source of truth for the phone ("compact") layout.
//
// Compact = a screen narrower than 900 px (phones, tablets held upright),
// unless the computer layout was asked for on this device. The decision is
// mirrored on <html data-compact> so CSS (COMPACT_SEL in compactSx.ts, the
// theme's dialogs) and React (useCompact) always agree: nothing else measures
// the screen, so the switch flips every screen at once.
//
// Like the theme, the choice belongs to the device (localStorage), never to
// the account: it must not follow the user to their computer.
export type LayoutMode = 'auto' | 'desktop';

const KEY = 'plateforme-carbone.layout';
export const COMPACT_MEDIA = '(max-width: 899.95px)';

const listeners = new Set<() => void>();
let mql: MediaQueryList | null = null;

const read = (): LayoutMode => {
    try {
        return window.localStorage.getItem(KEY) === 'desktop' ? 'desktop' : 'auto';
    } catch {
        return 'auto';
    }
};

let mode: LayoutMode = typeof window === 'undefined' ? 'auto' : read();

const query = (): MediaQueryList | null => {
    if (mql) return mql;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
    mql = window.matchMedia(COMPACT_MEDIA);
    mql.addEventListener?.('change', sync);
    return mql;
};

export const getLayoutMode = (): LayoutMode => mode;

/** The screen is phone-sized, whatever was asked for. */
export const isNarrowViewport = (): boolean => query()?.matches ?? false;

export const isCompact = (): boolean => mode === 'auto' && isNarrowViewport();

export const applyLayoutModeToDom = () => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    html.dataset.layout = mode;
    if (isCompact()) html.setAttribute('data-compact', '');
    else html.removeAttribute('data-compact');
};

function sync() {
    applyLayoutModeToDom();
    listeners.forEach((listener) => listener());
}

export const setLayoutMode = (next: LayoutMode) => {
    if (next === mode) return;
    mode = next;
    try {
        if (next === 'auto') window.localStorage.removeItem(KEY);
        else window.localStorage.setItem(KEY, next);
    } catch {
        // Private browsing without storage: the choice lasts until the page reloads.
    }
    sync();
};

// Another tab switched: follow it.
if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
        if (event.key !== KEY) return;
        mode = read();
        sync();
    });
}

export const subscribeLayoutMode = (listener: () => void) => {
    query();
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
