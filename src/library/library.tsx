import { useEffect, useMemo, type ComponentType, type MouseEvent, type MutableRefObject, type ReactNode } from 'react';
import { Box, Link, type SvgIconProps } from '@mui/material';
import DescriptionRoundedIcon from '@mui/icons-material/DescriptionRounded';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import { useQuery } from '@tanstack/react-query';
import type { RaRecord } from 'react-admin';
import { useFormState } from 'react-hook-form';
import type { DocumentRecord } from '../documents/fields';
import type { NavTone } from '../icons/NavIcon';
import { readAll } from '../providers/dataProvider';
import { areaTint } from '../theme';

// The library (Bibliothèque, migration 20261214150000): the team's links, references and documents.
// An entry is a link (a web address), a reference (title, authors, year, source, notes) or a document
// (an uploaded file, which is a document of its own, or a link to a file). Nothing is ever fetched
// from a linked site: an address is shown as text and opened in a new tab by the user.

export const LIBRARY_KINDS = ['link', 'reference', 'document'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];
export const LIBRARY_VISIBILITIES = ['team', 'private'] as const;
export type LibraryVisibility = (typeof LIBRARY_VISIBILITIES)[number];

export type LibraryEntry = RaRecord & {
    organization_id: string;
    kind: LibraryKind;
    title: string;
    description: string | null;
    tags: string[];
    url: string | null;
    authors: string | null;
    publication_year: number | null;
    source: string | null;
    notes: string | null;
    visibility: LibraryVisibility;
    /** Whom a personal entry belongs to; null when it is shared with the team. */
    private_to: string | null;
    created_by: string | null;
    created_at: string;
    updated_at: string;
    author?: { full_name: string | null; email: string } | null;
    /** The entry's uploaded file (a document of its own): one at most; the API gives it as an object or a list. */
    file?: DocumentRecord | DocumentRecord[] | null;
};

/** The file an entry holds, if any. */
export const fileOf = (entry: LibraryEntry): DocumentRecord | null => {
    const file = Array.isArray(entry.file) ? entry.file[0] : entry.file;
    return file ?? null;
};

/** Each kind has an area colour of the theme (never a fixed colour) and an icon. */
const KIND_TONES: Record<LibraryKind, NavTone> = { link: 'projects', reference: 'practices', document: 'documents' };
export const KIND_ICONS: Record<LibraryKind, ComponentType<SvgIconProps>> = {
    link: LinkRoundedIcon,
    reference: MenuBookRoundedIcon,
    document: DescriptionRoundedIcon,
};
export const kindColor = (kind: LibraryKind) => `var(--app-nav-${KIND_TONES[kind]})`;
export const kindTint = (kind: LibraryKind, percent = 12) => areaTint(KIND_TONES[kind], percent);

/** The kind's icon on its pale tile. */
export const KindTile = ({ kind, size = 36 }: { kind: LibraryKind; size?: number }) => {
    const Icon = KIND_ICONS[kind];
    return (
        <Box sx={{ width: size, height: size, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: '10px', bgcolor: kindTint(kind) }}>
            <Icon sx={{ fontSize: size * 0.55, color: kindColor(kind) }} />
        </Box>
    );
};

// Addresses -------------------------------------------------------------------------------------------------------------

/**
 * A web address as the app accepts it: http or https, with a host. What is typed without a scheme
 * ("www.exemple.org/page") is taken as https. Anything else (javascript:, data:, file:, ftp:…) is refused,
 * as the database does. Null when it is not one.
 */
export const asWebAddress = (value: string | null | undefined): string | null => {
    const text = (value ?? '').trim();
    if (!text || /[\s\u0000-\u001f]/.test(text)) return null;
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/?#]*:\d+(?:[/?#]|$)/.test(text);
    const candidate = hasScheme ? text : /^\/\//.test(text) ? '' : `https://${text}`;
    if (!candidate) return null;
    try {
        const url = new URL(candidate);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        // Without a scheme it must look like a host ("exemple.org"), not a word.
        if (!hasScheme && !url.hostname.includes('.')) return null;
        return candidate;
    } catch {
        return null;
    }
};

/** The site's name as text ("exemple.org"): the only thing shown of a linked site, which is never loaded. */
export const hostOf = (value: string | null | undefined): string | null => {
    const address = asWebAddress(value);
    if (!address) return null;
    try {
        return new URL(address).hostname.replace(/^www\./, '');
    } catch {
        return null;
    }
};

/**
 * An address opened in a new tab, with nothing sent along (no opener, no referrer). It only renders
 * as a link when the address is http(s); the text shown is the address itself or what the caller gives.
 */
export const ExternalLink = ({
    url,
    children,
    onClick,
    sx,
}: {
    url: string;
    children?: ReactNode;
    onClick?: (event: MouseEvent) => void;
    sx?: object;
}) => {
    const address = asWebAddress(url);
    if (!address) return <Box component="span" sx={{ wordBreak: 'break-all', ...sx }}>{children ?? url}</Box>;
    return (
        <Link
            href={address}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            underline="hover"
            onClick={onClick}
            sx={{ wordBreak: 'break-all', ...sx }}
        >
            {children ?? address}
        </Link>
    );
};

// Tags ----------------------------------------------------------------------------------------------------------------------

export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

/** Tags as the database keeps them: trimmed, lower case, one space between words, no duplicate, in order. */
export const cleanTags = (tags: readonly string[] | null | undefined): string[] => {
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const tag of (tags ?? []).flatMap((item) => String(item).split(/[,;]/))) {
        const value = tag.trim().replace(/\s+/g, ' ').toLowerCase();
        if (value && !seen.has(value)) {
            seen.add(value);
            clean.push(value);
        }
    }
    return clean;
};

export type TagOption = RaRecord & { name: string; count: number };

/** Every tag in use (those of the entries the user may read), most used first: suggestions and the filter's choices. */
export const useLibraryTags = (): TagOption[] => {
    const { data } = useQuery({
        queryKey: ['library-tags'],
        queryFn: () => readAll<{ tags: string[] | null }>('library_entries', 'tags'),
        staleTime: 60_000,
    });
    return useMemo(() => {
        const counts = new Map<string, number>();
        for (const row of data ?? []) for (const tag of row.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
        return [...counts]
            .map(([name, count]) => ({ id: name, name, count }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    }, [data]);
};

/** Inside a dialog's form: whether something was typed, so that closing the dialog asks first. */
export const TrackDirty = ({ into }: { into: MutableRefObject<boolean> }) => {
    const { isDirty } = useFormState();
    useEffect(() => {
        into.current = isDirty;
        return () => {
            into.current = false;
        };
    }, [into, isDirty]);
    return null;
};

/** Who added an entry: their name, or e-mail. */
export const authorName = (entry: LibraryEntry) => entry.author?.full_name || entry.author?.email || null;
