-- Migration 0006: property values of records as a projection (M7-3, docs/DATABASES.md §4–5, D-71).
--
-- The values live in the record documents (truth). Here each value is kept as stored (its own
-- type, even after the property changed its type), with a number or text column for sorting and
-- filtering and the full value as JSON. Sets (multi-select) also get one row per item.

CREATE TABLE record_value (
  record_id   TEXT NOT NULL,
  property_id TEXT NOT NULL,
  kind        TEXT NOT NULL,               -- type of the stored value: text, number, select, …
  num         REAL,                        -- numbers, dates (ms), checkboxes (0/1)
  txt         TEXT,                        -- texts, option ids, date strings
  json        TEXT NOT NULL,               -- the whole value
  PRIMARY KEY (record_id, property_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX value_by_num ON record_value(property_id, num, record_id);
CREATE INDEX value_by_txt ON record_value(property_id, txt, record_id);

CREATE TABLE record_item (
  record_id   TEXT NOT NULL,
  property_id TEXT NOT NULL,
  item        TEXT NOT NULL,               -- option id (multi-select)
  PRIMARY KEY (record_id, property_id, item)
) STRICT, WITHOUT ROWID;
CREATE INDEX item_by_property ON record_item(property_id, item, record_id);
