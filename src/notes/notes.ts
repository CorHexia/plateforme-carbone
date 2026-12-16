import type { RaRecord } from 'react-admin';

/** Who a note is shared with besides the team: a colleague or a partner (public.note_shares). */
export type NoteShare = { id: string; user_id: string | null; partner_id: string | null };

/** A note as the notes page reads it (src/providers/dataProvider.ts, SELECTS.notes). */
export type NoteRow = RaRecord & {
    organization_id: string;
    title: string | null;
    body: string;
    shared_with_team: boolean;
    producer_id: string | null;
    farm_id: string | null;
    project_id: string | null;
    created_by: string;
    created_at: string;
    updated_at: string;
    author?: { full_name: string | null; email: string } | null;
    producer?: { id: string; display_name: string } | null;
    farm?: { id: string; name: string } | null;
    project?: { id: string; name: string; code: string | null } | null;
    /** Only the author reads them. */
    shares?: NoteShare[] | null;
};

/** What a note can be about: nothing, a producer, a farm or a project (one of them at most). */
export type LinkKind = 'none' | 'producer' | 'farm' | 'project';

export const LINK_KINDS: LinkKind[] = ['none', 'producer', 'farm', 'project'];

export const LINK_EMOJI: Record<Exclude<LinkKind, 'none'>, string> = { producer: '🧑‍🌾', farm: '🏡', project: '🚩' };

/** The table each kind of link points to, and the column that names it there. */
export const LINK_RESOURCE: Record<Exclude<LinkKind, 'none'>, { resource: 'producers' | 'farms' | 'projects'; label: string; column: 'producer_id' | 'farm_id' | 'project_id' }> = {
    producer: { resource: 'producers', label: 'display_name', column: 'producer_id' },
    farm: { resource: 'farms', label: 'name', column: 'farm_id' },
    project: { resource: 'projects', label: 'name', column: 'project_id' },
};

/** What a note is about, with the name the reader may see (an unreadable record has none). */
export const aboutOf = (note: NoteRow): { kind: Exclude<LinkKind, 'none'>; id: string; name: string | null } | null => {
    if (note.producer_id) return { kind: 'producer', id: note.producer_id, name: note.producer?.display_name ?? null };
    if (note.farm_id) return { kind: 'farm', id: note.farm_id, name: note.farm?.name ?? null };
    if (note.project_id) return { kind: 'project', id: note.project_id, name: note.project?.name ?? null };
    return null;
};

/** The name of the person who wrote a note. */
export const authorName = (note: NoteRow) => note.author?.full_name || note.author?.email || '';

/** A note's heading: its title, else the start of its text. */
export const headline = (note: NoteRow) => {
    if (note.title) return note.title;
    const first = note.body.split('\n').find((line) => line.trim()) ?? '';
    return first.length > 70 ? `${first.slice(0, 70).trimEnd()}…` : first;
};

/** The rest of a note's text, one line: nothing when the heading already is the whole text. */
export const excerpt = (note: NoteRow) => {
    const text = note.body.replace(/\s+/g, ' ').trim();
    if (!note.title && text.length <= 70) return '';
    return text;
};

/** Lower case, without accents: for a search that finds "Côté" typing "cote". */
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const MAX_TITLE = 200;
export const MAX_BODY = 5000;
