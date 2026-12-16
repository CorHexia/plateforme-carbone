import { useSyncExternalStore } from 'react';
import { getLayoutMode, isCompact, isNarrowViewport, setLayoutMode, subscribeLayoutMode, type LayoutMode } from './layoutMode';

/** The phone layout is on. Never useMediaQuery for this: it would ignore the "computer layout" switch. */
export const useCompact = (): boolean => useSyncExternalStore(subscribeLayoutMode, isCompact, () => false);

/** The computer layout was asked for on a phone-sized screen: the user may want the way back. */
export const useForcedDesktopOnPhone = (): boolean =>
    useSyncExternalStore(
        subscribeLayoutMode,
        () => getLayoutMode() === 'desktop' && isNarrowViewport(),
        () => false,
    );

/** The screen is phone-sized, whichever layout is shown. */
export const useNarrowViewport = (): boolean => useSyncExternalStore(subscribeLayoutMode, isNarrowViewport, () => false);

export const useLayoutMode = () => {
    const mode = useSyncExternalStore(subscribeLayoutMode, getLayoutMode, (): LayoutMode => 'auto');
    return { mode, setMode: setLayoutMode };
};
