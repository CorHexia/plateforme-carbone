import { Suspense, lazy } from 'react';
import { LinearProgress } from '@mui/material';
import type { LinkKind } from './model';

// Livrables: the tab of a project, farm, producer, partner or external party
// (loaded when first opened: it brings the module's forms and pickers along),
// and the partner portal's views. The page that lists them all
// (DeliverableList) loads on first visit too (src/pages.tsx).

const Tab = lazy(() => import('./RecordDeliverables').then((module) => ({ default: module.RecordDeliverablesTab })));

export const RecordDeliverablesTab = ({ kind }: { kind: LinkKind }) => (
    <Suspense fallback={<LinearProgress />}>
        <Tab kind={kind} />
    </Suspense>
);

/** A project's Livrables tab. */
export const ProjectDeliverablesPanel = () => <RecordDeliverablesTab kind="project" />;

export { PortalDeliverables, usePartnerDeliverables, usePortalDeliverables } from './PortalDeliverables';
