import type { NavTone } from '../icons/NavIcon';

/**
 * The platform's colour themes. Each is a full set of colours: theme.ts builds
 * the MUI theme from it, and writes every value as a CSS custom property
 * (--app-*) that `tokens`, plain CSS and the icons read. Forêt is the original
 * look; Nuit is the dark one.
 */
export const THEME_NAMES = ['foret', 'erable', 'fleuve', 'ble', 'ardoise', 'nuit'] as const;
export type ThemeName = (typeof THEME_NAMES)[number];
export const DEFAULT_THEME: ThemeName = 'foret';

export const isThemeName = (value: unknown): value is ThemeName => THEME_NAMES.includes(value as ThemeName);

export type AppPalette = {
    mode: 'light' | 'dark';
    primary: string;
    secondary: string;
    background: string;
    paper: string;
    text: string;
    textSecondary: string;
    textDisabled: string;
    divider: string;
    /** Table headers, hovered rows, wells: a step from the paper towards the text. */
    surface: string;
    /** Tracks of bars and meters: a second step. */
    surfaceSunken: string;
    border: string;
    borderStrong: string;
    appBar: string;
    appBarText: string;
    tooltip: string;
    selection: string;
    /** The banners' gradient, deep to light. White text sits on the first two stops. */
    hero: readonly [string, string, string];
    /** "r, g, b" the shadows are tinted with, and how much stronger they are than on Forêt. */
    shadow: string;
    shadowScale: number;
    /** The icon colours of each area, lightened on a dark theme. */
    nav: Record<NavTone, readonly [string, string]>;
};

/** One colour pair per area of the app: the icon's body, then its single highlight. Shared by every light theme. */
const NAV: Record<NavTone, readonly [string, string]> = {
    overview: ['#2f7a43', '#e0902c'],
    producers: ['#336eac', '#e0902c'],
    farms: ['#b8652a', '#2f8f83'],
    documents: ['#6a55c8', '#e0902c'],
    photos: ['#c77a12', '#336eac'],
    calendar: ['#2f8f83', '#e0902c'],
    calculator: ['#c25c36', '#2f8f83'],
    team: ['#3f6183', '#c25c36'],
    partners: ['#1c7c99', '#e0902c'],
    projects: ['#a63d62', '#2f8f83'],
    practices: ['#5f7a1d', '#e0902c'],
    settings: ['#5b6b7f', '#2f8f83'],
};

/** `share` (0 to 1) of the way from one #rrggbb colour to another. */
const mix = (from: string, to: string, share: number) => {
    const channel = (hex: string, index: number) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
    return `#${[0, 1, 2]
        .map((index) => Math.round(channel(from, index) + (channel(to, index) - channel(from, index)) * share))
        .map((value) => value.toString(16).padStart(2, '0'))
        .join('')}`;
};

/** The area colours made lighter, so they keep their contrast on a dark page. */
const NAV_ON_DARK = Object.fromEntries(
    Object.entries(NAV).map(([tone, [body, highlight]]) => [tone, [mix(body, '#ffffff', 0.32), mix(highlight, '#ffffff', 0.12)] as const]),
) as unknown as Record<NavTone, readonly [string, string]>;

export const PALETTES: Record<ThemeName, AppPalette> = {
    // Forest green on pale sage: the original look.
    foret: {
        mode: 'light',
        primary: '#2f6b3a',
        secondary: '#b8652a',
        background: '#f3f6f1',
        paper: '#ffffff',
        text: '#17251b',
        textSecondary: '#4f5f53',
        textDisabled: '#9aa69d',
        divider: '#e1e7df',
        surface: '#f7f9f5',
        surfaceSunken: '#eef2ec',
        border: '#dbe3d8',
        borderStrong: '#b9c6b4',
        appBar: '#1f3b27',
        appBarText: '#eef4ec',
        tooltip: '#1d2b21',
        selection: '#cfe6c9',
        hero: ['#1f3b27', '#2f6b3a', '#7fa346'],
        shadow: '20, 40, 24',
        shadowScale: 1,
        nav: NAV,
    },
    // Maple red and autumn gold on a warm off-white.
    erable: {
        mode: 'light',
        primary: '#a8322d',
        secondary: '#8f6310',
        background: '#f8f3f1',
        paper: '#ffffff',
        text: '#2a1a18',
        textSecondary: '#6a5450',
        textDisabled: '#a89a96',
        divider: '#ecdfdb',
        surface: '#fbf7f5',
        surfaceSunken: '#f3eae7',
        border: '#e6d8d3',
        borderStrong: '#c9b3ac',
        appBar: '#3b1614',
        appBarText: '#f8eeec',
        tooltip: '#2e1b19',
        selection: '#f2d2cd',
        hero: ['#3b1614', '#a8322d', '#e0913a'],
        shadow: '50, 20, 18',
        shadowScale: 1,
        nav: NAV,
    },
    // River blue on a cool grey-blue, like the St. Lawrence.
    fleuve: {
        mode: 'light',
        primary: '#1d5f96',
        secondary: '#b8652a',
        background: '#f1f5f9',
        paper: '#ffffff',
        text: '#15212c',
        textSecondary: '#4d5c6b',
        textDisabled: '#98a3ae',
        divider: '#dfe6ed',
        surface: '#f6f9fb',
        surfaceSunken: '#ebf0f5',
        border: '#d8e1ea',
        borderStrong: '#b3c2d1',
        appBar: '#102a43',
        appBarText: '#eaf2f9',
        tooltip: '#18293a',
        selection: '#cbe0f2',
        hero: ['#102a43', '#1d5f96', '#4fa3c7'],
        shadow: '16, 32, 52',
        shadowScale: 1,
        nav: NAV,
    },
    // Ochre and ripe wheat on cream paper.
    ble: {
        mode: 'light',
        primary: '#8a5a0b',
        secondary: '#2f6b3a',
        background: '#f7f4ec',
        paper: '#fffdf8',
        text: '#2a2213',
        textSecondary: '#645a46',
        textDisabled: '#a9a08e',
        divider: '#e9e2d2',
        surface: '#faf7f0',
        surfaceSunken: '#f1ecdf',
        border: '#e4dccb',
        borderStrong: '#c8bca3',
        appBar: '#3a2a0f',
        appBarText: '#f7efdd',
        tooltip: '#2e2412',
        selection: '#f0dfb4',
        hero: ['#3a2a0f', '#8a5a0b', '#d4a73a'],
        shadow: '48, 36, 12',
        shadowScale: 1,
        nav: NAV,
    },
    // Slate grey-blue: sober and neutral.
    ardoise: {
        mode: 'light',
        primary: '#3d5a75',
        secondary: '#237067',
        background: '#f2f4f6',
        paper: '#ffffff',
        text: '#1a222b',
        textSecondary: '#535f6b',
        textDisabled: '#9ba4ad',
        divider: '#e1e5ea',
        surface: '#f7f8fa',
        surfaceSunken: '#eceff3',
        border: '#dadfe5',
        borderStrong: '#b6bfc9',
        appBar: '#1f2933',
        appBarText: '#eef2f6',
        tooltip: '#1f2933',
        selection: '#d3dde8',
        hero: ['#1f2933', '#3d5a75', '#7d9ab5'],
        shadow: '20, 28, 38',
        shadowScale: 1,
        nav: NAV,
    },
    // Dark: deep green-black pages, light text, a soft green for actions.
    nuit: {
        mode: 'dark',
        primary: '#7cc48b',
        secondary: '#e3a065',
        background: '#0f1512',
        paper: '#171f1a',
        text: '#e4ece5',
        textSecondary: '#a7b5aa',
        textDisabled: '#6b786e',
        divider: '#2a332d',
        surface: '#1f2722',
        surfaceSunken: '#272f2a',
        border: '#333d37',
        borderStrong: '#4b5850',
        appBar: '#0b100d',
        appBarText: '#e4ece5',
        tooltip: '#2c3830',
        selection: '#2f5a3a',
        hero: ['#0d1f14', '#1f4d2c', '#3f7d45'],
        shadow: '0, 0, 0',
        shadowScale: 3.5,
        nav: NAV_ON_DARK,
    },
};
