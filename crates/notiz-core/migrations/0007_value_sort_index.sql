-- Migration 0007: one index for sorting and filtering by a property (M7-4, D-72).
--
-- A view sorts all records of a collection by one property. With lookups in the value table itself,
-- that touches nearly the whole table (hundreds of MB in a large collection, slow while it is not in
-- the system's cache). This index keeps the values of one property side by side, with the columns
-- views need, and replaces the two indexes before it: sorting never used them, because records
-- without a value must stay in the list, and filters read this one just as well.

DROP INDEX value_by_num;
DROP INDEX value_by_txt;
CREATE INDEX value_sort ON record_value(property_id, record_id, num, txt);
