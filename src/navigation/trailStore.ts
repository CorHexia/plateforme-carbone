// What the page trail remembers while someone moves around the app, kept in
// memory for the open tab (a reload starts afresh):
//   - the last address of each record page, so going back up to a producer
//     lands on the tab that was open (its Farms tab, its Documents tab…);
//   - the name of each record page seen, and the pages above it;
//   - for each record page, the page it was reached from when that page is
//     outside its line (a project, the follow-up sheet, the documents list):
//     the "Revenir à …" link. Moving up, down or across one line keeps it.

/** A page of the app as the trail sees it. */
export type Route =
    | { type: 'show'; resource: string; id: string; tab: string }
    | { type: 'edit'; resource: string; id: string }
    | { type: 'create'; resource: string }
    | { type: 'page'; path: string };

export type Visit = { key: string; path: string };

/** The pages that have no record: the overview, the lists and the tools, with their menu label. */
export const PAGE_LABELS: Record<string, string> = {
    '/': 'app.menu.overview',
    '/calendar': 'app.menu.calendar',
    '/notes': 'app.menu.notes',
    '/producers': 'app.menu.producers',
    '/farms': 'app.menu.farms',
    '/projects': 'app.menu.projects',
    '/tracking': 'app.menu.tracking',
    '/exports': 'app.exports.menu',
    '/partners': 'app.menu.partners',
    '/external_parties': 'app.menu.external_parties',
    '/documents': 'app.menu.documents',
    '/photos': 'app.menu.photos',
    '/library': 'app.menu.library',
    '/memberships': 'app.members.menu',
    '/settings': 'app.menu.settings',
};

const SHOW = /^\/([a-z_]+)\/([^/]+)\/show(?:\/(.*))?$/;
const CREATE = /^\/([a-z_]+)\/create\/?$/;
const EDIT = /^\/(memberships)\/([^/]+)\/?$/;

const decode = (segment: string) => {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
};

export const parseRoute = (pathname: string): Route => {
    const show = SHOW.exec(pathname);
    if (show) return { type: 'show', resource: show[1], id: decode(show[2]), tab: (show[3] ?? '').replace(/\/$/, '') };
    const create = CREATE.exec(pathname);
    if (create) return { type: 'create', resource: create[1] };
    const edit = EDIT.exec(pathname);
    if (edit) return { type: 'edit', resource: edit[1], id: decode(edit[2]) };
    return { type: 'page', path: pathname.replace(/(.)\/$/, '$1') || '/' };
};

/** Record pages are `resource/id` (no leading slash); other pages are their path. */
export const recordKey = (resource: string, id: string) => `${resource}/${id}`;

export const pageKey = (route: Route) => {
    if (route.type === 'show' || route.type === 'edit') return recordKey(route.resource, route.id);
    if (route.type === 'create') return `${route.resource}/create`;
    return route.path;
};

const isRecordKey = (key: string) => !key.startsWith('/');
const isFormKey = (key: string) => key.endsWith('/create') || key.startsWith('memberships/');

/** A small map that forgets its oldest entries. */
class Recent<T> {
    private entries = new Map<string, T>();
    constructor(private readonly size = 300) {}
    get(key: string) {
        return this.entries.get(key);
    }
    set(key: string, value: T) {
        this.entries.delete(key);
        this.entries.set(key, value);
        if (this.entries.size > this.size) this.entries.delete(this.entries.keys().next().value as string);
    }
    clear() {
        this.entries.clear();
    }
}

const lastPaths = new Recent<string>();
const labels = new Recent<string>();
const ancestors = new Recent<string[]>();
const origins = new Recent<Visit | null>();
let owner: string | null = null;

/** Starts afresh when someone else signs in on this tab. */
export const setStoreOwner = (identityId: string | number | undefined) => {
    const id = identityId == null ? null : String(identityId);
    if (id && id !== owner) {
        owner = id;
        for (const map of [lastPaths, labels, ancestors, origins]) map.clear();
    }
};

/** Where a link to a record page should go: its last open tab, else the given one. */
export const lastPathOf = (key: string, fallback: string) => lastPaths.get(key) ?? fallback;

export const rememberPath = (key: string, path: string) => {
    if (isRecordKey(key) && !isFormKey(key)) lastPaths.set(key, path);
};

export const labelOf = (key: string) => (isRecordKey(key) ? labels.get(key) : PAGE_LABELS[key]);

export const originOf = (key: string) => origins.get(key) ?? null;

/**
 * Called once a page's trail is known. `from` is the page it was reached
 * from (null on the first page); `returning` is a click on "Revenir à …",
 * which leaves the page's own origin as it was.
 */
export const enterPage = ({
    key,
    label,
    trail,
    from,
    returning,
}: {
    key: string;
    label: string | undefined;
    trail: string[];
    from: Visit | null;
    returning: boolean;
}) => {
    if (label) labels.set(key, label);
    ancestors.set(key, trail);
    if (!isRecordKey(key)) {
        // Lists and tools have no trail: whatever is opened from them starts a new line.
        origins.set(key, null);
        return;
    }
    if (!from || returning || from.key === key) return;
    // One line = the records a page sits under, and itself. Two pages share a
    // line when they share a record: up, down, a sibling farm, or another
    // document of the same producer.
    const line = new Set([...trail, key].filter(isRecordKey));
    const fromLine = [...(ancestors.get(from.key) ?? []), from.key].filter(isRecordKey);
    const related =
        fromLine.some((step) => line.has(step)) ||
        trail.includes(from.key) || // opened from the list above it
        isFormKey(from.key); // a creation form just saved
    origins.set(key, related ? (origins.get(from.key) ?? null) : from);
};
