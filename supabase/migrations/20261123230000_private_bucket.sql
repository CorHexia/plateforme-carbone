-- The private Storage bucket that holds every file of the app (documents and
-- their versions, pictures). Created here, so a new Supabase project only
-- needs the migrations.
-- Private: the browser only ever gets signed links. 20 MB per file, the same
-- limit as the app (src/domain.ts, MAX_UPLOAD_BYTES), and the file types of
-- 20261123100200_bucket_file_types (no HTML or SVG).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'private',
    'private',
    false,
    20 * 1024 * 1024,
    array[
        'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif', 'image/avif', 'image/bmp', 'image/tiff',
        'application/pdf',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.oasis.opendocument.spreadsheet',
        'text/csv',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.oasis.opendocument.text',
        'text/plain'
    ]
)
on conflict (id) do update set
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
