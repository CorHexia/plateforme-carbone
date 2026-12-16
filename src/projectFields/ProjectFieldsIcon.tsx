import { NavIcon, type NavIconProps } from '../icons/NavIcon';

/** A form card with a line added to it: the organization's own project fields. */
export const ProjectFieldsIcon = (props: NavIconProps) => (
    <NavIcon tone="projects" {...props}>
        <rect className="f" x="3.2" y="3.6" width="17.6" height="16.8" rx="2.4" />
        <path className="s" d="M7 8.6h10M7 12.4h6.2" />
        <path className="hs" d="M16.6 13.8v5m-2.5-2.5h5" />
    </NavIcon>
);
