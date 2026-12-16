// Opens the producer search from anywhere (the top bar button, a future empty
// state) without threading props through react-admin's layout.

const OPEN_EVENT = 'plateforme-carbone:open-search';

export const openSearch = () => window.dispatchEvent(new Event(OPEN_EVENT));

export const onOpenSearch = (listener: () => void) => {
    window.addEventListener(OPEN_EVENT, listener);
    return () => window.removeEventListener(OPEN_EVENT, listener);
};

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/**
 * ⌘ K on a Mac, Ctrl K elsewhere. With Shift too. On a Mac,
 * Ctrl K stays the text fields' "delete to the end of the line".
 */
export const isSearchShortcut = (event: KeyboardEvent) =>
    (isMac() ? event.metaKey : event.ctrlKey) &&
    !event.altKey &&
    !event.repeat &&
    // Chrome's autofill sends key events without a key.
    (event.code === 'KeyK' || event.key?.toLowerCase() === 'k');

export const shortcutLabel = () => (isMac() ? '⌘K' : 'Ctrl K');

/** The modifier shown next to Enter in the hints: ⌘↵ or Ctrl ↵. */
export const modifierLabel = () => (isMac() ? '⌘' : 'Ctrl ');
