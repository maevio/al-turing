# Requirements

The functional requirements of al:turing. Every requirement has a stable ID that code, tests and the other documents
refer to (for example `NAV-07` or `BH-SAVE-03`). IDs are never reused; a dropped requirement keeps its number.

Priorities:

- **Must** – needed to use al:turing as the only notes application in daily life.
- **Should** – important, but not required for the first usable version.
- **Could** – optional.

Which requirements are built is tracked in the [roadmap](ROADMAP.md) and the [changelog](../CHANGELOG.md).
Terms such as page, block, collection, canvas and stroke are explained in [ARCHITECTURE.md](ARCHITECTURE.md).

## Contents

1. [Features](#features) – editor (ED), navigation (NAV), collections (DB), canvas (CV), ink (INK), media (MED),
   search (SR), templates (TPL), import and export (IO), keyboard (KB), settings (SET), offline and data safety (OFF)
2. [Non-goals](#non-goals) (NZ)
3. [Behaviour rules](#behaviour-rules) (BH) – testable “when … then …” rules
4. [Quality requirements](#quality-requirements) – data safety (DS), performance (PF), sync (SY)

## Features

### Editor and blocks (ED)

| ID | Feature | Prio | Description |
|---|---|---|---|
| ED-01 | Pages made of blocks | Must | A page is an ordered sequence of blocks, each with a stable ID; blocks move, link and version individually. |
| ED-02 | Paragraph | Must | Soft line breaks stay in the block, hard breaks start a new one. |
| ED-03 | Headings | Must | Three levels; they feed the outline (NAV-17) and the table of contents (ED-34). |
| ED-04 | Bulleted list | Must | Nested to any depth; the bullet changes per level. |
| ED-05 | Numbered list | Must | Numbering per level; can continue or restart. |
| ED-06 | To-do | Must | A checkable block with children; done items optionally dimmed; found across pages (NAV-21). |
| ED-07 | Toggle | Should | Collapsible children, also as a collapsible heading; state kept per device. |
| ED-08 | Quote | Must | Also the fallback for highlighted imported content without an equivalent. |
| ED-09 | Callout | Should | A box with a chosen symbol and any child blocks. |
| ED-10 | Divider | Should | A horizontal rule between blocks. |
| ED-11 | Code block | Must | Monospaced; whitespace and line endings preserved exactly; language selectable; copy in one action. |
| ED-12 | Syntax highlighting | Should | For common programming and markup languages, computed locally. |
| ED-13 | Simple table | Must | Rich text in cells; insert, delete and move rows and columns; optional header row and column. |
| ED-14 | Table comfort | Should | Column widths, cell background, sort by column, convert to and from a collection (DB-01). |
| ED-15 | Columns | Should | Blocks side by side with adjustable widths; stacked in narrow windows. |
| ED-16 | Math | Should | Block and inline formulas in a common typesetting syntax; the source stays editable. |
| ED-17 | Basic formatting | Must | Bold, italic, underline, strikethrough, inline code, in any combination. |
| ED-18 | Text and highlight colour | Should | From a small named palette that stays readable in dark mode. |
| ED-19 | Superscript and subscript | Could | For formulas, footnote marks and units. |
| ED-20 | Font per text range | Could | Typeface and size per range; otherwise the page style applies. |
| ED-21 | Paragraph alignment | Could | Left, centre, right. |
| ED-22 | Hyperlinks | Must | Set, edit and remove links; typed or pasted URLs are recognised. |
| ED-23 | Page link | Must | Inserted through a search menu; always shows the current title; the target is resolved by ID. |
| ED-24 | Block link | Should | Opening it jumps to the block and briefly highlights it. |
| ED-25 | Dates | Should | Today or a chosen date as an inline element, with natural-language input (“tomorrow”, “next Friday”). |
| ED-26 | Insert menu | Must | A keyboard-driven, filterable menu of all block and inline types, opened by a trigger character or the context menu. |
| ED-27 | Markdown shortcuts | Should | Conversion while typing (headings, lists, to-dos, quotes, code; bold, italic, code); can be turned off. |
| ED-28 | Block handle | Must | Drag to move; also the entry point to block actions (delete, duplicate, convert, colour …). |
| ED-29 | Convert block type | Must | Keeps text, formatting and children; works for several selected blocks. |
| ED-30 | Nesting | Must | Any block can have children; indent and outdent by keyboard and by dragging. |
| ED-31 | Move blocks by keyboard | Should | The selected block or group with its children moves up or down. |
| ED-32 | Duplicate block | Should | A copy right below the original, with new IDs. |
| ED-33 | Synced block | Could | The same content in several places; edits apply everywhere; the origin is recognisable. |
| ED-34 | Table of contents | Could | Built and updated from the page's headings; a click jumps to the heading. |
| ED-35 | Page icon and cover | Should | An emoji or image as icon, shown in the tree, links and search; optionally a cover image. |
| ED-36 | Spell checking | Should | Through the system dictionaries, several languages, off per page and for code. |
| ED-37 | Formatting toolbar | Should | Appears on a text selection: formatting, link, colour, convert. |
| ED-38 | Margin notes | Could | Personal annotations on a text range, with a list of all open notes. |
| ED-39 | Inline task with due date | Could | Optional reminder as a local system notification. |
| ED-40 | Read-only pages | Could | A page can be protected against accidental changes and unlocked any time. |

### Pages and navigation (NAV)

| ID | Feature | Prio | Description |
|---|---|---|---|
| NAV-01 | Page tree | Must | Pages contain subpages to any depth; every page has exactly one parent (a page or the workspace). |
| NAV-02 | Sidebar | Must | The tree; can be hidden and resized; keeps what is expanded and reveals the current page. |
| NAV-03 | Sections | Should | Named top-level areas with colour and symbol, each can be shown or hidden. |
| NAV-04 | Tabbed view of a section | Could | The subareas of a section as tabs, with the pages of the chosen one beside them. |
| NAV-05 | Page list with preview | Should | Pages of an area with an excerpt; manual, title, created or modified order. |
| NAV-06 | Favourites | Should | Pinned pages in their own order. |
| NAV-07 | Recently visited and edited | Should | Chronological lists, also in the quick switcher. |
| NAV-08 | Back and forward | Must | History like a browser, including jumps within a page. |
| NAV-09 | Quick switcher | Must | Open a page by fuzzy title search; results ready before the next keystroke (PF-02). |
| NAV-10 | Breadcrumbs | Should | The path of the current page; every part is clickable. |
| NAV-11 | Create pages | Must | At the top level, as a subpage, at a given place, and from a page link (ED-23). |
| NAV-12 | Move pages | Must | By dragging in the tree or through a searchable dialog; links stay valid. |
| NAV-13 | Rename pages | Must | In the title or the tree; all links show the new title at once. |
| NAV-14 | Duplicate pages | Should | Optionally with subpages; links inside the copy point to the copied pages. |
| NAV-15 | Delete pages | Must | Moves the page and its subpages to the trash (OFF-04); undoable. |
| NAV-16 | Backlinks | Should | All pages and blocks linking here, with context; unlinked mentions as suggestions. |
| NAV-17 | Outline | Should | The headings of the page as a jump list in the margin, marking the current position. |
| NAV-18 | Tabs | Should | Several pages in tabs of one window, restored after a restart. |
| NAV-19 | Separate window | Could | A page in a window of its own. |
| NAV-20 | Paragraph markers | Should | Built-in and custom markers with symbols on paragraphs; several per paragraph. |
| NAV-21 | Marker overview | Should | All marked places and open to-dos across pages, grouped by marker, page or date; to-dos can be ticked there. |
| NAV-22 | Page tags | Should | Tags on whole pages, also outside collections; filter and overview per tag. |
| NAV-23 | Deep links | Should | Every page and block has an address in the app's URL scheme that opens it from outside. |
| NAV-24 | Quick capture | Should | A system-wide action that adds a note to an inbox, even with the app in the background. |
| NAV-25 | Several workspaces | Should | Separate data sets (for example private and work), each in its own location, switched quickly. |
| NAV-26 | Link graph | Could | A filterable graph of the links between pages. |
| NAV-27 | Archive | Could | Hide a page from the tree and the default search without deleting it. |

### Collections and views (DB)

| ID | Feature | Prio | Description |
|---|---|---|---|
| DB-01 | Collection | Must | A set of pages (records) sharing a property schema; can be a page in the tree. |
| DB-02 | Record is a page | Must | Every record has property values and full block content. |
| DB-03 | Inline collection | Should | A collection as a block inside a page. |
| DB-04 | Text property | Must | Short formatted text. |
| DB-05 | Number property | Must | Decimals, percent, currency; optional bar display. |
| DB-06 | Select property | Must | One coloured option; new options are created by typing. |
| DB-07 | Multi-select property | Must | Several options. |
| DB-08 | Status property | Should | Options in three fixed phases (not started, in progress, done); usable for progress. |
| DB-09 | Date property | Must | Optionally with time or as a range; the time zone is stored. |
| DB-10 | Checkbox property | Must | True or false. |
| DB-11 | URL, e-mail, phone | Should | Typed fields with the fitting action on click. |
| DB-12 | File property | Should | One or more attachments per record. |
| DB-13 | System properties | Must | Created and last modified; automatic and read-only. |
| DB-14 | Formula | Should | Computed from other properties with a function library; errors shown per row. |
| DB-15 | Relation | Should | Links records of two collections (or one with itself), one- or two-way. |
| DB-16 | Rollup | Could | Count, sum, min, max, average or a list over related records. |
| DB-17 | Auto number | Could | A unique sequential number with an optional prefix. |
| DB-18 | Table view | Must | Rows are records, columns are properties; inline editing; reorder, hide and resize columns. |
| DB-19 | Board view | Must | Cards grouped by a select or status property; dragging to another column changes the value. |
| DB-20 | List view | Should | A compact list with few properties. |
| DB-21 | Calendar view | Should | Records by a date property in month and week grids; dragging changes the date. |
| DB-22 | Gallery view | Should | Cards with a preview image from the content or a file property. |
| DB-23 | Timeline view | Could | Bars over ranges; dragging moves or extends them. |
| DB-24 | Chart view | Could | Bar, line or pie chart from a grouping. |
| DB-25 | Multiple views | Must | Any number of named views per collection, each with its own filters, sorts, groups and visible properties. |
| DB-26 | Filters | Must | Conditions per property type (contains, is empty, before or after a date, relative to today …), combined with AND. |
| DB-27 | Filter groups | Should | Nested AND/OR groups. |
| DB-28 | Sorting | Must | Multi-level by any property, or a manual order by dragging. |
| DB-29 | Grouping | Should | Group records in table and list views; groups collapse; empty groups can be hidden. |
| DB-30 | Column totals | Should | A footer with count, sum, average, percentage done and more. |
| DB-31 | Linked view | Should | A view of an existing collection elsewhere, with its own filters; the data stays in one place. |
| DB-32 | Open a record | Must | Beside the view or as a full page, with properties and content. |
| DB-33 | Schema management | Must | Create, rename, reorder, delete (restorable) and retype properties, with a preview of what a type change does to the values. |
| DB-34 | Bulk editing | Should | Set a property, move or delete several records as one undo step. |
| DB-35 | Search in a view | Should | A quick filter over titles and text fields of the current view. |
| DB-36 | Automations | Could | Simple local rules (when X is set, set Y or create a record). |

### Canvas (CV)

| ID | Feature | Prio | Description |
|---|---|---|---|
| CV-01 | Canvas page | Must | A page type with freely positioned content; same tree, search and links as other pages. |
| CV-02 | Text containers anywhere | Must | Clicking a free spot and typing creates a container holding blocks like a page. |
| CV-03 | Move and resize | Must | Drag elements; resize containers and images, optionally keeping the aspect ratio. |
| CV-04 | Media on the canvas | Must | Images, files and document pages (MED-05) as freely placed elements. |
| CV-05 | Growing surface | Must | The surface grows when content reaches the edge; scrolls both ways. |
| CV-06 | Zoom | Must | Continuous, with shortcuts for “fit all” and 100 %; zooms around the pointer or gesture centre. |
| CV-07 | Background | Should | Plain, ruled or squared with a chosen spacing; never selectable; optional in exports. |
| CV-08 | Stacking order | Should | Bring elements forward or backward. |
| CV-09 | Insert space | Should | Adds or removes space from a line and moves everything below or right of it. |
| CV-10 | Shapes | Should | Line, arrow, rectangle, ellipse with stroke width and colour. |
| CV-11 | Connectors | Could | Arrows attached to two elements that follow them. |
| CV-12 | Alignment aids | Could | Snapping to grid and neighbours, align and distribute; can be suspended. |
| CV-13 | Group and lock | Could | Locked elements cannot be moved by accident. |
| CV-14 | Convert page type | Should | Page to canvas and back (rules BH-CV-10 and BH-CV-11). |
| CV-15 | Print guides | Could | Paper-size boundaries for planning print and PDF. |

### Ink (INK)

| ID | Feature | Prio | Description |
|---|---|---|---|
| INK-01 | Freehand drawing | Must | With pen, mouse or touch on canvas pages; every stroke is a selectable object. |
| INK-02 | Pressure and tilt | Should | Influence the stroke width when the hardware provides them; raw values are stored. |
| INK-03 | Pen palette | Must | Several prepared pens with colour and width, quickly switched and adjustable. |
| INK-04 | Highlighter | Should | A translucent pen behind text and strokes. |
| INK-05 | Stroke eraser | Must | Removes whole strokes it touches. |
| INK-06 | Partial eraser | Should | Removes only the part it passes; the rest remains as separate strokes. |
| INK-07 | Lasso | Must | Select strokes and other elements freely, then move, scale, copy or delete them. |
| INK-08 | Change stroke properties | Should | Colour and width of selected strokes. |
| INK-09 | Pen-only mode | Should | With a pen active, fingers and palm do not draw; fingers scroll and zoom. |
| INK-10 | Pen eraser | Should | The eraser end or pen button erases without switching tools. |
| INK-11 | Handwriting to text | Should | Converts selected handwriting locally; the original stays until confirmed. |
| INK-12 | Searchable handwriting | Should | Background recognition fills the search index without changing strokes. |
| INK-13 | Shape recognition | Could | A rough line, circle or rectangle becomes a clean shape on request. |
| INK-14 | Ruler | Could | A guide for straight lines and measuring. |
| INK-15 | Ink over pages | Should | A drawing layer over a page; strokes are anchored to blocks and move with them. |
| INK-16 | Ink over documents | Should | Draw and mark on inserted document pages (MED-05) and images. |
| INK-17 | Drawing block | Should | An embedded drawing area with its own height inside a page. |
| INK-18 | Math from handwriting | Could | A handwritten formula becomes a math block (ED-16). |

### Media and attachments (MED)

| ID | Feature | Prio | Description |
|---|---|---|---|
| MED-01 | Images | Must | From a file, the clipboard or by dragging; resizable, with caption and alternative text. |
| MED-02 | File attachments | Must | Any file as a block with name, type and size; opens with the system's default app. |
| MED-03 | Byte-exact local storage | Must | Attachments are stored exactly, deduplicated by content, never re-encoded or shrunk. |
| MED-04 | Document preview | Should | Page through PDFs inline. |
| MED-05 | Document pages on the canvas | Should | A document as page images on a canvas, ready for ink (INK-16); the original stays attached. |
| MED-06 | Audio recording | Should | Record directly into a page, stored locally. |
| MED-07 | Notes with recording time | Could | Notes taken during a recording play it back from that moment. |
| MED-08 | Audio and video playback | Should | Embedded audio and video play inline. |
| MED-09 | Link preview card | Should | Title, description and image of a URL, fetched once if allowed (SET-10) and stored. |
| MED-10 | Web embeds | Could | External content in a sandboxed frame; a stored preview offline. |
| MED-11 | Text in images | Should | Recognised locally in the background; searchable and copyable. |
| MED-12 | Rotate and crop | Could | Non-destructive; the original is kept. |
| MED-13 | Attachment manager | Should | All attachments with size and usage; orphans cleaned up through the trash. |
| MED-14 | Export an attachment | Should | Reveal it in the file manager or save it elsewhere. |
| MED-15 | Linked external file | Could | A reference instead of a copy; a missing target is detected. |

### Search (SR)

| ID | Feature | Prio | Description |
|---|---|---|---|
| SR-01 | Full-text search | Must | Titles, blocks, tables, properties and canvas text of all pages; results while typing. |
| SR-02 | Find in page | Must | Highlights and steps through matches, also in collapsed and not yet rendered parts. |
| SR-03 | Ranking and context | Must | Title matches first, recently edited pages higher; each result with a highlighted excerpt and its path. |
| SR-04 | Normalisation | Must | Case- and accent-insensitive; umlauts and their spellings (ä/ae, ß/ss) match; prefixes match. |
| SR-05 | Stemming and typos | Should | Word stems (at least German and English) and tolerance for small typos. |
| SR-06 | Search operators | Should | Exact phrase, exclusion, title only. |
| SR-07 | Search filters | Should | By subtree, collection, page type, created and modified range. |
| SR-08 | Search in attachments | Should | Text of attached documents (PDF, word processing) is extracted and indexed locally. |
| SR-09 | Search in image text and handwriting | Should | Matches from MED-11 and INK-12, marked as such. |
| SR-10 | Search by marker | Should | All places with a given marker or tag. |
| SR-11 | Command palette | Should | Every action of the app can be found and run by name. |
| SR-12 | Saved searches | Could | Store a query with its filters and run it again. |
| SR-13 | Replace across pages | Could | With a preview of all changes; one undo step. |

### Templates (TPL)

| ID | Feature | Prio | Description |
|---|---|---|---|
| TPL-01 | Page templates | Should | Save any page as a template and create pages from it (content, type, background). |
| TPL-02 | Record templates | Should | Several per collection with preset properties and content; one is the default. |
| TPL-03 | Placeholders | Could | Variables (today's date, weekday, title pattern) replaced on creation. |
| TPL-04 | Scheduled creation | Could | Pages or records created from a template on a schedule; missed dates caught up. |
| TPL-05 | Daily note | Should | “Open today's note” creates it from a template in the journal when needed. |
| TPL-06 | Content button | Could | A block that inserts prepared content when clicked. |
| TPL-07 | Starter templates | Could | Shipped examples: task list, journal, meeting, reading list. |
| TPL-08 | Canvas templates | Could | Background, grid and prepared areas for canvas pages. |

### Import and export (IO)

| ID | Feature | Prio | Description |
|---|---|---|---|
| IO-01 | Import of Markdown/CSV export archives | Must | Page hierarchy, blocks, collections with properties, attachments and internal links (remapped to new IDs). |
| IO-02 | Import of HTML export archives | Should | A second path with more structure (columns, colours, callouts). |
| IO-03 | Import of notebook archives | Must | Notebook, section and page structure, formatted text, images and attachments. |
| IO-04 | Import through exchange formats | Should | Fallback through document, web archive or PDF exports of single pages or sections. |
| IO-05 | Import of Markdown folders | Should | Files and folders become pages; front matter becomes properties; wiki and relative links resolve. |
| IO-06 | CSV import | Must | Into a new or existing collection; type detection with preview and column mapping. |
| IO-07 | HTML import | Should | Files or folders, with the same conversion rules as pasting (BH-CP-03). |
| IO-08 | Word processing import | Should | Headings, lists, tables and images. |
| IO-09 | Note exchange format import | Could | The common XML exchange format of note apps. |
| IO-10 | Import report and quarantine | Must | Every import lands in its own area first, is undoable as a whole and reports what it could not convert. |
| IO-11 | Markdown export | Must | Page, subtree or everything; attachments as files, properties as front matter, links relative. |
| IO-12 | CSV export | Must | A collection or view; multiple values and relations in a documented notation. |
| IO-13 | HTML export | Should | Self-contained, readable offline, with navigation and embedded attachments. |
| IO-14 | PDF and print | Should | Page or subtree; canvases split into pages or as one large page. |
| IO-15 | Lossless full export | Must | A documented, versioned format (JSON with attachments in an archive) that re-imports identically. |
| IO-16 | Open canvas export | Should | Canvas pages to an open canvas format; drawings as vector and raster images. |
| IO-17 | Open ink export | Could | Strokes with pressure and time in an open ink format. |
| IO-18 | Word processing export | Could | For sharing with others. |
| IO-19 | Mirror export | Should | An optional, continuously updated Markdown folder beside the data, readable without the app. |
| IO-20 | Share target | Could | Content from browsers and other apps into the inbox through the system's share function. |

### Keyboard (KB)

Default shortcuts on macOS; Windows and Linux use Ctrl for ⌘ and Alt for ⌥.

| ID | Action | Shortcut |
|---|---|---|
| KB-01 | New page | ⌘N |
| KB-02 | Open a page (quick switcher, NAV-09) | ⌘O |
| KB-03 | Search everywhere (SR-01) | ⇧⌘F |
| KB-04 | Find in page (SR-02), next / previous match | ⌘F; ⌘G / ⇧⌘G |
| KB-05 | Replace in page | ⌥⌘F |
| KB-06 | Command palette (SR-11) | ⇧⌘P |
| KB-07 | Undo / redo | ⌘Z / ⇧⌘Z |
| KB-08 | Cut, copy, paste | ⌘X, ⌘C, ⌘V |
| KB-09 | Paste as plain text (BH-CP-09) | ⌥⇧⌘V |
| KB-10 | Select all, in two steps (BH-SEL-04) | ⌘A |
| KB-11 | Bold, italic, underline | ⌘B, ⌘I, ⌘U |
| KB-12 | Strikethrough | ⇧⌘X |
| KB-13 | Set or edit a link (ED-22) | ⌘K |
| KB-14 | Insert a page link (ED-23) | `[[` in the text |
| KB-15 | Heading 1–3 / paragraph | ⌥⌘1–3 / ⌥⌘0 |
| KB-16 | Bulleted list / numbered list / to-do | ⇧⌘8 / ⇧⌘7 / ⇧⌘9 |
| KB-17 | Tick a to-do | ⇧⌘↩ |
| KB-18 | Indent / outdent | Tab / ⇧Tab |
| KB-19 | Move block up / down (ED-31) | ⌃⌘↑ / ⌃⌘↓ |
| KB-20 | Duplicate block (ED-32) | ⌘D |
| KB-21 | From text to block selection (BH-SEL-03) | Esc |
| KB-22 | Show or hide the sidebar | ⌃⌘S |
| KB-23 | Back / forward (NAV-08) | ⌘[ / ⌘] |
| KB-24 | Zoom in, out, reset | ⌘+ / ⌘− / ⌘0 |
| KB-25 | Open, close and switch tabs | ⌘T / ⌘W / ⌃Tab |
| KB-26 | Settings | ⌘, |
| KB-27 | System-wide quick capture (NAV-24) | none by default; offered on first set-up |
| KB-28 | Canvas tools (select, pen, eraser, text, hand) | single keys without modifiers when no text field has focus; hold Space for the hand |
| KB-29 | Daily note (TPL-05) | ⇧⌘J |

The shortcuts the app actually uses, including later changes, are listed in the app under *Settings → Keyboard
shortcuts*.

### Settings (SET)

| ID | Feature | Prio | Description |
|---|---|---|---|
| SET-01 | Data location | Must | Any folder, movable later with an assistant; warnings for network drives and sync folders. |
| SET-02 | Light, dark, system | Should | The appearance can follow the system. |
| SET-03 | Interface and text size | Should | Separately for the interface and content; default page width. |
| SET-04 | Interface language | Should | At least English and German; translations as replaceable resources. |
| SET-05 | Spell-checking languages | Should | The languages to check (ED-36). |
| SET-06 | Backup settings | Must | Destination (also external drives), interval, number of versions kept, “back up now”, test restore. |
| SET-07 | Version retention | Should | Duration, density and size limit of the version history (OFF-03). |
| SET-08 | Custom shortcuts | Should | Any action can be bound; conflicts are detected; bindings exportable. |
| SET-09 | Pen settings | Should | Pen-only mode, pressure curve, smoothing, pen button. |
| SET-10 | Network and privacy | Must | No telemetry by default; every network access can be switched individually and is documented. |
| SET-11 | Default page type | Could | Page or canvas for new pages, per workspace. |
| SET-12 | Date and time | Should | Date and time formats, first day of the week. |
| SET-13 | Start-up | Could | Last page or start page, autostart, a menu bar or tray icon for quick capture. |

### Offline and data safety (OFF)

| ID | Feature | Prio | Description |
|---|---|---|---|
| OFF-01 | Fully local | Must | All content on your own device; fully usable without an account, sign-in or network. |
| OFF-02 | Crash-safe autosave | Must | Every change is saved transactionally without a save command; a crash or power loss loses at most the last seconds. |
| OFF-03 | Version history | Must | Earlier states per page with time; compare two states; restore a whole page or single blocks. |
| OFF-04 | Trash | Must | Deleted pages, collections, properties and attachments restorable to their place; retention adjustable. |
| OFF-05 | Automatic backups | Must | Regular full backups with rotation to a second location; restore through an assistant. |
| OFF-06 | Integrity check | Should | Checksums and structural checks; a repair mode isolates damaged parts instead of refusing the data. |
| OFF-07 | Protection against concurrent access | Must | A lock against two writing instances; detection of external sync services changing files. |
| OFF-08 | Device sync | Should | End-to-end encrypted sync between your own devices over replaceable transports (a folder, an own server). |
| OFF-09 | Conflict overview | Should | All automatically resolved conflicts with a comparison and one-click reversal. |
| OFF-10 | Password-protected areas | Should | Areas encrypted with their own password; locked after inactivity. |
| OFF-11 | Full encryption | Could | Optionally encrypt all data at rest. |
| OFF-12 | Status display | Must | Always visible: whether everything is saved, the last backup, later the sync state. |
| OFF-13 | Backup before migration | Must | An automatic backup before any change of the storage format; the way back is documented. |
| OFF-14 | Fast start | Must | Usable right after start (PF-01). |
| OFF-15 | Mark online content | Should | Content that needs the network shows a stored preview and a note offline. |
| OFF-16 | Readable in an emergency | Should | The data stays readable without the app (IO-19, documented storage format). |

## Non-goals

| ID | Non-goal | Reason |
|---|---|---|
| NZ-01 | Real-time collaboration of several people | Built for one person. Sync between one's own devices (OFF-08) still merges concurrent changes. |
| NZ-02 | Sharing, permissions, guests, mentions | Follows from NZ-01. |
| NZ-03 | Publishing as a website | The HTML export (IO-13) can be hosted instead. |
| NZ-04 | Mandatory account or vendor cloud | Contradicts local-first; an optional own sync service stays possible. |
| NZ-05 | Web and mobile versions at first | Desktop only; the data model and sync must not prevent mobile apps later. |
| NZ-06 | Built-in writing assistant and transcription | Not in the core; a later, optional extension running locally is conceivable. |
| NZ-07 | Forms, team wikis, administration | Organisation features without value for one person. |
| NZ-08 | Teaching and learning features | Out of the core. |
| NZ-09 | Integrations with online services | No network dependency; deep links (NAV-23) and file exports connect instead. |
| NZ-10 | Access to server interfaces of other products | Migration only through exports and local files the user creates. |
| NZ-11 | Copying the interface of other products | An own interaction design. |
| NZ-12 | Video recording, own screenshot tool, sending pages by e-mail | The system offers these; a screenshot can be pasted (BH-CP-06). |
| NZ-13 | A plugin interface in the first release | Possible later; until then the data model stays stable and documented. |

## Behaviour rules

Testable rules for how the app behaves. Time and size limits are targets on a reference device: an average laptop
about four years old with an SSD, measured from the user's input to the visible result.

**Test data sets** (generated reproducibly from a seed, `crates/notiz-core/examples/generate_testdata.rs`):
*small* – 200 pages, 5,000 blocks; *large* – 20,000 pages, 1,000,000 blocks, 50 collections, 20,000 attachments;
*large page* – one page with 10,000 blocks of mixed types and 300 images; *large canvas* – 50,000 strokes, 500 text
containers, 50 images; *large collection* – 100,000 records with 30 properties, among them 3 formulas and 2 relations.

“Content is preserved” means: after the action, the lossless export (IO-15) of everything not affected is
byte-identical to before. “One step” means: a single undo restores the state before the action completely.

### Drag and drop (BH-DND)

| ID | Rule |
|---|---|
| BH-DND-01 | A block dragged by its handle and dropped between two blocks lands exactly there and keeps its ID, content and children; it is moved, not copied; one step. |
| BH-DND-02 | While dragging, an insertion mark shows the target position and level; it always matches the result. |
| BH-DND-03 | A block dropped on the indented area below another block becomes its last child. |
| BH-DND-04 | A block dropped on the left or right edge of another forms columns; dragging the last block out of a column dissolves the columns without losing content. |
| BH-DND-05 | Several selected blocks move together, keep order and nesting; one step. |
| BH-DND-06 | A block dropped on a page in the sidebar moves to the end of that page. |
| BH-DND-07 | A page dropped on another page in the tree becomes its subpage; between two pages only the order changes. |
| BH-DND-08 | Dropping a page on itself or a descendant is shown as impossible and changes nothing. |
| BH-DND-09 | Files dragged from the file manager onto a page become one block each at the insertion point. |
| BH-DND-10 | Files dragged onto a canvas appear at the pointer; several are laid out side by side. |
| BH-DND-11 | Text or HTML dragged in from another app follows the paste rules. |
| BH-DND-12 | A card dragged to another board column takes that column's value. |
| BH-DND-13 | A record dragged to another day in the calendar changes only its date; time and duration stay. |
| BH-DND-14 | Escape or an invalid target ends dragging without any change. |
| BH-DND-15 | Reaching the edge while dragging scrolls, faster the closer the pointer is. |
| BH-DND-16 | An image or file block dragged out to the file manager creates a copy of the original file there. |

### Undo and redo (BH-UR)

| ID | Rule |
|---|---|
| BH-UR-01 | Every change (text, format, structure, property, canvas position, stroke, moving a page) can be undone. |
| BH-UR-02 | Continuous typing is one step; a pause of about a second, a cursor jump, switching between inserting and deleting, or a format change starts a new one. |
| BH-UR-03 | Undo applies to the history of the focused page; with the sidebar focused, to the structure history (creating, moving, deleting pages). |
| BH-UR-04 | After undo, cursor and selection are where the undone change was, and it is scrolled into view. |
| BH-UR-05 | A new change after undo discards the redo branch; the version history (OFF-03) still contains the discarded state. |
| BH-UR-06 | Switching pages and coming back leaves a page's undo history unchanged. |
| BH-UR-07 | Undoing a deletion restores the page with all subpages, attachments, IDs and backlinks at its old place. |
| BH-UR-08 | An automatic conversion (Markdown shortcut, link detection) is undone by the first undo, keeping the typed text. |
| BH-UR-09 | A paste, a bulk edit (DB-34) or a replace across pages (SR-13) is one step. |
| BH-UR-10 | Every finished stroke is one step; an eraser stroke between pen down and up is one step. |
| BH-UR-11 | Changes from another device never enter the local undo history; undo affects only this device's own changes, even with remote changes in between. |
| BH-UR-12 | Undoing an import removes everything it created and leaves existing content untouched. |

### Selection (BH-SEL)

| ID | Rule |
|---|---|
| BH-SEL-01 | A click places the cursor; a double click selects the word, a triple click the paragraph. |
| BH-SEL-02 | A text selection extended across a block boundary stays a text selection over several blocks. |
| BH-SEL-03 | Escape in text selects the current block; arrow keys then move the block selection. |
| BH-SEL-04 | Select all selects the block's text first, everything on the page on the second press. |
| BH-SEL-05 | With blocks selected, delete, cut, copy, duplicate, indent, convert and colour act on all of them. |
| BH-SEL-06 | Shift-click extends a block selection; Cmd/Ctrl-click toggles single blocks. |
| BH-SEL-07 | Typing replaces a text selection; with blocks selected, keys do not start new text, except Enter (edit) and Delete. |
| BH-SEL-08 | Dragging a rectangle from a free spot on a canvas selects all elements inside it. |
| BH-SEL-09 | The lasso selects strokes with at least 60 % of their points inside it, and other elements lying fully inside. |
| BH-SEL-10 | Dragging over table cells selects a rectangle of cells; delete clears them. |
| BH-SEL-11 | Selecting several records with Shift or Cmd/Ctrl offers the bulk actions. |
| BH-SEL-12 | Selection and cursor survive the window losing and regaining focus. |

### Copy and paste (BH-CP)

| ID | Rule |
|---|---|
| BH-CP-01 | Copying inside the app puts a lossless internal format, HTML and plain text on the clipboard. |
| BH-CP-02 | Pasting into other apps gives them structured HTML (headings, lists, tables, links) and plain text. |
| BH-CP-03 | HTML from a browser becomes the matching blocks (headings, paragraphs, nested lists, emphasis, links, tables, quotes, code, images); fonts, sizes, colours, spacing and layout containers are dropped; scripts, forms, frames and event attributes are removed. |
| BH-CP-04 | Relative links and image paths become absolute when the source address is known. |
| BH-CP-05 | Web images are downloaded in the background and stored as attachments if network access is allowed (SET-10), recording the original address; offline a placeholder keeps the address for later. |
| BH-CP-06 | A bitmap on the clipboard (a screenshot) becomes an image block at the cursor. |
| BH-CP-07 | Word processing content: heading styles become headings, lists lists, tables tables. |
| BH-CP-08 | A spreadsheet range or tab-separated text becomes a table (or records when pasted into a collection). |
| BH-CP-09 | Paste as plain text applies no formatting or conversion; every line becomes a paragraph. |
| BH-CP-10 | Multi-line plain text with unambiguous Markdown is converted. |
| BH-CP-11 | Pasting into a code block always inserts raw text with whitespace preserved. |
| BH-CP-12 | A single pasted URL becomes a link; over selected text the text becomes the link. |
| BH-CP-13 | Several blocks pasted into the middle of a paragraph merge their first and last blocks with the text around them. |
| BH-CP-14 | Files copied in the file manager are pasted as attachments, like dragging them in (BH-DND-09). |
| BH-CP-15 | Text or blocks pasted onto a canvas without an active container create a new container at the pointer. |
| BH-CP-16 | Cut is one step (copy and remove); attachments of cut blocks are not deleted while they can be restored from the trash. |
| BH-CP-17 | Very large pastes (more than 1 MB of text or 1,000 blocks) show progress and keep the app usable; the result is one step, and cancelling leaves no half state. |
| BH-CP-18 | External resources referenced by pasted content (images, fonts, tracking pixels) are never loaded without permission. |

### Large pages and data sets (BH-BIG)

| ID | Rule |
|---|---|
| BH-BIG-01 | The *large page* shows its first screen within 300 ms and is usable. |
| BH-BIG-02 | Typing in the *large page* shows each character within 50 ms (95th percentile). |
| BH-BIG-03 | Scrolling the *large page* stays fluid (at least 50 frames per second). |
| BH-BIG-04 | Find in a large page also finds matches in parts not yet rendered or collapsed. |
| BH-BIG-05 | Changing one block of a large page writes only the change; the write size does not grow with the page. |
| BH-BIG-06 | Beyond a threshold (20,000 blocks or 1 GB of attachments) a subtle hint offers to split the page; there is no hard limit and never a storage error because of size. |
| BH-BIG-07 | The table view of the *large collection* is usable within 1 s; filtering or sorting by a simple property takes at most 500 ms, by formulas or rollups at most 2 s with progress and cancellation. |
| BH-BIG-08 | Zooming and panning the *large canvas* stays fluid. |
| BH-BIG-09 | Large images and documents load as previews first, the original on demand. |
| BH-BIG-10 | Operations longer than 100 ms (import, export, indexing, bulk changes) run in the background with progress, can be cancelled, and editing stays possible meanwhile. |
| BH-BIG-11 | When rendering falls behind, no input is lost and its order is kept. |
| BH-BIG-12 | The fully expanded tree of the *large* data set scrolls fluidly. |

### Focus and cursor (BH-FOC)

| ID | Rule |
|---|---|
| BH-FOC-01 | A new page puts the cursor in the title; Enter moves it to the first block. |
| BH-FOC-02 | Enter at the end of a list or to-do block creates a block of the same type at the same level. |
| BH-FOC-03 | Enter in an empty list or to-do block outdents it, or turns it into a paragraph at the top level. |
| BH-FOC-04 | Backspace at the start of a special block (heading, list, quote …) first turns it into a paragraph; the next Backspace merges it with the previous block, the cursor at the seam. |
| BH-FOC-05 | Enter in the middle of a block splits it at the cursor; the second part keeps the type. |
| BH-FOC-06 | Arrow up or down across a block boundary keeps the horizontal cursor position. |
| BH-FOC-07 | Cursor and scroll position are restored when returning to a page, also after a restart. |
| BH-FOC-08 | At start the app opens the last active page with cursor and scroll position, unless configured otherwise. |
| BH-FOC-09 | Opening a block link scrolls to the block, highlights it briefly and puts the cursor there. |
| BH-FOC-10 | Closing a menu, dialog or search returns focus to where it was. |
| BH-FOC-11 | Tab indents a list block, Shift+Tab outdents; in tables Tab moves to the next cell. |
| BH-FOC-12 | Background changes to the open page (sync, templates, automations) keep the cursor at its logical position and do not shift the visible part. |
| BH-FOC-13 | Input method composition (dead keys, East Asian scripts, dictation) is never interrupted by autosave or other events. |
| BH-FOC-14 | Everything is reachable by keyboard, focus is always visible, and screen readers get the role and name of every control. |

### Autosave (BH-SAVE)

| ID | Rule |
|---|---|
| BH-SAVE-01 | Every change is durably on disk within 1 s, without a save command. |
| BH-SAVE-02 | Saving never blocks input or rendering. |
| BH-SAVE-03 | If the device fails while saving (power loss, killed process), the stored state is the last complete one, never a mix. |
| BH-SAVE-04 | The status shows unsaved changes, and “saved” only when everything is saved. |
| BH-SAVE-05 | If saving fails (disk full, permissions, drive gone), every change stays in memory and in an emergency journal in a second place; a clear message that does not disappear by itself names cause and remedy, and the app retries automatically. |
| BH-SAVE-06 | On a normal quit the app waits until everything is saved (about 5 s, then it asks); it never quits with unsaved changes without asking. |
| BH-SAVE-07 | After a crash the app recovers changes from the journal automatically and reports what was recovered. |
| BH-SAVE-08 | Editing creates version points automatically: after a pause of about 5 minutes, at least every 30 minutes of active editing, and always before risky actions (import, bulk change, property type change, sync merge, format migration). |
| BH-SAVE-09 | External changes to the data files while the app runs are detected; they are never silently overwritten, but merged or both kept. |
| BH-SAVE-10 | A second instance trying to write the same data is refused or opened read-only, with a note about the running instance. |
| BH-SAVE-11 | An automatic backup is a consistent snapshot; editing continues while it runs. |

### Offline and conflicts (BH-OFF)

| ID | Rule |
|---|---|
| BH-OFF-01 | Without a network everything works except the explicitly network-dependent features. |
| BH-OFF-02 | The app never asks for a sign-in and never checks a license over the network before showing content. |
| BH-OFF-03 | Network content shown offline displays the last stored preview with an offline note. |
| BH-OFF-04 | The same text changed independently on two devices contains both changes after sync. |
| BH-OFF-05 | The same single value (a select property, the position of a canvas element) changed differently on two devices resolves deterministically (the later change by logical clock); the other value stays visible in the conflict overview (OFF-09) and the version history. |
| BH-OFF-06 | A page deleted on one device and edited on another is kept (editing wins over deleting). |
| BH-OFF-07 | A block moved on one device and edited on another is at the new place with the new content. |
| BH-OFF-08 | Moves on two devices that would create a cycle in the tree are resolved deterministically; both devices show the same result and no page is lost or unreachable. |
| BH-OFF-09 | Drawing on the same canvas on two devices keeps all strokes of both. |
| BH-OFF-10 | After all changes are exchanged, all devices show byte-identical content. |
| BH-OFF-11 | Device clocks that differ, even by days, change neither convergence nor the result. |
| BH-OFF-12 | An older version finding data in a newer format opens it read-only at most and changes nothing. |
| BH-OFF-13 | A merge that changes content being edited on screen follows BH-FOC-12, and a version point is created first (BH-SAVE-08). |
| BH-OFF-14 | If a sync transport transfers only part of the data or breaks off, the local data stays complete and valid, and the sync later resumes at the right place. |

### Canvas (BH-CV)

| ID | Rule |
|---|---|
| BH-CV-01 | Clicking a free spot and typing creates a text container whose top-left corner is at the click. |
| BH-CV-02 | A container grows downwards while typing; its width grows up to a maximum or the width set by hand, then text wraps. |
| BH-CV-03 | A container left empty is removed, without an undo step of its own. |
| BH-CV-04 | Dragged elements follow the pointer and snap when alignment aids are on (CV-12). |
| BH-CV-05 | Elements moved or created beyond the edge enlarge the surface. |
| BH-CV-06 | Zooming keeps the point under the pointer or gesture centre fixed; text stays sharp. |
| BH-CV-07 | Overlapping elements are drawn in stacking order; a click selects the topmost, a repeated click with a modifier the one below. |
| BH-CV-08 | Inserting space at a horizontal line moves everything below it. |
| BH-CV-09 | Printing or exporting a canvas to PDF splits it into pages of the chosen paper size. |
| BH-CV-10 | A page converted to a canvas puts all blocks into one container at the top left. |
| BH-CV-11 | A canvas converted to a page arranges elements in reading order (rows top to bottom, then left to right). |
| BH-CV-12 | Elements copied from a canvas into a page are inserted in reading order (as BH-CV-11). |
| BH-CV-13 | The background is never selected or moved; spacing changes do not move content. |
| BH-CV-14 | Holding Space (without text focus) or a two-finger swipe moves the view, not the content. |
| BH-CV-15 | Locked elements can neither be moved nor rectangle-selected until unlocked. |

### Ink (BH-INK)

| ID | Rule |
|---|---|
| BH-INK-01 | A stroke appears without perceptible delay (within 20 ms to the first point). |
| BH-INK-02 | Pressure changes the stroke width; the mouse draws an even stroke. |
| BH-INK-03 | In pen-only mode fingers and palm do not draw; two fingers scroll and zoom. |
| BH-INK-04 | The stroke eraser removes whole strokes, the partial eraser only the part it passes. |
| BH-INK-05 | The eraser end or pen button erases without changing the selected tool. |
| BH-INK-06 | Highlighter strokes lie behind text and normal strokes; overlapping strokes of the same colour do not darken each other. |
| BH-INK-07 | Moving, scaling or rotating a lasso selection keeps the strokes' relative positions; one step. |
| BH-INK-08 | Strokes drawn over text on a page belong to the block below and move with it; when the block is deleted they go to the trash with it. |
| BH-INK-09 | Handwriting is recognised locally in the background and indexed for search without changing the strokes. |
| BH-INK-10 | With shape recognition on, holding at the end of a stroke replaces it with the recognised shape; undoable. |
| BH-INK-11 | A hovering pen shows the size and colour of its tip; the mouse draws only when a drawing tool is selected. |
| BH-INK-12 | Strokes on an inserted document page belong to that page and move with it. |
| BH-INK-13 | Exported strokes look the same as in the app: same shape, width, colour and order. |

## Quality requirements

### Data safety (DS)

| ID | Requirement |
|---|---|
| DS-01 | Transactional saving without a save command: every change durable within 1 s; write-ahead log; atomic replacement of attachment files. |
| DS-02 | An emergency journal in a second place when the main storage cannot be written (disk full, drive gone), with a clear message. |
| DS-03 | Three lines of protection active by default: deep undo, version history without time limits, trash. |
| DS-04 | Automatic, rotating backups to a second location, with a regular automatic test restore. |
| DS-05 | A version point before every risky action (import, bulk change, property type change, merge, format migration). |
| DS-06 | Editing wins over deleting in conflicts; automatic resolution never removes content without a version entry. |
| DS-07 | Protection against other writers: a lock against double instances; warnings for sync folders and network drives; detection of external changes. |
| DS-08 | Integrity checks: checksums of attachments and structural checks of the database; damaged parts are reported and isolated. |
| DS-09 | Derived data is disposable: index, previews and backlinks can always be rebuilt; losing them never affects content. |
| DS-10 | Unknown fields and block types from newer versions or imports are preserved unchanged when saving. |
| DS-11 | Format migrations only with a prior backup and a documented way back; older versions open newer data read-only at most. |
| DS-12 | Imports never go straight into the data: quarantine, report, undo as a whole. |
| DS-13 | Attachments are deleted only when nothing refers to them any more (no page, version, trash entry or template). |
| DS-14 | An honest status: “all saved” appears only when it is true; backup and (later) sync state are visible. |
| DS-15 | No protection without a way out: a clear warning before password loss for protected areas. |

### Performance (PF)

| ID | Requirement |
|---|---|
| PF-01 | Fast start: the last page visible and editable within 1 s after a cold start and 300 ms after a warm start, independent of the data size. |
| PF-02 | Quick switcher results within 50 ms after every keystroke in the *large* data set. |
| PF-03 | Full-text search: first results within 100 ms, the complete list within 500 ms in the *large* data set; typing never delayed. |
| PF-04 | Search quality for German: umlauts, ß, accents, case, prefixes; later stems and typos. |
| PF-05 | Handwriting and image text searchable within minutes, with progress. |
| PF-06 | Typing latency within 50 ms (95th percentile) even in large pages; pen latency within 20 ms to the first point. |
| PF-07 | Frugal resources: idle memory with the *large* data set below a fixed limit; no background load without a reason. |
| PF-08 | A performance budget in the build: regressions in start, typing, search or memory fail the build. |

### Sync (SY)

| ID | Requirement |
|---|---|
| SY-01 | Merge instead of conflict copies: text merges character by character, structure through tree operations. |
| SY-02 | Ink merges as a set of strokes; both devices keep their strokes. |
| SY-03 | A conflict overview with a comparison and one-click reversal of every automatic decision. |
| SY-04 | Convergence as a test criterion: random operations on simulated devices in random delivery order give the same data everywhere. |
| SY-05 | Robust against clock errors and interruptions: logical clocks, resumable transfer; partial transfers never harm local data. |
| SY-06 | A freely chosen, end-to-end encrypted transport (a shared folder, an own server); no vendor service required. |
| SY-07 | Large content decoupled: text and structure first, attachments later and resumable; large pages never sync “half”. |
| SY-08 | Remote changes never disturb writing: cursor and scroll position stay; undo affects only one's own changes. |
