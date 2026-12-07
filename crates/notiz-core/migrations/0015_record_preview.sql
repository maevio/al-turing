-- Migration 0015: the picture of a record (M34-5, DB-22, D-135).
--
-- The gallery shows a record with the first image of its content: the hash of that image's
-- attachment. Like the other columns of `record` it is a projection of the record's document
-- (DS-09) that the indexer fills. Records written before are indexed once more in the background
-- (their index state is forgotten). No document is changed by this.

ALTER TABLE record ADD COLUMN preview TEXT;

DELETE FROM index_state WHERE doc_id IN (SELECT id FROM record);
