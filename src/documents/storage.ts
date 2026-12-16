import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { expectUnload } from '../common/unsaved';
import { supabase } from '../lib/supabase';
import { DOCUMENTS_BUCKET } from '../providers/dataProvider';

// Files are private: the browser gets short-lived signed links, never the bucket.

const DISPLAY_SECONDS = 60 * 60;
const DISPLAY_MS = DISPLAY_SECONDS * 1000;
/** A link is replaced five minutes before it runs out. */
const FRESH_MS = DISPLAY_MS - 5 * 60 * 1000;

/**
 * A signed link for showing a file (thumbnail, preview). The same link serves
 * for 55 minutes, also after the page showing it has closed: the browser keeps
 * a picture under its link, so a page opened again within that time shows the
 * copy the browser already has, where a new link for the same file would
 * download it again. (Left to its default, a link was forgotten five minutes
 * after the last page showing it closed.) Signing out empties everything kept
 * here, as before.
 *
 * A link can still be in memory after its hour has run out: it is kept for 55
 * minutes from the moment its last page closed. Such a link is never given to
 * a picture that is only now being shown, since it would come up broken until
 * the new link arrives. A picture already on screen keeps its link until
 * then, so it does not blink.
 */
export const useSignedUrl = (path: string | null | undefined) => {
    // When this file was first asked for here.
    const askedAt = useMemo(() => Date.now(), [path]);
    return useQuery({
        queryKey: ['signed-url', path],
        queryFn: async () => {
            if (!path) throw new Error('no file');
            // Read before asking, so the link lives at least an hour from this moment.
            const signedAt = Date.now();
            const { data, error } = await supabase.storage.from(DOCUMENTS_BUCKET).createSignedUrl(path, DISPLAY_SECONDS);
            if (error) throw error;
            return { url: data.signedUrl, signedAt };
        },
        enabled: Boolean(path),
        staleTime: FRESH_MS,
        gcTime: FRESH_MS,
        select: (link) => (askedAt < link.signedAt + DISPLAY_MS ? link.url : undefined),
    });
};

/** Opens the file in a new tab, or downloads it under its original name. */
export const openFile = async (path: string, fileName: string, download: boolean) => {
    // Opened before the await so the browser treats it as a click, not a pop-up.
    const tab = download ? null : window.open('', '_blank');
    const { data, error } = await supabase.storage
        .from(DOCUMENTS_BUCKET)
        .createSignedUrl(path, 60, download ? { download: fileName } : undefined);
    if (error) {
        tab?.close();
        throw error;
    }
    if (tab) tab.location.href = data.signedUrl;
    else {
        // A download keeps the page: no "leave this site?" box over unsaved typing.
        expectUnload();
        window.location.assign(data.signedUrl);
    }
};
