-- Migration 0013: paragraph markers and check list items of the pages (M14-7, NAV-21, SR-10, D-99).
--
-- A projection of the documents (DS-09) for the marker overview and the search by marker: every
-- marker on a block that exists, and every check list item. The indexer fills it; it can always be
-- rebuilt. Check list items exist in older pages too, so every document is indexed once more in the
-- background (its index state is forgotten). No document is changed by this.

CREATE TABLE block_marker (
  page_id     TEXT NOT NULL,
  block_id    TEXT NOT NULL,
  -- A marker's id, or ':checklist' for a check list item (ED-06).
  marker_id   TEXT NOT NULL,
  -- When it was ticked off (ms since 1970); NULL while open; 0 if done at a time nobody knows.
  done_at     INTEGER,
  -- The block's text line; page links in it stand as U+FFFC, target id, U+FFFC.
  context     TEXT NOT NULL,
  -- Position of the block in its page.
  block_order INTEGER NOT NULL,
  PRIMARY KEY (page_id, block_id, marker_id)
) STRICT;

CREATE INDEX block_marker_by_marker ON block_marker (marker_id);

DELETE FROM index_state;
