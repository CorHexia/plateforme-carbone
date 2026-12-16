import { supabase } from '../lib/supabase';
import { DOCUMENTS_BUCKET } from '../providers/dataProvider';
import { openFile } from './storage';

// What a phone does with a stored file: open it (the phone's own viewer),
// download it, or hand it to the share sheet (Mail, WhatsApp, Files, AirDrop…).

type StoredFile = { file_path: string; file_name: string; mime_type: string | null; title: string };

/** The browser can hand files to the system's share sheet (phones, Safari, Edge…). */
export const canShareFiles = (): boolean => {
    try {
        return (
            typeof navigator !== 'undefined' &&
            typeof navigator.share === 'function' &&
            typeof navigator.canShare === 'function' &&
            navigator.canShare({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] })
        );
    } catch {
        return false;
    }
};

// The last few files fetched for sharing: the share sheet must open right
// after the tap (Safari refuses it once the gesture is too old), so a file is
// fetched ahead (on its page) and kept here.
const CACHE_SIZE = 3;
const cache = new Map<string, Promise<File>>();

const fetchFile = (document: StoredFile): Promise<File> => {
    const cached = cache.get(document.file_path);
    if (cached) return cached;
    const request = supabase.storage
        .from(DOCUMENTS_BUCKET)
        .download(document.file_path)
        .then(({ data, error }) => {
            if (error || !data) throw error ?? new Error('download failed');
            return new File([data], document.file_name, { type: document.mime_type || data.type || 'application/octet-stream' });
        });
    request.catch(() => cache.delete(document.file_path));
    cache.set(document.file_path, request);
    while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    return request;
};

/** Fetches a file ahead of a share (small enough files only). */
export const prefetchForShare = (document: StoredFile & { size_bytes?: number | null }) => {
    if (!canShareFiles() || (document.size_bytes ?? 0) > 25 * 1024 * 1024) return;
    fetchFile(document).catch(() => undefined);
};

export type ShareOutcome = 'shared' | 'cancelled' | 'retry';

/**
 * Opens the share sheet with the file. 'retry': the browser wanted a fresher
 * tap (the file is ready now, a second tap shares it at once).
 */
export const shareFile = async (document: StoredFile): Promise<ShareOutcome> => {
    const file = await fetchFile(document);
    try {
        await navigator.share({ files: [file], title: document.title });
        return 'shared';
    } catch (error) {
        const name = error instanceof DOMException ? error.name : '';
        if (name === 'AbortError') return 'cancelled';
        if (name === 'NotAllowedError') return 'retry';
        throw error;
    }
};

export const openStoredFile = (document: StoredFile) => openFile(document.file_path, document.file_name, false);

export const downloadStoredFile = (document: StoredFile) => openFile(document.file_path, document.file_name, true);
