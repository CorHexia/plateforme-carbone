-- The private bucket accepts the kinds of files the app handles and nothing
-- else; notably no HTML or SVG, which a browser would run as a page when the
-- file is opened. (Photos reach it as JPEG or PNG after the browser
-- re-encodes them; the other image types are listed for robustness.)
update storage.buckets
set allowed_mime_types = array[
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
where id = 'private';
