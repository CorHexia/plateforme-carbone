// Turn whatever the OS picker hands us into bytes this app can actually render.
//
// A File coming out of an iOS/iPadOS picker cannot be trusted:
//   * `file.type` is frequently '' (Files app, iCloud Drive, share sheet), so a
//     `type.startsWith('image/')` gate classifies a photo as "not an image" and
//     skips processing entirely;
//   * the bytes are HEIC whenever the camera is in "High Efficiency" mode and
//     the picker did not transcode. HEIC renders in Safari and nowhere else, so
//     the photo looks fine on the tablet and is broken on the doctor's PC;
//   * with "Optimise iPhone Storage" the picker can hand back a 0-byte
//     placeholder for a photo that only exists in iCloud;
//   * the extension routinely disagrees with the container (.jpg holding HEIC).
//
// CONTRACT: normalizeImageFile either returns a File that was DECODED and
// RE-ENCODED by this browser — renderable by definition, with an explicit MIME
// type and a matching extension — or it throws ImageNormalizeError. It never
// passes through bytes it could not read. That is the difference from the old
// pipeline, where a failed conversion was logged and the original uploaded
// anyway, producing rows that previewed broken and vanished on save.
//
// Everything runs ONE IMAGE AT A TIME (runExclusive). iOS Safari has a hard
// per-tab ceiling on canvas/bitmap memory; decoding several 12-megapixel photos
// concurrently makes it return blank canvases or reload the tab, which is why
// selecting five photos used to import one.

export type ImageContainer =
    | 'jpeg'
    | 'png'
    | 'gif'
    | 'webp'
    | 'bmp'
    | 'tiff'
    | 'heic'
    | 'avif'
    | 'pdf'
    | 'unknown';

export type ImageNormalizeCode =
    | 'empty_file'
    | 'not_an_image'
    | 'decode_failed'
    | 'encode_failed';

export class ImageNormalizeError extends Error {
    readonly code: ImageNormalizeCode;

    constructor(code: ImageNormalizeCode, message: string) {
        super(message);
        this.name = 'ImageNormalizeError';
        this.code = code;
    }
}

/** Longest edge of the stored image. */
const MAX_EDGE = 1920;
/**
 * Byte budget; photos are re-encoded down to it before leaving the device.
 * 0.5 MB at 1920px is ~0.19 bytes/px (roughly JPEG q0.7): clean for farm
 * photos and photographed paperwork, and quick over a rural mobile link.
 */
const MAX_BYTES = Math.round(0.5 * 1024 * 1024);
const QUALITY_STEPS = [0.85, 0.7, 0.55, 0.4];
/** Long-edge floor: below this the text on a photographed document stops being readable. */
const MIN_EDGE = 640;
/** Safari silently refuses to back a canvas past ~16.7 megapixels. */
const MAX_CANVAS_PIXELS = 16_777_216;

// --- container sniffing ----------------------------------------------------
// Magic bytes, never `file.type` or the extension — both lie on iOS.

const HEIF_BRANDS = new Set([
    'heic',
    'heix',
    'hevc',
    'hevx',
    'heim',
    'heis',
    'hevm',
    'hevs',
    'mif1',
    'msf1',
]);
const AVIF_BRANDS = new Set(['avif', 'avis']);

const matches = (bytes: Uint8Array, signature: number[], offset = 0) =>
    signature.every((byte, i) => bytes[offset + i] === byte);

const ascii = (bytes: Uint8Array, from: number, length: number) =>
    Array.from(bytes.slice(from, from + length), (b) =>
        String.fromCharCode(b),
    ).join('');

export const sniffContainer = async (blob: Blob): Promise<ImageContainer> => {
    const head = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
    if (head.length < 12) return 'unknown';

    if (matches(head, [0xff, 0xd8, 0xff])) return 'jpeg';
    if (matches(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        return 'png';
    if (ascii(head, 0, 4) === 'GIF8') return 'gif';
    if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP')
        return 'webp';
    if (matches(head, [0x42, 0x4d])) return 'bmp';
    if (matches(head, [0x49, 0x49, 0x2a, 0x00]) || matches(head, [0x4d, 0x4d, 0x00, 0x2a]))
        return 'tiff';
    if (ascii(head, 0, 4) === '%PDF') return 'pdf';

    // ISO base media container: HEIC, HEIF and AVIF all live here.
    if (ascii(head, 4, 4) === 'ftyp') {
        const brand = ascii(head, 8, 4);
        if (HEIF_BRANDS.has(brand)) return 'heic';
        if (AVIF_BRANDS.has(brand)) return 'avif';
    }

    return 'unknown';
};

// --- decoding --------------------------------------------------------------

type Decoded = ImageBitmap | HTMLImageElement;

const decodedSize = (source: Decoded) => ({
    width: (source as HTMLImageElement).naturalWidth || source.width,
    height: (source as HTMLImageElement).naturalHeight || source.height,
});

const release = (source: Decoded) => {
    if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
        source.close();
    }
};

const decodeViaElement = (blob: Blob) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const image = new Image();
        const settle = (ok: boolean) => {
            URL.revokeObjectURL(url);
            if (ok) resolve(image);
            else
                reject(
                    new ImageNormalizeError(
                        'decode_failed',
                        'This browser could not read the image.',
                    ),
                );
        };
        image.onload = () => settle(image.naturalWidth > 0);
        image.onerror = () => settle(false);
        image.src = url;
    });

const decode = async (blob: Blob): Promise<Decoded> => {
    if (typeof createImageBitmap === 'function') {
        try {
            return await createImageBitmap(blob);
        } catch {
            // Older Safari, or a codec this engine has no decoder for.
        }
    }
    return decodeViaElement(blob);
};

const heicToJpeg = async (blob: Blob): Promise<Blob> => {
    // Loaded on demand: the wasm decoder is heavy, and only engines that cannot
    // decode HEIC natively (Chrome, Firefox, Windows) ever reach this path.
    // It ships as UMD, so the interop shape depends on the bundler.
    const mod = await import('heic2any');
    const heic2any = ((mod as any).default ?? mod) as (opts: {
        blob: Blob;
        toType?: string;
        quality?: number;
    }) => Promise<Blob | Blob[]>;

    try {
        const out = await heic2any({ blob, toType: 'image/jpeg', quality: 0.92 });
        return Array.isArray(out) ? out[0] : (out as Blob);
    } catch {
        throw new ImageNormalizeError(
            'decode_failed',
            'This HEIC photo could not be converted. On the iPad set Settings → Camera → Formats to "Most Compatible", then re-take or re-pick it.',
        );
    }
};

// --- re-encoding -----------------------------------------------------------

const fit = (width: number, height: number, maxEdge: number) => {
    let scale = Math.min(1, maxEdge / Math.max(width, height));
    if (width * height * scale * scale > MAX_CANVAS_PIXELS) {
        scale = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
    }
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
};

const regionIsTransparent = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
) => {
    const { data } = ctx.getImageData(x, y, width, height);
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] !== 0) return false;
    }
    return true;
};

// iOS reports success and leaves the canvas untouched when it cannot allocate
// the backing store. Nothing but the source has been painted at this point,
// so with an OPAQUE source (JPEG/HEIC — every camera photo) a transparent
// result can only mean the draw failed. The check must never run for formats
// that can carry alpha: a PNG logo transparent at the sampled patches is
// indistinguishable from the failure and used to be rejected as
// "out of memory".
const drawFailed = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
) => {
    const w = Math.min(width, 64);
    const h = Math.min(height, 64);
    const cx = Math.max(0, Math.floor(width / 2) - Math.floor(w / 2));
    const cy = Math.max(0, Math.floor(height / 2) - Math.floor(h / 2));
    return (
        regionIsTransparent(ctx, 0, 0, w, h) &&
        regionIsTransparent(ctx, cx, cy, w, h)
    );
};

const canvasToBlob = (
    canvas: HTMLCanvasElement,
    mime: string,
    quality?: number,
) =>
    new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (blob) resolve(blob);
                else
                    reject(
                        new ImageNormalizeError(
                            'encode_failed',
                            'This browser could not re-encode the image.',
                        ),
                    );
            },
            mime,
            quality,
        );
    });

const render = async (
    source: Decoded,
    mime: string,
    maxEdge: number,
    opaqueSource: boolean,
    quality?: number,
): Promise<Blob> => {
    const size = decodedSize(source);
    const { width, height } = fit(size.width, size.height, maxEdge);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new ImageNormalizeError('encode_failed', 'Canvas is unavailable.');
    }

    try {
        ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);

        if (opaqueSource && drawFailed(ctx, width, height)) {
            throw new ImageNormalizeError(
                'decode_failed',
                'The browser ran out of memory drawing this photo. Try again with fewer photos at once.',
            );
        }

        // JPEG has no alpha. Paint white *behind* what is already drawn instead
        // of letting the encoder composite transparency onto black.
        if (mime !== 'image/png') {
            ctx.globalCompositeOperation = 'destination-over';
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
            ctx.globalCompositeOperation = 'source-over';
        }

        return await canvasToBlob(canvas, mime, quality);
    } finally {
        // Release the backing store immediately; iOS is slow to reclaim it.
        canvas.width = 0;
        canvas.height = 0;
    }
};

const encodeWithinBudget = async (
    source: Decoded,
    mime: string,
    maxEdge: number,
    maxBytes: number,
    opaqueSource: boolean,
) => {
    const steps: (number | undefined)[] =
        mime === 'image/png' ? [undefined] : QUALITY_STEPS;

    let edge = maxEdge;
    let blob = await render(source, mime, edge, opaqueSource, steps[0]);
    for (let i = 1; i < steps.length && blob.size > maxBytes; i++) {
        blob = await render(source, mime, edge, opaqueSource, steps[i]);
    }

    // The quality ladder bottoms out at 0.4, and a dense A4 scan photographed
    // at 12 megapixels can still overshoot a tight budget there. Encoded bytes
    // track pixel count, so shrink the long edge by the measured overshoot and
    // re-encode — twice at most, never below MIN_EDGE. PNG is left alone: an
    // oversized one is better served by the JPEG fallback below at full size
    // than by being kept lossless at half the resolution.
    const lastStep = steps[steps.length - 1];
    const canShrink = mime !== 'image/png';
    for (
        let i = 0;
        canShrink && i < 2 && blob.size > maxBytes && edge > MIN_EDGE;
        i++
    ) {
        const next = Math.max(
            MIN_EDGE,
            Math.round(edge * Math.sqrt(maxBytes / blob.size) * 0.95),
        );
        if (next >= edge) break;
        edge = next;
        blob = await render(source, mime, edge, opaqueSource, lastStep);
    }
    return blob;
};

// --- naming ----------------------------------------------------------------

const EXTENSIONS: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
};

const renameFor = (originalName: string, mime: string) => {
    const base =
        (originalName || 'photo').replace(/\.[^./\\]+$/, '').replace(/[^\w.\-()]+/g, '_') ||
        'photo';
    return `${base.slice(0, 80)}.${EXTENSIONS[mime] ?? 'jpg'}`;
};

// --- public API ------------------------------------------------------------

export interface NormalizedImage {
    /** Decoded and re-encoded here; safe to upload and to render anywhere. */
    file: File;
    /** What the bytes actually were, regardless of name or `file.type`. */
    sourceContainer: ImageContainer;
    /** True when the native decoder failed and the wasm HEIC path was used. */
    usedHeicFallback: boolean;
}

export interface NormalizeOptions {
    /** Longest edge of the result. Defaults to 1920; avatars use less. */
    maxEdge?: number;
    /** Byte budget the quality ladder aims for. */
    maxBytes?: number;
}

const normalize = async (
    input: File,
    { maxEdge = MAX_EDGE, maxBytes = MAX_BYTES }: NormalizeOptions = {},
): Promise<NormalizedImage> => {
    if (!input || input.size === 0) {
        throw new ImageNormalizeError(
            'empty_file',
            'This file arrived empty. If the photo lives in iCloud, open it once in Photos so the device downloads it, then pick it again.',
        );
    }

    const container = await sniffContainer(input);
    if (container === 'pdf') {
        throw new ImageNormalizeError(
            'not_an_image',
            'This is a PDF, not an image.',
        );
    }

    let usedHeicFallback = false;
    let source: Decoded;
    try {
        // Native first. Safari — the browser HEIC actually comes from — decodes
        // it directly, far cheaper than pushing libheif through wasm.
        source = await decode(input);
    } catch (nativeError) {
        if (container !== 'heic') throw nativeError;
        usedHeicFallback = true;
        source = await decode(await heicToJpeg(input));
    }

    try {
        // Only formats that cannot carry alpha get the blank-canvas failure
        // check; for the rest, transparency is a legitimate outcome.
        const opaqueSource = container === 'jpeg' || container === 'heic';
        let mime = container === 'png' ? 'image/png' : 'image/jpeg';
        let blob = await encodeWithinBudget(
            source,
            mime,
            maxEdge,
            maxBytes,
            opaqueSource,
        );

        // Lossless PNG ignores quality; rather than push 8 MB over a farm's
        // mobile link, fall back to JPEG when it will not fit.
        if (mime === 'image/png' && blob.size > maxBytes) {
            mime = 'image/jpeg';
            blob = await encodeWithinBudget(
                source,
                mime,
                maxEdge,
                maxBytes,
                opaqueSource,
            );
        }

        return {
            file: new File([blob], renameFor(input.name, mime), { type: mime }),
            sourceContainer: container,
            usedHeicFallback,
        };
    } finally {
        release(source);
    }
};

let queue: Promise<unknown> = Promise.resolve();

/**
 * Serialise image work across the whole tab. Decoding is the memory-hungry
 * step and iOS Safari will hand back blank canvases — or reload the tab — if
 * several large photos are in flight together.
 */
export const runExclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task, task);
    queue = result.then(
        () => undefined,
        () => undefined,
    );
    return result;
};

export const normalizeImageFile = (
    input: File,
    options?: NormalizeOptions,
): Promise<NormalizedImage> => runExclusive(() => normalize(input, options));

// --- mixed image/document uploads -----------------------------------------

const RASTER_CONTAINERS: ImageContainer[] = [
    'jpeg',
    'png',
    'gif',
    'webp',
    'bmp',
    'tiff',
    'heic',
    'avif',
];

const DOCUMENT_MIME: Record<string, string> = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv',
    txt: 'text/plain',
};

/** Give a typeless pick a usable MIME type; uploads reject empty ones. */
const withMimeType = (file: File): File => {
    if (file.type) return file;
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    return new File([file], file.name, {
        type: DOCUMENT_MIME[extension] ?? 'application/octet-stream',
    });
};

export interface MaybeNormalized {
    file: File;
    /** False when the file was passed through as a document. */
    wasImage: boolean;
}

/**
 * For inputs that accept documents as well as photos (producer documents).
 *
 * Images go through the full normalisation above; anything else — PDF, DOCX,
 * a container we do not recognise — is passed through byte-for-byte, gaining
 * only a MIME type if the picker did not supply one. Classification is by
 * magic bytes, so a photo whose `type` is empty is still treated as a photo
 * rather than silently stored as an undisplayable download.
 */
export const normalizeIfImage = async (
    input: File,
    options?: NormalizeOptions,
): Promise<MaybeNormalized> => {
    if (!input || input.size === 0) {
        throw new ImageNormalizeError(
            'empty_file',
            'This file arrived empty. If it lives in iCloud, open it once on the device so it downloads, then pick it again.',
        );
    }

    const container = await sniffContainer(input);
    if (RASTER_CONTAINERS.includes(container)) {
        const { file } = await normalizeImageFile(input, options);
        return { file, wasImage: true };
    }
    return { file: withMimeType(input), wasImage: false };
};

/** Message safe to put in front of a user, for any thrown value. */
export const describeImageError = (error: unknown): string => {
    if (error instanceof ImageNormalizeError) return error.message;
    if (error instanceof Error && error.message) return error.message;
    return 'This photo could not be processed.';
};

// --- thumbnails and dimensions (Plateforme Carbone) --------------------------

/** A small preview for lists and galleries: 320 px, about 30 kB. */
export const makeThumbnail = (image: File): Promise<File> =>
    normalizeImageFile(image, { maxEdge: 320, maxBytes: 30 * 1024 }).then(({ file }) => file);

/** Pixel size of an image this browser has already decoded once. */
export const imageSize = async (image: Blob): Promise<{ width: number; height: number } | null> => {
    try {
        const bitmap = await createImageBitmap(image);
        const size = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
        return size;
    } catch {
        return null;
    }
};
