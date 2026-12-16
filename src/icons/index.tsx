import { NavIcon, type NavIconProps } from './NavIcon';

export type { NavIconProps, NavTone } from './NavIcon';

// The app's two-tone icons. Each takes NavIconProps; `tone` can move an icon
// to another area's colours (e.g. a farm's location pin).

/** Three tiles and a sun: the overview. */
export const OverviewIcon = (props: NavIconProps) => (
    <NavIcon tone="overview" {...props}>
        <rect className="f" x="3.2" y="3.2" width="7.6" height="7.6" rx="2.2" />
        <circle className="ht" cx="17" cy="7" r="3.7" />
        <rect className="f" x="3.2" y="13.2" width="7.6" height="7.6" rx="2.2" />
        <rect className="f" x="13.2" y="13.2" width="7.6" height="7.6" rx="2.2" />
    </NavIcon>
);

/** A farmer in a hat. */
export const ProducersIcon = (props: NavIconProps) => (
    <NavIcon tone="producers" {...props}>
        <path className="f" d="M4.6 20.6c.6-3.9 3.6-6.3 7.4-6.3s6.8 2.4 7.4 6.3z" />
        <circle className="f" cx="12" cy="9.8" r="3.4" />
        <path className="ht" d="M8.7 7c.3-2.2 1.5-3.6 3.3-3.6s3 1.4 3.3 3.6z" />
        <path className="hs" d="M6.6 7.2h10.8" />
    </NavIcon>
);

/** A barn with its cross-braced door. */
export const FarmsIcon = (props: NavIconProps) => (
    <NavIcon tone="farms" {...props}>
        <path className="f" d="M3.8 10.3 12 4.4l8.2 5.9v9.7a.8.8 0 0 1-.8.8H4.6a.8.8 0 0 1-.8-.8z" />
        <rect className="pf" x="8.8" y="13.4" width="6.4" height="7.4" rx=".6" />
        <path className="hs" d="m9.2 13.8 5.6 6.6M14.8 13.8l-5.6 6.6" />
        <circle className="hf" cx="12" cy="9.5" r="1.25" />
    </NavIcon>
);

/** A folder with written sheets. */
export const DocumentsIcon = (props: NavIconProps) => (
    <NavIcon tone="documents" {...props}>
        <path className="f" d="M3.2 7.3c0-1 .8-1.8 1.8-1.8h4.2l2 2.1H19c1 0 1.8.8 1.8 1.8v8.9c0 1-.8 1.8-1.8 1.8H5c-1 0-1.8-.8-1.8-1.8z" />
        <path className="hs" d="M8 12.8h8M8 15.9h5" />
    </NavIcon>
);

/** A picture: hills and the sun. */
export const PhotosIcon = (props: NavIconProps) => (
    <NavIcon tone="photos" {...props}>
        <rect className="f" x="3.2" y="4.6" width="17.6" height="14.8" rx="2.6" />
        <path className="s" d="m3.8 17 4.9-5.1 3.6 3.6 2.6-2.6 5.4 5.4" />
        <circle className="hf" cx="15.6" cy="9" r="1.8" />
    </NavIcon>
);

/** A month grid; the highlighted day is the hot detail. */
export const CalendarIcon = (props: NavIconProps) => (
    <NavIcon tone="calendar" {...props}>
        <rect className="f" x="3.2" y="5.3" width="17.6" height="15.4" rx="3" />
        <path className="s" d="M3.4 10.3h17.2M8 3.3v3.6M16 3.3v3.6" />
        <circle className="hf" cx="8.4" cy="14.2" r="1.15" />
        <circle className="s" cx="12" cy="14.2" r="1.05" />
        <circle className="s" cx="15.6" cy="14.2" r="1.05" />
        <circle className="s" cx="8.4" cy="17.6" r="1.05" />
        <circle className="s" cx="12" cy="17.6" r="1.05" />
    </NavIcon>
);

/** Two colleagues. */
export const TeamIcon = (props: NavIconProps) => (
    <NavIcon tone="team" {...props}>
        <circle className="ht" cx="16.6" cy="8.2" r="2.6" />
        <path className="ht" d="M15.4 13.4c.7-.3 1.4-.4 2.1-.4 2.2 0 3.6 1.8 3.9 5.2h-4.8" />
        <circle className="f" cx="9.2" cy="9" r="3.2" />
        <path className="f" d="M3 20c.5-3.8 3-6 6.2-6s5.7 2.2 6.2 6z" />
    </NavIcon>
);

/** A cow's head. */
export const LivestockIcon = (props: NavIconProps) => (
    <NavIcon tone="farms" {...props}>
        <path className="hs" d="M9.1 5.9c-.9-.7-1.4-1.6-1.3-2.7M14.9 5.9c.9-.7 1.4-1.6 1.3-2.7" />
        <path className="s" d="M7.5 8.4 3.9 7.3c.2 1.7 1.5 2.8 3.6 2.8M16.5 8.4l3.6-1.1c-.2 1.7-1.5 2.8-3.6 2.8" />
        <path className="f" d="M7.5 8.7c0-1.6 1.2-2.9 2.8-2.9h3.4c1.6 0 2.8 1.3 2.8 2.9v5.1c0 2.6-2 4.7-4.5 4.7s-4.5-2.1-4.5-4.7z" />
        <ellipse className="pf" cx="12" cy="16.1" rx="3" ry="2.1" />
        <circle className="hf" cx="10.9" cy="16.1" r=".55" />
        <circle className="hf" cx="13.1" cy="16.1" r=".55" />
    </NavIcon>
);

/** A sack of fertiliser with a drop. */
export const InputsIcon = (props: NavIconProps) => (
    <NavIcon tone="farms" {...props}>
        <path className="s" d="M8.8 7.6 8 4.4h8l-.8 3.2" />
        <path className="f" d="M7.4 7.6h9.2l1.6 11a1.8 1.8 0 0 1-1.8 2.1H7.6a1.8 1.8 0 0 1-1.8-2.1z" />
        <path className="ht" d="M12 10.6c1.5 1.8 2.3 3.1 2.3 4.1a2.3 2.3 0 0 1-4.6 0c0-1 .8-2.3 2.3-4.1z" />
    </NavIcon>
);

/** A cloud with a leaf: emissions. */
export const EmissionsIcon = (props: NavIconProps) => (
    <NavIcon tone="calculator" {...props}>
        <path className="f" d="M7.2 18.8a4 4 0 0 1-.7-7.9 5.6 5.6 0 0 1 10.9-1.4 4.6 4.6 0 0 1-.2 9.3z" />
        <path className="ht" d="M10 16.6c0-2.7 1.8-4.4 4.8-4.6.1 2.9-1.7 4.6-4.8 4.6z" />
        <path className="hs" d="m10 16.6 2.4-2.3" />
    </NavIcon>
);

/** A clock: the history of changes. */
export const HistoryIcon = (props: NavIconProps) => (
    <NavIcon tone="team" {...props}>
        <circle className="f" cx="12" cy="12" r="8" />
        <path className="hs" d="M12 7.8v4.5l3 1.9" />
    </NavIcon>
);

/** An identity card. */
export const IdentityIcon = (props: NavIconProps) => (
    <NavIcon tone="producers" {...props}>
        <rect className="f" x="2.8" y="5" width="18.4" height="14" rx="2.6" />
        <circle className="hf" cx="8.4" cy="10.8" r="2" />
        <path className="hs" d="M5.4 16.1c.5-1.6 1.6-2.4 3-2.4s2.5.8 3 2.4" />
        <path className="s" d="M13.8 10.4h4.4M13.8 13.6h3.2" />
    </NavIcon>
);

/** An envelope: contact details. */
export const ContactIcon = (props: NavIconProps) => (
    <NavIcon tone="producers" {...props}>
        <rect className="f" x="3" y="5.6" width="18" height="12.8" rx="2.4" />
        <path className="hs" d="m4.2 7.3 7.8 5.5 7.8-5.5" />
    </NavIcon>
);

/** A map pin. */
export const LocationIcon = (props: NavIconProps) => (
    <NavIcon tone="farms" {...props}>
        <path className="f" d="M12 21s-6.6-6-6.6-11.1a6.6 6.6 0 0 1 13.2 0C18.6 15 12 21 12 21z" />
        <circle className="pf" cx="12" cy="9.8" r="2.4" />
    </NavIcon>
);

/** A sticky note. */
export const NotesIcon = (props: NavIconProps) => (
    <NavIcon tone="documents" {...props}>
        <path className="f" d="M5 3.8h14a1.2 1.2 0 0 1 1.2 1.2v9.6l-5.8 5.6H5A1.2 1.2 0 0 1 3.8 19V5A1.2 1.2 0 0 1 5 3.8z" />
        <path className="ht" d="M14.4 20.2v-4.4a1.2 1.2 0 0 1 1.2-1.2h4.6" />
        <path className="s" d="M7.4 8.4h9.2M7.4 11.8h6" />
    </NavIcon>
);

/** A sprout: the programme a producer follows. */
export const ProgramIcon = (props: NavIconProps) => (
    <NavIcon tone="overview" {...props}>
        <path className="s" d="M12 20.4v-8.2M7 20.4h10" />
        <path className="f" d="M12 13.6C12 9.8 9.4 7.4 5 7.4c0 4 2.6 6.2 7 6.2z" />
        <path className="ht" d="M12 11.4c0-3.6 2.4-6 6.8-6 0 3.8-2.4 6-6.8 6z" />
    </NavIcon>
);

/** A thermometer: climate. */
export const ClimateIcon = (props: NavIconProps) => (
    <NavIcon tone="calendar" {...props}>
        <path className="f" d="M10 4.8a2 2 0 0 1 4 0v8.7a4 4 0 1 1-4 0z" />
        <path className="hs" d="M12 15.2V9" />
        <circle className="hf" cx="12" cy="16.8" r="1.9" />
    </NavIcon>
);

/** A bell, for notifications in light surfaces. */
export const BellIcon = (props: NavIconProps) => (
    <NavIcon tone="calendar" {...props}>
        <path className="f" d="M6.2 16.6V11a5.8 5.8 0 0 1 11.6 0v5.6l1.6 1.8H4.6z" />
        <path className="hs" d="M10 20.2a2.2 2.2 0 0 0 4 0" />
    </NavIcon>
);

/** Two overlapping rings: a partnership. */
export const PartnersIcon = (props: NavIconProps) => (
    <NavIcon tone="partners" {...props}>
        <circle className="f" cx="8.8" cy="12" r="5.8" />
        <circle className="ht" cx="15.2" cy="12" r="5.8" />
    </NavIcon>
);

/** An office building, its windows and its door: an outside organization that is not a partner. */
export const ExternalPartiesIcon = (props: NavIconProps) => (
    <NavIcon tone="partners" {...props}>
        <rect className="f" x="5" y="3.4" width="14" height="17.4" rx="1.9" />
        <path className="hs" d="M8.7 7.7h2.1M13.2 7.7h2.1M8.7 11.5h2.1M13.2 11.5h2.1" />
        <rect className="pf" x="10.1" y="15.2" width="3.8" height="5.6" rx=".7" />
        <path className="s" d="M3.2 20.8h17.6" />
    </NavIcon>
);

/** Three books on a shelf, one leaning: the library of readings, references and documents. */
export const LibraryIcon = (props: NavIconProps) => (
    <NavIcon tone="practices" {...props}>
        <rect className="f" x="3.4" y="4" width="4.8" height="16.6" rx="1.1" />
        <path className="hs" d="M5.8 7.8v2.6" />
        <rect className="ht" x="9.4" y="4" width="4.8" height="16.6" rx="1.1" />
        <path className="f" d="M15.7 6.2l3.9-1 3 12.2-3.9 1z" />
        <path className="s" d="M2.4 21h19.2" />
    </NavIcon>
);

/** A flag on its pole: a project and its goal. */
export const ProjectsIcon = (props: NavIconProps) => (
    <NavIcon tone="projects" {...props}>
        <path className="s" d="M6.2 20.8V3.6" />
        <path className="f" d="M6.2 4.4h11.6l-2.6 3.8 2.6 3.8H6.2z" />
        <circle className="hf" cx="10.6" cy="8.2" r="1.35" />
        <path className="hs" d="M3.8 20.8h4.8" />
    </NavIcon>
);

/** A leaf with a check: a reduction practice in place. */
export const PracticesIcon = (props: NavIconProps) => (
    <NavIcon tone="practices" {...props}>
        <path className="f" d="M4.4 19.6c0-9 5.6-15 15.2-15.1 0 9.5-6 15.1-15.2 15.1z" />
        <path className="hs" d="m8.7 12.7 2.4 2.4 4.6-5.1" />
    </NavIcon>
);

/** Three sliders: settings. */
export const SettingsIcon = (props: NavIconProps) => (
    <NavIcon tone="settings" {...props}>
        <path className="s" d="M3.8 6.5h16.4M3.8 12h16.4M3.8 17.5h16.4" />
        <circle className="pf" cx="8.5" cy="6.5" r="2.3" />
        <circle className="pf" cx="15.5" cy="12" r="2.3" />
        <circle className="pf" cx="10.5" cy="17.5" r="2.3" />
    </NavIcon>
);

/** A banknote: the incentives paid to the farms. */
export const IncentivesIcon = (props: NavIconProps) => (
    <NavIcon tone="overview" {...props}>
        <rect className="f" x="2.8" y="6.2" width="18.4" height="11.6" rx="2.4" />
        <circle className="ht" cx="12" cy="12" r="2.9" />
        <path className="s" d="M6.3 9.8v4.4M17.7 9.8v4.4" />
    </NavIcon>
);

/** A clipboard with a ticked line: what is waiting. */
export const TodoIcon = (props: NavIconProps) => (
    <NavIcon tone="calendar" {...props}>
        <rect className="f" x="5" y="4.6" width="14" height="16.4" rx="2.4" />
        <rect className="pf" x="8.7" y="3" width="6.6" height="3.4" rx="1.2" />
        <path className="hs" d="m8.2 11.6 1.5 1.5 2.6-2.8" />
        <path className="s" d="M14.2 11.8h2.2M8.4 16.6h8" />
    </NavIcon>
);

/** A project's steps as staggered bars, the first one ticked: its deliverables (livrables). */
export const DeliverablesIcon = (props: NavIconProps) => (
    <NavIcon tone="projects" {...props}>
        <rect className="f" x="3.2" y="4.2" width="10.4" height="4.2" rx="2.1" />
        <rect className="f" x="6.8" y="9.9" width="10.4" height="4.2" rx="2.1" />
        <rect className="ht" x="10.4" y="15.6" width="10.4" height="4.2" rx="2.1" />
        <path className="hs" d="m15.6 6.4 1.5 1.5 3-3.2" />
    </NavIcon>
);
