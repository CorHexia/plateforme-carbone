import type { ReactNode } from 'react';
import { Box, Divider, ListSubheader } from '@mui/material';
import { Menu, useSidebarState, useTranslate } from 'react-admin';
import { tokens } from '../theme';
import { useTeamNav, usePortalNav, type NavSection } from './navModel';

/** A project's name on up to two lines, its code underneath. */
const TwoLineLabel = ({ name, code }: { name: string; code: string }) => (
    <Box component="span" title={name} sx={{ display: 'block', minWidth: 0, py: 0.25 }}>
        <Box
            component="span"
            sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'normal', fontSize: 14.5, lineHeight: 1.3 }}
        >
            {name}
        </Box>
        <Box component="span" sx={{ display: 'block', fontSize: 11.5, fontWeight: 700, letterSpacing: 0.3, color: 'text.secondary' }}>
            {code}
        </Box>
    </Box>
);

/** A long label whole, on two lines when the sidebar is too narrow for one, instead of cut off with "…". */
const WrappingLabel = ({ text }: { text: string }) => (
    <Box component="span" title={text} sx={{ display: 'block', minWidth: 0, whiteSpace: 'normal', lineHeight: 1.25 }}>
        {text}
    </Box>
);

/**
 * The sidebar: the sections of src/layout/navModel (the phone's "Plus" sheet
 * draws the same ones). MenuList takes its entries as direct children (no
 * fragments): headings and rules sit flat between the links, and arrow keys
 * skip over them.
 */
const SideMenu = ({ sections }: { sections: NavSection[] }) => {
    const translate = useTranslate();
    const [open] = useSidebarState();
    const entries: ReactNode[] = [];
    for (const section of sections) {
        if (section.label) {
            // Folded to icons, the headings would not fit: a rule keeps the groups apart.
            entries.push(
                open ? (
                    <ListSubheader key={`${section.key}-heading`} disableSticky sx={headingSx}>
                        {translate(section.label)}
                    </ListSubheader>
                ) : (
                    <Divider key={`${section.key}-rule`} component="li" sx={{ my: 1, mx: 1.5 }} />
                ),
            );
        } else if (section.rule) {
            entries.push(<Divider key={`${section.key}-rule`} component="li" sx={{ my: 1, mx: 1.5 }} />);
        }
        for (const item of section.items) {
            const Icon = item.icon;
            // Folded to icons, a label stays on its one clipped line (its tooltip names it).
            const label = item.caption ? (
                <TwoLineLabel name={item.label} code={item.caption} />
            ) : item.wraps && open ? (
                <WrappingLabel text={translate(item.label, { _: item.label })} />
            ) : (
                item.label
            );
            entries.push(
                item.to === '/' ? (
                    <Menu.DashboardItem key={item.to} primaryText={item.label} leftIcon={<Icon />} />
                ) : (
                    <Menu.Item key={item.to} to={item.to} primaryText={label} leftIcon={<Icon />} />
                ),
            );
        }
    }
    return <Menu sx={{ pt: 1.5, pb: 2 }}>{entries}</Menu>;
};

/** The team’s sidebar. Partner users have their own (PortalSideMenu). */
export const AppMenu = () => <SideMenu sections={useTeamNav()} />;

/**
 * A partner user's sidebar: their home, each of their projects, then the
 * meetings they are invited to and the documents shared with them, and their
 * Paramètres. Nothing of the team's own pages.
 */
export const PortalSideMenu = () => <SideMenu sections={usePortalNav()} />;

const headingSx = {
    bgcolor: 'transparent',
    color: tokens.textSecondary,
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: '0.12em',
    lineHeight: 1.4,
    textTransform: 'uppercase',
    px: 2.75,
    pt: 2,
    pb: 0.75,
} as const;
