-- Migration 0003: original page text for search excerpts (M4-1, D-10).
--
-- page_fts holds the text normalised for searching (ae/oe/ue -> a/o/u, ß -> ss); excerpts must show
-- what the user wrote, so the original text is kept here. page_fts uses the rowid of this table, so
-- one page's search row can be replaced without scanning the index. Both are projections: they can
-- always be rebuilt from the documents (DS-T10).

CREATE TABLE page_text (
  page_id TEXT NOT NULL UNIQUE,
  title   TEXT NOT NULL,
  body    TEXT NOT NULL
) STRICT;

-- Nothing was indexed before this version; start from a clean state.
DELETE FROM page_fts;
DELETE FROM page_link;
DELETE FROM index_state;
