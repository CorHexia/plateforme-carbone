import { useLayoutEffect, type ReactNode } from 'react';
import { BottomNavigation, BottomNavigationAction, Box, Paper } from '@mui/material';
import MenuRoundedIcon from '@mui/icons-material/MenuRounded';
import { useTranslate } from 'react-admin';
import { useLocation, useNavigate } from 'react-router-dom';
import { useKeyboardOpen } from '../../compact/useKeyboardOpen';
import { tint, tokens } from '../../theme';
import { isActivePath, type NavItem } from '../navModel';

export const BOTTOM_NAV_HEIGHT = 60;

/** The icon on a pill when its page is open (the active tab reads at a glance, even in sunlight). */
const TabIcon = ({ children, active }: { children: ReactNode; active: boolean }) => (
    <Box
        component="span"
        sx={{
            display: 'grid',
            placeItems: 'center',
            width: 52,
            height: 28,
            borderRadius: 999,
            mb: 0.25,
            bgcolor: active ? tint(tokens.primary, 16, tokens.paper) : 'transparent',
            transition: 'background-color 150ms ease',
        }}
    >
        {children}
    </Box>
);

/**
 * The phone's bottom bar: four pages, then "Plus" for every other one. It
 * hides while the on-screen keyboard is up; pages leave room for it through
 * --app-bottom-nav-h (0 while hidden).
 */
export const BottomNav = ({ tabs, onMore }: { tabs: NavItem[]; onMore: () => void }) => {
    const translate = useTranslate();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const keyboardOpen = useKeyboardOpen();

    useLayoutEffect(() => {
        const html = document.documentElement;
        html.style.setProperty('--app-bottom-nav-h', keyboardOpen ? '0px' : `${BOTTOM_NAV_HEIGHT}px`);
        return () => {
            html.style.removeProperty('--app-bottom-nav-h');
        };
    }, [keyboardOpen]);

    const activeIndex = tabs.findIndex((tab) => isActivePath(pathname, tab.to));

    return (
        <Paper
            component="nav"
            aria-label={translate('app.compact.navigation')}
            square
            elevation={0}
            sx={{
                position: 'fixed',
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: (theme) => theme.zIndex.appBar,
                display: keyboardOpen ? 'none' : 'block',
                borderTop: `1px solid ${tokens.divider}`,
                bgcolor: tokens.paper,
                boxShadow: '0 -4px 16px rgba(0, 0, 0, 0.06)',
                pb: 'env(safe-area-inset-bottom)',
                '@media print': { display: 'none' },
            }}
        >
            <BottomNavigation
                showLabels
                value={activeIndex >= 0 ? activeIndex : false}
                onChange={(_event, value) => {
                    if (value === 'more') onMore();
                    else if (typeof value === 'number') navigate(tabs[value].to);
                }}
                sx={{
                    height: BOTTOM_NAV_HEIGHT,
                    bgcolor: 'transparent',
                    // Equal columns whatever the language; a long word shortens rather than push "Plus" away.
                    '& .MuiBottomNavigationAction-root': { flex: '1 1 0', minWidth: 0, maxWidth: 'none', px: 0.25, pt: 0.75, color: 'text.secondary' },
                    '& .MuiBottomNavigationAction-root.Mui-selected': { color: 'text.primary' },
                    '& .MuiBottomNavigationAction-label': {
                        fontSize: 11.5,
                        fontWeight: 600,
                        display: 'block',
                        maxWidth: '100%',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        '&.Mui-selected': { fontSize: 11.5, fontWeight: 750 },
                    },
                }}
            >
                {tabs.map((tab, index) => {
                    const Icon = tab.icon;
                    return (
                        <BottomNavigationAction
                            key={tab.to}
                            value={index}
                            label={translate(tab.shortLabel ?? tab.label)}
                            icon={
                                <TabIcon active={index === activeIndex}>
                                    <Icon size={22} />
                                </TabIcon>
                            }
                        />
                    );
                })}
                <BottomNavigationAction
                    value="more"
                    label={translate('app.compact.more')}
                    icon={
                        <TabIcon active={false}>
                            <MenuRoundedIcon sx={{ fontSize: 24 }} />
                        </TabIcon>
                    }
                />
            </BottomNavigation>
        </Paper>
    );
};
