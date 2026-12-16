import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { OverviewAssessment, OverviewFarm } from '../dashboard/figures';
import type { DocumentRecord } from '../documents/fields';
import type { EventStatus, EventType, ProductionType } from '../domain';
import type { FarmPractice } from '../farmPractices/incentives';
import type { ProjectRecord } from '../projects/ProjectCard';
import { callRpc } from '../providers/dataProvider';

// The partner portal is read from one database call, public.partner_portal():
// a partner user's own portal, or (for those who manage partners) the portal
// of a partner as its users see it. Its lists hold only what the portal shows.

export type PortalPartner = {
    id: string;
    organization_id: string;
    name: string;
    logo_path: string | null;
    /** Codes of the organization's partner types (public.partner_types). */
    partner_types: string[];
    website?: string | null;
};

/** A project without the team's notes. */
export type PortalProject = Pick<
    ProjectRecord,
    | 'id'
    | 'organization_id'
    | 'name'
    | 'code'
    | 'status'
    | 'description'
    | 'start_date'
    | 'end_date'
    | 'reference_year'
    | 'incentives_start_year'
    | 'adoption_incentive'
    | 'performance_incentive'
> & {
    /** What this partner does in the project. */
    roles: string[];
    partners: { id: string; partner_id: string; roles: string[]; partner: PortalPartner }[];
    farms: (NonNullable<ProjectRecord['farms']>[number] & { enrolled_on: string | null })[];
};

export type PortalFarm = OverviewFarm & {
    organization_id: string;
    city: string | null;
    region: string | null;
    country_code: string;
    production_types: ProductionType[];
    total_area_ha: number | string | null;
};

export type PortalProducer = { id: string; organization_id: string; display_name: string; avatar_path: string | null };

/**
 * A shared document (without who uploaded it: the portal does not say): a
 * project's, a farm's or a producer's. Its producer, farm and project are
 * given only when they are in the portal (null otherwise).
 */
export type PortalDocument = DocumentRecord & { producer_id: string | null; project_id: string | null; shared_at: string };

export type PortalEvent = {
    id: string;
    title: string;
    event_type: EventType;
    status: EventStatus;
    starts_at: string;
    ends_at: string;
    all_day: boolean;
    location: string | null;
    description: string | null;
    /** Named only when the farm (the producer) is in the portal. */
    farm_id: string | null;
    farm_name: string | null;
    producer_id: string | null;
    producer_name: string | null;
    participants: { id: string; name: string }[];
};

export type PortalData = {
    preview: boolean;
    organization: { id: string; name: string };
    partner: PortalPartner;
    /** In a preview: the partner's users. */
    users: { id: string; name: string }[] | null;
    projects: PortalProject[];
    farms: PortalFarm[];
    producers: PortalProducer[];
    practices: FarmPractice[];
    assessments: OverviewAssessment[];
    documents: PortalDocument[];
    events: PortalEvent[];
};

type Scope = {
    /** Null: the partner the signed-in user represents. */
    partnerId: string | null;
    /** Where the portal's pages live: '' for partner users, the partner's preview for the team. */
    base: string;
};

const ScopeContext = createContext<Scope>({ partnerId: null, base: '' });

export const PortalScope = ({ partnerId, base, children }: Scope & { children: ReactNode }) => {
    const value = useMemo(() => ({ partnerId, base }), [partnerId, base]);
    return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
};

export const usePortalScope = () => useContext(ScopeContext);

export const portalQueryKey = (partnerId: string | null) => ['partner_portal', partnerId ?? 'own'] as const;

/**
 * The portal's data; refetched when the window comes back into focus. Without
 * argument, the portal in scope; with a partner's id, that partner's preview
 * (`enabled` false until the caller knows it may open it).
 */
export const usePortal = (partnerId?: string | null, enabled = true) => {
    const scope = usePortalScope();
    const id = partnerId === undefined ? scope.partnerId : partnerId;
    return useQuery({
        queryKey: portalQueryKey(id),
        queryFn: () => callRpc<PortalData>('partner_portal', id ? { p_partner_id: id } : {}),
        staleTime: 30_000,
        enabled,
    });
};

/** A portal page's address: '/projects/…' for partner users, under the preview for the team. */
export const usePortalPath = () => {
    const { base } = usePortalScope();
    return (path: string) => (base ? `${base}${path === '/' ? '' : path}` : path);
};
