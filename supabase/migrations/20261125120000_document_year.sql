-- The year a document is about.
--
-- A practice's proof and a farm's GHG report each belong to one year of the
-- follow-up. Until now the app guessed that year from document_date, and the
-- upload capped that date at today: a proof sent now for 2027 was dated today
-- and landed in the current year, outside the 2027 row. The year is now kept
-- with the document, and document_date stays the date of the paper itself.
--
-- A document without a year keeps the old rule (the year of its date), so
-- nothing already filed moves.

alter table public.documents
    add column year integer check (year between 1990 and 2100);

comment on column public.documents.year is
    'The year the document is about (a practice''s yearly proof, a GHG report). Null: the year of document_date.';

grant update (year) on public.documents to authenticated;
