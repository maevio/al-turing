-- Migration 0009: records become searchable (M7-7, D-75).
--
-- Until now the index skipped them. Forgetting that they were indexed makes the indexer read them
-- again in the background; no record is changed by this.

DELETE FROM index_state WHERE doc_id IN (SELECT id FROM record);
