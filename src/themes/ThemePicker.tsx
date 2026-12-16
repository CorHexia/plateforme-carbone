import { alpha, Box, ButtonBase, Stack, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import { useTranslate } from 'react-admin';
import { tokens } from '../theme';
import { PALETTES, THEME_NAMES, type AppPalette, type ThemeName } from './palettes';
import { setThemeName, useThemeName } from './themeChoice';

/** A miniature of the app in a theme's own colours: bar, menu, banner, a card and its button. */
const ThemePreview = ({ palette }: { palette: AppPalette }) => (
    <Box
        aria-hidden
        sx={{
            height: 108,
            borderRadius: '10px',
            overflow: 'hidden',
            bgcolor: palette.background,
            border: `1px solid ${palette.divider}`,
            display: 'grid',
            gridTemplateRows: '18px 1fr',
        }}
    >
        <Box sx={{ bgcolor: palette.appBar, display: 'flex', alignItems: 'center', gap: '5px', px: '8px' }}>
            <Box sx={{ width: 8, height: 8, borderRadius: '3px', bgcolor: palette.hero[2] }} />
            <Box sx={{ width: 34, height: 4, borderRadius: 2, bgcolor: palette.appBarText, opacity: 0.75 }} />
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: '28% 1fr', minHeight: 0 }}>
            <Stack gap="5px" sx={{ p: '8px 6px' }}>
                <Box sx={{ height: 7, borderRadius: '3px', bgcolor: alpha(palette.primary, palette.mode === 'dark' ? 0.3 : 0.18) }} />
                {[80, 60, 70].map((width) => (
                    <Box key={width} sx={{ width: `${width}%`, height: 4, borderRadius: 2, bgcolor: palette.textDisabled, opacity: 0.7 }} />
                ))}
            </Stack>
            <Stack gap="6px" sx={{ p: '8px 8px 8px 0', minHeight: 0 }}>
                <Box
                    sx={{
                        height: 20,
                        flexShrink: 0,
                        borderRadius: '5px',
                        background: `linear-gradient(115deg, ${palette.hero[0]} 0%, ${palette.hero[1]} 55%, ${palette.hero[2]} 100%)`,
                    }}
                />
                <Box
                    sx={{
                        flex: 1,
                        borderRadius: '5px',
                        bgcolor: palette.paper,
                        border: `1px solid ${palette.divider}`,
                        p: '6px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                    }}
                >
                    <Box sx={{ width: '70%', height: 4, borderRadius: 2, bgcolor: palette.text }} />
                    <Box sx={{ width: '45%', height: 4, borderRadius: 2, bgcolor: palette.textSecondary, opacity: 0.7 }} />
                    <Stack direction="row" gap="4px" sx={{ mt: 'auto', alignSelf: 'flex-end' }}>
                        <Box sx={{ width: 18, height: 9, borderRadius: '4px', border: `1px solid ${palette.borderStrong}` }} />
                        <Box sx={{ width: 30, height: 9, borderRadius: '4px', bgcolor: palette.primary }} />
                    </Stack>
                </Box>
            </Stack>
        </Box>
    </Box>
);

const ThemeCard = ({ name, selected }: { name: ThemeName; selected: boolean }) => {
    const translate = useTranslate();
    return (
        <ButtonBase
            role="radio"
            aria-checked={selected}
            onClick={() => setThemeName(name)}
            sx={{
                // A column from the top: a card with a shorter description stays level with its neighbours.
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                justifyContent: 'flex-start',
                textAlign: 'left',
                width: '100%',
                p: 1,
                borderRadius: 3.5,
                border: '2px solid',
                borderColor: selected ? 'primary.main' : 'divider',
                bgcolor: 'background.paper',
                transition: 'border-color 0.15s ease',
                '&:hover': { borderColor: selected ? 'primary.main' : tokens.borderStrong },
                '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            }}
        >
            <ThemePreview palette={PALETTES[name]} />
            <Stack direction="row" alignItems="flex-start" gap={1} sx={{ mt: 1, px: 0.5, pb: 0.25 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: 15 }}>{translate(`app.theme.names.${name}`)}</Typography>
                    <Typography variant="caption" color="text.secondary" component="p" sx={{ lineHeight: 1.35 }}>
                        {translate(`app.theme.descriptions.${name}`)}
                    </Typography>
                </Box>
                <CheckCircleRoundedIcon color="primary" sx={{ visibility: selected ? 'visible' : 'hidden', mt: 0.25 }} />
            </Stack>
        </ButtonBase>
    );
};

/** The themes side by side (Paramètres > Préférences). Picking one applies it at once, to every page. */
export const ThemeChoice = () => {
    const translate = useTranslate();
    const current = useThemeName();
    return (
        <Box
            role="radiogroup"
            aria-label={translate('app.theme.menu')}
            sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))' }}
        >
            {THEME_NAMES.map((name) => (
                <ThemeCard key={name} name={name} selected={name === current} />
            ))}
        </Box>
    );
};
