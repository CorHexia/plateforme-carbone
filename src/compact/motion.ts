import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// Small motions of the phone layout: tiles that glide to their new place
// when one opens, figures that count up as a page opens. Both stay still
// when the device asks for less motion.

/** The device asks for less motion (an accessibility setting): nothing glides, nothing counts. */
export const prefersReducedMotion = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const GLIDE: KeyframeAnimationOptions = { duration: 340, easing: EASE };
const RADIUS = 14;

const px = (value: number) => `${Math.round(value * 100) / 100}px`;
const clip = (right: number, bottom: number) => `inset(0 ${px(Math.max(0, right))} ${px(Math.max(0, bottom))} 0 round ${RADIUS}px)`;

/**
 * While tiles move, the page holds still. No scroll anchoring: Chrome keeps
 * the first thing in view still when the layout above it changes, and with
 * the page scrolled down that is a moving tile or the section under the
 * grid, so the whole page would jump; the grid grows downwards instead, as
 * anything that opens. And nothing sideways: a tile on its way in from the
 * right column is drawn past the screen's edge (hidden by its clip, but
 * still there), which would make the page wider for a moment.
 */
const hold = (grid: HTMLElement) => {
    document.documentElement.style.overflowAnchor = 'none';
    grid.style.overflowX = 'clip';
    return () => {
        document.documentElement.style.overflowAnchor = '';
        grid.style.overflowX = '';
    };
};

/** The content of a tile as it looked, to fade out over the new one: a copy that nothing can reach. */
const ghostOf = (body: HTMLElement) => {
    const ghost = body.cloneNode(true) as HTMLElement;
    ghost.querySelectorAll('.MuiTouchRipple-root').forEach((ripple) => ripple.remove());
    for (const element of [ghost, ...ghost.querySelectorAll('*')]) {
        for (const name of ['id', 'data-glide-body', 'data-glide-toggle', 'aria-controls', 'aria-expanded', 'aria-label']) element.removeAttribute(name);
    }
    ghost.classList.remove('Mui-focusVisible');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    Object.assign(ghost.style, { position: 'absolute', top: '0', left: '0', margin: '0', width: px(body.offsetWidth), height: px(body.offsetHeight), pointerEvents: 'none' });
    return ghost;
};

type Seen = { rect: DOMRect; state: string; ghost: HTMLElement | null };
type Snapshot = { height: number; tiles: Map<string, Seen>; turn: number };

/**
 * Tiles that glide from where they were to where they are once a grid
 * changes its layout (a tile opens across the width, the others make room).
 * Call `capture()` just before the change. Each tile is a `[data-glide=key]`
 * holding a `[data-glide-card]` (its card, which takes the new size: nothing
 * stretched) and a `[data-glide-body]` (its content, which rides on the card
 * and is uncovered as it grows). When a tile's `data-glide-state` changes
 * (wide, narrow, open), its new content fades in over a copy of the old
 * one fading out, so nothing inside it snaps. The grid's own height follows,
 * so the rest of the page slides instead of jumping. With `rise`, the tiles
 * also rise into place one after the other as the grid first shows.
 */
export const useGlide = <T extends HTMLElement>({ rise = false }: { rise?: boolean } = {}) => {
    const ref = useRef<T>(null);
    const snapshot = useRef<Snapshot | null>(null);
    const running = useRef<Animation[]>([]);
    // Each change is a turn; only the latest one lets go of the page.
    const turn = useRef(0);
    const release = useRef<() => void>(() => undefined);

    const start = (element: Element | null, keyframes: Keyframe[]) => {
        if (!element) return null;
        const animation = element.animate(keyframes, GLIDE);
        running.current.push(animation);
        return animation;
    };

    // Web animations, not CSS ones: a tile React moves in the page keeps its
    // place in the animation, where a CSS one would start over (a blink).
    useLayoutEffect(() => {
        const grid = ref.current;
        if (!rise || !grid || typeof grid.animate !== 'function' || prefersReducedMotion()) return;
        const animations = [...grid.querySelectorAll('[data-glide]')].map((tile, index) =>
            tile.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], {
                duration: 420,
                delay: index * 60,
                easing: EASE,
                fill: 'backwards',
            }),
        );
        running.current.push(...animations);
        return () => animations.forEach((animation) => animation.cancel());
    }, [rise]);

    const capture = useCallback(() => {
        const grid = ref.current;
        if (!grid) return;
        const mine = ++turn.current;
        release.current = hold(grid);
        if (typeof grid.animate !== 'function' || prefersReducedMotion()) {
            // Nothing glides: let go once the new layout is on screen.
            requestAnimationFrame(() => requestAnimationFrame(() => mine === turn.current && release.current()));
            return;
        }
        const tiles = new Map<string, Seen>();
        grid.querySelectorAll<HTMLElement>('[data-glide]').forEach((tile) => {
            // Measured on the card: where it is seen, even halfway through an earlier glide.
            const card = tile.querySelector<HTMLElement>('[data-glide-card]') ?? tile;
            const body = tile.querySelector<HTMLElement>('[data-glide-body]');
            tiles.set(tile.dataset.glide ?? '', { rect: card.getBoundingClientRect(), state: tile.dataset.glideState ?? '', ghost: body ? ghostOf(body) : null });
        });
        const height = grid.getBoundingClientRect().height;
        // Whatever still moves stops where it is: the next glide starts from there.
        running.current.forEach((animation) => animation.cancel());
        running.current = [];
        snapshot.current = { height, tiles, turn: mine };
        // No new layout came (nothing changed): let go at the next frame.
        requestAnimationFrame(() => {
            if (snapshot.current?.turn !== mine) return;
            snapshot.current = null;
            release.current();
        });
    }, []);

    useLayoutEffect(() => {
        const grid = ref.current;
        const before = snapshot.current;
        snapshot.current = null;
        if (!grid || !before) return;
        const height = grid.getBoundingClientRect().height;
        if (Math.abs(height - before.height) > 0.5) start(grid, [{ height: px(before.height) }, { height: px(height) }]);
        grid.querySelectorAll<HTMLElement>('[data-glide]').forEach((tile) => {
            const was = before.tiles.get(tile.dataset.glide ?? '');
            if (!was) return;
            const now = tile.getBoundingClientRect();
            const dx = was.rect.left - now.left;
            const dy = was.rect.top - now.top;
            const changed = was.state !== (tile.dataset.glideState ?? '');
            const moved = [dx, dy, was.rect.width - now.width, was.rect.height - now.height].some((delta) => Math.abs(delta) > 0.5);
            if (!changed && !moved) return;
            const from = `translate(${px(dx)}, ${px(dy)})`;
            start(tile.querySelector('[data-glide-card]'), [
                { transform: from, width: px(was.rect.width), height: px(was.rect.height) },
                { transform: 'none', width: px(now.width), height: px(now.height) },
            ]);
            const uncover = clip(now.width - was.rect.width, now.height - was.rect.height);
            start(
                tile.querySelector('[data-glide-body]'),
                changed
                    ? [
                          { transform: from, clipPath: uncover, opacity: 0 },
                          { opacity: 0, offset: 0.12 },
                          { opacity: 1, offset: 0.6 },
                          { transform: 'none', clipPath: clip(0, 0), opacity: 1 },
                      ]
                    : [
                          { transform: from, clipPath: uncover },
                          { transform: 'none', clipPath: clip(0, 0) },
                      ],
            );
            if (!changed || !was.ghost) return;
            const ghost = was.ghost;
            tile.appendChild(ghost);
            const fade = start(ghost, [
                { transform: from, clipPath: clip(0, 0), opacity: 1 },
                { opacity: 0, offset: 0.45 },
                { transform: 'none', clipPath: clip(ghost.offsetWidth - now.width, ghost.offsetHeight - now.height), opacity: 0 },
            ]);
            const drop = () => ghost.remove();
            if (!fade) drop();
            else {
                fade.onfinish = drop;
                fade.oncancel = drop;
            }
        });
        // Let go of the page once everything has landed (not on a clock: a slowed-down animation lands later).
        void Promise.allSettled(running.current.map((animation) => animation.finished)).then(() => before.turn === turn.current && release.current());
    });

    return { ref, capture };
};

/** 0 → 1 once, easing out, as the component first shows (1 at once when the device asks for less motion). */
export const useIntro = (duration = 650) => {
    const [progress, setProgress] = useState(() => (prefersReducedMotion() ? 1 : 0));
    useEffect(() => {
        if (prefersReducedMotion()) {
            setProgress(1);
            return;
        }
        let frame = 0;
        let start = 0;
        const tick = (now: number) => {
            start ||= now;
            const t = Math.min(1, (now - start) / duration);
            setProgress(1 - (1 - t) ** 3);
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [duration]);
    return progress;
};
