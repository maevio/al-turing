-- Migration 0008: the order of records moved by hand in a view (M7-5, BH-DND-12, D-73).
--
-- The positions live in the collection document (truth, views.<id>.manualOrder); here they are kept
-- so that a view can sort by them. Only records moved by hand have a row; all others stand at their
-- creation time.

CREATE TABLE view_position (
  collection_id TEXT NOT NULL,
  view_id       TEXT NOT NULL,
  record_id     TEXT NOT NULL,
  position      REAL NOT NULL,
  PRIMARY KEY (collection_id, view_id, record_id)
) STRICT, WITHOUT ROWID;
