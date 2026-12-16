import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME, isThemeName, type ThemeName } from './palettes';

// The theme belongs to the device, like the browser's own settings. It is kept
// apart from react-admin's store because signing out empties that one.
const KEY = 'plateforme-carbone.theme';

const read = (): ThemeName => {
    try {
        const value = window.localStorage.getItem(KEY);
        return isThemeName(value) ? value : DEFAULT_THEME;
    } catch {
        return DEFAULT_THEME;
    }
};

let current = read();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// Another tab picked a theme: follow it.
window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    current = read();
    notify();
});

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const setThemeName = (name: ThemeName) => {
    current = name;
    try {
        window.localStorage.setItem(KEY, name);
    } catch {
        // Private browsing without storage: the theme lasts until the page reloads.
    }
    notify();
};

/** The theme picked on this device (Forêt until one is picked). */
export const useThemeName = () => useSyncExternalStore(subscribe, () => current);
