import type { SxProps, Theme } from '@mui/material';
import { OptionChips, useOrgList } from '../orgLists/orgLists';
import type { PartnerLike } from '../partners/PartnerLogo';

// An external party (intervenant externe): an outside organization that is
// not a partner: an auditor, a laboratory, a consultant, a public body. Its
// own table (public.external_parties, migration 20261128235000), its own list
// and inputs: only partners take part in projects and can be given access to
// the platform. What it does is one or several types of the organization's
// own list (public.external_party_types, Paramètres → Listes).

export type ExternalParty = PartnerLike & {
    legal_name: string | null;
    /** Codes of the organization's list of external party types. */
    party_types: string[];
    status: 'active' | 'inactive';
    reference: string | null;
    business_number: string | null;
    website: string | null;
    email: string | null;
    phone: string | null;
    contact_name: string | null;
    contact_title: string | null;
    contact_email: string | null;
    contact_phone: string | null;
    city: string | null;
    region: string | null;
    description: string | null;
    notes: string | null;
    /** The projects that name it as their verifier (embedded by the data provider). */
    verified?: { id: string }[] | null;
};

/**
 * The app's own type, "Audit et vérification": a project picks its
 * third-party verifier (projects.verifier_id) among the external parties
 * that have it.
 */
export const VERIFIER_TYPE = 'verifier';

export const isVerifier = (party: { party_types?: string[] | null } | null | undefined) => (party?.party_types ?? []).includes(VERIFIER_TYPE);

/** How many projects name it as their verifier. */
export const verifiedCount = (party: Pick<ExternalParty, 'verified'>) => (party.verified ?? []).length;

/** The organization's external party types, in its order, and how to show a code. */
export const useExternalPartyTypes = () => useOrgList('external_party_types');

/** An external party's types as chips, in the list's order. */
export const ExternalPartyTypeChips = (props: { codes: readonly string[] | null | undefined; empty?: string; sx?: SxProps<Theme> }) => (
    <OptionChips list="external_party_types" {...props} />
);
