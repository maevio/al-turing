# Export format “notiz-export”, version 4

The lossless full export of a workspace (IO-15, D-56). Goal: your own data is never locked into the app. The archive
opens with any ZIP program; everything inside is JSON or the original file. Importing the archive into an empty
workspace and exporting again produces **the same archive, byte for byte** (test DS-T18 in
`crates/notiz-core/tests/export.rs`).

Code: `crates/notiz-core/src/export.rs` (archive) and `export/content.rs` (page content ↔ JSON).

## Structure of the archive

```
README.txt               a short pointer to this document
manifest.json            workspace, page tree, attachments
pages/<page-id>.json     content of a page
collections/<id>.json    schema and views of a collection (from version 2)
records/<id>.json        values and content of a record (from version 2)
canvases/<id>.json       elements of a canvas (from version 3)
attachments/<sha256>     an attachment, unchanged (file name = SHA-256 of the content, lower case)
```

Order and content are fixed so that equal data yields equal bytes: entries in the order above, pages sorted by ID,
attachments by hash; every timestamp in the ZIP is 1980-01-01 00:00; JSON with two spaces of indentation, keys sorted
alphabetically, line ending `\n`. The export date therefore appears only in the file name
(`alturing-Export-YYYY-MM-DD.zip`), not in the archive. JSON files are compressed with Deflate, attachments are not
(images are usually compressed already).

## manifest.json

```json
{
  "attachments": [
    {
      "createdAt": 1793140000000,
      "file": "attachments/9f86d0…",
      "hash": "9f86d0…",
      "mime": "image/png",
      "name": "photo.png",
      "size": 48213
    }
  ],
  "format": "notiz-export",
  "formatVersion": 4,
  "generator": "notiz-core 0.3.0",
  "pages": [
    {
      "content": "pages/0199….json",
      "docKind": "page",
      "fields": {
        "createdAt": 1793140000000,
        "icon": null,
        "kind": "flow",
        "parentId": null,
        "sortKey": "a0",
        "title": "Household",
        "trashedAt": null,
        "updatedAt": 1793140000000
      },
      "id": "0199…"
    }
  ],
  "workspace": { "createdAt": 1793140000000, "name": "My workspace", "schemaVersion": 1 }
}
```

| Field | Meaning |
|---|---|
| `format`, `formatVersion` | Always `notiz-export`; the version increases with every change older apps cannot read. An app refuses archives with a higher version instead of losing parts. |
| `generator` | The program and version that wrote the archive (for information only). |
| `workspace` | All fields of the workspace (name, creation time, schema version of the page tree). |
| `pages[]` | **Every** page of the tree, including those in the trash; permanently deleted pages are not included. |
| `pages[].fields` | All fields of the page as stored in the page tree: `title`, `parentId` (`null` = top level), `sortKey` (order among siblings, bytewise comparison), `icon`, `kind` (`flow`), `createdAt`, `updatedAt`, `trashedAt` (`null` = not in the trash). Unknown fields are carried along unchanged. |
| `pages[].docKind`, `content` | Kind and path of the content; both `null` if the page never had content. Version 1 only knows `page` (flow pages). |
| `attachments[]` | Every stored attachment: hash, size in bytes, media type, original file name, creation time. |
| `workspaceMaps` | From version 4: the other maps of the workspace document under their names, in the format of `maps` (below), for example `markerDefs` with the paragraph markers (D-99), `tagDefs` and `pageTags` with the page tags (D-144), `savedSearches` with the saved searches (D-148). Missing if there are none. |

Points in time are milliseconds since 1970 (UTC).

## pages/&lt;id&gt;.json – content of a page

The content is the tree the editor stores (BlockNote's ProseMirror nodes): **elements** with attributes and children,
and **text** in runs of equal formatting.

```json
{
  "content": [
    {
      "children": [
        {
          "attributes": { "id": "b-2" },
          "children": [
            {
              "attributes": { "backgroundColor": "default", "textAlignment": "left", "textColor": "default" },
              "children": [
                { "text": [
                  { "insert": "The technician comes on " },
                  { "attributes": { "bold": {} }, "insert": "Tuesday" },
                  { "insert": ", see " }
                ] },
                { "attributes": { "pageId": "0199…" }, "element": "pageRef" }
              ],
              "element": "paragraph"
            }
          ],
          "element": "blockContainer"
        }
      ],
      "element": "blockGroup"
    }
  ],
  "id": "0199…"
}
```

- **Element:** `element` (name), `attributes` (missing if empty), `children` (missing if empty). Important names:
  `blockGroup` (a list of blocks), `blockContainer` (a block with `id`, containing the block content and possibly a
  `blockGroup` with child blocks), block types such as `paragraph`, `heading` (`level`), `bulletListItem`,
  `numberedListItem`, `checkListItem` (`checked`), `toggleListItem`, `quote`, `codeBlock` (`language`), `table`
  (`tableRow` → `tableCell` → `tableParagraph`), `divider`, `image` (`url` = `attachment:<sha256>`, `name`, `caption`),
  `callout` (`kind`), `math` (`source` = LaTeX), and inline elements such as `pageRef` (`pageId` = the linked page),
  `inlineMath` (`source`) and `date` (`day` = the day as “YYYY-MM-DD”).
- **Text:** `text` is a list of runs `{ "insert": "…", "attributes": { … } }`. Formatting: `bold`, `italic`,
  `underline`, `strike`, `code` (each `{}`), `link` (`{ "href": "…" }`), colours (`textColor`, `backgroundColor`).
- Attributes that are “not set” (`undefined`) in the editor are missing; for the editor that is the same.
- Integers are written as integers, other numbers as decimals. Binary data (not used by the editor) would appear as
  `{ "$bytes": "<hex>" }`.

From version 4 a page file may also have `maps`: the other maps of the page document in the format below, for example
`blockMarkers` (paragraph markers: block ID → `{ "$map": { marker ID: time it was done, or null } }`). Missing if the
page has none.

## collections/&lt;id&gt;.json and records/&lt;id&gt;.json (from version 2)

Collections stand in the page tree like any page (`docKind: "database"`, `content: "collections/<id>.json"`). Records
are not in the tree; the manifest lists them under `records` (`id`, `content`), including those in the trash.
Permanently deleted ones are missing.

```json
{ "id": "…", "maps": { "properties": { … }, "views": { … }, "meta": { … } } }
{ "id": "…", "maps": { "record": { … }, "values": { … }, "valueItems": { … }, "valueLinks": { … } }, "content": [ … ] }
```

`maps` contains every map of the document under its name (meaning: [DATABASES.md](DATABASES.md) §3–4), `content` the
blocks as for pages. `valueLinks` holds the links of relations (`<propertyId>/<recordId>` → time of linking, D-145);
since IDs are kept on import, links survive the round trip.

A value in a map is either its plain JSON value or a shared structure:

- `{ "$map": { … } }`: a nested map, for example a property with its options.
- `{ "$text": [ { "insert": "bold", "attributes": { "bold": true } }, { "insert": " normal" } ] }`: formatted text.

## canvases/&lt;id&gt;.json (from version 3)

A canvas stands in the page tree like any page (`docKind: "canvas"`, `content: "canvases/<id>.json"`). The file holds
`id` and `maps`: `elements` (per element ID an object with the element's fields, including deleted ones with
`isDeleted: true`), `points` (per stroke `points` as a list of `[x, y]` and `pressures`, where present) and, if chosen,
`background` (`pattern`, `spacing`; D-110). The fields are those of the canvas library and are taken over unchanged.
`containers` holds the blocks of a text container per element ID, in the same format as `pages/<id>.json`. Images refer
to the attachments through `fileId` (`attachment:<sha256>`).

## Import

Archives of versions 1 to 3 can still be imported; version 1 just contains no collections, versions 1–3 no paragraph
markers. Version 4 arrived with M14-7: before it, exporting pages with markers would have failed, and older apps would
silently drop markers – so they refuse version 4 archives.

Import works only into a workspace **without pages** (not even permanently deleted ones with the same ID), so that
nothing existing changes. IDs are kept, so page links keep working. The whole archive is checked first (format and
version, valid IDs and paths, every attachment against hash and size, size limits against damaged archives). Then the
attachment files are stored first, and afterwards all documents, all attachment rows and the page tree are written in
**one** transaction: either everything is there or nothing.

## Not included

- **Version history** (D-55): older states are states of the same CRDT document; pages rebuilt from JSON have a new
  history, and old states could not be assigned reliably.
- Device and workspace IDs, the search index and other projections (rebuilt after the import).

---

# CSV of a collection (IO-06, IO-12)

RFC 4180 in UTF-8 with a byte order mark, comma as separator, line ending CRLF. The first line names the columns: the
title, then the visible columns of the view in their order. The export follows the filters and sorting of the view.

| Kind | Notation | Example |
|---|---|---|
| Text | The text without formatting | `Oats, unsweetened` |
| Number | Dot as decimal separator, no format | `1234.5` |
| Select | Name of the option | `Market` |
| Multi-select | Names separated by `, `, a comma inside a name as `\,` | `Market, Bakery` |
| Date | ISO 8601; a range with `/` | `2027-10-28`, `2027-10-28T14:30:00+01:00/2027-10-29T09:00:00+01:00` |
| Checkbox | `true` or `false` | `true` |
| Created, modified | ISO 8601 in UTC | `2027-10-28T13:30:00Z` |
| Old value (does not fit the kind) | As stored | `twelve` |

The import also recognises semicolon and tab as separators, files in Windows-1252, numbers with a decimal comma and days
written as `28.10.2027`. Whatever does not fit the property stays as text and appears as an “old value”. A field that
starts with `=` is written unchanged by the export: a spreadsheet might read it as a formula.

# Markdown export (IO-11)

For reading and reuse in other programs, **not** lossless (use the format above for that). Code:
`crates/notiz-core/src/export/markdown.rs` (content) and `export/files.rs` (files); expected output as golden files in
`crates/notiz-core/tests/fixtures/markdown/` (D-57).

**Structure:** a ZIP whose folders follow the page tree – `Household.md` and beside it the folder `Household/` with the
subpages. Images live in an attachments folder (named in the language of the interface) under their original file names.
Either everything is exported or one page with its subpages; pages in the trash (and everything below them) stay out.

**File names:** the page title, readable and without IDs. Characters an operating system does not allow
(`/ \ : * ? " < > |`) become `-`; dots and spaces at the start and end are dropped; at most 80 characters; Windows device
names such as `CON` get an `_`. Equal names among siblings (also when they differ only in case) become `Name (2)`,
`Name (3)` … in tree order; so do names whose folder would be a sibling's file (a page “Plan.md” beside “Plan”).
Pages without a title get the word for “untitled” in the interface language.

**Content:** the file starts with `# Title`, followed by the blocks. A page with tags (D-144) has YAML front matter
above the title, every name in double quotes (`\` and `"` escaped), sorted by name; deleted tags stay out. The Markdown
archive import reads it back ([IMPORT.md](IMPORT.md) §5). A collection's tags have no place in its CSV file:

```markdown
---
tags:
  - "Project"
  - "Holiday"
---

# Title
```


| Block | Markdown |
|---|---|
| Paragraph, line break inside it | Text; a break as `\` at the end of the line |
| Heading 1–3 (also collapsible ones) | `#` … `###` |
| Bullet list, collapsible item | `- ` |
| Numbered list | `1. `, `2. ` … |
| Checklist | `- [ ] ` / `- [x] ` |
| Child blocks of list items | Indented below the item |
| Quote | `> ` |
| Code | ```` ``` ```` with the language |
| Table | GFM table, first row as header; breaks inside cells as `<br>` |
| Divider | `---` |
| Image | `![caption](<attachments/photo.png>)` |
| Bold, italic, strikethrough, code, underline | `**…**`, `*…*`, `~~…~~`, `` `…` ``, `<u>…</u>` |
| Superscript, subscript | `<sup>…</sup>`, `<sub>…</sub>`; the Markdown import reads these and `<u>` back as formatting |
| Link | `[text](<https://…>)` |
| Page link | A relative link `[title](<../folder/page.md>)`; if it points to a page outside the export, only the title |

Link targets stand in angle brackets (which allows spaces); `%`, `#` and `?` in file names are encoded. Characters
Markdown would otherwise read as formatting (`* _ [ ] < > ~`, and `#`, `-`, `1.` at the start of a line) are escaped with
`\`.

**What Markdown cannot express (lost in this output):** text and background colours, alignment, blocks below a paragraph
or a heading (they follow without indentation), the open/closed state of collapsible blocks, block IDs.

A collection becomes `Collection.csv` (all properties, notation as above). Its records in use appear as pages in the
folder `Collection/`, with the filled-in values as a list below the title.

# HTML export (IO-13)

For reading in a browser without the app, offline or on a web server (D-147); **not** lossless. Code:
`crates/notiz-core/src/export/html.rs` (content) and `export/site.rs` (pages, overview, stylesheet); the layout comes
from the Markdown export (`export/files.rs`). Tested in `crates/notiz-core/tests/html_export.rs`.

**Structure:** the same ZIP layout and file names as the Markdown export, with `.html` instead of `.md` – also for a
collection, whose page is a table of its records – and `index.html` at the top: the whole exported page tree, nested as
in the sidebar (records are listed in their collection's table, not in the tree). A page called “index” becomes
`index (2).html`. Attachments lie in the attachments folder under their original names.

**Each page** is a complete HTML document: language of the interface, the page title as title, a small stylesheet in
the page itself (light and dark from the system, system fonts, nothing loaded from elsewhere), a content security policy
that forbids scripts, plug-ins, frames and forms, and no scripts. At the top a link to the overview and the path of the
pages above; then the title, the tags, a record's values (`dl`), the content; at the end the sub-pages.

| Block | HTML |
|---|---|
| Paragraph, line break inside it | `p`; a break as `br`; alignment and colours as `style` and classes `c-…`, `bg-…` |
| Heading 1–3 | `h1` … `h3`; a collapsible one as `details` with the heading in `summary` |
| Bullet, numbered and check list | `ul`, `ol` (with `start`), `ul class="checks"` with a disabled checkbox |
| Collapsible item | `details class="toggle"`, closed |
| Child blocks | Inside the list item, toggle or callout; below other blocks in `div class="children"` |
| Quote, callout | `blockquote`; `aside class="callout callout-<kind>"` |
| Code, formula | `pre` with `code class="language-…"`; a formula as its LaTeX source in `pre class="math"` |
| Table | `table`; header rows and columns and `tableHeader` cells as `th`; merged cells with `colspan`, `rowspan` |
| Divider | `hr` |
| Image | `figure` with `img` (relative path into the attachments folder) and `figcaption` |
| File | A link to the file in the attachments folder, its caption below |
| Bold, italic, strikethrough, code, underline, superscript, subscript | `strong`, `em`, `s`, `code`, `u`, `sup`, `sub` |
| Link | `a`, only to `http`, `https`, `mailto`, `tel` and relative addresses (not from the root, `/…` or `//…`); any other link stays text |
| Page link | A relative link to the page's file; outside the export only the title |
| Date, formula within text, marker | `time datetime="…"` showing the day as `YYYY-MM-DD` (the same in every language), `code class="math"`, `span class="tag"` |

Every text and attribute is escaped. In links to files of the export, `%`, `#`, `?` and spaces are encoded.

**Lost in this output:** the open/closed state of collapsible blocks, block IDs, the position of text on a canvas (a
canvas comes out as its text and pictures, as in the Markdown export), drawn formulas.

