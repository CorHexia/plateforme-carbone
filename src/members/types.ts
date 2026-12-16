import type { RaRecord } from 'react-admin';

/** A membership row with the member's profile embedded (see SELECTS in the data provider). */
export type MemberRecord = RaRecord & {
    organization_id: string;
    user_id: string;
    role: string;
    status: string;
    partner_id: string | null;
    profile: { full_name: string | null; email: string } | null;
    partner: { id: string; name: string } | null;
};
