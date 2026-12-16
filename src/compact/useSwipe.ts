import { useMemo, useRef, type TouchEvent } from 'react';

// A horizontal flick on a touch screen: pair the handlers
// with `touch-action: pan-y` so the browser keeps scrolling up and down and
// only the sideways flick is read here.

export type SwipeOptions = {
    /** Least sideways travel, px. */
    threshold?: number;
    /** The sideways travel must exceed the vertical one this many times (else it is a scroll). */
    ratio?: number;
    /** Slower gestures are drags, not flicks. */
    maxMs?: number;
};

/** 'next' = a flick to the left (the next photo), 'previous' = to the right; null: not a flick. */
export const resolveSwipe = (dx: number, dy: number, elapsedMs: number, { threshold = 56, ratio = 1.5, maxMs = 800 }: SwipeOptions = {}) => {
    if (elapsedMs > maxMs || Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * ratio) return null;
    return dx < 0 ? ('next' as const) : ('previous' as const);
};

export const useSwipe = ({ onNext, onPrevious, disabled, ...options }: SwipeOptions & { onNext?: () => void; onPrevious?: () => void; disabled?: boolean }) => {
    const latest = useRef({ onNext, onPrevious, disabled, options });
    latest.current = { onNext, onPrevious, disabled, options };
    const start = useRef<{ x: number; y: number; t: number } | null>(null);
    return useMemo(
        () => ({
            onTouchStart: (event: TouchEvent) => {
                if (event.touches.length !== 1) {
                    start.current = null;
                    return;
                }
                const touch = event.touches[0];
                start.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
            },
            onTouchCancel: () => {
                start.current = null;
            },
            onTouchEnd: (event: TouchEvent) => {
                const from = start.current;
                start.current = null;
                const current = latest.current;
                if (!from || current.disabled) return;
                const touch = event.changedTouches[0];
                const result = resolveSwipe(touch.clientX - from.x, touch.clientY - from.y, Date.now() - from.t, current.options);
                if (result === 'next') current.onNext?.();
                else if (result === 'previous') current.onPrevious?.();
            },
        }),
        [],
    );
};
