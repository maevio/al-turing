-- When the content of a document last changed (NAV-07, M14-3: "zuletzt bearbeitet"), kept by the
-- indexer. Derived data, but not cleared with the search index: once updates are compacted, the
-- times of old changes cannot be read again. Filled here from what the update log still knows.
CREATE TABLE page_activity (
  doc_id    TEXT PRIMARY KEY,
  edited_at INTEGER NOT NULL
) STRICT;

INSERT INTO page_activity (doc_id, edited_at)
SELECT d.id, MAX(COALESCE(u.latest, 0), COALESCE(s.latest, 0))
FROM doc d
LEFT JOIN (SELECT doc_id, MAX(created_at) AS latest FROM doc_update GROUP BY doc_id) u
  ON u.doc_id = d.id
LEFT JOIN (
  SELECT doc_id, MAX(created_at) AS latest FROM doc_snapshot WHERE kind = 'compaction' GROUP BY doc_id
) s ON s.doc_id = d.id
WHERE d.kind IN ('page', 'canvas', 'database')
  AND (u.latest IS NOT NULL OR s.latest IS NOT NULL);
