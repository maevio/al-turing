# Templates

Design from M16-1, extended up to M16-9; basis for the tasks M16-2 to M16-9. Requirements: TPL-01…TPL-08, KB-29, DS-13,
BH-FOC-12 ([REQUIREMENTS.md](REQUIREMENTS.md)). Decision: D-108.

## 1. In short

- A **page template** is a page with the flag `template: true`. It lives in the workspace document like any page and
  has a content document of its own, but does **not** appear in the page tree, search, backlinks, the marker overview or
  “recently edited”. It is edited with the usual editor or canvas.
- Because it is a page, it reaches backups, versions, the lossless export and later sync between devices without extra
  work.
- **Applying** copies the content into a new page: new block IDs, placeholders replaced, no lasting link. Later changes
  to the template do not change pages created from it.
- The **daily note** is a page with the flag `dailyNote: "YYYY-MM-DD"`; “Today's note” opens it or creates it from the
  chosen template.
- **Record templates** are record documents with the flag `template`. The core keeps them in a table of their own,
  `record_template`, so no list of records shows them; the default template of a collection lives in the collection's
  document (§7, D-109).

## 2. Where things live

```
Workspace document
  pages[<id>] = { …like any page…, template: true,              // page template (TPL-01)
                  parentId: null, kind: "flow" | "canvas" }
  pages[<id>] = { …like any page…, dailyNote: "2027-11-15" }    // daily note (TPL-05)
  pages[<id>] = { …like any page…, scheduled: "<template>/2027-11-16" } // created by a schedule (TPL-04)
  schedules[<template ID>] = { repeat, weekdays, monthDay, target, …, from, lastDone }  // §11
  meta        = { …, dailyTemplate: <template ID>,              // template for daily notes (missing: empty page)
                     journalPage: <page ID> }                   // where new daily notes go

Content document of a page template: like any block page or canvas (ARCHITECTURE §3.2)

Collection document (TPL-02, §7)
  meta.defaultTemplate: <template ID>                           // default for “New record” (missing: empty)
Record template: a record document with record.template = true
  Core: a row in record_template instead of record, values in record_value as for any record
```

Why templates live in the same `pages` map and not in a list of their own:

- Editor, canvas, title, icon, versions and trash already work with pages; a separate list would have to connect all of
  that a second time.
- The lossless export writes every page of the map with all its fields ([EXPORT_FORMAT.md](EXPORT_FORMAT.md)), so
  templates too; an import restores them as templates. A separate list would need a new export format.
- The attachment clean-up checks all documents (D-67): images of a template count as used (DS-13).

What the flag costs: wherever pages are shown as a tree or as search results, templates must stay out. That happens in
exactly two places:

1. **UI:** `buildTree` and everything built on it (tree, favourites, page link menu) leaves templates out; the template
   overview reads them separately.
2. **Core:** the `page` projection does not take templates. They thus stay out of search, backlinks, markers, “recently
   edited” and the Markdown export; the indexer leaves documents without a page in the projection out of the index anyway
   (`indexer.rs`).

An older app version does not know the flag and shows templates as ordinary pages at the top of the tree – nothing is
lost.

## 3. Page templates (TPL-01)

- **Saving:** “Save as template” in the menu of a page (page tree) creates a template with a copy of title, icon and
  content. Subpages are not included.
- **Kinds:** block pages and canvases. Not collections: their records are pages of their own, and copying their schema
  with new IDs is only worth it once there is a need; record templates cover recurring entries (§7).
- **Overview** “Templates” (a view of its own, like calendar and markers): all templates with open (edit), “New page
  from it”, rename, delete (trash) and the choice of the template for daily notes; plus a short list of the
  placeholders.
- **New page from a template:** in the overview, through “New page from template …” in the menu of a page (as a
  subpage), and beside “New page” in the sidebar.
- **Editing:** the template opens like a page, with a band above it “Template – changes only affect new pages” and “New
  page from it”.
- **Deleting** sets the trash flag; the template appears in the trash marked “Template”, and restoring brings it back to
  the templates.

## 4. Applying

The copy happens at the level of the Yjs documents, without an editor (fast and lossless for every block type):

- **Block page:** all blocks are cloned (`Y.XmlElement.clone`), every block ID (`blockContainer.id`) is created anew.
  Paragraph markers (`blockMarkers`) move along with the new IDs, as they are.
- **Canvas:** elements (without deleted ones), their points and the blocks of the text containers are taken over. The
  element IDs stay: they are valid only within one canvas, and the elements refer to each other by them (groups,
  arrows, containers). Block IDs in text containers are created anew.
- **Placeholders** are replaced in title and text (§5).
- **Order (data safety):** first the new content document is written and confirmed by Rust, then the page appears in
  the tree. If something fails, at most an invisible document remains (documents are never deleted), never half a page.
- Links to other pages stay as they are. A link to a paragraph of the template itself keeps pointing to the template
  (rare; link it anew).
- Undo: the new page moves to the trash in one step (like “New page”).

## 5. Placeholders (TPL-03)

In the title and text of a template; double curly braces, case-insensitive, English and German names:

| Placeholder | Result (English / German) |
|---|---|
| `{{date}}` / `{{datum}}` | Nov 15, 2027 / 15.11.2027 |
| `{{weekday}}` / `{{wochentag}}` | Monday / Montag |
| `{{time}}` / `{{uhrzeit}}` | 2:30 PM / 14:30 |
| `{{week}}` / `{{woche}}` | 46 (calendar week according to ISO 8601) |
| `{{year}}` / `{{jahr}}` | 2027 |

- Language: the interface language at the time of creation; dates follow the chosen date format (SET-12).
- Unknown placeholders stay as they are (visible, nothing is lost).
- A placeholder is replaced when it sits in one run of equally formatted text; the formatting stays.
- **Title pattern:** the template's title becomes the title of the new page, with placeholders replaced, for example
  “Meeting {{date}}” → “Meeting Nov 15, 2027”.
- All placeholders of a new page refer to the same moment; spaces inside the braces are allowed (`{{ date }}`).
- **Canvases:** replaced in text containers. Plain text elements of the drawing surface stay unchanged: the drawing
  surface computes their dimensions when writing, and a longer text without new dimensions would be cut off.
- Implementation: `features/templates/placeholders.ts`; the overview lists the placeholders with today's values.

## 6. Daily note (TPL-05, KB-29)

- “Today's note” as a shortcut in the sidebar and with ⇧⌘J / Ctrl+Shift+J (everywhere, also while writing).
- The app looks for the page with `dailyNote` = today's date (local time) that is not in the trash; if there are several
  (for example after a sync), the one with the smallest ID. Renaming and moving do not interfere.
- If it is missing, it is created from the template for daily notes (without a template: an empty page titled
  “{{weekday}}, {{date}}”) as the **first** subpage of the journal page (newest on top). The workspace remembers the
  journal page (`meta.journalPage`); if it is missing or in the trash, a new section “Journal” (book icon, D-95) is
  created at the top of the tree. It stays an ordinary page: it can be moved, renamed or dissolved.
- The template for daily notes is chosen in the template overview (“Template for daily notes”, `meta.dailyTemplate`);
  if it is in the trash, the empty page applies again. Journal and template use separate keys, so two devices can change
  them independently.
- Pressed twice in quick succession, still only one note is created (a running request is awaited).
- Older daily notes are found in the journal, in search and in the calendar.

## 7. Record templates (TPL-02)

A collection has any number of templates with a preset title, values, icon and content; one of them can be the default
for “New record” (D-109).

- **Storage:** a record template is a record document with `record.template = true`. The core projects it into the
  table `record_template` (migration 14) instead of `record`. Everything that lists records – views, counts, search,
  record links, calendar, backlinks, markers, CSV and Markdown export – reads `record` and thus leaves templates out
  without a special case. Their values live in `record_value` like those of any record, so the record page edits them
  without a path of its own. The lossless export and backups cover them as documents.
- **Editing:** the template opens like a record (side peek or full page) with the band “Record template – changes only
  affect new records” and “Create record from it”.
- **Creating:** the button “Templates” above the view lists the collection's templates: open, “New record from …”,
  trash, “New template” and the choice “Default for ‘New record’”. A record page has “Save as template”.
- **Copying:** the core copies icon and values of the source in one transaction (`copy_record`); the blocks arrive as a
  Yjs change from the UI (new block IDs, markers, placeholders as in §5, copy as in §4). The core accepts only changes to
  the blocks and their markers; it writes the record part itself.
- **Default template:** `meta.defaultTemplate` in the collection document, so it syncs with the collection. If it is in
  the trash or missing, an empty record is created; once it is back, it applies again. “New record” in table and board
  and a double click in the calendar use it; board and calendar then set the column or date as before.
- **Trash:** templates go to the trash like records (a flag, no deletion) and appear in the trash dialog marked
  “Template”, not in the view's trash.
- **Undo:** creating from a template, saving as a template and moving to the trash are steps of the collection's
  history; undo moves what was created into the trash.

## 8. Starter templates (TPL-07)

- Four bundled examples with own texts: **Task list** (Today, This week, Someday), **Daily note** (Focus, Notes,
  Review), **Meeting** (“Meeting {{date}}” with time, participants, agenda, notes, decisions and tasks) and **Reading
  list**.
- “Add starter template” in the overview creates the chosen example as an **ordinary template** (through
  `createTemplate`, the same storage path as “New template”): in the interface language, freely editable afterwards and
  independent of the example. Placeholders stay in the template and are replaced only when it is applied.
- The examples are lists of blocks with text keys in `features/templates/starters.ts`. The blocks are written without an
  editor in the editor's storage format (block group, block container with a new ID, heading level as a number, the
  checkbox as a boolean) – as the core does when importing.
- Nothing is created unasked: a new workspace starts without templates; the empty overview points to the starter
  templates.

## 9. Canvas templates and background (TPL-08, CV-07)

- Canvases are already templates through TPL-01, including prepared areas (frames, text containers, strokes). In
  addition every canvas has a **background**: empty, squared, ruled or dotted, with spacing narrow (16), medium (24) or
  wide (40 units); chosen through the button “Canvas background” at the top right of the canvas (D-110).
- Stored in the map `background` of the canvas document (`pattern`, `spacing`). So the copy from a template
  (`copyCanvas`) takes it along, restoring a version brings it back, and with sync (M15) all devices share it.
- The app draws it as a pattern behind the scene that follows panning and zoom; Excalidraw draws transparently for this.
  It is not an element: selection, lasso and eraser do not catch it, and a new spacing moves nothing (BH-CV-13). When
  zoomed far out, only every second (fourth …) line is drawn.
- Export: the lossless export takes it along with the document; the Markdown export has no surface. There is no image
  export of canvases; if one comes, the background will optionally be included (CV-07).

## 10. Content button (TPL-06)

- A block (type `contentButton`) with a button; a click inserts the content of a page template directly below it, with
  placeholders replaced at the time of the click (D-111). Inserted through the insert menu (“/” → “Content button”); a
  new button immediately asks for label and template, later through the gear beside it.
- Label and template are properties of the block (`label`, `templateId`). Without a label the button shows the
  template's title, without a template “Choose template …”. Only page templates are offered; canvases have no blocks.
- Inserting works as applying (§4): new block IDs, the blocks' markers come along. The editor inserts the blocks, so a
  click is **one** undo step; the button stays and can be used any number of times. A button inside the template itself
  is copied along but never triggered by itself.
- If the template is in the trash or no longer exists, a notice says so and nothing is inserted; an empty template
  reports itself likewise.
- Read-only (version preview) and in the reading view of very large pages (D-88) the button is only shown; a click in the
  reading view switches to the editor as everywhere. In text containers of a canvas it works without markers (those
  belong to whole pages).
- Export: Markdown has no button and leaves it out; the lossless export takes it along with the document; when copying
  into other programs the label stays as text.

## 11. Scheduled creation (TPL-04)

A template can have a **schedule**; pages or records are then created by themselves (D-112).

- **Setting up:** in the template overview “Schedule …” in the menu of a page template; for record templates the
  calendar button in the list “Templates” above the collection. Options: **daily**, **weekly** on any weekdays
  (preselected: today's) or **monthly** on one day (1–31; shorter months: their last day). For page templates also the
  place (“Create below”: a page of the tree or the top of the tree); records go into the collection of their template.
  The dialog names the next date; the overview shows the schedule beside the template.
- **When:** a date is due from the start of its day (local time). The app checks at start, after every change of a
  schedule, every minute and when the window becomes visible again (computer waking from sleep). A new schedule starts on
  the day it is set up; if today is a date, it is created right after saving.
- **Missed dates** (app closed) are caught up, oldest first; pages then stand with the newest on top. At most **31** per
  schedule at once, the newest; older ones are skipped, and the notice says so.
- **Placeholders** refer to the day of the date, not to the day of catching up; `{{time}}` is the time of creation.
- **Creating** works like “New page from it” or “New record from …” (§4, §7), but without opening the page and without a
  step in an undo list: the app created it, not the user. A notice names the number.
- **Avoiding duplicates:** the schedule records the last completed day (`lastDone`) only after the page or record is
  saved – a crash in between rather creates the date once more than losing it. Pages also carry the flag
  `scheduled: "<template>/YYYY-MM-DD"`; if a page with this flag exists (even in the trash), no second one is created.
  With sync (M15) the flag prevents duplicates once the other device has transferred its page; duplicates created before
  that are both kept (as with the daily note). For records the core writes the record part itself; a flag there comes
  with M15.
- **Pausing:** if the template (or the collection) is in the trash, the schedule pauses: its dates pass without anything
  being created, and after restoring it continues with the next date. If the place of a page template is no longer in
  the tree, new pages are created at the top of the tree. If a template is missing entirely, the schedule stays
  untouched.
- **Errors:** if creating fails, the day stays open; the notice names the error, and the app tries again at the next run.
  Other schedules keep running.
- **Storage:** the map `schedules` in the workspace document, one entry per template with fields of its own (`repeat`,
  `weekdays`, `monthDay`, `target`, `parentId` or `collectionId`, `from`, `lastDone`). Schedules thus reach backups, the
  lossless export (`workspaceMaps`) and later sync; two devices, one changing the schedule and one completing a day, keep
  both changes. `lastDone` never goes back.
- **Implementation:** `features/workspace/schedules.ts` (storage), `features/templates/schedule.ts` (due days, next
  date), `features/templates/scheduleRunner.ts` (flow), `app/ScheduleRunner.tsx` (trigger, connects page and record
  templates), `features/templates/ScheduleDialog.tsx`.
