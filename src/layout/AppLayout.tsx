import { forwardRef, useEffect } from 'react';
import { Box, ListItemIcon, ListItemText, MenuItem, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import {
    AppBar,
    Layout,
    Logout,
    Sidebar,
    TitlePortal,
    UserMenu,
    useGetIdentity,
    usePermissions,
    useTranslate,
    useUserMenu,
    type LayoutProps,
    type SidebarProps,
} from 'react-admin';
import { ForcedPasswordChange } from '../account/ChangePassword';
import { SessionGuard } from '../auth/SessionGuard';
import { ConfirmProvider } from '../common/confirm';
import { NewBuildBanner } from '../common/newBuild';
import { LeaveGuard } from '../common/unsaved';
import { COMPACT_SEL } from '../compact/compactSx';
import { MobileLayoutBanner } from '../compact/MobileLayoutBanner';
import { useCompact } from '../compact/useCompact';
import { SettingsIcon } from '../icons';
import { PageTrail } from '../navigation';
import { preloadPages } from '../pages';
import { NotificationsBell } from '../notifications/NotificationsBell';
import { OrganizationLogo, usePlatformIdentity } from '../organization/identity';
import { PortalMenu } from '../portal/PortalMenu';
import { isPartnerUser } from '../providers/access';
import { ProducerSearch, SearchButton } from '../search';
import { AppMenu } from './AppMenu';
import { CompactAppBar } from './compact/CompactAppBar';
import { CompactChrome } from './compact/CompactChrome';

// Language, theme and password are in Paramètres; the user menu leads there.
const SettingsMenuItem = forwardRef<HTMLAnchorElement>((_props, ref) => {
    const translate = useTranslate();
    const userMenu = useUserMenu();
    return (
        <MenuItem component={Link} to="/settings" ref={ref} onClick={() => userMenu?.onClose()}>
            <ListItemIcon>
                <SettingsIcon size={20} />
            </ListItemIcon>
            <ListItemText>{translate('app.menu.settings')}</ListItemText>
        </MenuItem>
    );
});
SettingsMenuItem.displayName = 'SettingsMenuItem';

const AppUserMenu = () => (
    <UserMenu>
        <SettingsMenuItem />
        <Logout />
    </UserMenu>
);

/** The name, and from medium screens up the service and who runs it (same words as the sign-in page). */
const Brand = () => {
    const translate = useTranslate();
    // The organization's name and logo, set in the operator console.
    const identity = usePlatformIdentity();
    return (
        <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 1, mr: 2.5 }}>
            <Box
                aria-hidden
                sx={{
                    width: 30,
                    height: 30,
                    borderRadius: '9px',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 17,
                    bgcolor: 'rgba(255, 255, 255, 0.12)',
                }}
            >
                🌱
            </Box>
            {/* A long organization name ends in "…" (whole on hover), so the page's title keeps its room. */}
            <Box sx={{ minWidth: 0, maxWidth: { md: 300, lg: 380 } }}>
                <Typography noWrap sx={{ fontWeight: 800, letterSpacing: 0.3, fontSize: 17, lineHeight: 1.15 }}>
                    {translate('app.title')}
                </Typography>
                <Typography
                    noWrap
                    title={identity?.name ?? undefined}
                    sx={{ display: { xs: 'none', md: 'block' }, fontSize: 11.5, fontWeight: 600, lineHeight: 1.2, opacity: 0.72 }}
                >
                    {translate('app.tagline')}
                    {identity?.name ? ` · ${identity.name}` : ''}
                </Typography>
            </Box>
            {identity?.logo && <OrganizationLogo src={identity.logo} name={identity.name} size={30} sx={{ display: { xs: 'none', md: 'block' }, ml: 1 }} />}
            <Box sx={{ width: '1px', height: 22, bgcolor: 'rgba(255, 255, 255, 0.22)', ml: 1.5 }} />
        </Box>
    );
};

const usePartnerUser = () => {
    const { permissions } = usePermissions<string[]>();
    return isPartnerUser(permissions);
};

// No refresh button: lists and pages refetch on their own. The producer
// search (not for partner users) and the bell take its place.
const AppAppBar = () => {
    const partner = usePartnerUser();
    return (
        <AppBar
            userMenu={<AppUserMenu />}
            // Installed on a phone's home screen, the status bar sits over the page: keep clear of it.
            sx={{ pt: 'env(safe-area-inset-top)' }}
            toolbar={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    {!partner && <SearchButton />}
                    <NotificationsBell />
                </Box>
            }
        >
            <Brand />
            <TitlePortal sx={{ fontWeight: 600 }} />
        </AppBar>
    );
};

/** The team's menu, or a partner user's portal menu. */
const SideMenu = () => (usePartnerUser() ? <PortalMenu /> : <AppMenu />);

// On a phone (src/compact): no sidebar, the bottom bar and its "Plus" sheet
// hold the menu, and the top bar is the phone's own.
const ResponsiveAppBar = () => (useCompact() ? <CompactAppBar /> : <AppAppBar />);
const ResponsiveSidebar = (props: SidebarProps) => (useCompact() ? null : <Sidebar {...props} />);

const layoutSx = {
    // react-admin sizes the layout to fit its widest child; a calendar
    // or a table would then widen the whole app past a phone's screen.
    minWidth: 0,
    '& .RaLayout-content': { pt: 2, px: { xs: 1.5, md: 3 }, pb: 4, minWidth: 0 },
    // react-admin's own offsets under its bar (56 px on a phone-sized screen, 48 px above), plus the status bar's
    // height when the app is installed on a phone (0 everywhere else).
    '& .RaLayout-appFrame': { mt: { xs: 'calc(56px + env(safe-area-inset-top))', sm: 'calc(48px + env(safe-area-inset-top))' } },
    [COMPACT_SEL]: {
        minWidth: 0,
        // The app bar stays put on a phone (CompactAppBar), 56 px high.
        '& .RaLayout-appFrame': { mt: 'calc(56px + env(safe-area-inset-top))' },
        '& .RaAppBar-toolbar': { minHeight: 56 },
        '& .RaLayout-content': {
            minWidth: 0,
            maxWidth: '100vw',
            pt: 1.5,
            px: 1.25,
            // Room under the last card for the bottom bar.
            pb: 'calc(var(--app-bottom-nav-h, 60px) + env(safe-area-inset-bottom) + 20px)',
        },
        // Show/Create cards are flex items: the same widest-child trap.
        '& .RaShow-main, & .RaEdit-main, & .RaCreate-main, & .RaList-main': { minWidth: 0 },
        '& .RaShow-card, & .RaEdit-card, & .RaCreate-card': { minWidth: 0, maxWidth: '100%' },
    },
} as const;

/** The usual layout, or the password screen while a temporary password is in use. */
export const AppLayout = ({ children }: LayoutProps) => {
    const { identity, refetch } = useGetIdentity();
    const { permissions, isPending: accessPending } = usePermissions<string[]>();
    const partner = isPartnerUser(permissions);
    const compact = useCompact();
    // Once signed in and the role is known: the other pages' code comes in the background (src/pages.tsx).
    useEffect(() => {
        if (!accessPending && Array.isArray(permissions) && permissions.length > 0) preloadPages(partner ? 'partner' : 'team');
    }, [accessPending, permissions, partner]);
    if (identity?.mustChangePassword) {
        return (
            <>
                <ForcedPasswordChange onDone={() => refetch()} />
                <SessionGuard />
            </>
        );
    }
    return (
        // The app's yes/no questions (src/common/confirm.tsx), above any page or dialog.
        <ConfirmProvider>
            {/* Idle and maximum-length sign-outs, sessions ended elsewhere (src/auth/SessionGuard.tsx). */}
            <SessionGuard />
            {/* A page left open on an older version: what the operators chose it does (src/common/newBuild.tsx). */}
            <NewBuildBanner />
            {/* Asks before a page holding unsaved typing is left (src/common/unsaved.tsx). */}
            <LeaveGuard />
            <Layout appBar={ResponsiveAppBar} menu={SideMenu} sidebar={ResponsiveSidebar} sx={layoutSx}>
                {!partner && <PageTrail />}
                {children}
                {!partner && <ProducerSearch />}
            </Layout>
            {compact && <CompactChrome />}
            <MobileLayoutBanner />
        </ConfirmProvider>
    );
};
