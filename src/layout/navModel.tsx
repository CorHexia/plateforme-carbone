import type { ComponentType } from 'react';
import { useCanAccess } from 'react-admin';
import {
    CalendarIcon,
    DeliverablesIcon,
    DocumentsIcon,
    ExternalPartiesIcon,
    FarmsIcon,
    LibraryIcon,
    NotesIcon,
    OverviewIcon,
    PartnersIcon,
    PhotosIcon,
    PracticesIcon,
    ProducersIcon,
    ProjectsIcon,
    SettingsIcon,
    TeamIcon,
} from '../icons';
import { ExportsIcon } from '../exports/ExportsIcon';
import type { NavIconProps } from '../icons/NavIcon';
import { usePortal } from '../portal/portalData';

export type NavItem = {
    to: string;
    /** i18n key, or the text itself (a project's name). */
    label: string;
    icon: ComponentType<NavIconProps>;
    /** A second line (a project's code). */
    caption?: string | null;
    /** Shorter words for the phone's bottom bar. */
    shortLabel?: string;
    /** A label too long for one line of the sidebar ("Intervenants externes"): it takes a second line rather than being cut off. */
    wraps?: boolean;
};

/** A heading over its items, or a rule, or neither (the group simply follows the one above). */
export type NavSection = { key: string; label?: string; rule?: boolean; items: NavItem[] };

const overview: NavItem = { to: '/', label: 'app.menu.overview', shortLabel: 'app.compact.home', icon: OverviewIcon };
const calendar: NavItem = { to: '/calendar', label: 'app.menu.calendar', icon: CalendarIcon };
const notes: NavItem = { to: '/notes', label: 'app.menu.notes', icon: NotesIcon };
const producers: NavItem = { to: '/producers', label: 'app.menu.producers', icon: ProducersIcon };
const farms: NavItem = { to: '/farms', label: 'app.menu.farms', icon: FarmsIcon };
const settings: NavItem = { to: '/settings', label: 'app.menu.settings', icon: SettingsIcon };

/**
 * The team's pages, grouped by what they work on: the day (overview and
 * agenda), the producers and their farms, the programme (projects, their
 * follow-up, the partners who fund them and the third parties who verify
 * them), the files kept on them, the
 * tools, then administration; an empty group disappears with its heading.
 * The sidebar (AppMenu) and the phone's "Plus" sheet both draw this.
 */
export const useTeamNav = (): NavSection[] => {
    const { canAccess: canManageUsers } = useCanAccess({ resource: 'memberships', action: 'list' });
    const sections: NavSection[] = [
        { key: 'day', items: [overview, calendar, notes] },
        { key: 'operations', label: 'app.menu.section_operations', items: [producers, farms] },
        {
            key: 'program',
            label: 'app.menu.section_program',
            items: [
                { to: '/projects', label: 'app.menu.projects', icon: ProjectsIcon },
                // Every livrable, whatever it concerns (src/deliverables).
                { to: '/deliverables', label: 'app.menu.deliverables', icon: DeliverablesIcon },
                { to: '/tracking', label: 'app.menu.tracking', icon: PracticesIcon },
                // Excel exports built from the projects' data (src/exports).
                { to: '/exports', label: 'app.exports.menu', icon: ExportsIcon },
                { to: '/partners', label: 'app.menu.partners', icon: PartnersIcon },
                { to: '/external_parties', label: 'app.menu.external_parties', icon: ExternalPartiesIcon, wraps: true },
            ],
        },
        {
            key: 'files',
            label: 'app.menu.section_files',
            items: [
                { to: '/documents', label: 'app.menu.documents', icon: DocumentsIcon },
                { to: '/photos', label: 'app.menu.photos', icon: PhotosIcon },
            ],
        },
        {
            key: 'tools',
            label: 'app.menu.section_tools',
            items: [
                // The team's links, references and documents (src/library).
                { to: '/library', label: 'app.menu.library', icon: LibraryIcon },
            ],
        },
        { key: 'admin', label: 'app.menu.section_admin', items: canManageUsers ? [{ to: '/memberships', label: 'app.menu.team', icon: TeamIcon }] : [] },
        // Everyone's (language, theme, password; for admins the organization's
        // settings too). No heading of its own: it closes the last group shown.
        { key: 'settings', items: [settings] },
    ];
    return sections.filter((section) => section.items.length > 0);
};

/** The team's bottom bar on a phone: four pages, then "Plus" for the rest. Field work first. */
export const TEAM_TABS: NavItem[] = [overview, producers, farms, calendar];

/**
 * A partner user's pages: their home, each of their projects, then the
 * meetings they are invited to, the documents shared with them, and their
 * Paramètres. Nothing of the team's own pages.
 */
export const usePortalNav = (): NavSection[] => {
    const { data } = usePortal();
    const projects = data?.projects ?? [];
    return [
        { key: 'home', items: [{ ...overview, label: 'app.portal.menu_home' }] },
        ...(projects.length > 0
            ? [
                  {
                      key: 'projects',
                      label: 'app.portal.your_projects',
                      items: projects.map((project) => ({ to: `/projects/${project.id}`, label: project.name, caption: project.code, icon: ProjectsIcon })),
                  },
              ]
            : []),
        {
            key: 'follow',
            label: 'app.portal.menu_follow',
            items: [
                { ...calendar, label: 'app.portal.menu_calendar' },
                { to: '/documents', label: 'app.portal.menu_documents', shortLabel: 'app.menu.documents', icon: DocumentsIcon },
            ],
        },
        { key: 'settings', rule: true, items: [settings] },
    ];
};

/** A partner user's bottom bar: home, the meetings, the shared documents, then "Plus". */
export const PORTAL_TABS: NavItem[] = [
    { ...overview, label: 'app.portal.menu_home' },
    { ...calendar, label: 'app.portal.menu_calendar', shortLabel: 'app.menu.calendar' },
    { to: '/documents', label: 'app.portal.menu_documents', shortLabel: 'app.menu.documents', icon: DocumentsIcon },
];

/** The page a link opens is the one shown, or one of its sub-pages (the overview only itself). */
export const isActivePath = (pathname: string, to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`));
