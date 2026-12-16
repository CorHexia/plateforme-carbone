import { Avatar, Box, ButtonBase, Divider, List, ListItemButton, ListItemIcon, ListItemText, Switch, Typography } from '@mui/material';
import ComputerRoundedIcon from '@mui/icons-material/ComputerRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import { useGetIdentity, useLogout, useTranslate } from 'react-admin';
import { useLocation, useNavigate } from 'react-router-dom';
import { BottomSheet } from '../../compact/BottomSheet';
import { useLayoutMode } from '../../compact/useCompact';
import { tint, tokens } from '../../theme';
import { isActivePath, type NavItem, type NavSection } from '../navModel';

const initials = (name: string) =>
    name
        .split(/[\s@.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join('');

/** One page: its icon over a pale tile, its name beside it; the open page is outlined. */
const Tile = ({ item, active, onClick }: { item: NavItem; active: boolean; onClick: () => void }) => {
    const translate = useTranslate();
    const Icon = item.icon;
    return (
        <ButtonBase
            onClick={onClick}
            aria-current={active ? 'page' : undefined}
            sx={{
                justifyContent: 'flex-start',
                gap: 1.25,
                minHeight: 52,
                px: 1.25,
                py: 0.75,
                borderRadius: '14px',
                textAlign: 'left',
                border: `1px solid ${active ? tokens.primary : tokens.divider}`,
                bgcolor: active ? tint(tokens.primary, 10, tokens.paper) : tokens.paper,
                '&:active': { bgcolor: tint(tokens.primary, 14, tokens.paper) },
            }}
        >
            <Icon size={24} />
            <Box sx={{ minWidth: 0 }}>
                <Typography
                    sx={{ fontSize: 14, fontWeight: 650, lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                >
                    {translate(item.label, { _: item.label })}
                </Typography>
                {item.caption && (
                    <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: 'text.secondary', letterSpacing: 0.3 }} noWrap>
                        {item.caption}
                    </Typography>
                )}
            </Box>
        </ButtonBase>
    );
};

/**
 * Everything the sidebar holds, for a phone: who is signed in, the pages in
 * their groups (two tiles a row), the computer layout switch, and signing out.
 */
export const MoreSheet = ({ open, onClose, sections, subtitle }: { open: boolean; onClose: () => void; sections: NavSection[]; subtitle?: string | null }) => {
    const translate = useTranslate();
    const { identity } = useGetIdentity();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const logout = useLogout();
    const { mode, setMode } = useLayoutMode();
    const name = String(identity?.fullName ?? '');

    const go = (to: string) => {
        onClose();
        navigate(to);
    };

    return (
        <BottomSheet open={open} onClose={onClose} disablePadding>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.25, pb: 1.5 }}>
                <Avatar sx={{ width: 44, height: 44, bgcolor: 'primary.main', color: 'primary.contrastText', fontWeight: 700, fontSize: 17 }}>{initials(name) || '?'}</Avatar>
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: 16 }} noWrap>
                        {name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>
                        {[subtitle ?? identity?.organizationName, identity?.email && identity.email !== name ? identity.email : null].filter(Boolean).join(' · ')}
                    </Typography>
                </Box>
            </Box>
            <Divider />
            <Box sx={{ px: 2, pt: 1, pb: 1.5 }}>
                {sections.map((section) => (
                    <Box key={section.key} sx={{ mt: section.label ? 1.5 : 1 }}>
                        {section.label && (
                            <Typography
                                component="h3"
                                sx={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'text.secondary', px: 0.5, mb: 0.75 }}
                            >
                                {translate(section.label)}
                            </Typography>
                        )}
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
                            {section.items.map((item) => (
                                <Tile key={item.to} item={item} active={isActivePath(pathname, item.to)} onClick={() => go(item.to)} />
                            ))}
                        </Box>
                    </Box>
                ))}
            </Box>
            <Divider />
            <List disablePadding sx={{ py: 0.5 }}>
                <ListItemButton onClick={() => setMode(mode === 'desktop' ? 'auto' : 'desktop')} sx={{ minHeight: 56, px: 2.25 }}>
                    <ListItemIcon sx={{ minWidth: 40 }}>
                        <ComputerRoundedIcon />
                    </ListItemIcon>
                    <ListItemText
                        primary={translate('app.compact.desktop_layout')}
                        secondary={translate('app.compact.desktop_layout_hint')}
                        slotProps={{ primary: { sx: { fontWeight: 600 } } }}
                    />
                    <Switch edge="end" checked={mode === 'desktop'} tabIndex={-1} slotProps={{ input: { 'aria-label': translate('app.compact.desktop_layout') } }} />
                </ListItemButton>
                <ListItemButton
                    onClick={() => {
                        onClose();
                        logout();
                    }}
                    sx={{ minHeight: 52, px: 2.25 }}
                >
                    <ListItemIcon sx={{ minWidth: 40 }}>
                        <LogoutRoundedIcon />
                    </ListItemIcon>
                    <ListItemText primary={translate('ra.auth.logout')} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
                </ListItemButton>
            </List>
        </BottomSheet>
    );
};
