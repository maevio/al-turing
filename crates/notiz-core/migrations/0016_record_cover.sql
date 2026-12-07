-- Migration 0016: the cover of a record (M34-6, ED-35, D-135).
--
-- A record can have a picture at its head, like a page: the attachment's address and which part of
-- the picture shows (0 its top, 100 its bottom). Like the other columns they are a projection of the
-- record's document (DS-09). A gallery shows the cover instead of the first image of the content.
-- Records written before have no cover, so none needs to be read again. No document is changed.

ALTER TABLE record ADD COLUMN cover TEXT;
ALTER TABLE record ADD COLUMN cover_y REAL;
ALTER TABLE record_template ADD COLUMN cover TEXT;
ALTER TABLE record_template ADD COLUMN cover_y REAL;
