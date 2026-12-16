import type { SxProps, Theme } from '@mui/material';
import { OptionBadge, OptionChip, OptionChips, useOrgList, type OrgOptionRecord, type OrgOptionView } from '../orgLists/orgLists';

// What a partner does (partners.partner_types, project_partners.roles): codes
// of the organization's own list, public.partner_types, one of its lists in
// Paramètres (src/orgLists). These names stay for the partner screens.

export type PartnerTypeRecord = OrgOptionRecord;
export type PartnerTypeView = OrgOptionView;

/** The organization's partner types, in its order, and how to show a code. */
export const usePartnerTypes = () => useOrgList('partner_types');

export const PartnerTypeBadge = OptionBadge;
export const PartnerTypeChip = OptionChip;

/** A partner's types, or a project partner's roles, as chips in the list's order. */
export const PartnerTypeChips = (props: { codes: readonly string[] | null | undefined; empty?: string; sx?: SxProps<Theme> }) => (
    <OptionChips list="partner_types" {...props} />
);
