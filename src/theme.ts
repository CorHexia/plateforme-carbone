import { alpha, type Theme } from '@mui/material';
import { defaultTheme, type RaThemeOptions } from 'react-admin';
import type { NavTone } from './icons/NavIcon';
import { PALETTES, type AppPalette, type ThemeName } from './themes/palettes';

/**
 * Colours used outside the MUI palette (cards, wells, hairlines, banners), as
 * CSS custom properties: the active theme writes their values on :root (see
 * `cssVariables`), so every `sx` that uses them follows a change of theme.
 * They are not hex values: mix them with `tint`, not `alpha` or a hex suffix.
 */
const cssVar = (name: string) => `var(--app-${name})`;
export const tokens = {
    primary: cssVar('primary'),
    secondary: cssVar('secondary'),
    background: cssVar('bg'),
    paper: cssVar('paper'),
    text: cssVar('text'),
    textSecondary: cssVar('text-secondary'),
    textDisabled: cssVar('text-disabled'),
    divider: cssVar('divider'),
    surface: cssVar('surface'),
    surfaceSunken: cssVar('surface-sunken'),
    border: cssVar('border'),
    borderStrong: cssVar('border-strong'),
    appBar: cssVar('app-bar'),
    appBarText: cssVar('app-bar-text'),
    /** The banners' gradient (overview, guide, producer, sign-in), and its three stops. */
    hero: cssVar('hero'),
    heroDeep: cssVar('hero-1'),
    heroMain: cssVar('hero-2'),
    heroLight: cssVar('hero-3'),
    inputShadow: cssVar('input-shadow'),
    buttonShadow: cssVar('button-shadow'),
    cardShadow: cssVar('card-shadow'),
    popoverShadow: cssVar('popover-shadow'),
} as const;

/** `percent` of a colour over another (transparent by default). Works with the tokens' CSS variables. */
export const tint = (color: string, percent: number, over = 'transparent') => `color-mix(in srgb, ${color} ${percent}%, ${over})`;

/** The pale tile of an area: its icon colour over the paper (e.g. behind a project's or a farm's emoji). */
export const areaTint = (tone: NavTone, percent = 12) => tint(`var(--app-nav-${tone})`, percent, tokens.paper);

const shadow = (palette: AppPalette, layers: [string, number][]) =>
    layers.map(([geometry, opacity]) => `${geometry} rgba(${palette.shadow}, ${Math.min(0.7, opacity * palette.shadowScale).toFixed(3)})`).join(', ');

/** Every --app-* property of a theme: the tokens above, and the area colours of the icons (styles/app.css). */
const cssVariables = (palette: AppPalette) => ({
    '--app-primary': palette.primary,
    '--app-secondary': palette.secondary,
    '--app-bg': palette.background,
    '--app-paper': palette.paper,
    '--app-text': palette.text,
    '--app-text-secondary': palette.textSecondary,
    '--app-text-disabled': palette.textDisabled,
    '--app-divider': palette.divider,
    '--app-surface': palette.surface,
    '--app-surface-sunken': palette.surfaceSunken,
    '--app-border': palette.border,
    '--app-border-strong': palette.borderStrong,
    '--app-app-bar': palette.appBar,
    '--app-app-bar-text': palette.appBarText,
    '--app-hero': `linear-gradient(115deg, ${palette.hero[0]} 0%, ${palette.hero[1]} 55%, ${palette.hero[2]} 100%)`,
    '--app-hero-1': palette.hero[0],
    '--app-hero-2': palette.hero[1],
    '--app-hero-3': palette.hero[2],
    '--app-input-shadow': shadow(palette, [['0 0 2px', 0.03]]),
    '--app-button-shadow': palette.mode === 'dark' ? '0 2px 6px rgba(0, 0, 0, 0.35)' : `0 2px 6px ${alpha(palette.primary, 0.2)}`,
    '--app-card-shadow': shadow(palette, [['0 1px 2px', 0.04], ['0 4px 16px', 0.05]]),
    '--app-popover-shadow': shadow(palette, [['0 12px 32px -8px', 0.25]]),
    ...Object.fromEntries(
        Object.entries(palette.nav).flatMap(([tone, [body, highlight]]) => [
            [`--app-nav-${tone}`, body],
            [`--app-nav-${tone}-hot`, highlight],
        ]),
    ),
});

/** The phone layout (src/compact): <html data-compact>. */
const PHONE = 'html[data-compact]';

const fontFamily = ['-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'Arial', 'sans-serif'].join(',');

// Large outlined fields on white with a 12 px radius (no grey "filled"
// inputs), sentence-case buttons, soft cards.
const fieldDefaults = { variant: 'outlined', margin: 'dense', size: 'medium', fullWidth: true } as const;

/** The MUI theme of one of the platform's themes (themes/palettes.ts). */
export const buildTheme = (name: ThemeName): RaThemeOptions => {
    const palette = PALETTES[name];
    return {
        ...defaultTheme,
        palette: {
            mode: palette.mode,
            primary: { main: palette.primary },
            secondary: { main: palette.secondary, contrastText: palette.mode === 'dark' ? palette.background : '#ffffff' },
            ...(palette.mode === 'dark'
                ? { success: { main: '#66bb6a' }, warning: { main: '#ffa726' }, error: { main: '#f2766b' }, info: { main: '#4fc3f7' } }
                : { success: { main: '#2e7d32' }, warning: { main: '#ed6c02' }, error: { main: '#d32f2f' }, info: { main: '#0288d1' } }),
            background: { default: palette.background, paper: palette.paper },
            text: { primary: palette.text, secondary: palette.textSecondary, disabled: palette.textDisabled },
            divider: palette.divider,
        },
        shape: { borderRadius: 12 },
        typography: {
            fontFamily,
            fontSize: 15,
            fontWeightRegular: 500,
            h4: { fontWeight: 700 },
            h5: { fontWeight: 700 },
            h6: { fontWeight: 700 },
            subtitle1: { fontWeight: 600 },
            button: { fontWeight: 600 },
        },
        sidebar: { width: 248, closedWidth: 64 },
        components: {
            ...defaultTheme.components,
            MuiCssBaseline: {
                styleOverrides: {
                    ':root': cssVariables(palette),
                    body: { backgroundColor: palette.background },
                    '::selection': { background: palette.selection, color: palette.text },
                },
            },
            MuiAppBar: {
                styleOverrides: {
                    root: {
                        backgroundColor: palette.appBar,
                        color: palette.appBarText,
                        boxShadow: '0 2px 10px rgba(0, 0, 0, 0.18)',
                    },
                },
            },
            MuiPaper: {
                styleOverrides: {
                    // Dark mode would lighten raised paper with a white overlay; the tokens already set each surface.
                    root: { backgroundImage: 'none' },
                    elevation1: { boxShadow: tokens.cardShadow },
                },
            },
            MuiCard: {
                styleOverrides: {
                    root: ({ theme }: { theme: Theme }) => ({
                        border: `1px solid ${tokens.divider}`,
                        boxShadow: tokens.cardShadow,
                        borderRadius: 14,
                        // A card of a form that holds a field to fix (common/Form.tsx).
                        '&[data-invalid="true"]': { borderColor: theme.palette.error.main, boxShadow: `0 0 0 3px ${alpha(theme.palette.error.main, 0.14)}` },
                    }),
                },
            },
            MuiButton: {
                styleOverrides: {
                    root: { borderRadius: 12, textTransform: 'none', fontWeight: 600 },
                    contained: {
                        boxShadow: tokens.buttonShadow,
                        '&:hover': { boxShadow: palette.mode === 'dark' ? '0 4px 12px rgba(0, 0, 0, 0.45)' : `0 4px 12px ${alpha(palette.primary, 0.26)}` },
                    },
                },
            },
            MuiTextField: {
                ...defaultTheme.components?.MuiTextField,
                defaultProps: fieldDefaults,
            },
            MuiFormControl: { defaultProps: fieldDefaults },
            MuiOutlinedInput: {
                styleOverrides: {
                    root: {
                        borderRadius: 12,
                        backgroundColor: tokens.paper,
                        boxShadow: tokens.inputShadow,
                        '& .MuiOutlinedInput-notchedOutline': { borderColor: tokens.border },
                        '&:hover:not(.Mui-disabled):not(.Mui-focused) .MuiOutlinedInput-notchedOutline': {
                            borderColor: tokens.borderStrong,
                        },
                        '&.Mui-disabled': { backgroundColor: tokens.surface },
                    },
                },
            },
            MuiInputLabel: {
                styleOverrides: { root: { fontWeight: 500 } },
            },
            MuiFormHelperText: {
                styleOverrides: { root: { marginLeft: 4 } },
            },
            MuiToggleButton: {
                styleOverrides: { root: { textTransform: 'none', borderRadius: 10, fontWeight: 600 } },
            },
            MuiChip: {
                styleOverrides: { root: { fontWeight: 600 } },
            },
            MuiTabs: {
                styleOverrides: { indicator: { height: 3, borderRadius: 3 } },
            },
            MuiTab: {
                styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 52, fontSize: 15 } },
            },
            MuiTooltip: {
                styleOverrides: {
                    tooltip: { borderRadius: 8, fontSize: 12.5, backgroundColor: palette.tooltip, color: '#ffffff', padding: '6px 10px' },
                    arrow: { color: palette.tooltip },
                },
            },
            // On a phone (html[data-compact], src/compact) a dialog that holds a
            // form or a record fills the screen, its buttons kept at the bottom;
            // confirmations (not fullWidth, or maxWidth xs) stay a centred card,
            // and so does any dialog marked `compact-dialog-center`.
            MuiDialog: {
                styleOverrides: {
                    paper: {
                        borderRadius: 18,
                        [`${PHONE} &.MuiDialog-paperFullWidth:not(.MuiDialog-paperWidthXs):not(.compact-dialog-center), ${PHONE} &.MuiDialog-paperFullScreen`]: {
                            margin: 0,
                            width: '100%',
                            maxWidth: '100%',
                            height: '100%',
                            maxHeight: '100%',
                            borderRadius: 0,
                            paddingTop: 'env(safe-area-inset-top)',
                            paddingBottom: 'env(safe-area-inset-bottom)',
                        },
                        [`${PHONE} &:not(.MuiDialog-paperFullScreen):not(.MuiDialog-paperFullWidth), ${PHONE} &.MuiDialog-paperWidthXs, ${PHONE} &.compact-dialog-center`]: {
                            margin: 16,
                            width: 'calc(100% - 32px)',
                            maxHeight: 'calc(100% - 32px)',
                        },
                    },
                },
            },
            MuiDialogTitle: {
                styleOverrides: { root: { fontWeight: 700, fontSize: 19, [`${PHONE} &`]: { padding: '14px 16px', fontSize: 18 } } },
            },
            // MUI drops the content's top padding under a title, which clips the
            // label resting on the border of a first-row field ("Année").
            MuiDialogContent: {
                styleOverrides: { root: { '.MuiDialogTitle-root + &': { paddingTop: 12 }, [`${PHONE} &`]: { paddingLeft: 16, paddingRight: 16 } } },
            },
            MuiDialogActions: {
                styleOverrides: {
                    root: {
                        // A refused save's summary (common/Form.tsx) takes its own line above the buttons.
                        '&:has(> .app-form-errors)': { flexWrap: 'wrap', rowGap: 8 },
                        '& > .app-form-errors': { flexBasis: '100%' },
                        [`${PHONE} &`]: {
                            position: 'sticky',
                            bottom: 0,
                            zIndex: 1,
                            padding: '10px 16px',
                            gap: 4,
                            flexWrap: 'wrap',
                            backgroundColor: palette.paper,
                            borderTop: `1px solid ${palette.divider}`,
                        },
                    },
                },
            },
            // iOS zooms the page into any field written smaller than 16 px.
            MuiInputBase: {
                styleOverrides: { input: { [`${PHONE} &`]: { fontSize: 'max(16px, 1em)' } } },
            },
            MuiTableCell: {
                styleOverrides: {
                    root: {
                        borderColor: tokens.divider,
                        '&.MuiTableCell-paddingCheckbox': { padding: '0 8px 0 8px' },
                    },
                    head: { fontWeight: 700, color: tokens.textSecondary, fontSize: 13.5 },
                },
            },
            MuiListItemIcon: {
                styleOverrides: { root: { minWidth: 40 } },
            },
            RaToolbar: {
                styleOverrides: {
                    root: { backgroundColor: 'transparent', borderTop: `1px solid ${tokens.divider}` },
                },
            },
            RaMenuItemLink: {
                styleOverrides: {
                    root: {
                        margin: '1px 10px',
                        padding: '8px 12px',
                        borderRadius: 12,
                        color: tokens.textSecondary,
                        fontWeight: 600,
                        '& .RaMenuItemLink-icon': { minWidth: 38 },
                        '&:hover': { backgroundColor: alpha(palette.primary, 0.06) },
                        '&.RaMenuItemLink-active': {
                            color: palette.primary,
                            fontWeight: 700,
                            backgroundColor: alpha(palette.primary, palette.mode === 'dark' ? 0.14 : 0.1),
                        },
                    },
                },
            },
            RaDatagrid: {
                styleOverrides: {
                    root: {
                        maxWidth: '100%',
                        '& .RaDatagrid-tableWrapper': { overflowX: 'auto' },
                        '& .RaDatagrid-headerCell': { backgroundColor: tokens.surface },
                        '& .RaDatagrid-row:hover': { backgroundColor: alpha(palette.primary, palette.mode === 'dark' ? 0.07 : 0.035) },
                    },
                },
            },
            // On a phone a record's sections are tiles (src/compact/SectionTiles):
            // no rule under them, and the section's cards use the full width.
            RaTabbedShowLayout: {
                styleOverrides: {
                    root: {
                        [`${PHONE} &`]: {
                            '& > .MuiDivider-root': { display: 'none' },
                            '& .RaTabbedShowLayout-content': { paddingLeft: 0, paddingRight: 0, paddingTop: 0 },
                        },
                    },
                },
            },
            // Profile pages may shrink to a phone's width; their wide parts scroll inside.
            RaShow: {
                styleOverrides: { root: { '& .RaShow-main': { minWidth: 0 }, '& .RaShow-card': { minWidth: 0 } } },
            },
            // Below 900 px react-admin turns "Créer" into a floating "+": above the phone's bottom bar.
            RaCreateButton: {
                styleOverrides: {
                    root: {
                        '&.RaCreateButton-floating': { right: 16, bottom: 'calc(var(--app-bottom-nav-h, 0px) + env(safe-area-inset-bottom, 0px) + 16px)' },
                    },
                },
            },
            RaFilterFormInput: {
                styleOverrides: { root: { alignItems: 'center' } },
            },
        },
    };
};
