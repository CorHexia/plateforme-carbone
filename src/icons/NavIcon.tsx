import type { CSSProperties, ReactNode } from 'react';

/** The area an icon belongs to: picks the --app-nav-* colour pair it draws with. */
export type NavTone =
    | 'overview'
    | 'producers'
    | 'farms'
    | 'documents'
    | 'photos'
    | 'calendar'
    | 'calculator'
    | 'team'
    | 'partners'
    | 'projects'
    | 'practices'
    | 'settings';

export type NavIconProps = {
    /** Rendered box in px; the artwork is drawn on a 24 px grid. */
    size?: number;
    /** Overrides the icon's own colour pair. */
    tone?: NavTone;
    /** Spoken name; without one the icon is decorative (a label sits beside it). */
    title?: string;
    className?: string;
    style?: CSSProperties;
};

/**
 * Frame of the two-tone icon family. Stroke
 * weights and tints live in styles/app.css (.app-nav-icon), so every icon
 * stays identical; each icon only supplies geometry tagged with those classes:
 * f body, s line, hf/hs/ht highlight fill/line/tint, pf/pd paper cut-outs.
 */
export const NavIcon = ({
    tone,
    title,
    children,
    size = 24,
    className,
    style,
}: NavIconProps & { tone: NavTone; children: ReactNode }) => (
    <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        role={title ? 'img' : undefined}
        aria-label={title}
        aria-hidden={title ? undefined : true}
        focusable="false"
        className={className ? `app-nav-icon ${className}` : 'app-nav-icon'}
        style={{ '--nav-a': `var(--app-nav-${tone})`, '--nav-h': `var(--app-nav-${tone}-hot)`, ...style } as CSSProperties}
    >
        {children}
    </svg>
);
