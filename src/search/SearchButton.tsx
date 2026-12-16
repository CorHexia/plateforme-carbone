import { Box, ButtonBase, IconButton, Tooltip, useMediaQuery, type Theme } from '@mui/material';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { useTranslate } from 'react-admin';
import { isMac, openSearch, shortcutLabel } from './searchBus';

/**
 * The top bar's way into the producer search. The shortcut cannot be seen, so
 * wide screens get a box that spells it out; phones, the magnifier alone.
 */
export const SearchButton = () => {
    const translate = useTranslate();
    const wide = useMediaQuery((theme: Theme) => theme.breakpoints.up('md'));
    const label = translate('app.search.button');
    const keys = isMac() ? 'Meta+K' : 'Control+K';

    if (!wide) {
        return (
            <Tooltip title={label}>
                <IconButton color="inherit" aria-label={label} aria-keyshortcuts={keys} onClick={openSearch}>
                    <SearchRoundedIcon />
                </IconButton>
            </Tooltip>
        );
    }

    return (
        <ButtonBase
            onClick={openSearch}
            aria-keyshortcuts={keys}
            sx={{
                gap: 1,
                mr: 1,
                pl: 1.5,
                pr: 0.75,
                py: 0.625,
                minWidth: 250,
                justifyContent: 'flex-start',
                borderRadius: '999px',
                color: 'inherit',
                font: 'inherit',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                bgcolor: 'rgba(255, 255, 255, 0.08)',
                transition: 'background-color 150ms ease',
                '&:hover': { bgcolor: 'rgba(255, 255, 255, 0.16)' },
                '&.Mui-focusVisible': { outline: '2px solid rgba(255, 255, 255, 0.7)', outlineOffset: 2 },
            }}
        >
            <SearchRoundedIcon fontSize="small" />
            <Box component="span" sx={{ flex: 1, textAlign: 'left', fontSize: 13.5, fontWeight: 500, opacity: 0.88 }}>
                {label}
            </Box>
            <Box
                component="kbd"
                aria-hidden
                sx={{
                    px: 0.75,
                    borderRadius: '6px',
                    fontSize: 11.5,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    lineHeight: 1.8,
                    opacity: 0.85,
                    border: '1px solid rgba(255, 255, 255, 0.3)',
                }}
            >
                {shortcutLabel()}
            </Box>
        </ButtonBase>
    );
};
