import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslate } from 'react-admin';
import { useBlocker, useNavigate, type BlockerFunction } from 'react-router-dom';
import { useConfirm } from './confirm';

// Typing that was not saved is never lost without a question. An edit in place
// already asks before its "Annuler" drops changes (InlineEditSection); here the
// same question is asked when the page itself is left with something typed:
// the menu, a link, the search, the browser's back button. Closing the tab or
// reloading gets the browser's own box.
//
// Forms say when they hold unsaved typing (useUnsavedWork; the app's Form does
// it for every form), and one guard in the layout asks. One guard, not one per
// form: the router only listens to the last blocker it was given, so a page
// with two forms would have protected one of them.

const holders = new Set<symbol>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
const anyUnsaved = () => holders.size > 0;

/** Whether some form holds typing that was not saved (a reload onto a new build waits for none: src/common/newBuild.tsx). */
export const hasUnsavedWork = anyUnsaved;
/** The same, as a value that re-renders when it changes. */
export const useHasUnsavedWork = () => useSyncExternalStore(subscribe, anyUnsaved);

/** While `unsaved`, leaving the page asks first. */
export const useUnsavedWork = (unsaved: boolean) => {
    useEffect(() => {
        if (!unsaved) return;
        const holder = Symbol('unsaved work');
        holders.add(holder);
        notify();
        return () => {
            holders.delete(holder);
            notify();
        };
    }, [unsaved]);
};

// A download is a navigation to the file's link: the page stays, but the
// browser would still show its "leave this site?" box over unsaved typing.
let expectedUnloadUntil = 0;

/** Call right before sending the browser to a file to download: that one departure is not a loss. */
export const expectUnload = () => {
    expectedUnloadUntil = Date.now() + 2000;
};

/** The sign-in page: reached when the session has ended, where staying on the page could save nothing. */
const SIGNED_OUT = '/login';

// Decided at the moment of leaving, from what the forms hold right then. Moving within the same
// page (a dialog opened from the address, a filter) is not leaving.
const shouldAsk: BlockerFunction = ({ currentLocation, nextLocation }) =>
    anyUnsaved() && nextLocation.pathname !== currentLocation.pathname && nextLocation.pathname !== SIGNED_OUT;

/**
 * Holds a departure back and asks, in the app's own dialog: "Continuer à
 * modifier" stays on the page as it was, "Abandonner" goes where the person
 * was going.
 */
const AskBeforeLeaving = () => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const navigate = useNavigate();
    const blocker = useBlocker(shouldAsk);
    const latest = useRef(blocker);
    latest.current = blocker;
    const asked = useRef(0);

    useEffect(() => {
        if (blocker.state !== 'blocked') return;
        const mine = ++asked.current;
        void confirm(translate('app.inline.discard'), { confirm: 'app.inline.discard_yes', cancel: 'app.inline.keep_editing' }).then((leave) => {
            // The answer goes to the departure held right now (a second "back" while the question was up
            // replaces the first), and only the latest question counts.
            const held = latest.current;
            if (mine !== asked.current || held.state !== 'blocked') return;
            try {
                if (leave) held.proceed();
                else held.reset();
            } catch {
                // The guard went away while the question was up (nothing is unsaved any more, e.g. the record was
                // read again): the router has dropped the departure it held. Leaving still means going there.
                if (leave) navigate(held.location);
            }
        });
        // Once per held departure: the blocker object itself changes on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [blocker.state]);

    // Closing the tab, reloading, typing another address: only the browser can ask.
    useEffect(() => {
        const warn = (event: BeforeUnloadEvent) => {
            if (Date.now() < expectedUnloadUntil) return;
            event.preventDefault();
            // Older browsers ask only when this is set.
            event.returnValue = true;
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, []);

    return null;
};

/**
 * Asks before a page holding unsaved typing is left (it uses the app's
 * dialog, so it sits inside ConfirmProvider, in the layout). It listens only
 * while something is unsaved: the router warns about every address change it
 * cannot hold back (one typed by hand) for as long as it is given a blocker.
 */
export const LeaveGuard = () => (useSyncExternalStore(subscribe, anyUnsaved) ? <AskBeforeLeaving /> : null);
