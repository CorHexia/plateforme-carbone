import { Suspense, lazy, type ComponentType } from 'react';
import { LinearProgress } from 'react-admin';

// Every page's code loads on first visit, so the first load holds the frame of
// the app (sign-in, layout, data and access rules) and the page asked for, not
// the pages nobody has opened yet. The pages that used to come with the first
// load are then fetched quietly once the app is up (preloadPages): opening
// them stays as quick as before. The ones that already loaded on first visit
// (calendar, photos, settings, library, programme tracking) still do.

type Audience = 'team' | 'partner';
const ahead: Record<Audience, (() => Promise<unknown>)[]> = { team: [], partner: [] };

const RELOADED_AT = 'plateforme-carbone.reloaded-at';

/**
 * A page's code could not be fetched. Usually a new version was put online
 * since this tab was opened, and the files of the old one are gone: the page
 * is reloaded once, onto the new version (the browser asks first if something
 * typed is unsaved). Offline, or right after such a reload, the error is left
 * to the page's error message.
 */
const orReload = async <Module,>(loading: Promise<Module>): Promise<Module> => {
    try {
        return await loading;
    } catch (error) {
        let last = 0;
        try {
            last = Number(window.sessionStorage.getItem(RELOADED_AT) ?? 0);
        } catch {
            // No session storage (private mode): no reload, the error shows.
            throw error;
        }
        if (!navigator.onLine || Date.now() - last < 60_000) throw error;
        window.sessionStorage.setItem(RELOADED_AT, String(Date.now()));
        window.location.reload();
        // Nothing more to show: the page is going away.
        return new Promise<Module>(() => undefined);
    }
};

/**
 * A page that loads on first visit. While it loads: nothing for a second,
 * then react-admin's slim bar (as the lists do). `fetchAhead` names who gets
 * it fetched in the background once the app is up.
 */
const page = <Module, Name extends keyof Module>(load: () => Promise<Module>, name: Name, fetchAhead?: Audience) => {
    const Page = lazy(() => orReload(load()).then((module) => ({ default: module[name] as ComponentType })));
    if (fetchAhead) ahead[fetchAhead].push(load);
    const Loaded = () => (
        <Suspense fallback={<LinearProgress />}>
            <Page />
        </Suspense>
    );
    Loaded.displayName = String(name);
    return Loaded;
};

const fetched = new Set<Audience>();

/** The browser's next quiet moment (a short wait where it cannot say). */
const quietMoment = () =>
    new Promise<void>((resolve) => {
        if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 3000 });
        else window.setTimeout(resolve, 300);
    });

/**
 * Once the app is up: fetches the pages that used to come with the first
 * load, so the first click on each is as quick as it was. One page at a time,
 * in the browser's quiet moments, so it never competes with what the person
 * is doing (a page they open meanwhile is fetched at once, on its own). Not
 * for someone who asked their browser to save data.
 */
export const preloadPages = (audience: Audience) => {
    if (fetched.has(audience)) return;
    fetched.add(audience);
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    void (async () => {
        for (const load of ahead[audience]) {
            await quietMoment();
            await load().catch(() => undefined);
        }
    })();
};

// The overview: the first page of nearly every visit.
export const Dashboard = page(() => import('./dashboard/Dashboard'), 'Dashboard');

export const ProducerList = page(() => import('./producers/ProducerList'), 'ProducerList', 'team');
export const ProducerCreate = page(() => import('./producers/ProducerCreate'), 'ProducerCreate', 'team');
export const ProducerShow = page(() => import('./producers/ProducerShow'), 'ProducerShow', 'team');
export const FarmList = page(() => import('./farms/FarmList'), 'FarmList', 'team');
export const FarmCreate = page(() => import('./farms/FarmCreate'), 'FarmCreate', 'team');
export const FarmShow = page(() => import('./farms/FarmShow'), 'FarmShow', 'team');
export const ProjectList = page(() => import('./projects/ProjectList'), 'ProjectList', 'team');
export const ProjectCreate = page(() => import('./projects/ProjectCreate'), 'ProjectCreate', 'team');
export const ProjectShow = page(() => import('./projects/ProjectShow'), 'ProjectShow', 'team');
// Every livrable in one list, whatever it concerns (src/deliverables).
export const DeliverableList = page(() => import('./deliverables/DeliverableList'), 'DeliverableList', 'team');
export const PartnerList = page(() => import('./partners/PartnerList'), 'PartnerList', 'team');
export const PartnerCreate = page(() => import('./partners/PartnerCreate'), 'PartnerCreate', 'team');
export const PartnerShow = page(() => import('./partners/PartnerShow'), 'PartnerShow', 'team');
export const ExternalPartyList = page(() => import('./externalParties/ExternalPartyList'), 'ExternalPartyList', 'team');
export const ExternalPartyCreate = page(() => import('./externalParties/ExternalPartyCreate'), 'ExternalPartyCreate', 'team');
export const ExternalPartyShow = page(() => import('./externalParties/ExternalPartyShow'), 'ExternalPartyShow', 'team');
export const DocumentList = page(() => import('./documents/DocumentList'), 'DocumentList', 'team');
export const DocumentShow = page(() => import('./documents/DocumentShow'), 'DocumentShow', 'team');
export const MemberList = page(() => import('./members/MemberList'), 'MemberList', 'team');
export const MemberCreate = page(() => import('./members/MemberCreate'), 'MemberCreate', 'team');
export const MemberEdit = page(() => import('./members/MemberEdit'), 'MemberEdit', 'team');
export const EstimateShow = page(() => import('./estimates/EstimateShow'), 'EstimateShow', 'team');
// A partner's portal as its users see it (partners.manage).
export const PortalPreview = page(() => import('./portal/PortalPreview'), 'PortalPreview', 'team');

// Partner users' own pages.
export const PortalProjectPage = page(() => import('./portal/PortalProject'), 'PortalProjectPage', 'partner');
export const PortalFarmPage = page(() => import('./portal/PortalFarm'), 'PortalFarmPage', 'partner');
export const PortalDocumentsPage = page(() => import('./portal/PortalDocuments'), 'PortalDocumentsPage', 'partner');

// On first visit only, as before: the calendar (react-big-calendar, date-fns), the photo gallery…
export const CalendarPage = page(() => import('./calendar/CalendarPage'), 'CalendarPage');
export const PortalCalendarPage = page(() => import('./portal/PortalCalendar'), 'PortalCalendarPage');
export const PhotosPage = page(() => import('./photos/PhotosPage'), 'PhotosPage');
export const SettingsPage = page(() => import('./settings/SettingsPage'), 'SettingsPage');
export const NotesPage = page(() => import('./notes/NotesPage'), 'NotesPage');
export const LibraryPage = page(() => import('./library/LibraryList'), 'LibraryList');
export const TrackingPage = page(() => import('./tracking/TrackingPage'), 'TrackingPage');
// Excel exports: the builder, the preview; the file writer itself loads on the first export.
export const ExportsPage = page(() => import('./exports/ExportsPage'), 'ExportsPage');
