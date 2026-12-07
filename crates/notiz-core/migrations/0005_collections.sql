-- Migration 0005: projections for collections (M7-2, docs/DATABASES.md §5, D-69).
--
-- Collections and their records are CRDT documents (truth); these tables are derived from them so
-- views can be queried quickly, and can always be rebuilt.

-- The schema of each collection: one row per property (also softly deleted ones).
CREATE TABLE collection_property (
  collection_id TEXT NOT NULL,
  property_id   TEXT NOT NULL,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL,
  config_json   TEXT NOT NULL DEFAULT '{}',
  sort_key      TEXT NOT NULL,
  deleted_at    INTEGER,
  PRIMARY KEY (collection_id, property_id)
) STRICT;

-- One row per record (a page document with a "record" map).
CREATE TABLE record (
  id            TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  title         TEXT NOT NULL,
  icon          TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  trashed_at    INTEGER
) STRICT;
CREATE INDEX record_by_collection ON record(collection_id, created_at);
