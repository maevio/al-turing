-- Migration 0001: initial schema (docs/ARCHITECTURE.md §3.3).
-- Migrations are immutable once committed; change the schema only with a new numbered file.
-- The schema version itself lives in PRAGMA user_version (set by the migration runner).

-- Workspace metadata: workspace_id, device_id, created_at, ...
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

-- Source of truth: CRDT documents and their append-only update log.
CREATE TABLE doc (
  id         TEXT PRIMARY KEY,                -- UUIDv7
  kind       TEXT NOT NULL CHECK (kind IN ('workspace', 'page', 'canvas', 'database')),
  created_at INTEGER NOT NULL                 -- ms since 1970
) STRICT;

CREATE TABLE doc_update (
  seq        INTEGER PRIMARY KEY,             -- local order of arrival
  doc_id     TEXT NOT NULL REFERENCES doc(id),
  data       BLOB NOT NULL,                   -- Yjs update, encoding v1
  device_id  TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX doc_update_by_doc ON doc_update(doc_id, seq);

CREATE TABLE doc_snapshot (
  id           INTEGER PRIMARY KEY,
  doc_id       TEXT NOT NULL REFERENCES doc(id),
  upto_seq     INTEGER NOT NULL,              -- contains every update with seq <= upto_seq
  state        BLOB NOT NULL,                 -- full document state
  state_vector BLOB NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('compaction', 'auto', 'named', 'pre-restore', 'pre-migration')),
  label        TEXT,
  created_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX doc_snapshot_by_doc ON doc_snapshot(doc_id, upto_seq);

-- Projections: derived from the documents and can always be rebuilt.
CREATE TABLE page (
  id         TEXT PRIMARY KEY,
  parent_id  TEXT,
  sort_key   TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  icon       TEXT,
  kind       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  trashed_at INTEGER
) STRICT;
CREATE INDEX page_by_parent ON page(parent_id, sort_key);

CREATE VIRTUAL TABLE page_fts USING fts5(
  page_id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE page_link (
  src_page TEXT NOT NULL,
  dst_page TEXT NOT NULL,
  PRIMARY KEY (src_page, dst_page)
) STRICT;

CREATE TABLE index_state (
  doc_id           TEXT PRIMARY KEY,
  indexed_upto_seq INTEGER NOT NULL
) STRICT;

-- Attachments: immutable files named by their SHA-256 hash.
CREATE TABLE attachment (
  hash          TEXT PRIMARY KEY,
  size          INTEGER NOT NULL,
  mime          TEXT NOT NULL,
  original_name TEXT,
  created_at    INTEGER NOT NULL
) STRICT;

CREATE TABLE attachment_ref (
  page_id TEXT NOT NULL,
  hash    TEXT NOT NULL,
  PRIMARY KEY (page_id, hash)
) STRICT;
