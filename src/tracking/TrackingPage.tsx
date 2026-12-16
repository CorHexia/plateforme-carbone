import { useState } from 'react';
import { Box, Button, Card, CircularProgress, LinearProgress, MenuItem, Stack, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { Title, useLocaleState, useNotify, useStore, useTranslate } from 'react-admin';
import { Link, useSearchParams } from 'react-router-dom';
import { OwnScopeNote, useOwnProducersOnly } from '../common/OwnScope';
import { ViewToggle, type ListView } from '../common/ViewToggle';
import { useCompact } from '../compact/useCompact';
import type { FarmPractice } from '../farmPractices/incentives';
import { PracticeDialog } from '../farmPractices/PracticeDialog';
import { usePracticeCatalogue } from '../practices/usePracticeCatalogue';
import { tokens } from '../theme';
import { ALL_PROJECTS, useTracking } from './data';
import { OrganizedView } from './OrganizedView';
import { SheetView } from './SheetView';
import { SimpleView } from './SimpleView';
import { useOrgList } from '../orgLists/orgLists';

/**
 * The workbook's "Tableau de bord" and "Pratiques de réduction" sheets, live
 * over every farm the user may see, for one project or all: a simple table by
 * default (the details one click away), every field in cards ("Vue
 * détaillée"), or the wide sheet ("Vue Excel"); exported as the workbook
 * itself. A practice opens over the page.
 */
export const TrackingPage = () => {
    const translate = useTranslate();
    const clientTypes = useOrgList('client_types');
    const notify = useNotify();
    const [locale] = useLocaleState();
    const [tab, setTab] = useState<'dashboard' | 'practices'>('dashboard');
    // 'organized' was the default before the simple view: those who had it get the new default.
    const [stored, setView] = useStore<ListView | 'organized'>('tracking.view', 'simple');
    // The Excel-like sheet needs a wide screen: a phone shows the simple view instead (the choice is kept for the computer).
    const phone = useCompact();
    // An advisor reads the farms of the producers they follow only: the page says whose farms it adds up.
    const own = useOwnProducersOnly();
    const view: ListView = (stored === 'sheet' && !phone) || stored === 'detailed' ? stored : 'simple';
    // The project picked stays picked when the page is opened again (kept like the view: on this device, until sign-out).
    const [projectId, setProjectId] = useStore<string>('tracking.project', '');
    const [exporting, setExporting] = useState(false);
    const tracking = useTracking(projectId);
    const { practices: catalogue } = usePracticeCatalogue();
    const [params, setParams] = useSearchParams();
    const practiceId = params.get('practice');
    const openedPractice = practiceId ? (tracking.allPractices.find((practice) => String(practice.id) === practiceId) ?? null) : null;
    const openPractice = (practice: FarmPractice) =>
        setParams((current) => {
            const next = new URLSearchParams(current);
            next.set('practice', String(practice.id));
            return next;
        });
    const closePractice = () =>
        setParams((current) => {
            const next = new URLSearchParams(current);
            next.delete('practice');
            return next;
        });

    const exportWorkbook = async () => {
        setExporting(true);
        try {
            const { buildProgramWorkbook } = await import('./workbook');
            const { blob, fileName } = await buildProgramWorkbook({
                tracking,
                catalogue,
                translate,
                locale,
                active: tab,
                clientTypes: {
                    offered: clientTypes.offered.map((type) => type.code),
                    // The built-in ones in the export's language, the organization's own as named.
                    word: (code) => (clientTypes.renamed(code) ? clientTypes.label(code) : translate(`app.tracking.sheet.client.${code}`, { _: clientTypes.label(code) })),
                },
            });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = fileName;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
        } catch (error) {
            console.error(error);
            notify('app.tracking.export_failed', { type: 'error' });
        } finally {
            setExporting(false);
        }
    };

    return (
        <Box sx={{ pt: 1 }}>
            <Title title="app.menu.tracking" />
            <Stack direction={{ xs: 'column', md: 'row' }} gap={2} alignItems={{ md: 'flex-end' }} sx={{ mb: 2 }}>
                <Box sx={{ flex: 1 }}>
                    <Typography variant="h5" component="h1">
                        {translate('app.tracking.title')}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                        {/* Whose farms the page shows: the project picked, or all of them. */}
                        {tracking.isPending
                            ? translate('app.tracking.subtitle')
                            : tracking.project
                              ? translate('app.tracking.subtitle_project', { project: tracking.project.name })
                              : translate('app.tracking.subtitle_all')}
                    </Typography>
                </Box>
                <TextField
                    select
                    size="small"
                    fullWidth={false}
                    label={translate('app.tracking.project')}
                    value={tracking.selectedId}
                    onChange={(event) => setProjectId(event.target.value)}
                    sx={{ width: { xs: '100%', md: 340 }, m: 0 }}
                >
                    {tracking.projects.map((entry) => (
                        <MenuItem key={entry.id} value={String(entry.id)}>
                            {entry.code ? `${entry.code} · ${entry.name}` : entry.name}
                        </MenuItem>
                    ))}
                    <MenuItem value={ALL_PROJECTS}>{translate('app.tracking.all_projects')}</MenuItem>
                </TextField>
                <Button
                    variant="outlined"
                    startIcon={exporting ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon />}
                    disabled={exporting || tracking.isPending}
                    title={translate('app.tracking.export_hint')}
                    sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                    onClick={exportWorkbook}
                >
                    {translate('app.tracking.export')}
                </Button>
            </Stack>
            {own && <OwnScopeNote title={translate('app.dashboard.own_title')}>{translate('app.tracking.own_body')}</OwnScopeNote>}
            <Card>
                {phone ? (
                    <Stack direction="row" alignItems="center" gap={1} sx={{ p: 1, borderBottom: `1px solid ${tokens.divider}` }}>
                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            value={tab}
                            onChange={(_event, value: 'dashboard' | 'practices' | null) => value && setTab(value)}
                            sx={{ flex: 1, minWidth: 0, '& .MuiToggleButton-root': { flex: 1, px: 1, lineHeight: 1.25 } }}
                        >
                            <ToggleButton value="dashboard">{translate('app.tracking.tab_dashboard')}</ToggleButton>
                            <ToggleButton value="practices">{translate('app.tracking.tab_practices')}</ToggleButton>
                        </ToggleButtonGroup>
                        <ViewToggle value={view} views={['simple', 'detailed']} onChange={setView} />
                    </Stack>
                ) : (
                    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" sx={{ px: 2, borderBottom: `1px solid ${tokens.divider}` }}>
                        <Tabs value={tab} onChange={(_event, value) => setTab(value)} variant="scrollable" scrollButtons={false} sx={{ flex: 1, minWidth: 0 }}>
                            <Tab value="dashboard" label={translate('app.tracking.tab_dashboard')} />
                            <Tab value="practices" label={translate('app.tracking.tab_practices')} />
                        </Tabs>
                        <Box sx={{ py: 1 }}>
                            <ViewToggle value={view} views={['simple', 'detailed', 'sheet']} onChange={setView} />
                        </Box>
                    </Stack>
                )}
                {tracking.isPending ? (
                    <LinearProgress sx={{ m: 2 }} />
                ) : tracking.project && tracking.farms.length === 0 ? (
                    // The project picked has no farm yet (a project may start without): said, with the way to enroll one.
                    <Box sx={{ py: 5, px: 2, textAlign: 'center' }}>
                        <Typography sx={{ fontSize: 32, lineHeight: 1 }} aria-hidden>
                            🏡
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 440, mx: 'auto' }}>
                            {translate('app.project_empty.tracking_no_farms')}
                        </Typography>
                        <Button component={Link} to={`/projects/${tracking.project.id}/show/farms`} variant="outlined" size="small" sx={{ mt: 2 }}>
                            {translate('app.project_empty.go_to_farms')}
                        </Button>
                    </Box>
                ) : (
                    <Box sx={{ p: { xs: 1, md: 2 }, bgcolor: view === 'detailed' ? tokens.surface : undefined }}>
                        {view === 'sheet' ? (
                            <SheetView tab={tab} tracking={tracking} onOpenPractice={openPractice} />
                        ) : view === 'detailed' ? (
                            <OrganizedView tab={tab} tracking={tracking} onOpenPractice={openPractice} />
                        ) : (
                            <SimpleView tab={tab} tracking={tracking} onOpenPractice={openPractice} />
                        )}
                    </Box>
                )}
            </Card>
            <PracticeDialog practice={openedPractice} onClose={closePractice} />
        </Box>
    );
};
