import { MAX_UPLOAD_BYTES } from '../domain';
import { imageSize, makeThumbnail, normalizeIfImage } from '../lib/images';
import { supabase } from '../lib/supabase';
import { DOCUMENTS_BUCKET, callRpc, raise, removeStoredFiles } from '../providers/dataProvider';

/**
 * What a new document is about. Every link is optional: a producer (and one of
 * its farms or practices), a project, a partner, an external party, or none
 * (the organization's own document). With a farm, give its producer too: the file goes in the
 * producer's folder. The database takes the organization from the links and
 * checks they are all in it (migration 20261128233000).
 */
export type DocumentDetails = {
    organizationId: string;
    producerId?: string | null;
    farmId?: string | null;
    /** A practice of that farm the document is about (an invoice, a proof…). */
    farmPracticeId?: string | null;
    /** The project the document is about (a third-party verification report, an agreement…). */
    projectId?: string | null;
    /** The partner the document is about: not a share, partners only see what is shared with them. */
    partnerId?: string | null;
    /** The external party the document is about (an auditor's report, a laboratory's analysis). */
    externalPartyId?: string | null;
    /** The library entry this file belongs to (Bibliothèque): the file then has no other link and follows its entry. */
    libraryEntryId?: string | null;
    category: string;
    description: string;
    documentDate: string | null;
    /** The follow-up year the document is about (a practice's proof, a GHG report). */
    year?: number | null;
    /** Share it with the partners of its projects (true), keep it for the team (false), or follow the organization's default (null). */
    shareOnUpload?: boolean | null;
};

export type UploadStep = 'waiting' | 'preparing' | 'uploading' | 'saving' | 'done' | 'failed';

export class UploadError extends Error {}

/** Storage keys keep plain characters only; the original name stays in the row. */
const storageName = (name: string) => {
    const dot = name.lastIndexOf('.');
    const base = (dot > 0 ? name.slice(0, dot) : name)
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^\w.-]+/g, '_')
        .slice(0, 80) || 'fichier';
    const extension = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) : '';
    return extension ? `${base}.${extension}` : base;
};

export const titleFromFileName = (name: string) =>
    name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || name.slice(0, 200);

/** The day a file was last modified, in local time: a sensible default "date of the document". */
export const fileDate = (file: File) => {
    const date = new Date(file.lastModified);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
};

export const looksLikeImage = (file: File) =>
    file.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)$/i.test(file.name);

/**
 * Where a document's files go: its producer's folder, or the organization's for a
 * document without a producer. Once the document exists, access to its files
 * follows the document, whatever folder they are in.
 */
export const documentFolder = (organizationId: string, producerId: string | null | undefined, documentId: string | number) =>
    producerId ? `${organizationId}/producers/${producerId}/${documentId}` : `${organizationId}/documents/${documentId}`;

/**
 * Uploads one file and records it. Images are normalised and compressed in the
 * browser first (with a thumbnail); other files go up as they are. The file is
 * uploaded before the row exists: the database refuses a row whose file is
 * missing, and if the row is refused the uploaded files are removed again.
 */
export async function uploadDocument(
    file: File,
    title: string,
    details: DocumentDetails,
    onStep: (step: UploadStep) => void,
) {
    onStep('preparing');
    const { file: prepared, wasImage } = await normalizeIfImage(file);
    if (prepared.size > MAX_UPLOAD_BYTES) throw new UploadError('app.documents.too_large');
    const thumbnail = wasImage ? await makeThumbnail(prepared) : null;
    const size = wasImage ? await imageSize(prepared) : null;

    const id = crypto.randomUUID();
    const folder = documentFolder(details.organizationId, details.producerId, id);
    const filePath = `${folder}/${storageName(prepared.name)}`;
    const linked = Boolean(details.producerId || details.farmId || details.projectId || details.partnerId || details.externalPartyId);
    const thumbnailPath = thumbnail ? `${folder}/thumbnail.${thumbnail.type === 'image/png' ? 'png' : 'jpg'}` : null;

    const storage = supabase.storage.from(DOCUMENTS_BUCKET);
    const uploaded: string[] = [];
    try {
        onStep('uploading');
        const main = await storage.upload(filePath, prepared, { contentType: prepared.type, upsert: false });
        if (main.error) throw main.error;
        uploaded.push(filePath);

        if (thumbnail && thumbnailPath) {
            const small = await storage.upload(thumbnailPath, thumbnail, { contentType: thumbnail.type, upsert: false });
            if (small.error) throw small.error;
            uploaded.push(thumbnailPath);
        }

        onStep('saving');
        const { error, status } = await supabase.from('documents').insert({
            id,
            producer_id: details.producerId ?? null,
            farm_id: details.farmId ?? null,
            farm_practice_id: details.farmPracticeId ?? null,
            // Sent only when used: a producer's document inserts the same columns as before.
            ...(details.projectId ? { project_id: details.projectId } : {}),
            ...(details.partnerId ? { partner_id: details.partnerId } : {}),
            ...(details.externalPartyId ? { external_party_id: details.externalPartyId } : {}),
            ...(details.libraryEntryId ? { library_entry_id: details.libraryEntryId } : {}),
            ...(linked ? {} : { organization_id: details.organizationId }),
            category: details.category,
            title: title.trim() || titleFromFileName(file.name),
            description: details.description.trim() || null,
            document_date: details.documentDate,
            year: details.year ?? null,
            file_path: filePath,
            thumbnail_path: thumbnailPath,
            file_name: prepared.name.slice(0, 255),
            mime_type: prepared.type || null,
            image_width: size?.width ?? null,
            image_height: size?.height ?? null,
            // The database shares it from there (public.documents_share); without a choice, the default applies.
            ...(details.shareOnUpload == null ? {} : { share_on_upload: details.shareOnUpload }),
        });
        // A plain object, not an Error: turned into one whose message the dialog can show.
        if (error) raise(error, status);
        onStep('done');
    } catch (error) {
        if (uploaded.length > 0) await storage.remove(uploaded);
        onStep('failed');
        throw error;
    }
}

/** Compresses an image (with its thumbnail) or keeps any other file as it is. */
const prepareFile = async (file: File) => {
    const { file: prepared, wasImage } = await normalizeIfImage(file);
    if (prepared.size > MAX_UPLOAD_BYTES) throw new UploadError('app.documents.too_large');
    return {
        prepared,
        thumbnail: wasImage ? await makeThumbnail(prepared) : null,
        size: wasImage ? await imageSize(prepared) : null,
    };
};

type VersionTarget = { id: string | number; organization_id: string; producer_id?: string | null };

/**
 * Uploads a new version of a document into the document's own folder, then
 * makes it current (public.add_document_version). With keepPrevious false the
 * database drops the previous version's row and the files are deleted here.
 */
export async function uploadVersion(document: VersionTarget, file: File, note: string, keepPrevious: boolean) {
    const { prepared, thumbnail, size } = await prepareFile(file);
    const folder = `${documentFolder(document.organization_id, document.producer_id, document.id)}/v-${crypto.randomUUID()}`;
    const filePath = `${folder}/${storageName(prepared.name)}`;
    const thumbnailPath = thumbnail ? `${folder}/thumbnail.${thumbnail.type === 'image/png' ? 'png' : 'jpg'}` : null;

    const storage = supabase.storage.from(DOCUMENTS_BUCKET);
    const uploaded: string[] = [];
    try {
        const main = await storage.upload(filePath, prepared, { contentType: prepared.type, upsert: false });
        if (main.error) throw main.error;
        uploaded.push(filePath);
        if (thumbnail && thumbnailPath) {
            const small = await storage.upload(thumbnailPath, thumbnail, { contentType: thumbnail.type, upsert: false });
            if (small.error) throw small.error;
            uploaded.push(thumbnailPath);
        }
        const result = await callRpc<{ version_number: number; removed_paths: string[] }>('add_document_version', {
            p_document_id: document.id,
            p_file_path: filePath,
            p_thumbnail_path: thumbnailPath,
            p_file_name: prepared.name.slice(0, 255),
            p_image_width: size?.width ?? null,
            p_image_height: size?.height ?? null,
            p_note: note.trim() || null,
            p_keep_previous: keepPrevious,
        });
        await removeStoredFiles(result.removed_paths ?? []);
        return result;
    } catch (error) {
        if (uploaded.length > 0) await storage.remove(uploaded);
        throw error;
    }
}

/** Deletes an old version: its row first (the database refuses the current one), then its files. */
export async function deleteVersion(versionId: string | number) {
    const paths = await callRpc<string[]>('delete_document_version', { p_version_id: versionId });
    await removeStoredFiles(paths ?? []);
}
