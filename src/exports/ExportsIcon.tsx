import { NavIcon, type NavIconProps } from '../icons/NavIcon';

/** A sheet's grid with an arrow coming out of it: an Excel export. */
export const ExportsIcon = (props: NavIconProps) => (
    <NavIcon tone="documents" {...props}>
        <rect className="f" x="3.2" y="3.2" width="13.6" height="17.6" rx="2.4" />
        <path className="s" d="M3.2 9.2h13.6M3.2 15h10M9 3.2v17.6" />
        <path className="hs" d="M14.4 12h6.4m-2.6-2.8 2.8 2.8-2.8 2.8" />
    </NavIcon>
);
