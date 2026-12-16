import { useEffect, useState } from 'react';
import { usePermissions } from 'react-admin';
import { useLocation } from 'react-router-dom';
import { usePortal } from '../../portal/portalData';
import { isPartnerUser } from '../../providers/access';
import { PORTAL_TABS, TEAM_TABS, usePortalNav, useTeamNav, type NavItem, type NavSection } from '../navModel';
import { BottomNav } from './BottomNav';
import { MoreSheet } from './MoreSheet';
import { MORE_SHEET_EVENT } from './moreSheetBus';

const Chrome = ({ tabs, sections, subtitle }: { tabs: NavItem[]; sections: NavSection[]; subtitle?: string | null }) => {
    const [moreOpen, setMoreOpen] = useState(false);
    const { pathname } = useLocation();
    useEffect(() => {
        const open = () => setMoreOpen(true);
        window.addEventListener(MORE_SHEET_EVENT, open);
        return () => window.removeEventListener(MORE_SHEET_EVENT, open);
    }, []);
    // Another page opened (the phone's back gesture, a link): the sheet goes.
    useEffect(() => setMoreOpen(false), [pathname]);
    return (
        <>
            <BottomNav tabs={tabs} onMore={() => setMoreOpen(true)} />
            <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} sections={sections} subtitle={subtitle} />
        </>
    );
};

const TeamChrome = () => <Chrome tabs={TEAM_TABS} sections={useTeamNav()} />;

const PortalChrome = () => {
    const { data } = usePortal();
    return <Chrome tabs={PORTAL_TABS} sections={usePortalNav()} subtitle={data?.partner.name} />;
};

/** What is fixed to a phone's screen: the bottom bar and its "Plus" sheet (the team's, or a partner user's). */
export const CompactChrome = () => {
    const { permissions } = usePermissions<string[]>();
    return isPartnerUser(permissions) ? <PortalChrome /> : <TeamChrome />;
};
