-- Migration 0017: links of relation properties (M41-2, DB-15, D-145).
--
-- A relation lives only in the documents of the owning records (map `valueLinks`, one key
-- `<propertyId>/<recordId>` per link, its value the time of linking). Here each link is one row, so
-- the forward and the reverse direction are answered from the same table without loading documents.
-- Like the other value tables it is a projection (DS-09) and rebuilt from the documents. No relation
-- existed before this version, so no record needs to be read again. No document is changed.

CREATE TABLE record_link (
  from_record TEXT NOT NULL,               -- the owning record (its document holds the link)
  property_id TEXT NOT NULL,               -- the relation property of the owning collection
  to_record   TEXT NOT NULL,               -- the linked record
  linked_at   INTEGER NOT NULL,            -- time of linking (ms): the order shown
  PRIMARY KEY (from_record, property_id, to_record)
) STRICT, WITHOUT ROWID;
CREATE INDEX link_reverse ON record_link(to_record, property_id, from_record);
