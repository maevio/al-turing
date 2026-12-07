-- Migration 0002: sequence numbers in doc_update must never be reused.
--
-- Without AUTOINCREMENT, SQLite reuses rowids after the highest rows were deleted. Once compaction
-- deletes every update a snapshot covers, new updates would get numbers <= the snapshot's upto_seq
-- and loading (snapshot + updates with seq > upto_seq) would silently skip them: data loss.
-- Found by the test load_uses_snapshot_plus_later_updates (roadmap M1-2).

CREATE TABLE doc_update_new (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id     TEXT NOT NULL REFERENCES doc(id),
  data       BLOB NOT NULL,
  device_id  TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

INSERT INTO doc_update_new (seq, doc_id, data, device_id, created_at)
  SELECT seq, doc_id, data, device_id, created_at FROM doc_update;

DROP TABLE doc_update;
ALTER TABLE doc_update_new RENAME TO doc_update;
CREATE INDEX doc_update_by_doc ON doc_update(doc_id, seq);

-- The counter must also stay above every number a snapshot already covers, even if those updates
-- were deleted before this migration ran.
INSERT INTO sqlite_sequence (name, seq)
  SELECT 'doc_update', 0
  WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'doc_update');
UPDATE sqlite_sequence
  SET seq = max(seq, (SELECT coalesce(max(upto_seq), 0) FROM doc_snapshot))
  WHERE name = 'doc_update';
