-- Search for parts of words (M14-4, D-10, SR-04): "notiz" finds "Besprechungsnotizen". A second
-- full-text index over the same normalized title and text, split into overlapping triples of letters.
-- Only the index is kept (contentless, same rowid as page_text and page_fts): the text itself is in
-- page_text already. Derived like page_fts and rebuilt with it; filled here from page_fts.
CREATE VIRTUAL TABLE page_trigram USING fts5(
  title,
  body,
  content = '',
  contentless_delete = 1,
  -- Like page_fts: letter case and accents do not count ("Kühl" = "kuhl").
  tokenize = 'trigram remove_diacritics 1'
);

INSERT INTO page_trigram (rowid, title, body)
SELECT rowid, title, body FROM page_fts;
