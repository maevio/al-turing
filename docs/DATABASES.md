# Databases (collections)

Design from M7-1, values adjusted after M7-3; basis for the tasks M7-2 to M7-8. Requirements: DB-01…DB-36, BH-BIG-07,
BH-DND-12/13, BH-SEL-11, BH-OFF-04/05, BH-UR-01 ([REQUIREMENTS.md](REQUIREMENTS.md)). Decision: D-69.

## 1. In short

- A **collection** is a page in the page tree (kind `database`) with a **collection document** of its own: it holds the
  schema (properties with options) and the views.
- Every **record** is a full page with a document of its own: blocks like any page, plus title, membership in the
  collection and the **property values**.
- Records are **not** in the page tree – 100,000 entries would slow down the start (PF-01). The sidebar shows the
  collection; its records are shown by the views.
- Views are answered from **SQL projections** (like search): the Rust core filters, sorts and groups, and the UI fetches
  only the visible rows. Measurement (S4): 100,000 records × 30 properties, every query ≤ 65 ms.
- Values, titles and bulk changes are written by the **Rust core** (into the record document and the projection in one
  transaction); the UI edits schema and views directly in the small collection document.
- Merging (for later sync): texts character by character, single values deterministically, sets (multi-select, files,
  relations) with “add wins” – verified in S4.

## 2. Requirements that shape the model

| Requirement | Source | Consequence for the model |
|---|---|---|
| A record is a page with blocks, links, versions, search | DB-02 | Record = page document (kind `page`) with additional maps |
| *Large collection*: 100,000 records, 30 properties; table usable within 1 s, filtering and sorting ≤ 500 ms | BH-BIG-07 | Queries over an SQL projection in the core; the UI never loads all records |
| Start independent of the size of the data | PF-01 | Records not in the workspace document (page tree) |
| Merge text fields character by character | BH-OFF-04 | Title and text properties as `Y.Text` |
| Single values: one side wins deterministically | BH-OFF-05 | A single value = one entry in a `Y.Map` |
| Sets: concurrent additions win | Data model | Multi-select, files, relations as nested `Y.Map`s |
| A select stores the option ID, not the text | DB-06 | Values refer to option IDs |
| A type change keeps the old raw value | DB-33 | Values carry their type; nothing is rewritten on a type change |
| A two-way relation is stored once | DB-15 | The relation lives only on the owning side; the reverse comes from the projection |
| Formulas and rollups are derived | DB-14, DB-16 | Never in the CRDT, only in the projection |
| Every change can be undone, bulk edits as one step | BH-UR-01, DB-34 | The write API returns inverse operations |
| A filter on a deleted property is deactivated, not deleted | Data model | Properties are soft-deleted (`deletedAt`) |

## 3. Where things live

```
Workspace document (page tree, as before)
  pages[<collectionId>] = { kind: "database", title, parentId, sortKey, icon, createdAt, updatedAt, trashedAt }

Collection document (doc kind "database", ID = page ID of the collection)
  meta:       Y.Map { schemaVersion: 1, defaultView: <viewId>,
                      defaultTemplate?: <template ID> }         // default for “New record” (D-109)
  properties: Y.Map<propertyId, Y.Map {
                name: string, type: <type>, sortKey: string,      // order of the columns in the schema
                config: Y.Map { … depends on the type, see §4 … },
                options?: Y.Map<optionId, Y.Map { name, color, sortKey, phase?, deletedAt? }>,
                deletedAt: number | null                         // soft-deleted, restorable
              }>
  views:      Y.Map<viewId, Y.Map {
                name, layout: "table" | "board" | "list" | "calendar" | "gallery" | …,
                sortKey, deletedAt?, filters: <JSON, D-74>, sorts: <JSON>,
                hidden, order: <JSON: columns>, widths: Y.Map<field, number>, pinTitle,
                boardProperty: propertyId,
                calendarProperty: propertyId, calendarMode: "month" | "week",
                groupBy?: propertyId, hideEmptyGroups,             // table and list (DB-29, D-135)
                folds: Y.Map<"<propertyId>/<group>", true>,       // collapsed groups (M34-7)
                calculations: Y.Map<field, kind of calculation>,  // table footer (DB-30, D-135)
                cardSize: "small" | "medium" | "large", cardPicture: boolean,   // gallery (DB-22, D-135)
                manualOrder: Y.Map<recordId, number>               // only for records moved by hand (D-73)
              }>

Record document (doc kind "page", its own UUIDv7)
  document-store: Y.XmlFragment                                   // blocks, like any page
  record:     Y.Map { collectionId, title: Y.Text, icon, createdAt, trashedAt,
                      cover?, coverY?,                        // cover image (ED-35, D-135), only through the core
                      template?: true }                       // record template (TEMPLATES.md §7)
  values:     Y.Map<propertyId, value>                            // see §4
  valueItems: Y.Map<"<propertyId>/<optionId>", true>              // chosen options of multi-selects, §4
  valueLinks: Y.Map<"<propertyId>/<recordId>", number>         // links of relations, time of linking, §4
```

Why the values live in the record document and not in the collection document: a collection with 100,000 records in
**one** CRDT document would be too large to load and edit; versions of a record should contain its values; a change
touches only the small document of one record (BH-BIG-05).

Why title and trash flag of a record live in its document and not in the page tree: see §1 (PF-01). For page links,
search and breadcrumbs the projection supplies the titles (§5).

## 4. Property types and their values

A value is either a **shared type** (`Y.Text`, `Y.Map`) or a **JSON object with a type tag** `t`. The tag keeps the raw
value understandable even after the property changed its type (§7).

| Type | Configuration in the schema | Value in the record | Merging |
|---|---|---|---|
| Text (DB-04) | – | `Y.Text` with formatting as attributes (bold, italic, strikethrough; D-75) | Character by character |
| Number (DB-05) | `numberStyle` (plain, percent, EUR, USD, GBP, CHF), `decimals`, `bar` | `{ t: "number", v: 42.5 }` – percent as entered (42 = “42 %”) | Single value |
| Select (DB-06) | `options` | `{ t: "select", v: <optionId> }` | Single value |
| Multi-select (DB-07) | `options` | One key `<propertyId>/<optionId>` per option in `valueItems` (not in `values`); shown in the order of the schema | Set, add wins |
| Status (DB-08) | `options` with `phase`: todo / doing / done | `{ t: "status", v: <optionId> }` | Single value |
| Date (DB-09) | `withTime`, `range` | `{ t: "date", start, end?, tz? }` – days without a time as `"2027-10-28"` without a time zone, points in time as ISO with offset plus time zone name | Single value |
| Checkbox (DB-10) | – | `{ t: "checkbox", v: true }` | Single value |
| URL, e-mail, phone (DB-11) | – | `{ t: "url" \| "email" \| "phone", v: "…" }` – as entered, e-mail without “mailto:” (D-137) | Single value |
| File (DB-12) | – | `Y.Map<"attachment:<hash>", { name, sortKey }>` – with the scheme prefix so the clean-up (D-67) finds them | Set |
| Relation (DB-15) | `target` (collection); `reverse` on the owning property of a two-way relation, `reverseOf` on the reverse one (D-145) | One key `<propertyId>/<recordId>` per linked record in `valueLinks`, the value is the time of linking; only on the owning side | Set, add wins |
| Formula, rollup (DB-14, DB-16) | Expression, or relation and function | – (projection only) | Derived |
| Created, modified (DB-13) | – | – (from `record.createdAt` or the last change) | – |
| Running number (DB-17) | Prefix | Open – needs coordination between devices; “Could”, later | – |

Empty values are removed from `values` (not stored as `null`). A checkbox “no” is a value.

Why sets have a map of their own: a set inside `values` would first have to be created. If two devices create it at the
same time, one of them wins – together with its entries, and the others would be gone. `valueItems` sits at the top
level of the document and never has to be created, so “add wins” holds for the first entry too. For the same reason
`addProperty` creates the `options` map of a property right away.

## 5. Projections (SQL) for fast views

Derived and rebuildable at any time (D-08); maintained by the indexer or directly by the write API (§6).

```sql
CREATE TABLE collection_property (collection_id, property_id, name, type, config_json, sort_key, deleted_at);
CREATE TABLE record (id PRIMARY KEY, collection_id, title, icon, created_at, updated_at, trashed_at,
                     preview,    -- image of the card (hash): the cover, otherwise the first image of the content, migration 0015
                     cover, cover_y);   -- cover image and crop, migration 0016, D-135
CREATE TABLE record_template (…like record…);   -- record templates, migration 0014, D-109
CREATE TABLE record_value (record_id, property_id, kind, num REAL, txt TEXT, json TEXT,
                           PRIMARY KEY (record_id, property_id)) WITHOUT ROWID;
CREATE INDEX value_sort ON record_value(property_id, record_id, num, txt);   -- migration 0007, D-72
CREATE TABLE record_item (record_id, property_id, item, PRIMARY KEY (record_id, property_id, item)) WITHOUT ROWID;
CREATE INDEX item_by_property ON record_item(property_id, item, record_id);
CREATE TABLE view_position (collection_id, view_id, record_id, position REAL, PRIMARY KEY (...)) WITHOUT ROWID;  -- D-73
CREATE TABLE record_link (from_record, property_id, to_record, linked_at,
                          PRIMARY KEY (from_record, property_id, to_record)) WITHOUT ROWID;  -- migration 0017, D-145
CREATE INDEX link_reverse ON record_link(to_record, property_id, from_record);   -- the reverse direction
```

- `kind` is the type the value is stored in, `json` the value itself. `num` and `txt` are the sort columns and follow the
  **display**, that is the converted value (D-72): `num` takes numbers, dates (as a sortable number, points in time in
  UTC) and checkboxes, `txt` texts, option IDs and old values that cannot be converted. Sets are stored as one row per
  option in `record_item` (migration 0006).
- Formulas and rollups are computed while projecting and stored like ordinary values.
- Record templates live in `record_template`, their values like all others in `record_value`. Since every list of
  records (view, count, search, calendar, links, export) starts from `record`, templates stay out without an additional
  condition (D-109).
- Titles and text values also go into the full-text search; records appear in the `page` projection with the collection
  as parent – so search, page links and backlinks work without a special path.

**Measurement S4** (prototype S4, [SPIKES.md](SPIKES.md); SQLite, M2 with 8 GB, 100,000 records × 30 properties =
3 million values, database 209 MB):

| Query | Time |
|---|---|
| Count and first 100 rows in default order | 9 ms + < 1 ms |
| Values of the 100 visible rows (30 properties) | < 1 ms |
| Sorting by number, first 100 | 65 ms |
| Filter select + number range: count / first 100 sorted by text | 27 ms / 31 ms |
| “contains” in a text field | 7 ms |
| Counts per option (board) | 6 ms |

The targets of BH-BIG-07 (usable within 1 s, filtering and sorting ≤ 500 ms) are thus met by a wide margin. The price is
space: about 70 bytes per value in the projection.

## 6. Reading and writing

**Reading (views):** the UI asks the core with `query_view(collectionId, query, offset, limit)` and receives the total
count and the rows of the range with their values. Groups of board and table query one by one, each with the filter of
its option (D-135). The UI sends the query (sorting, filters) from the state of the view (D-72). Search in a view
(DB-35) is added as a further filter (field `@text`, condition `search`: every word in the title or in one of the named
text properties); it is not part of the view's state and is never stored (D-137). The table is virtualised and fetches
further ranges while scrolling, 100 rows at a time. The core builds the query from the view with parameters (values
never go into the SQL text). “Relative to today” is evaluated with the local date at query time. The table footer asks
with `summarize_column(collectionId, query, field)` per column for figures over the whole view (count, filled values,
sum, minimum, maximum, earliest and latest date, checked, done; D-135).

**Writing:**
- **Schema and views** (rare, small): the UI loads the collection document like a page document and changes it
  directly; saving works as for pages. The indexer updates `collection_property`.
- **Values, titles, creating, trash, moving to another collection, bulk changes:** through the **core's write API**
  (`set_value`, `set_title`, `create_records`, `trash_records`, …). The core loads the affected record document, changes
  it with yrs, appends the change and updates the projection – **in one transaction** on the writer thread. The view is
  correct right afterwards; bulk changes are one transaction. The UI sends text values as new text; the core applies
  only the smallest difference to the `Y.Text`, so character-level merging is preserved.
- **Relations** (D-145): rows carry the linked records the view can show (`links`: ID, title, icon), not their IDs as
  a value. The UI writes the records it shows; the core keeps links to records it cannot show (in the trash, in a
  collection outside the visible tree, deleted for good), so a link is only removed where it was seen. Writing the
  reverse property of a two-way relation changes the documents of the owning records, in the same transaction.
- If a record is open as a page at the same time, the UI receives an event and reloads its document (as with outside
  changes, D-60). The editor keeps editing the blocks.
- Why the core writes: otherwise the UI would have to load thousands of documents for a bulk change; projection and
  document would briefly disagree; undo for bulk changes would be costly.

## 7. Changing the schema

- **Create, rename, reorder:** entries in `properties` (renaming changes no values – they hang on the ID).
- **Delete** (DB-33, restorable): set `deletedAt`. Values stay in the records; views hide the column, filters on it are
  deactivated (not deleted). Permanent deletion exists only through the trash with a confirmation.
- **Type change:** the preview counts from the projection which values cannot be converted. After the confirmation a
  version of the collection document is written (BH-SAVE-08), then only `type` changes. **The values in the records are
  not rewritten:** the projection converts while reading according to fixed rules (for example text “12,5” → number 12.5,
  select → text of the option name); raw values that cannot be converted stay unchanged and are shown on the record page
  as an “old value”. Only when someone edits the value is it stored in the new type. So nothing is ever lost, and a type
  change across 100,000 records does not cost 100,000 writes.

  | From → to | Rule |
  |---|---|
  | Any → text | Text of the value (option name, number, date); a checkbox stays an old value |
  | Text → number | “12,5”, “1.5”, “-3”; otherwise an old value. “1.234,5” is not a number |
  | Checkbox ↔ number | yes = 1, no = 0; a number ≠ 0 = yes |
  | Text → checkbox | yes, ja, true, 1, x or no, nein, false, 0; otherwise an old value |
  | Text → select | The option of the same name (case-insensitive). The preview shows new texts and creates them as options on confirmation (at most 100) |
  | Text → multi-select | Like select, parts separated by commas |
  | Select ↔ multi-select | One option, or the first |
  | Text → date | “2027-10-28” or “28.10.2027”; otherwise an old value |
  | Text, URL, e-mail, phone → URL, e-mail, phone | If the text looks like one (rules: D-137); otherwise an old value. Numbers, options and dates stay old values |

  The UI's change to the schema is saved and projected before converting (`refresh_collection`), so the view does not
  have to wait for the indexer.
- **Options:** new ones are created while typing (DB-06); deleting sets `deletedAt` – values with this option show
  “deleted option” until they are changed.

## 8. Undo, versions, trash

- **Undo:** collection actions have a history of their own in the UI (like the structure history of the sidebar,
  BH-UR-03). Every write API call returns the previous values; undo applies them again through the same API. A bulk
  change is one step (DB-34). Changes to schema and views are undone by the Yjs history of the collection document.
- **Versions:** records have versions like pages (blocks and values); the collection document has versions of its own
  for schema and views, in particular before type changes.
- **Trash:** a record gets `record.trashedAt` (a flag) and disappears from the views, appears in the trash with its
  collection as location and can be restored. If the collection is in the trash, all its records are hidden with it and
  come back with it.

## 9. Merging (for later sync, OFF-08)

Verified with the script `yjs-sets.mjs` of prototype S4 ([SPIKES.md](SPIKES.md)):

| Case | Result |
|---|---|
| Device A adds the option “green”, device B removes “red” | Both changes apply |
| Device A removes “blue”, device B adds “blue” again | “blue” stays – add wins |
| Both set the same single value differently | Both devices show the same value |

For single values Yjs decides deterministically by device ID, not by time. BH-OFF-05 requires “deterministic” and only
suggests “later change”; that is enough until sync. The losing value stays in the versions; the conflict overview
(OFF-09) arrives with sync.

The same applies to the **first** text value: if two devices type into an empty text field at the same time, two
`Y.Text`s are created and one wins like a single value. Merging becomes character-exact once the text exists on both
devices. This does not apply to sets (§4, tested in `tests/record_values.rs`).

## 10. What search, links, export and clean-up gain

- **Search:** record titles, text values, addresses and phone numbers (DB-11) and blocks in the full-text index; the
  location is the collection (D-75). Search in a view (DB-35) does not use the full-text index but filters through the
  projection (title and `txt`); parts of words are enough.
- **Page links** to records work through the page ID; titles come from the projection instead of the page tree (the UI
  queries them).
- **Lossless export** (D-56, D-76): collection and record documents travel in format version 2 (`collections/`,
  `records/`; [EXPORT_FORMAT.md](EXPORT_FORMAT.md)).
- **Markdown export:** a CSV file per collection plus the records as pages (M7-8); the **CSV import** creates records
  through the write API in one transaction.
- **Attachment clean-up** (D-67): file properties store `attachment:<hash>` and are found that way.
- **Duplicating** (NAV-14, D-133): the core copies the records and record templates into a new, empty collection (one
  transaction, without the trash, order kept); afterwards the UI copies the collection document with the same IDs for
  properties and options, and the blocks of the records. Copied values share attachments through the hash. Links of
  relations within the collection point to the copies, links into other collections stay; the copy shows in no
  other collection (D-145).

## 11. Split into tasks

| Task | Content |
|---|---|
| M7-2 | Creating a collection (page and collection document), managing the schema (create, rename, reorder, soft delete), system properties; record documents; projections `record`/`collection_property` (migration); write API `create_records`, `set_title`, `trash_records` |
| M7-3 | Property types text, number, select, multi-select, date, checkbox: values, `set_value`, projections `record_value`/`record_item`, conversion rules, type change with preview |
| M7-4 | Virtualised table view, `query_view`, editing cells, undo history; test data set *Large collection* in the generator, measurement BH-BIG-07 |
| M7-5 | Board view, dragging changes the value (BH-DND-12), manual order |
| M7-6 | Several views, filters (AND), sorting, showing and hiding columns |
| M7-7 | Opening a record as a page (side peek and full page, DB-32), values in the page header, formatting in text values (DB-04), records in search and page links |
| M7-8 | CSV import and export (IO-06, IO-12), Markdown export of collections |

“Should” and “Could” features build on the same model. Implemented by now: calendar (D-93), formulas, status, grouping,
column totals, list and gallery views (D-135), URL, e-mail and phone values (D-137), relations (M41, D-145). Filter
groups, embedded collections and bulk editing follow by priority.

## 12. Deliberately open

- **Running number (DB-17)** needs coordination between devices (otherwise two devices hand out the same number);
  decided together with sync.
- **Embedded collection (DB-03):** a block with `collectionId` and `viewId`; where an “embedded only” collection hangs in
  the page tree (a hidden page below the host page) is decided with DB-03.
