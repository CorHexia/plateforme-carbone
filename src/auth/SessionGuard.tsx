import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useLogout, useTranslate } from 'react-admin';
import { supabase } from '../lib/supabase';
import { loadAccess } from '../providers/access';
import {
    decodeClaims,
    durationLabel,
    isLocalSignOut,
    markActivity,
    noteSignOut,
    readActivity,
    secondFactorRequired,
    sessionEndsAt,
    sessionSettings,
    type SignOutReason,
} from './session';

const WARNING_SECONDS = 60;
const TICK_MS = 5_000;
// Writing on every mouse move would be wasteful: once in a while is enough.
const WRITE_EVERY_MS = 15_000;
// A password-only session asks this often whether the code has become required again.
const RECHECK_MS = 60_000;

type Limits = { idleMinutes: number; maxHours: number; endsAt: number | null };

/**
 * Signs out after idle_minutes without a click, a key or a scroll (48 h), with a
 * minute's warning, and when the session reaches its maximum length (6 days,
 * counted from the password step). Both come from private.auth_settings via
 * my_access(). Activity is shared by the app's tabs on this device, and it
 * cannot revive a session that is already over: a computer woken after a
 * weekend, or a browser reopened then, signs out before anything else.
 *
 * Also takes the user to the sign-in page when the session ends elsewhere:
 * another tab, an admin's reset, or (on Supabase's Pro plan) its own time-box
 * and inactivity timeout. And when the second factor is turned on in the console
 * while the session is password-only: the database then refuses
 * it, and the pages would only show nothing.
 */
export const SessionGuard = () => {
    const translate = useTranslate();
    const logout = useLogout();
    const [limits, setLimits] = useState<Limits | null>(null);
    const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
    const limitsRef = useRef<Limits | null>(null);
    const lastWrite = useRef(0);
    const leaving = useRef(false);

    const leave = useCallback(
        (reason: Extract<SignOutReason, 'idle' | 'expired' | 'ended' | 'code_required'>, minutes?: number) => {
            if (leaving.current) return;
            leaving.current = true;
            setSecondsLeft(null);
            noteSignOut(reason, minutes);
            void logout();
        },
        [logout],
    );

    /** Is the session over? Then sign out and say why (true). Otherwise shows or hides the warning. */
    const check = useCallback(
        (now = Date.now()) => {
            const current = limitsRef.current;
            if (!current || leaving.current) return leaving.current;
            if (current.endsAt !== null && now >= current.endsAt) {
                leave('expired', current.maxHours * 60);
                return true;
            }
            const idleLimit = current.idleMinutes * 60_000;
            const idleFor = now - readActivity(now);
            if (idleFor >= idleLimit) {
                leave('idle', current.idleMinutes);
                return true;
            }
            const left = Math.ceil((idleLimit - idleFor) / 1000);
            setSecondsLeft(left <= WARNING_SECONDS ? left : null);
            return false;
        },
        [leave],
    );

    // The limits, then a first check against the activity stored before this page loaded.
    useEffect(() => {
        let alive = true;
        loadAccess()
            .then((access) => {
                if (!alive) return;
                const { idleMinutes, maxHours } = sessionSettings(access);
                limitsRef.current = { idleMinutes, maxHours, endsAt: sessionEndsAt(access) };
                setLimits(limitsRef.current);
                check();
            })
            .catch(() => undefined);
        return () => {
            alive = false;
        };
    }, [check]);

    // Activity, written now and then (and ignored until the first check has run).
    useEffect(() => {
        const touch = () => {
            const now = Date.now();
            if (!limitsRef.current || now - lastWrite.current < WRITE_EVERY_MS) return;
            if (check(now)) return;
            lastWrite.current = now;
            markActivity(now);
            setSecondsLeft(null);
        };
        const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
        events.forEach((name) => window.addEventListener(name, touch, { passive: true, capture: true }));
        return () => events.forEach((name) => window.removeEventListener(name, touch, { capture: true }));
    }, [check]);

    // The clock: every few seconds, every second while the warning is up, and at once on waking.
    useEffect(() => {
        if (!limits) return;
        const timer = window.setInterval(() => check(), TICK_MS);
        const wake = () => {
            if (document.visibilityState === 'visible') check();
        };
        document.addEventListener('visibilitychange', wake);
        window.addEventListener('focus', wake);
        // Another tab's activity.
        window.addEventListener('storage', wake);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', wake);
            window.removeEventListener('focus', wake);
            window.removeEventListener('storage', wake);
        };
    }, [limits, check]);

    const warning = secondsLeft !== null;
    useEffect(() => {
        if (!warning) return;
        const timer = window.setInterval(() => check(), 1000);
        return () => window.clearInterval(timer);
    }, [warning, check]);

    // A password-only session (second factor not required): is that still enough? Asked now and
    // then and on coming back to the tab; sessions with the code are never asked.
    useEffect(() => {
        const recheck = async () => {
            if (leaving.current) return;
            const { data } = await supabase.auth.getSession();
            if (!data.session || decodeClaims(data.session.access_token)?.aal === 'aal2') return;
            const access = await loadAccess(true).catch(() => null);
            if (access && secondFactorRequired(access)) leave('code_required');
        };
        const timer = window.setInterval(() => void recheck(), RECHECK_MS);
        const wake = () => {
            if (document.visibilityState === 'visible') void recheck();
        };
        document.addEventListener('visibilitychange', wake);
        window.addEventListener('focus', wake);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', wake);
            window.removeEventListener('focus', wake);
        };
    }, [leave]);

    // A session ended somewhere else (not by this tab's own sign-out).
    useEffect(() => {
        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((event) => {
            if (event === 'SIGNED_OUT' && !isLocalSignOut()) leave('ended');
        });
        return () => subscription.unsubscribe();
    }, [leave]);

    const stay = () => {
        lastWrite.current = Date.now();
        markActivity(lastWrite.current);
        setSecondsLeft(null);
    };

    const idleMinutes = limits?.idleMinutes ?? sessionSettings(null).idleMinutes;
    return (
        <Dialog open={warning} onClose={stay} maxWidth="xs" fullWidth aria-labelledby="idle-title">
            <DialogTitle id="idle-title">{translate('app.session.idle_title')}</DialogTitle>
            <DialogContent>
                <Typography variant="body2">
                    {translate('app.session.idle_body', { duration: durationLabel(idleMinutes, translate), seconds: Math.max(secondsLeft ?? 0, 0) })}
                </Typography>
            </DialogContent>
            <DialogActions>
                <Button
                    color="inherit"
                    onClick={() => {
                        leaving.current = true;
                        setSecondsLeft(null);
                        void logout();
                    }}
                >
                    {translate('app.session.leave')}
                </Button>
                <Button variant="contained" onClick={stay} autoFocus>
                    {translate('app.session.stay')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
