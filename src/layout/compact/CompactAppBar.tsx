import { Box, IconButton } from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import MenuRoundedIcon from '@mui/icons-material/MenuRounded';
import { AppBar, TitlePortal, usePermissions, useTranslate } from 'react-admin';
import { useLocation, useNavigate } from 'react-router-dom';
import { NotificationsBell } from '../../notifications/NotificationsBell';
import { isPartnerUser } from '../../providers/access';
import { SearchButton } from '../../search';
import { openMoreSheet } from './moreSheetBus';

/**
 * Inner pages (a producer, a farm, a form) get a back arrow; the pages of the
 * menu get the menu. `history.state.idx` is react-router's own count of the
 * steps behind: none (a link opened in a new tab) goes up to the list instead.
 */
const LeadingButton = ({ partner }: { partner: boolean }) => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const segments = pathname.split('/').filter(Boolean);
    const nested = segments.length > 1;

    const back = () => {
        const idx = (window.history.state as { idx?: number } | null)?.idx;
        if (idx && idx > 0) navigate(-1);
        else navigate(partner ? '/' : `/${segments[0]}`);
    };

    return (
        <IconButton
            color="inherit"
            edge="start"
            onClick={nested ? back : openMoreSheet}
            aria-label={translate(nested ? 'app.compact.back' : 'app.compact.menu')}
            sx={{ ml: 0.25, mr: 0.5 }}
        >
            {nested ? <ArrowBackRoundedIcon /> : <MenuRoundedIcon />}
        </IconButton>
    );
};

/**
 * The phone's top bar: back (or menu), the page's title, the producer search
 * (not for partner users) and the bell. It stays put while the page scrolls,
 * so whatever sticks under it (a page's sections) has a fixed place. The
 * user menu's two entries (Paramètres, Déconnexion) are in the "Plus" sheet.
 */
export const CompactAppBar = () => {
    const { permissions } = usePermissions<string[]>();
    const partner = isPartnerUser(permissions);
    return (
        <AppBar
            alwaysOn
            userMenu={false}
            toolbar={
                <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                    {!partner && <SearchButton />}
                    <NotificationsBell />
                </Box>
            }
            // No sidebar on a phone: react-admin's toggle has nothing to open.
            sx={{ '& .RaAppBar-menuButton': { display: 'none' }, '& .RaAppBar-toolbar': { pl: 0.5, pr: 0.5 }, pt: 'env(safe-area-inset-top)' }}
        >
            <LeadingButton partner={partner} />
            <TitlePortal sx={{ fontWeight: 650, fontSize: 18, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} />
        </AppBar>
    );
};
