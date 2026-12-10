# Architecture

This document describes **how** al:turing is built. *What* it does is described in [REQUIREMENTS.md](REQUIREMENTS.md)
and the [roadmap](ROADMAP.md); *why* things were decided as they are is recorded in [DECISIONS.md](DECISIONS.md)
(references such as “D-08”).

In code the Rust core carries the neutral name `notiz-core` (*Notiz* is German for “note”).

## 1. Overview

```
┌──────────────────────────── App window (Tauri 2) ──────────────────────────────┐
│  Webview (React + TypeScript)                                                   │
│  ┌──────────┐ ┌──────────────┐ ┌────────────┐ ┌────────┐ ┌───────────────────┐ │
│  │Page tree │ │ Block editor │ │  Canvas    │ │ Search │ │ History / trash   │ │
│  │(sidebar) │ │ (BlockNote)  │ │(Excalidraw)│ │        │ │ Settings          │ │
│  └────┬─────┘ └──────┬───────┘ └─────┬──────┘ └───┬────┘ └─────────┬─────────┘ │
│       └──────── Yjs documents (in memory) ────────┘                │           │
│                 │ persistence queue (group commit)                 │           │
│                 ▼ binary updates            ▲ results (JSON)       │           │
├──────────────────── Tauri IPC (D-11) ──────────────────────────────────────────┤
│  Rust: src-tauri (thin shell: windows, menus, commands)                         │
│        └─► notiz-core (no Tauri, D-12)                                          │
│            writer thread │ read pool │ indexer │ backup │ attachments │ export  │
└──────────────────────────────────────┬─────────────────────────────────────────┘
                                       ▼
        <app data folder>/workspaces/<workspace-id>/
            workspace.sqlite (+ -wal, -shm)   attachments/   backups/   exports/
```

Principles:

1. **Local-first.** Everything works without a network. The app opens no connections unless the user switches on a
   feature that needs one.
2. **One source of truth.** CRDT documents are the truth; everything else is derived from them (D-08).
3. **Append, never overwrite.** Content changes are appended as new rows; deleting is a flag.
4. **One writer.** Exactly one Rust thread writes to the database, which keeps ordering and error handling simple.
5. **Confirmed means saved.** The UI shows “saved” only once the data is on the disk after `fullfsync` (D-09).

## 2. Modules

### UI (`src/`)

| Module | Responsibility | May import |
|---|---|---|
| `app/` | Frame: layout, error boundaries, global shortcuts, window state | everything |
| `core/ipc/` | **The only place that calls `invoke()`**; a typed function for every Rust command, one file per area (`documents`, `records`, `storage` …), all exported through `index.ts` | `@tauri-apps/api` |
| `core/persistence/` | Queue for Yjs updates, group commit, retries, save status | `core/ipc`, `yjs` |
| `core/ydoc/` | Loading and unloading the Yjs documents (workspace and open pages), life cycle | `core/*`, `yjs` |
| `features/workspace/` | Page tree logic on the workspace document (create, move, duplicate, trash, template schedules, the models of page tags and saved searches); in the UI only page titles, the favourite star, the duplicate action and the read-only badge | `core/*`, `features/markers`, `features/links` (deep links), `features/templates` (only `copy.ts`, D-133), `features/collections` (only `copyCollection.ts`, D-133), `i18n`, `ui` |
| `features/tags/` | Page tags (NAV-22, D-144): the row below a title, the tag picker, the tag overview | `features/workspace`, `i18n`, `ui` |
| `features/sidebar/` | The page tree UI with drag and drop and keyboard control; entry to search, trash, export and templates | `features/workspace`, `features/search`, `features/history`, `features/settings`, `features/templates`, `ui` |
| `features/editor/` | **The only place that imports BlockNote** (D-04); custom blocks, paste rules, find in page, printing (IO-14) | `core/*`, `features/workspace` (page links, focus, templates of the content button), `features/markers` (D-99), `features/search/fold` (same text folding), `features/history` (version preview), `features/import` (document import dialog, D-119), `features/tags` (tags in the page header), `i18n`, `ui` |
| `features/canvas/` | **The only place that imports Excalidraw** (D-05), through `import()`; text containers reuse the editor (D-81) | `core/*`, `features/editor`, `features/history`, `features/tags`, `features/workspace`, `i18n`, `ui` |
| `features/import/` | The running import in the status bar, undo on its page (D-83); reading documents (PDF, .docx, .html, .mht, .md, .enex) and the import selection ([IMPORT.md](IMPORT.md), D-117 to D-120) | `core/*`, `features/workspace`, `features/editor` (only `documentImport`, lazy), `i18n`, `ui` |
| `features/search/` | Quick switcher and full-text search (results come from Rust), `tag:` and the tag filter (D-144), saving and running saved searches (D-148) | `core/ipc`, `features/workspace`, `ui` |
| `features/history/` | Version history, trash, restoring | `core/*`, `features/workspace`, `ui` |
| `features/collections/` | Collections: schema in the collection document, records through the core's write API (D-69), record templates (D-109), status phases (`status.ts`), groups (`groups.ts`, `useGroupRows.ts`), column totals (`calculations.ts`), list and gallery views (D-135), URL, e-mail and phone values (`linkValues.ts`), search in a view (`viewSearch.ts`, D-137), relations (`RelationPicker.tsx`, `relationTargets.ts`, `twoWay.ts`, D-145) | `core/*`, `features/workspace`, `features/templates`, `features/editor` (record content through `PageView`), `features/calendar`, `features/markers`, `features/links`, `features/settings` (only `PictureTile`), `features/tags`, `i18n`, `ui` |
| `features/templates/` | Templates (D-108, [TEMPLATES.md](TEMPLATES.md)): save, apply (copying at the level of Yjs documents), placeholders, overview, daily note, starter templates, schedules (D-112) | `core/*`, `features/workspace`, `features/markers`, `features/canvas` (canvas document, without Excalidraw), `features/editor` (content button context, D-111), `i18n`, `ui` |
| `features/settings/` | Settings in categories (D-134): appearance, editor, sidebar, language and region, shortcuts, workspace and its location, backups, export and import, network | `core/*`, `features/workspace`, `ui` |
| `features/calculator/` | Calculator (D-113): pure modules (`expression`, `bases`, `ipv4`, `ipv6`, `units`) and one panel per tab; stores nothing in the workspace | `features/links` (copy), `i18n`, `ui` |
| `features/mail/` | Mail (D-115, [MAIL.md](MAIL.md)): the mail view with folders, list and reading pane, composing, accounts; data only through `core/ipc/mail.ts`, HTML only in a sandboxed frame | `core/ipc`, `features/enigma` (unlocking), `features/links` (confirmation before links), `i18n`, `ui` |
| `ui/` | Own base components and design tokens (colours, spacing) | Mantine, Lucide |
| `i18n/` | Translations `de.json`, `en.json` | – |

### Rust (`crates/notiz-core/`, `src-tauri/`)

| Module (notiz-core) | Responsibility |
|---|---|
| `db` | Opening the database, PRAGMAs, the writer thread (channel) and read connections, start-up checks |
| `migrations` | Numbered SQL migrations, each in a transaction, with a backup first |
| `update_log` | Appending updates, loading per document, state vectors |
| `snapshot` | Snapshots (compaction, automatic and named versions), listing and loading versions, retention |
| `versioner` | Background thread for automatic version points (pause, long editing, leaving a page, quitting) |
| `crdt_text` | Extracting text, titles and links from page documents with yrs |
| `projection` | Deriving the page list, backlinks and search index from the documents; able to rebuild everything |
| `search` | FTS5 queries, ranking, excerpts |
| `backup` | Online backup, verification, rotation, restore, second backup location |
| `attachments` | Content-addressed files (SHA-256), atomic writing, clean-up |
| `import` | Framework for imports from other applications and their sources (D-83) |
| `export` | Lossless export and import of a whole workspace, Markdown and HTML export ([EXPORT_FORMAT.md](EXPORT_FORMAT.md)) |
| `atomic` | Writing a file atomically (temp file → fsync → rename → fsync of the directory) |
| `workspace` | The open workspace as the only interface for the shell: start-up order and documents in `workspace.rs`, the other areas in submodules (`files`, `records`, `finding`, `transfer`, `versions`, `backups`, `outside`) |

`src-tauri/` contains only `main.rs`, `lib.rs` (builder, plugins, window events) and `commands/` – one thin function per
command that calls `notiz-core` and turns errors into understandable messages.

## 3. Data model

### 3.1 Terms

| Term | Meaning |
|---|---|
| **Workspace** | A folder with one database holding all pages. Several workspaces are possible (for example private and work). |
| **Document** | A CRDT document with its own ID. Kinds: `workspace` (exactly one), `page` (also records), `canvas`, `database` (schema and views of a collection). |
| **Page** | A node in the page tree with title, icon, kind (`flow` = block page, `canvas`, `database`) and a document of its own for the content. |
| **Collection, record** | A collection is a page of kind `database` with schema and views; a record is a page with property values, outside the page tree. Model, projections and write paths: [DATABASES.md](DATABASES.md) (D-69). |
| **Block** | A unit of content in a block page (paragraph, heading, list, to-do, code, image, table …), living in the page document. |
| **Attachment** | A file (image, PDF …) stored under its SHA-256 hash; blocks refer to it by hash. |
| **Link** | A reference from one page to another by page ID; backlinks are derived from links. |
| **Version** | A snapshot of a document at a point in time (automatic or named). |

IDs are **UUIDv7** (time-ordered and globally unique, as sync requires). Sync-relevant data never uses sequential
numbers.

### 3.2 Content of the CRDT documents

**Workspace document** (`Y.Doc`, kind `workspace`):

```
meta:   Y.Map  { schemaVersion: 1, name, createdAt }
pages:  Y.Map<pageId, Y.Map {
          parentId: string | null,     // null = top level
          sortKey: string,             // fractional index (order among siblings)
          title: string, icon: string | null,
          cover?: "attachment:<hash>", coverY?: number,   // cover image and crop 0–100 (ED-35, D-135)
          readOnly?: true,             // protected against changes of content and title (ED-40, D-144)
          archivedAt?: number,         // in the archive with its subpages, out of tree and search (NAV-27, D-144)
          kind: "flow" | "canvas" | "database",
          createdAt: number, updatedAt: number,
          trashedAt: number | null      // trash (a flag instead of deleting)
        }>
```

Further maps of the workspace document: `markerDefs` (paragraph markers, [MARKERS.md](MARKERS.md)), and for page tags
(NAV-22, D-144) `tagDefs` (tag ID → `Y.Map { name, color, createdAt, deletedAt? }`) and `pageTags`
(`"<pageId>:<tagId>"` → time of tagging, one entry per assignment, so concurrent tagging merges). Implemented in
`src/features/workspace/tags.ts`; the core reads them for the Markdown export and adds them for an import by the same
rules (`crates/notiz-core/src/tags.rs`). Saved searches (SR-12, D-148) live in `savedSearches` (search ID →
`Y.Map { name, query, place, kind, period, tag, archived, createdAt, deletedAt? }`), implemented in
`src/features/workspace/savedSearches.ts`.

Moving a page sets `parentId` and `sortKey`. Concurrent moves on two devices may later create a cycle or point to a
deleted parent; both are resolved deterministically when reading (`effectiveParents`): in a cycle the page with the
smallest ID moves to the top level, and so do orphans. Sort keys compare bytewise (never locale-dependent), ties by ID.
Covered by the property test DS-T12 (`src/features/workspace/tree.property.test.ts`); implemented in
`src/features/workspace/tree.ts`.

**Page document** (kind `page`): `Y.XmlFragment("document-store")` – the content managed by BlockNote and
y-prosemirror – plus `meta: Y.Map { schemaVersion }`. The page title lives in the workspace document, so the tree shows
without loading every page.

**Canvas document** (kind `canvas`, D-79): `elements: Y.Map<elementId, fields as JSON>` and
`points: Y.Map<elementId, { points, pressures }>`, a `Y.XmlFragment("container:<elementId>")` with the blocks of every
text container (D-81), and `background: Y.Map { pattern, spacing }` (D-110). Implemented in
`src/features/canvas/canvasDoc.ts`, `containerContent.ts` and `canvasBackground.ts`; read by the core in `canvas.rs`.

### 3.3 SQL schema (`crates/notiz-core/migrations/0001_init.sql`, tables are `STRICT`)

```sql
-- Administration
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  -- workspace_id, device_id, created_at (the schema version is PRAGMA user_version)

-- Source of truth
CREATE TABLE doc (
  id         TEXT PRIMARY KEY,                     -- UUIDv7
  kind       TEXT NOT NULL CHECK (kind IN ('workspace','page','canvas','database')),
  created_at INTEGER NOT NULL
);
CREATE TABLE doc_update (                           -- append only
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,     -- local order, never reused (migration 0002)
  doc_id     TEXT NOT NULL REFERENCES doc(id),
  data       BLOB NOT NULL,                         -- Yjs update, encoding v1
  device_id  TEXT NOT NULL,
  created_at INTEGER NOT NULL                       -- ms since 1970
);
CREATE INDEX doc_update_by_doc ON doc_update(doc_id, seq);
CREATE TABLE doc_snapshot (
  id           INTEGER PRIMARY KEY,
  doc_id       TEXT NOT NULL REFERENCES doc(id),
  upto_seq     INTEGER NOT NULL,                    -- contains all updates up to and including
  state        BLOB NOT NULL,                       -- complete state
  state_vector BLOB NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('compaction','auto','named','pre-restore','pre-migration')),
  label        TEXT,
  created_at   INTEGER NOT NULL
);

-- Projections (can be rebuilt at any time)
CREATE TABLE page (
  id TEXT PRIMARY KEY, parent_id TEXT, sort_key TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
  icon TEXT, kind TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, trashed_at INTEGER
);
CREATE VIRTUAL TABLE page_fts USING fts5(
  page_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TABLE page_link (src_page TEXT NOT NULL, dst_page TEXT NOT NULL, PRIMARY KEY (src_page, dst_page));
CREATE TABLE index_state (doc_id TEXT PRIMARY KEY, indexed_upto_seq INTEGER NOT NULL);

-- Attachments
CREATE TABLE attachment (
  hash TEXT PRIMARY KEY, size INTEGER NOT NULL, mime TEXT NOT NULL,
  original_name TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE attachment_ref (page_id TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (page_id, hash));
```

Later migrations add collections, records and their values, markers, recent activity, trigram search and more; each is
a numbered file in `crates/notiz-core/migrations/` and never changes once released.

## 4. Storage

### 4.1 Write path (autosave)

1. The user types → BlockNote changes the Yjs document → Yjs emits an update of a few bytes.
2. `core/persistence` queues the update **per document**. If no write is in flight it is sent at once; otherwise the
   waiting updates are merged with `Y.mergeUpdates` and sent after the confirmation (**group commit**, D-09). The
   result: low latency, and automatically fewer writes during fast typing.
3. Rust (`update_log`) appends the row to `doc_update` in **one transaction**, commits with `fullfsync` and answers “ok”.
4. Only now does the UI remove the updates from the queue. Status: “Saved” / “Saving …” / “Not saved – retrying …”
   (red, never silent).
5. The **indexer** (a background thread) notes changed documents and updates the search index, titles and backlinks
   one to two seconds after the last change (yrs extraction, D-10).

### 4.2 Read path

At start the workspace document is loaded: the newest snapshot plus later updates, merged in Rust with yrs and sent to
the UI as one binary block. Opening a page does the same for its document. Search and backlinks are SQL queries on the
projections over a read connection (WAL allows reading while writing).

### 4.3 Compaction

When a document has more than 500 updates or 1 MB since its last snapshot, the core writes a `compaction` snapshot in one
transaction. Updates covered by a snapshot **and** older than 7 days are deleted afterwards. Loading stays fast (spike S2:
a page with 300 blocks in 12–18 ms, 10,000 blocks in 72 ms).

## 5. Data safety (“never lose data”)

| Threat | Protection |
|---|---|
| App or webview crash | Confirmed updates are on disk (D-09). Unconfirmed ones wait in the queue for milliseconds only (group commit instead of debouncing). |
| Power loss | `synchronous=FULL` + `fullfsync` (macOS) – a real flush to the medium. |
| Closing the window, quitting | `CloseRequested` is intercepted: the queue is drained before the window closes. On an error: a dialog instead of a silent exit. |
| Write errors (disk full, permissions, drive gone) | Updates stay in the queue, a red notice, retries. Rust also writes every update it cannot store to an **emergency journal** in a second place (5.3). Tested with `PRAGMA max_page_count`. |
| External changes to the files while the app runs | Detected through the file identity and `PRAGMA data_version` before every write and every 2 s; a replaced file: own state saved, own WAL files set aside, reopened, merged through the CRDT (BH-SAVE-09, D-60). |
| Damaged database | `PRAGMA quick_check` at every start – in the background while the app opens; every write waits for the result (D-63). If start-up must write, the check comes first. When damaged: nothing is written to the file (journal), the workspace reopens restored from the last verified backup, everything still readable is taken over from the damaged file (D-64), and a notice appears. The damaged file is **never deleted** but moved to `recovered/`. A full `integrity_check` runs with every backup and on request in the settings, there including all attachments (D-128). |
| Database file gone (for example deleted by a sync service) | The newest valid backup is restored at start and reported – the app never silently starts with an empty workspace. |
| Broken index | Projections can be rebuilt completely at any time. |
| Accidental deletion | Trash (30 days, adjustable, at least 7). Permanent deletion only after confirmation. |
| Accidental overwriting | Version history per page (D-21). |
| A faulty app update | An automatic `pre-migration` backup before every schema migration; migrations run in a transaction; tests with sample databases of all earlier versions. |
| Two app instances | `tauri-plugin-single-instance` and the SQLite lock. |
| Database in a cloud folder | A warning (D-20). |
| Outdated format, lock-in | Full export as Markdown and JSON. |
| Half-written attachment | Atomic writing (temp file → fsync → rename → fsync of the directory); the name is the hash, and the content is verified when read. |

### 5.1 Backups

- **Automatic** every hour (if something changed) and when quitting: the SQLite online backup API into
  `backups/YYYY-MM-DD_HH-MM.sqlite`.
- **Verification** of every backup: first into a temporary file, then opened, `integrity_check`, number of documents
  and updates, SHA-256; only then renamed and entered into `backups/manifest.json` (written atomically). Only listed
  backups count. Backups are self-contained files (`journal_mode=DELETE`, no WAL file beside them).
- **Before every migration** of an existing database, a backup `…-pre-migration.sqlite` (OFF-13); these are never
  rotated.
- **Rotation** (grandfather-father-son): 24 hourly, 14 daily, 12 monthly, then one per year.
- **Second location** (setting): after each backup the newest verified backup and new attachments are copied to a
  chosen folder (external disk, NAS, cloud folder): `<location>/alturing-Backups/<workspace-id>/{backups,attachments}`,
  with the same rotation there (D-58).
- **Attachments** are immutable (the name is the hash) and are deleted only after 90 days without any reference from a
  page or a kept backup – and only after confirmation in the settings (D-67).
- **Restoring** in the UI: open a backup as a preview, then take it over; the current state is backed up first.

### 5.2 Version history (D-21, OFF-03, BH-SAVE-08)

- An automatic `auto` snapshot per page after 5 minutes without editing, at least every 30 minutes of active editing, and
  when leaving the page (only if it changed).
- A snapshot before risky operations: import, bulk change, property type change, sync merge, migration.
- Named versions (`named`) on request – never deleted automatically.
- Retention of `auto`: all for 7 days, hourly up to 30 days, daily up to a year, weekly after that.
- Restoring writes a `pre-restore` snapshot, then applies the old content as a new change.
- Implementation (D-55): the `versioner` thread in the core; the UI reports leaving a page (`version_point`, after its
  changes are saved). Restoring happens in the UI directly on the Yjs document (an exact copy of the old content as one
  change) after the core has saved the state before it.

### 5.3 Emergency journal (BH-SAVE-05, BH-SAVE-07)

- If writing to SQLite fails (disk full, permissions, lock, damage, writer thread stopped), Rust appends the update
  (document ID, device, time, bytes, SHA-256) to a journal file in a **second place** (by default
  `journal/<workspace-id>.journal` in the app's configuration folder, outside the workspace), with `fsync`.
  Implemented in `notiz-core::journal` (`save`, `replay`); a half-written last entry is detected and skipped.
- At the next start (or as soon as SQLite is writable again) journal entries are moved into `doc_update`. CRDT updates
  are idempotent, so applying one twice does no harm. The app reports what was recovered and only then empties the
  journal (atomically).
- If the journal fails too, the update stays in memory and the app offers to save the unsaved changes as a file;
  quitting is then only possible after a confirmation.

## 6. Ready for sync (prepared, not built yet)

What already ensures that sync can come later without a rebuild:

- Every content change is a CRDT update with a device (`device_id`) and a local order (`seq`).
- State vectors per document → two devices can exchange exactly the missing updates.
- Globally unique IDs (UUIDv7), deletion as a flag (`trashedAt`), attachments by hash.
- Projections are derived locally and never synced → no conflicts in SQL tables.
- The Rust core has no Tauri dependency → it can also run on a small sync server.

Possible transports (to be decided in milestone M15):

1. **Folder sync without a server:** every device writes its updates to its own append-only files in a shared folder
   (Syncthing, Nextcloud, iCloud Drive …); the other devices read them. No account, no server.
2. **A small self-hosted sync server** (Rust and yrs) over WebSocket.
3. Optional **end-to-end encryption** of updates before they leave the device.

## 7. Performance targets

Targets from PF-01 to PF-07; the *large* test data set has 20,000 pages ([REQUIREMENTS.md](REQUIREMENTS.md#behaviour-rules)).

| Measure | Target | Basis |
|---|---|---|
| Cold start until the last page is usable | < 1 s (warm start < 300 ms) | S1: 90 ms until rendered |
| Opening a page (≤ 2,000 blocks) | < 100 ms | S2: 18 ms loading at 2,000 blocks |
| Keystroke to screen (≤ 2,000 blocks) | < 16 ms | S2: 7 ms |
| Keystroke to durably saved | < 50 ms | S2/S3: about 4 ms per commit |
| Full-text search (10,000 pages) | < 50 ms (p95) | S3: ≤ 14 ms |
| Total memory (10,000 pages) | < 400 MB | S2: about 113 MB main process and webview |

The spikes S1 to S6 are described in [SPIKES.md](SPIKES.md).

## 8. Security

- A strict content security policy: only the app itself and Tauri IPC; no external scripts, fonts or images.
- Minimal Tauri capabilities; no shell plugin; file access only through Rust commands.
- Pasted HTML is cleaned by the editor schema; links open after a confirmation in the system's default application,
  `http`, `https`, `mailto` and `tel` only (D-42, D-137).
- No telemetry. Updates (later) are cryptographically signed ([RELEASE.md](RELEASE.md)).
- **Deep links** (`alturing://`, D-107): Rust only collects incoming links and hands them to the UI; they only open
  content, and switching the workspace needs a confirmation.
- **Password manager** (ENIGMA, M23): an encrypted vault in its own file `enigma/vault.enigma` in the workspace folder –
  not in the database, the search index, versions or exports. Argon2id and XChaCha20-Poly1305 from audited libraries;
  while unlocked, keys and entries live only in the Rust process, and the UI receives passwords one at a time on
  request. Threat model, file format and structure: [ENIGMA.md](ENIGMA.md).
- **Mail** (M26, D-115): IMAP and SMTP only over TLS with certificate verification by the system; credentials in the
  vault, mail encrypted in `mail/mail.sqlite`; HTML cleaned in the core and shown without scripts in a sandboxed frame,
  nothing loaded from outside. Threat model and structure: [MAIL.md](MAIL.md).

## 9. Design

Calm, flat planes with hairlines; a cobalt accent that can be changed (D-129); blue-black glass in dark mode; Lucide
icons; the save status always visible (details: [DESIGN.md](DESIGN.md), D-127, D-141). All colours and spacing are
tokens in `src/ui/tokens.ts` – no colour values in components; a chosen accent colour is computed by
`src/ui/accentColors.ts` from hue and saturation onto the lightness of the tokens. View settings of the device – accent,
transparency, sidebar width, its entries and their order (D-131), the outline beside pages (D-132), typeface, size and
width of page text and spell checking (`src/ui/editorText.ts`, D-134), the interface size (`src/ui/interfaceZoom.ts`),
the first day of the week (`src/ui/weekStart.ts`), date and time formats (`src/ui/dateFormat.ts`, D-137), changed
keyboard shortcuts (`src/ui/shortcutBindings.ts`, D-149) – are kept in `localStorage`; the workspace picture is kept in
its meta map. The interface size is applied by the webview itself (`applyInterfaceZoom` in `src/core/ipc`), not by CSS.
Mantine styles are loaded only by `main.tsx`; the editor brings only its own (D-134).

## 10. Repository layout

```
al-turing/
├── README.md, LICENSE, CHANGELOG.md, THIRD_PARTY_LICENSES.md, SECURITY.md, CONTRIBUTING.md
├── CLA.md, TRADEMARKS.md     contributor license agreement, rules for name and logo
├── .github/workflows/        ci.yml (lint and tests on three platforms), release.yml, windows-build.yml
├── .github/pull_request_template.md
├── docs/                     architecture, decisions, requirements, roadmap, testing, design, feature documents
├── package.json, tsconfig.json, vite.config.ts, biome.json, playwright.config.ts, index.html
├── src/                      UI
│   ├── main.tsx
│   ├── app/  core/{ipc,persistence,ydoc}/  features/{workspace,sidebar,editor,canvas,search,history,settings,enigma,calculator,mail,…}/
│   ├── ui/  i18n/  test/
├── Cargo.toml                Cargo workspace (crates/notiz-core, src-tauri)
├── deny.toml                 license and advisory rules for cargo-deny
├── crates/notiz-core/        Rust core without Tauri
│   ├── src/{db,migrations,update_log,snapshot,crdt_text,projection,search,backup,attachments,export,atomic}.rs
│   ├── src/enigma/           vault: crypto, format, model, store, session, generator, strength, totp, transfer
│   ├── src/mail/             mail: account, tls, imap, smtp, utf7, parse, sanitize, compose, cache, sync
│   ├── migrations/0001_init.sql …
│   └── tests/                integration tests (crashes, backup, migration, corruption)
├── src-tauri/                Tauri shell (tauri.conf.json, capabilities/, icons/, src/commands/)
├── e2e/                      Playwright tests
├── fixtures/                 sample workspaces per schema version (migration tests)
└── scripts/                  license checks, test data generator, benchmarks, release build
```

### Where to find what

| Files | Responsibility |
|---|---|
| `app/Layout.tsx`, `app/PageStack.tsx` | Sidebar, content and status bar; the last 8 pages stay loaded invisibly (undo history, D-48) |
| `app/HistoryButtons.tsx` | Back and forward and their shortcuts (D-44) |
| `app/SaveStatusIndicator.tsx`, `app/SaveProblemBanner.tsx` | Save status, last backup, persistent error notice, rescue file (D-45) |
| `features/workspace/useNavigation.ts`, `history.ts` | The open page, history, last opened page, focus requests |
| `features/editor/BlockEditor.tsx` | The only place that mounts BlockNote; assembles all extensions |
| `features/editor/schema.ts`, `PageRef.tsx` | Allowed block types (D-39), the page link element (D-42) |
| `features/editor/undoSteps.ts` | What one undo step is (D-43) |
| `features/editor/paste.ts`, `editorKeys.ts` | Paste rules, select all, plain text, splitting headings, strikethrough with ⇧⌘X, paragraph/heading/quote with Alt+Shift on Windows and Linux (D-134) |
| `ui/shortcutCatalog.ts`, `ui/shortcuts.ts`, `ui/useShortcutText.ts` | All shortcuts in one list: the window's keys (`useHotkeys`), the shortcuts in the command palette and tooltips, and the overview in the settings; notation per system (D-134) |
| `ui/shortcutBindings.ts`, `ui/shortcutRules.ts`, `ui/useWindowShortcuts.ts`, `features/settings/ShortcutDialog.tsx` | Changed shortcuts of the device (D-149): the keys every place reads, recording a key and its rules, conflicts, the file of shortcuts; the window's keys and the palette's commands register through `useWindowShortcuts` |
| `features/editor/nestOnDrop.ts` | Nesting by dragging, toolbar hidden while dragging (D-47) |
| `features/editor/blockActions.ts`, `BlockHandleMenu.tsx`, `splitPage.ts` | Block handle menu: convert, duplicate, delete, split (D-40, D-46) |
| `features/editor/attachments.ts`, `UploadPanel.tsx` | Images through the attachment store (D-41) |
| `features/editor/AttachmentBlock.tsx`, `notiz-core/src/opening.rs`, `src-tauri/src/commands/files.rs` | File block with name, type and size; opened with the system app through a read-only copy, never executing programs (D-65) |
| `features/editor/ImageBlock.tsx`, `notiz-core/src/previews.rs`, app address `bwfile://` (`commands/files.rs`) | Images loaded when visible and released again; previews of large photos in the cache (D-66) |
| `notiz-core/src/cleanup.rs`, `src-tauri/src/commands/cleanup.rs`, `features/settings/UnusedAttachments.tsx` | Finding unused attachments (states, versions, backups), deleting them after 90 days with confirmation; cache clean-up (D-67) |
| `attachments::Upload`, `src-tauri/src/commands/upload.rs`, `core/ipc` `putAttachmentInPieces` | Large attachments in 8 MB pieces with a running checksum, never the whole file in memory (D-68) |
| `notiz-core/src/collection.rs`, migration 0005, `src-tauri/src/commands/collections.rs`, `features/collections/` | Collections and records: write API (document and projection in one transaction), projections `record` and `collection_property` also through the indexer, schema management (D-69, D-70) |
| `features/editor/links.ts`, `SafeLinkToolbar.tsx`, `OpenLinkDialog.tsx` | Links only after a confirmation in the system browser (D-42) |
| `features/editor/viewState.ts`, `useViewState.ts`, `useHistoryKeys.ts` | Cursor and scroll position per page, undo outside the text |
| `features/editor/rescue.ts`, `largePage.ts`, `sampleContent.ts` | Rescue file, thresholds and notice for large pages, test content for measurements |
| `features/workspace/favorites.ts`, `FavoriteButton.tsx`, `features/sidebar/Favorites.tsx` | Favourites: a `favoriteKey` per page, the area above the tree, the star in the page header (D-90) |
| `features/workspace/tags.ts`, `features/tags/` (`PageTags`, `TagPicker`, `TagChip`, `TagsView`, `shownTag.ts`) | Page tags (NAV-22, D-144): definitions and assignments in the workspace document, the row below the title, the picker in the bar above a page, the overview as an app view; duplicates copy tags, deleting a page for good removes its assignments |
| `features/search/searchInput.ts` (`splitTags`), `tagQuery.ts`, `notiz-core/src/search_filter.rs` (`only_pages`, `except_pages`), `search.rs` (`listing`) | Tags in the search (D-144): `tag:`/`-tag:` are taken out of the input, the tags turn into the pages carrying them, the core narrows to those (a record counts where its collection stands); tags without words list their pages, the last changed first |
| `notiz-core/src/tags.rs`, `export/files.rs` (`with_tags`), `import/front_matter.rs`, `features/import/documents/frontMatter.ts` | Tags in Markdown (D-144): front matter above a page in the Markdown export; the archive import and the file import read it back, the `.enex` import takes the tags of a note |
| `features/workspace/useProtection.tsx`, `features/editor/pageLock.ts`, `features/workspace/tree.ts` (`setReadOnly`) | Read-only pages (ED-40, D-144): the badge and the temporary opening of the view, the editor's read-only switch with a filter for changes that do not come from the document, the canvas in view mode |
| `features/archive/` (`ArchiveDialog`, `ArchivedBar`, `useArchivePage`, `archiveRequest.ts`), `features/workspace/tree.ts` (`setArchived`, `archiveOwners`, `withoutArchived`), `features/search/searchFilter.ts` (`archivedLeftOut`) | Archive (NAV-27, D-144): `archivedAt` on the archived page; the workspace context keeps the whole tree (`visibleIds`), the tree as shown (`roots`, `treeIds`) and the archive (`archived`, `archiveOwners`); the list at the foot of the sidebar, the band above an archived page, the pages left out of the search unless included |
| `features/editor/scriptStyles.ts`, `OwnFormattingToolbar.tsx`, `features/import/documents/cleanHtml.ts`, `notiz-core/src/export/markdown.rs`, `import/markdown.rs` (`html_mark`) | Superscript and subscript (ED-19, D-144): two text styles of the editor's schema; their buttons after strikethrough in the library's formatting toolbar, one taking the other's place; `<sup>`, `<sub>` and `vertical-align` in pasted and imported HTML; in Markdown `<sup>` and `<sub>` out and, with `<u>`, back in |
| `features/editor/print/` (`PrintHost`, `PrintSheet`), `features/editor/staticBlocks.tsx`, `features/workspace/printRequest.ts` | Print and PDF (IO-14, D-144): requests from the sidebar, the command palette and ⌘P; the print sheet beside the app's root, drawn with the read view's renderer; the print layout in `@media print`; on macOS `window.print()` through the webview permission `core:webview:allow-print` |
| `features/workspace/duplicate.ts`, `useDuplicatePage.ts`, `features/templates/copy.ts` (`Retarget`), `features/collections/copyCollection.ts`, `notiz-core/src/collection.rs` (`copy_records_into`) | Duplicating pages (NAV-14, D-133): first all documents (for collections the core copies the records at the same time), then the contents saved one by one, finally all entries in one transaction into the tree; links inside the copy point to the copies, also to copied records |
| `notiz-core/src/ics/` (`reader`, `expand`, `zones`), `notiz-core/src/calendar_sources.rs`, `src-tauri/src/commands/calendars.rs` | Calendar files (M19-5, D-93): own ICS reader, recurrence (`rrule`), time zones (`chrono-tz`, Windows names); copies in the data folder, sources in the device settings |
| `features/templates/` (`copy.ts`, `templateActions.ts`, `placeholders.ts`, `dailyNote.ts`, `starters.ts`, `TemplatesView.tsx`, `TemplatePicker.tsx`, `TemplateBar.tsx`), `notiz-core/src/projection.rs` | Page templates (D-108): copies at the level of Yjs documents with new block IDs, the overview as an app view, “page from template”, a band above an open template, placeholders (TPL-03), daily note with journal (TPL-05), starter templates (TPL-07); the `page` projection leaves templates out |
| `notiz-core/src/collection.rs` (`create_template`, `copy_record`), migration 0014, `features/collections/` (`recordTemplates.ts`, `RecordTemplatesMenu.tsx`, band in `RecordPage.tsx`) | Record templates (D-109): projection `record_template` instead of `record`, icon and values copied in the core with blocks from the UI, default template `meta.defaultTemplate` in the collection document |
| `features/workspace/areas.ts`, `features/sidebar/AreaDialog.tsx`, `AreaTile.tsx`, `TreeRow.tsx` | Sections (D-95): top-level pages with colour and symbol, the dialog to create and change them, hiding per device; the tree row and its menu |
| `features/workspace/tabs.ts`, `useNavigation.ts`, `app/TabBar.tsx` | Tabs (D-96): a history per tab, opening in a new tab, keys, dragging, remembered per device |
| `notiz-core/src/markers.rs`, migration 0013, `crdt_text.rs` (`markers`), `features/markers/MarkersView.tsx`, `overviewModel.ts`, `tickOff.ts`, `features/search/markerSearch.ts` | Marker overview (M14-7, D-100): projection `block_marker` (markers and checklists per block, maintained by the indexer), the overview grouped by marker, page or date, ticking off in the page document, `#name` in the global search; Markdown export ` #name` ([MARKERS.md](MARKERS.md)) |
| `features/markers/` (`markers.ts`, `MarkerIcon`, `MarkerManager`), `features/editor/markerPlugin.tsx`, `MarkerMenu.tsx`, `markerTarget.ts` | Paragraph markers (M14-6, D-99): model in plain Yjs (definitions in the workspace, assignments per page), symbols as ProseMirror decorations before the text, a menu on Cmd/Ctrl+J and in the block menu, Cmd/Ctrl+Enter ticks off; changes are undo steps of the page |
| `notiz-core/src/search.rs` (`trigram_query`, `marks`), migration 0012 `page_trigram` | Substring search (D-98): a trigram index without its own text, matches after the whole-word matches |
| `notiz-core/src/recent.rs`, migration 0011, `features/workspace/recentPages.ts`, `features/sidebar/Recent.tsx` | Recently visited (per device) and edited (`page_activity`, maintained by the indexer) – sidebar, quick switcher, start page (D-97) |
| `app/NativeUndoGuard.tsx` | Catches unhandled Cmd/Ctrl+Z so the webview's built-in undo never touches (hidden) pages (D-94) |
| `app/DesktopWindow.tsx`, `app/windowInput.ts`, `src-tauri/tauri.windows.conf.json` | The window on each system (D-146): shown once the app has drawn (hidden at start on Windows), browser keys and the webview's own menu held back, mouse side buttons for back and forward; Windows uses the system's overlay scroll bars |
| `app/HomeView.tsx`, `app/DateCard.tsx`, `app/homeParts.ts`, `app/greeting.ts` | The start page (D-127, D-141): greeting, date card, quick access, recently used, upcoming, favourites |
| `notiz-core/src/calendar.rs`, `features/calendar/` (`CalendarView`, `CollectionCalendar`, `MonthView`, `WeekView`, `ListView`, `useEventMoves`, `calendarModel`, `useUpcoming`, `UpcomingList`) | Calendar (D-93): date values of all collections in a range from `record_value`, own events as a collection, month, week and list views, the calendar as a collection view (DB-21), moving by dragging and Alt+arrow |
| `notiz-core/src/backlinks.rs`, `features/links/Backlinks.tsx`, `features/editor/linkMention.ts` | Backlinks and mentions below every page from the link index; “link” writes into the other page's document (D-89) |
| `features/editor/PageContent.tsx`, `ReadView.tsx`, `readModel.ts` | Very large pages (D-88): a virtualised reader (HTML of the editor library, app components for page links, images, files, content buttons), switching to the editor at the clicked place |
| `features/editor/ContentButtonBlock.tsx`, `contentButton.ts`, `insertTemplate.ts`, `features/templates/TemplateContentProvider.tsx` | Content button (TPL-06, D-111): a block with label and template; the content arrives through `TemplateContentContext` and is inserted as one undo step |
| `features/editor/CodeBlock.ts`, `codeLanguages.ts`, `codeHighlighter.ts` | Syntax highlighting (ED-12, D-134): a code block with its own language choice (unknown names are kept); names and aliases of 34 languages; Shiki with its own colour scheme from `codeInks`, the regex engine compiled for older WebKit, loaded on demand, each grammar separately |
| `features/settings/picture.ts`, `PictureTile.tsx`, `PicturePicker.tsx`, `shrinkImage.ts`, `emoji.ts`, `emojiData.json` (`scripts/emoji-data.mjs`) | Pictures of workspaces and profiles (D-129, D-136, D-141): one value for letter, symbol, `emoji:…` or image (`attachment:…` in the workspace, `data:image/…` in the profile); own images scaled to 256 × 256 in the app; emoji search in English and German, loaded on demand; without a picture the workspace shows the app logo |
| `features/editor/MathBlock.tsx`, `Formula.tsx`, `mathRender.ts`, `notiz-core/src/export/markdown.rs`, `import/markdown.rs`, `crdt_text.rs` | Math (ED-16, D-135): block `math` and inline content `inlineMath` with the LaTeX source; KaTeX loaded on demand; Markdown `$$…$$` and `$…$` |
| `features/editor/DateChip.tsx`, `dayWords.ts`, `ui/dateFormat.ts`, `notiz-core/src/crdt_text.rs`, `export/markdown.rs` | Inline dates (ED-25, D-137): inline content `date` with the day in `day` (“2027-12-24”); days from words (English and German) in the insert menu; search finds a date in any notation (`search.rs`, `day_forms`); Markdown as ISO, HTML as `<time>`. Device date and time formats (SET-12): every display of days and times goes through `ui/dateFormat.ts` |
| `notiz-core/src/collection/summary.rs`, command `summarize_column`, `features/collections/` (`calculations.ts`, `CalculationRow.tsx`, `useColumnSummaries.ts`) | Column totals (DB-30, D-135): one query per column over the whole view (filters apply, the trash does not) on the projections |
| `features/editor/PageCover.tsx`, `usePictureUrl.ts`, `features/workspace/tree.ts` (`setCover`), `notiz-core/src/collection.rs` (`set_cover`), migration 0016 | Cover images (ED-35, D-135): a band above the page with crop, dragging and a slider; pages keep it in the tree (`cover`, `coverY`), records in their `record` map through the core |
| `features/collections/` (`ListView.tsx`, `GalleryView.tsx`, `CardValue.tsx`, `TableGroupRows.tsx`), `notiz-core/src/crdt_text.rs` (`first_image`), `indexer.rs`, migration 0015 | List and gallery (DB-20, DB-22, D-135): the gallery in pages of 60 cards; a card's image is the first stored image of the content, kept by the indexer as a hash in `record.preview` |
| `notiz-core/src/collection/links.rs`, `collection/values.rs` (`valueLinks`), migration 0017, `features/collections/` (`RelationPicker.tsx`, `relationTargets.ts`, `twoWay.ts`, `CardValue.tsx`) | Relations between records (DB-15, D-145): links only in the owning record's document, projection `record_link` for both directions, rows carry the linked records with title; filters on them; writing from the interface keeps links to records it cannot show; the reverse property of a two-way relation writes into the owning records' documents in one transaction; copies keep their links (`copy_records_into`, `copyCollection.ts`), exports write titles |
| `features/editor/CalloutBlock.tsx`, `core/ydoc/pageFormat.ts` (`CALLOUT_KINDS`), `notiz-core/src/export/markdown.rs`, `import/markdown.rs` | Callouts (ED-09, D-134): block `callout` with its kind and child blocks; Markdown alerts `> [!WARNING]` in export and import |
| `features/workspace/schedules.ts`, `features/templates/schedule.ts`, `scheduleRunner.ts`, `ScheduleDialog.tsx`, `app/ScheduleRunner.tsx` | Scheduled creation (TPL-04, D-112): schedules per template in the workspace document, due and missed dates, creating pages and records at start, after changes and when the day changes |
| `src-tauri/src/external.rs` | Allowed link schemes, navigation lock of the webview |
| `notiz-core/src/indexer.rs` | Background thread for the search index: about 1 s after changes, catches up at start (D-49) |
| `features/search/QuickSwitcher.tsx`, `switcherRanking.ts`, `fold.ts` | Quick switcher (Cmd/Ctrl+O): fuzzy title search in the UI (D-51) |
| `features/search/GlobalSearch.tsx`, `charRanges.ts`, `searchInput.ts`, `editor/findInPage.ts` | Global search (Shift+Cmd/Ctrl+F): results from Rust, jump to the match in the page (D-52); `searchInput.ts` reads phrases, `-` and `title:` by the same rules as the core (D-137) |
| `features/editor/FindBar.tsx`, `findPlugin.ts`, `findKeys.ts` | Find in page (Cmd/Ctrl+F): matches as decorations, next and previous, collapsed blocks opened (D-53) |
| `notiz-core/src/search.rs` | Search queries: safe FTS5, prefix while typing, `-word` excludes, `title:` searches titles only (D-137), titles before content, trash excluded, path, excerpt with marks (D-50) |
| `notiz-core/src/search_filter.rs`, `features/search/SearchFilters.tsx`, `searchFilter.ts`, `features/workspace/searchChoice.ts` | Search filters (D-137): below a page, kind, range of modification or creation; a tag (D-144) |
| `features/workspace/savedSearches.ts`, `features/search/SaveSearchForm.tsx`, `GlobalSearch.tsx` (`runSavedSearch`), `features/sidebar/SavedSearches.tsx`, `features/search/CommandPalette.tsx` | Saved searches (SR-12, D-148): input and filters under a name in the workspace document; saved from the search dialog, run from the sidebar, the empty search dialog and the command palette; renaming and deleting (a flag) from the sidebar; a place that is gone counts as everywhere |
| `notiz-core/src/versioner.rs`, `snapshot.rs` | Versions: automatic after a 5-minute pause, at least every 30 minutes, when leaving and quitting; named; “before restore” (D-55) |
| `features/history/VersionHistory.tsx`, `restore.ts`, `editor/VersionPreview.tsx` | Version dialog, restoring as a new change, read-only preview (D-55) |
| `features/history/compare.ts`, `CompareView.tsx`, `blockRestore.ts` | Comparing two states block by block (matched by block IDs, word differences), restoring single blocks (D-62) |
| `notiz-core/src/export.rs`, `export/content.rs` | Lossless export as a deterministic ZIP and import into an empty workspace, all or nothing (D-56) |
| `notiz-core/src/export/markdown.rs`, `export/files.rs` | Markdown export: folders follow the tree, readable file names, relative page links, images as files (D-57) |
| `notiz-core/src/export/html.rs`, `export/site.rs`, `features/settings/dataActions.tsx` | HTML export (IO-13, D-147): the layout of the Markdown export (`files::plan`) as a site with `index.html`, the path and sub-pages on every page, collections as tables; content escaped, only harmless links, no scripts |
| `notiz-core/src/settings.rs`, `location.rs`, `relocate.rs` | Device settings, reading a chosen preferences file such as the keyboard shortcuts (D-149), detection of risky locations, moving a closed workspace with verification (D-58) |
| `src-tauri/src/commands/storage.rs` | Commands for the data location and backups, automatic backups on a timer, second location (D-58) |
| `features/settings/SettingsDialog.tsx` and its sections | The settings dialog (Cmd/Ctrl+,) with categories on the left (D-134); Escape in a dialog opened from it closes only that one (`ui/useEscapeInTopDialog.ts`) |
| `src-tauri/src/commands/workspaces.rs`, `features/settings/WorkspaceSwitcher.tsx`, `switching.ts`, `useWelcome.ts`, `app/WelcomeView.tsx` | Several workspaces (create, open, switch) and the welcome view at first start (D-59) |
| `notiz-core/src/profile.rs`, `src-tauri/src/commands/profiles.rs`, `features/settings/profiles.ts`, `ProfileDialog.tsx`, `ProfilesSection.tsx` | Profiles (D-136): the people of a device with name, picture and their own workspaces in the device settings |
| `core/startup.ts` | Start-up measurements (OFF-14), read by the `startup` self-test (D-59) |
| `notiz-core/src/watch.rs`, `Workspace::reopen_after_replacement`/`merge_from`, `src-tauri/src/commands/outside.rs`, `app/OutsideChangeBanner.tsx` | Detecting external changes to the database, merging both states after a replacement, notice (D-60) |
| `notiz-core/src/integrity.rs`, `Workspace::reopen_after_damage`, `src-tauri/src/commands/integrity.rs`, `app/StartupNoticeBanner.tsx` | Background integrity check with a write lock, recovery after damage, notice after start (D-63) |
| `notiz-core/src/inventory.rs`, `Workspace::check_inventory`, `settings/InventoryCheck.tsx` | Checking the data on request: the full database and every attachment against its checksum, a report instead of a repair (D-128) |
| `notiz-core/src/salvage.rs`, `update_log::merge_into` | Merging the readable documents of a damaged database after recovery (D-64) |
| `notiz-core/src/crdt_text.rs`, `search_text.rs` | Reading text and page links from page documents; normalisation ä/ae, ß/ss (D-10) |

**Dependency on BlockNote internals.** Some extensions read names from BlockNote's document structure
(`blockContainer`, CSS classes such as `.bn-block-content`, `.bn-formatting-toolbar`, the data type `blocknote/html`).
After a BlockNote update run the tests in `src/features/editor` and `e2e/web/editor-*.spec.ts` first (risk R-21 in
[RISKS.md](RISKS.md)).
