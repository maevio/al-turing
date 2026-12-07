-- Migration 0004: attachments no page, version or kept backup refers to any more (M6-3, D-67).
--
-- A scan notes since when an attachment has been unused; using it again removes the note. Only
-- attachments unused for 90 days may be deleted, and only after the user confirmed it.

CREATE TABLE attachment_unused (
  hash  TEXT PRIMARY KEY REFERENCES attachment(hash),
  since INTEGER NOT NULL                      -- ms since 1970: first scan that found it unused
) STRICT;
