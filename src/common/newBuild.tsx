import { forwardRef, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Snackbar, Stack } from '@mui/material';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { useTranslate } from 'react-admin';
import { supabase } from '../lib/supabase';
import { expectUnload, hasUnsavedWork, useHasUnsavedWork } from './unsaved';

// A page left open keeps running the build it was loaded with, however many
// have been put online since. In December 2026 a tab opened before the
// authenticator's code was switched off still asked for it days later, and
// "reload the page" did not reach everyone. So the page watches for a newer
// build itself.
//
// What it does then is an operator's choice, in the console (Mises à jour,
// private.app_release):
//   silent  nothing; the page takes the new build the next time it loads;
//   notify  a banner, with "Recharger" and "Plus tard" (put off until the next build);
//   force   the banner stays and the page reloads after 10 seconds, once no
//           form holds unsaved typing.
// The sign-in page moves onto a newer build at once whatever the choice: nobody
// loses anything there, and an old one may still sign people in the old way.
//
// index.html says which build is online: browsers never keep it
// (selfhost/web/Caddyfile) and it names the build's entry script, whose name changes
// with every build. It is also the last file a deployment sends, so once it
// names a new build that build's files are there. No version file to keep in
// step with it.

/** The entry script index.html names: /assets/index-<hash>.js. */
const ENTRY = /<script\b[^>]*\bsrc="([^"]*\/assets\/index-[^"]+\.js)"/;
/** The build this tab last reloaded itself for, so that a reload that brings the same page back is not repeated. */
const RELOADED_FOR = 'plateforme-carbone.reloaded-for';
/** The build put off with "Plus tard", in this tab. */
const PUT_OFF = 'plateforme-carbone.update-put-off';
const MIN_GAP_MS = 30_000;
const CHECK_EVERY_MS = 2 * 60_000;
const FORCE_SECONDS = 10;

const running = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src') ?? null;

let newer: string | null = null;
let lastAsked = 0;
let asking: Promise<boolean> | null = null;

// The answer to "is a newer build online?": the newest one found, or null. Kept between two
// questions; each answer replaces it (a later build, or the page's own again after a rollback).
const ask = async () => {
    const mine = running();
    if (!mine) return false;
    // The query keeps any cache on the way (the host's CDN) from answering instead of the server.
    const page = await fetch(`${import.meta.env.BASE_URL}index.html?build=${Date.now()}`, { cache: 'no-store' });
    if (!page.ok) return newer !== null;
    const online = ENTRY.exec(await page.text())?.[1];
    if (!online) return newer !== null;
    if (online === mine) {
        newer = null;
        return false;
    }
    if (online !== newer) {
        // Uploaded by hand, the new index.html can arrive before the files it names: wait for them.
        const entry = await fetch(online, { method: 'HEAD', cache: 'no-store' });
        if (!entry.ok) return newer !== null;
        newer = online;
    }
    return true;
};

/** Whether a newer build than this page's is online. Asks the server at most every 30 s, and answers from the last answer in between. */
export const newBuildOnline = (): Promise<boolean> => {
    if (!import.meta.env.PROD) return Promise.resolve(false);
    if (asking) return asking;
    if (Date.now() - lastAsked < MIN_GAP_MS) return Promise.resolve(newer !== null);
    lastAsked = Date.now();
    asking = ask()
        .catch(() => newer !== null)
        .finally(() => {
            asking = null;
        });
    return asking;
};

/**
 * Reloads the page onto the newer build, if one was found, once per build:
 * should the reload bring the old page back (a cache that ignores the rules),
 * the tab stays as it is instead of reloading in a loop.
 */
export const reloadOntoNewBuild = () => {
    if (!newer) return false;
    try {
        if (sessionStorage.getItem(RELOADED_FOR) === newer) return false;
        sessionStorage.setItem(RELOADED_FOR, newer);
    } catch {
        // No storage, so no way to know whether this already happened: rather no reload than a loop.
        return false;
    }
    // Nothing unsaved is left at this point: the browser's own "leave this site?" box has nothing to protect.
    expectUnload();
    window.location.reload();
    return true;
};

/**
 * Asks whether a newer build is online when the page opens, when it comes back
 * into view or gets the focus, when the network comes back, and every 2 minutes
 * while it is in view; gives `onAnswer` each answer.
 */
export const useNewBuildWatch = (onAnswer: (found: boolean) => void) => {
    const latest = useRef(onAnswer);
    latest.current = onAnswer;
    useEffect(() => {
        if (!import.meta.env.PROD) return;
        const check = () => {
            if (document.visibilityState !== 'visible') return;
            void newBuildOnline().then((found) => latest.current(found));
        };
        check();
        const timer = window.setInterval(check, CHECK_EVERY_MS);
        document.addEventListener('visibilitychange', check);
        window.addEventListener('focus', check);
        window.addEventListener('online', check);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', check);
            window.removeEventListener('focus', check);
            window.removeEventListener('online', check);
        };
    }, []);
};

// Inside the app ------------------------------------------------------------------------------------

type Release = { mode: 'silent' | 'notify' | 'force'; message: string | null };

/** The operator's choice (public.app_release). Unreadable means nothing is shown. */
const readRelease = async (): Promise<Release | null> => {
    const { data, error } = await supabase.rpc('app_release');
    return error || !data ? null : (data as Release);
};

const storedPutOff = () => {
    try {
        return sessionStorage.getItem(PUT_OFF);
    } catch {
        return null;
    }
};

/**
 * The banner of a page that is behind, as the operator chose it. The choice is
 * read again at every check while the page is behind, so a change in the
 * console reaches open pages within minutes, or as soon as someone comes back
 * to one. "Recharger" is the browser's own reload: it still asks over unsaved
 * typing.
 */
export const NewBuildBanner = () => {
    const translate = useTranslate();
    const unsaved = useHasUnsavedWork();
    const [release, setRelease] = useState<Release | null>(null);
    const [putOff, setPutOff] = useState(storedPutOff);
    const [seconds, setSeconds] = useState<number | null>(null);

    // Behind: the choice is read again at each answer. Up to date again (a version taken back): no banner.
    useNewBuildWatch((found) => {
        if (!found) {
            setRelease(null);
            return;
        }
        void readRelease().then((answer) => {
            if (answer) setRelease(answer);
        });
    });

    const forced = release?.mode === 'force';
    const shown = release !== null && release.mode !== 'silent' && (forced || putOff !== newer);
    const counting = shown && forced && !unsaved;

    // Forced: ten seconds, started again whenever unsaved typing held it back.
    useEffect(() => setSeconds(counting ? FORCE_SECONDS : null), [counting]);
    useEffect(() => {
        if (seconds === null) return;
        if (seconds <= 0) {
            if (!hasUnsavedWork()) reloadOntoNewBuild();
            return;
        }
        const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
        return () => window.clearTimeout(timer);
    }, [seconds]);

    if (!shown) return null;

    const putItOff = () => {
        if (!newer) return;
        try {
            sessionStorage.setItem(PUT_OFF, newer);
        } catch {
            // Without storage it comes back at the next page load, which is the new build anyway.
        }
        setPutOff(newer);
    };
    const left = seconds ?? FORCE_SECONDS;

    return (
        <Snackbar open anchorOrigin={{ vertical: 'top', horizontal: 'center' }} sx={{ '@media print': { display: 'none' } }}>
            <UpdateBannerView
                mode={forced ? 'force' : 'notify'}
                message={release.message}
                detail={unsaved ? translate('app.update.waiting') : left > 0 ? translate('app.update.reloading_in', { smart_count: left }) : translate('app.update.reload_now')}
                onLater={putItOff}
                onReload={() => window.location.reload()}
            />
        </Snackbar>
    );
};

/**
 * The banner itself, also shown as a preview in the operator console. Forced, it
 * has a second line, always there, that says when (`detail`); notified, it can
 * be put off.
 */
// A ref, because the snackbar's transition moves it.
export const UpdateBannerView = forwardRef<
    HTMLDivElement,
    { mode: 'notify' | 'force'; message: string | null; detail: string; onLater?: () => void; onReload?: () => void }
>(({ mode, message, detail, onLater, onReload }, ref) => {
    const translate = useTranslate();
    const forced = mode === 'force';
    return (
        <Alert
            ref={ref}
            role="alert"
            data-update-banner={mode}
            severity={forced ? 'warning' : 'info'}
            variant="filled"
            icon={<RefreshRoundedIcon />}
            sx={{ alignItems: 'center', boxShadow: 6, maxWidth: 640 }}
            action={
                <Stack direction="row" gap={1} alignItems="center">
                    {!forced && (
                        <Button color="inherit" size="small" onClick={onLater}>
                            {translate('app.update.later')}
                        </Button>
                    )}
                    <Button color="inherit" size="small" variant="outlined" onClick={onReload}>
                        {translate('app.update.reload')}
                    </Button>
                </Stack>
            }
        >
            {message || translate(forced ? 'app.update.forced_body' : 'app.update.body')}
            {forced && (
                <Box component="span" sx={{ display: 'block', opacity: 0.92 }}>
                    {detail}
                </Box>
            )}
        </Alert>
    );
});
