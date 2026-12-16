import { Suspense, lazy } from 'react';
import { Link as RouterLink, NavLink, Route, Routes, useParams } from 'react-router-dom';
import { Alert, Box, Button, LinearProgress, Stack, Typography } from '@mui/material';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import { useTranslate } from 'react-admin';
import { tint, tokens } from '../theme';
import { PortalFarmPage } from './PortalFarm';
import { PortalDocumentsPage } from './PortalDocuments';
import { PortalHome } from './PortalHome';
import { PortalProjectPage } from './PortalProject';
import { PortalScope, usePortal } from './portalData';

const PortalCalendarPage = lazy(() => import('./PortalCalendar').then((module) => ({ default: module.PortalCalendarPage })));

const Banner = ({ partnerId, base }: { partnerId: string; base: string }) => {
    const translate = useTranslate();
    const { data } = usePortal();
    const users = data?.users ?? [];
    const link = (to: string, label: string, end = false) => (
        <Button
            size="small"
            component={NavLink}
            to={to}
            end={end}
            sx={{ color: 'text.secondary', '&.active': { color: 'primary.main', bgcolor: tint(tokens.primary, 10, tokens.paper), fontWeight: 700 } }}
        >
            {translate(label)}
        </Button>
    );
    return (
        <Box sx={{ mb: 2.5, p: { xs: 1.5, md: 2 }, borderRadius: '14px', border: `1px dashed ${tokens.primary}`, bgcolor: tint(tokens.primary, 6, tokens.paper) }}>
            <Stack direction={{ xs: 'column', md: 'row' }} gap={1.5} alignItems={{ md: 'center' }}>
                <Stack direction="row" gap={1.25} alignItems="center" sx={{ flex: 1, minWidth: 0 }}>
                    <VisibilityRoundedIcon color="primary" />
                    <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                            {translate('app.portal.preview_title', { partner: data?.partner.name ?? '…' })}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" component="p">
                            {users.length > 0
                                ? translate('app.portal.preview_users', { names: users.map((user) => user.name).join(', '), smart_count: users.length })
                                : translate('app.portal.preview_no_users')}
                        </Typography>
                    </Box>
                </Stack>
                <Stack direction="row" gap={0.5} flexWrap="wrap" alignItems="center">
                    {link(base, 'app.portal.menu_home', true)}
                    {link(`${base}/calendar`, 'app.portal.menu_calendar')}
                    {link(`${base}/documents`, 'app.portal.menu_documents')}
                    <Button size="small" variant="contained" component={RouterLink} to={`/partners/${partnerId}/show/portal`} sx={{ ml: { md: 1 } }}>
                        {translate('app.portal.preview_exit')}
                    </Button>
                </Stack>
            </Stack>
        </Box>
    );
};

/**
 * A partner's portal as its users see it, for those who manage partners:
 * the same pages, from the same database call, under the partner's address.
 */
export const PortalPreview = () => {
    const translate = useTranslate();
    const { partnerId = '' } = useParams();
    const base = `/partners/${partnerId}/portal`;
    return (
        <PortalScope partnerId={partnerId} base={base}>
            <Banner partnerId={partnerId} base={base} />
            <Routes>
                <Route index element={<PortalHome />} />
                <Route path="projects/:projectId" element={<PortalProjectPage />} />
                <Route path="farms/:farmId" element={<PortalFarmPage />} />
                <Route path="documents" element={<PortalDocumentsPage />} />
                <Route
                    path="calendar"
                    element={
                        <Suspense fallback={<LinearProgress />}>
                            <PortalCalendarPage />
                        </Suspense>
                    }
                />
                <Route path="*" element={<Alert severity="info">{translate('app.portal.preview_unknown')}</Alert>} />
            </Routes>
        </PortalScope>
    );
};
