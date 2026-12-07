-- Migration 0010: links remember where they stand (M14-1, NAV-16).
--
-- The link index learns the block around each link and that block's text, so a page can list the
-- places that point to it and jump there. The table is a projection of the documents (DS-09):
-- it is created anew and filled again by the indexer, which reads every document once more in the
-- background because its index state is forgotten. No document is changed by this.

DROP TABLE page_link;

CREATE TABLE page_link (
  src_page  TEXT NOT NULL,
  -- Id of the block around the link; empty if it stands outside any block.
  src_block TEXT NOT NULL,
  dst_page  TEXT NOT NULL,
  -- The block's text line; page links in it stand as U+FFFC, target id, U+FFFC.
  context   TEXT NOT NULL,
  PRIMARY KEY (src_page, src_block, dst_page)
) STRICT;

CREATE INDEX page_link_by_target ON page_link (dst_page);

DELETE FROM index_state;
