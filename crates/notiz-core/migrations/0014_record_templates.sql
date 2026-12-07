-- Migration 0014: record templates (M16-5, TPL-02, D-109).
--
-- A record template is a record document marked `record.template`. It is projected here instead of
-- into `record`, so views, search, calendar, links and exports, which all read `record`, never show
-- it. Its values stay in `record_value` like a record's, for editing it as a page.
CREATE TABLE record_template (
  id            TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  title         TEXT NOT NULL,
  icon          TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  trashed_at    INTEGER
) STRICT;
CREATE INDEX record_template_by_collection ON record_template(collection_id, created_at);
