-- A document's year can be set when it is added.
--
-- 20261125120000_document_year let users change documents.year afterwards but
-- not set it on insert. The upload always sends the column (null when no year
-- applies), so every new document was refused with "permission denied for
-- table documents" (42501), after its file had been uploaded.

grant insert (year) on public.documents to authenticated;
