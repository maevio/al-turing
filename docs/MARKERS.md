# Paragraph markers (M14-5, NAV-20, NAV-21, SR-10)

Design for M14-6 (implementation) and M14-7 (overview and search); decision D-99. Both are implemented; where the
implementation differs from this design, §4, the addendum to D-99 and D-100 say so (the overview also lists
checklists, “date” is the last edit of the page, archive format 4).

## 1. What a marker is

- **Definition** (valid in the whole workspace): ID, name, symbol, optionally **checkable**, order. Renaming applies
  everywhere, because paragraphs carry only the ID.
- **Assignment:** a paragraph (block) carries zero or more markers; for checkable ones each assignment records “done”
  and when.

## 2. Storage

| What | Where | Why |
|---|---|---|
| Definitions | Workspace document, `Y.Map("markerDefs")`: ID → `{name, symbol, checkable, sortKey, deletedAt}` | Like sections and favourites: travels with export, import and later sync; renaming happens in one place |
| Assignments | Page document, `Y.Map("blockMarkers")`: block ID → `Y.Map` marker → `{doneAt: number \| null}` | A structure of its own beside the content: independent of the editor library's schema (BlockNote files are never modified, updates stay simple); two devices can set different markers on the same paragraph without a conflict |

Rejected: an additional block property in the editor schema. It would travel along when copying (an advantage), but
requires redefining every built-in block type and couples the data to the library's schema (a risk with every update).
An unknown attribute on the block element would be removed again by the synchronisation between Yjs and the editor.

Consequences of the chosen solution:
- **Moving** a paragraph (dragging, Alt+arrow, “split page” within a page) keeps its markers, because the block ID stays.
  **Copy and paste** and duplicating create new IDs – the copy has no marker (as with comments in many programs).
  Splitting into a new page moves the assignments of the moved blocks along (M14-6).
- **Deleted paragraphs:** the assignment stays (a few bytes) and is not shown; undo therefore brings the paragraph back
  *with* its marker. No eager clean-up.
- **Undo:** setting and removing are steps of the page – `blockMarkers` is part of the page's undo scope
  (`UndoManager.addToScope`, Yjs).

## 3. Default set (own selection, symbols from Lucide, ISC)

Fixed IDs, so two devices that create the default set at the same time produce the same entries:

| ID | Name | Symbol | Checkable |
|---|---|---|---|
| `todo` | Task | `SquareCheck` | yes |
| `important` | Important | `Star` | no |
| `question` | Question | `CircleHelp` | no |
| `idea` | Idea | `Lightbulb` | no |
| `remember` | Remember | `Bookmark` | no |
| `later` | Later | `Clock` | no |
| `critical` | Critical | `TriangleAlert` | no |
| `quote` | Quote | `Quote` | no |

Own markers: a name, one of about twenty symbols, checkable yes or no; the ID is a random UUID (like the other IDs of
the UI). Deleting sets a flag (`deletedAt`); assignments stay and reappear after restoring. Colours: the calm option
tones as for sections (D-95), the symbol in the darker mix.

## 4. Interaction

- **Display:** small symbols before the first letter of the paragraph (a ProseMirror decoration, the same technique as
  find in page, `findPlugin.ts`); checkable ones as a box that can be clicked. *Implementation:* not in the column of the
  block handle – the handle and “+” live there (D-99 addendum).
- **Setting:** Cmd/Ctrl+J opens the picker at the current paragraph (or all selected ones): digits 1–9 toggle the first
  nine, arrows and Enter, Escape closes. Also in the block menu (“Marker …”). *Implementation:* filtering by typing and
  “New marker …” in the menu are left out for now; new markers are created under “Manage markers …”. Cmd/Ctrl+J was free
  (Cmd+1…9 may switch tabs later, Alt+digit types special characters on the Mac, Mod+Shift+7/8/9 and Mod+Alt+1–3 are
  taken by the editor library).
- **Ticking off:** a click on the box or in the overview (M14-7); Cmd/Ctrl+Enter in the paragraph toggles the first
  checkable marker.
- Screen readers: the symbols have names (“Important”), the box is a checkbox with a name.

## 5. Core and search (M14-7)

- The indexer reads `blockMarkers` together with the text of the blocks (like the link locations in `crdt_text`) and
  writes a projection `block_marker(page_id, block_id, marker_id, done_at, context, block_order)` (a new migration). Only
  assignments to blocks that exist end up there.
- **Overview (NAV-21):** an app view of its own, `view:markers` (like the calendar and the start page, also in tabs),
  grouped by marker, page or date; open tasks first; ticking off writes through the page document (the indexer
  follows); a click jumps to the paragraph (a focus request with `blockId`, as for backlinks).
- **Search (SR-10):** in the global search `#name` (or a chip) filters for paragraphs with this marker.

## 6. Export and import

- **Archive** (lossless): the Y documents contain everything.
- **Markdown:** at the end of the line ` #name` (lower case, spaces → `-`), done checkable ones as ` #name/done` (the
  suffix in the user's language); other programs read them as tags. The Markdown import does **not** read such endings back (too many false hits with real
  hashtags).

## 7. Tests (M14-6/7)

- Unit: definitions (fixed default set without duplicates when created concurrently), assigning, removing and ticking
  off, undo.
- Core: the projection follows changes, deleted blocks are missing, renaming changes no assignments; migration of the
  sample databases.
- End-to-end: setting by keyboard and menu, several per paragraph, ticking off, copying without markers, moving with
  markers, overview and jump.
