# Roadmap

Milestones and tasks, ordered by dependencies. Each task follows the workflow in [DEVELOPMENT.md](DEVELOPMENT.md)
(plan → implement → test → lint → document → commit). References: feature IDs (`ED-…`, `NAV-…`, `OFF-…`) and behaviour
rules (`BH-…`) from [REQUIREMENTS.md](REQUIREMENTS.md), decisions `D-…` from [DECISIONS.md](DECISIONS.md), data-safety
tests `DS-T…` from [TESTING.md](TESTING.md). “Checklist n” means item n of the manual checklist in TESTING.md §7, which
needs the built app.

**Goals**
- **v0.1 “MVP”** = M0–M5: page tree, block editor, autosave in SQLite, search – plus all data-safety musts.
- **v1.0** = M6–M10: the remaining must-have features (media, databases, canvas and pen, import of Markdown/CSV
  archives). Unlike in the requirements, the import of notebook archives (IO-03) is a “could” (D-25).
- **After v1.0:** trademark and legal review before distribution, signing and updates, large pages, links, sync.

---

## M0 – Foundation
- [x] **M0-1 Project scaffold:** Tauri 2, React, TypeScript and Vite; Cargo workspace with `crates/notiz-core` and
  `src-tauri` (D-12); Biome, Vitest, rustfmt and clippy; strict CSP; app name and bundle ID in one place (D-16);
  proprietary license (`UNLICENSED`, `private`, `publish = false`, D-27; replaced by GPL-3.0-only in M39-5, D-143).
- [x] **M0-2 Automated license check:** `deny.toml` (licenses and advisories), `scripts/check-licenses.mjs` (allow list
  D-15), `npm run check:licenses`, `npm run licenses:report`.
- [x] **M0-3 CI for three platforms:** `.github/workflows/ci.yml` with lint, tests and licenses on macOS, Windows and
  Linux; workflow files validated against their schema (D-31).
- [x] **M0-4 UI shell, design tokens, i18n:** sidebar | content | status bar, `src/ui/tokens.ts`, Mantine theme,
  light and dark from the system, `de`/`en` with `t()` and a test for equal keys.
- [x] **M0-5 Fake backend and Playwright:** `src/test/fake-backend.ts` over `mockIPC`, Chromium and WebKit,
  `npm run e2e:web`.

## M1 – Storage core (Rust, without UI)
- [x] **M1-1 Database and migrations:** PRAGMAs (D-09), numbered migrations in one transaction each, `meta` with
  workspace, device and schema version; DS-T09.
- [x] **M1-2 Writer thread and update log:** `db::Writer`, `update_log::append` (several updates per transaction) and
  `load_state`, UUIDv7.
- [x] **M1-3 Crash and convergence tests:** a child process killed with SIGKILL over 50 rounds, proptest for update
  orders (DS-T01, DS-T11).
- [x] **M1-4 Snapshots and compaction:** thresholds of 500 updates or 1 MB, retention rules (D-21); DS-T02.
- [x] **M1-5 Atomic writes and attachment store:** temp file → fsync/F_FULLFSYNC → rename → directory fsync;
  content-addressed attachments (SHA-256), byte-exact and deduplicated (MED-03); DS-T04.
- [x] **M1-6 Backups:** online backup API, verification, `manifest.json`, rotation (24/14/12/1), restore with a backup of
  the current state (OFF-05, BH-SAVE-11); DS-T03, DS-T07.
- [x] **M1-7 Start check, corruption, full disk:** `quick_check`, read-only mode, `recovered/`, typed errors for full,
  no permission and locked; DS-T05, DS-T06.
- [x] **M1-8 Emergency journal** at a second location, replayed at start (BH-SAVE-05, BH-SAVE-07); DS-T19.
- [x] **M1-9 Tauri commands, binary IPC, single instance:** raw request and response bodies (D-11), error translation,
  single-instance lock (OFF-07, BH-SAVE-10), typed functions in `src/core/ipc/`.

## M2 – Page tree
- [x] **M2-1 Frontend persistence:** a queue per document, group commit with `Y.mergeUpdates`, retries with backoff, save
  status (OFF-12, BH-SAVE-01/02/04); DS-T13.
- [x] **M2-2 Workspace document and tree logic:** create, rename, move, trash, restore; fractional indexing;
  deterministic cycle resolution (NAV-01, NAV-11…13, NAV-15); DS-T12.
- [x] **M2-3 Page list projection in Rust** with a full rebuild (DS-T10).
- [x] **M2-4 Sidebar:** tree, remembered expansion, new page, inline rename, context menu, keyboard, virtualised list
  (NAV-02, BH-BIG-12).
- [x] **M2-5 Drag and drop in the tree** as a single undo step (NAV-12).
- [x] **M2-6 Trash** with subpages, restore at the old place, confirmed permanent deletion, 30-day period (NAV-15,
  OFF-04); DS-T16.
- [x] **M2-7 Safe quitting:** flush the queue (at most 5 s, then ask, BH-SAVE-06), backup on quit; DS-T14.

## M3 – Block editor
- [x] **M3-1 Editor capsule:** BlockNote 0.56.0 pinned exactly, used only in `features/editor` (D-04), bound to the page
  document; title synchronised with the workspace (ED-01).
- [x] **M3-2 Block types and formatting** (ED-02…06, ED-08, ED-11, ED-17, ED-29, ED-30, KB-11, KB-18) with an own theme.
- [x] **M3-3 Insert menu and block handle** (ED-26, ED-28) and dragging blocks (BH-DND-01, -02, -05).
- [x] **M3-4 Tables and pictures** (ED-13, MED-01, MED-03); pictures are never re-encoded.
- [x] **M3-5 Links and page links** (ED-22, ED-23, KB-13, KB-14) with a confirmation before opening and targets by ID.
- [x] **M3-6 Copy, paste, undo** (KB-07, KB-09, BH-UR, BH-CP, BH-SEL-04).
- [x] **M3-7 Navigation and focus** (NAV-08, KB-23, BH-FOC).
- [x] **M3-8 Save status and failures in the UI** (OFF-12, BH-SAVE-04/05).
- [x] **M3-9 Large pages:** self-test with 2,000 and 10,000 blocks, a notice from about 3,000 blocks, “Split page from
  here” (D-19, BH-BIG-05/06/10/11).
- [x] **M3-10 End-to-end with the real app:** self-test mode on macOS (`npm run e2e:app`, DS-T15); the CDP variant for
  Windows waits for a Windows test machine.
- [x] **M3-11 Nesting by dragging** as an own editor extension, without changing BlockNote (BH-DND-02/03, ED-30, D-40).
- [x] **M3-12 Undo history per page across page switches** (BH-UR-06, at least 500 steps).

## M4 – Search
- [x] **M4-1 Indexer** in the background with normalisation (D-10: ä/ae, ß/ss) and a full rebuild (DS-T10).
- [x] **M4-2 Search query in the core:** parser with prefix matching and phrases, safe FTS5 escaping, `bm25`, excerpts,
  no trash (SR-01, SR-03, SR-04); p95 < 50 ms with 10,000 pages.
- [x] **M4-3 Quick switcher** (NAV-09, KB-02).
- [x] **M4-4 Global search** (SR-01, SR-03, KB-03).
- [x] **M4-5 Search inside a page**, also in collapsed blocks (SR-02, KB-04, BH-BIG-04).

## M5 – MVP (v0.1)
- [x] **M5-1 Version history** (OFF-03, BH-SAVE-08, D-21); DS-T17.
- [x] **M5-2 Lossless export and re-import** in a documented, versioned format (IO-15); DS-T18.
- [x] **M5-3 Markdown export** (IO-11).
- [x] **M5-4 Settings:** storage location with a warning for cloud and network drives (SET-01, D-20), backups (SET-06),
  network and privacy (SET-10, OFF-01).
- [x] **M5-5 First start and workspaces** with a backup before migrations (OFF-13, OFF-14); DS-T08.
- [x] **M5-6 Detecting outside changes** (BH-SAVE-09).
- [x] **M5-7 Hardening and version 0.1.0:** test data generator, all DS tests, performance measurement, manual
  checklist, ad-hoc signed build, changelog.
- [x] **M5-8 Comparing versions and restoring single blocks** (OFF-03, D-55).
- [x] **M5-9 Fast start with large data:** the integrity check runs in the background with a write lock until its
  result (PF-01).
- [x] **M5-10 Salvage from a damaged database** after a restore (D-60, R-25).

---

## Towards v1.0

### M6 – Media and attachments
- [x] M6-1 File attachments as blocks (MED-02)
- [x] M6-2 Previews and lazy loading of large pictures (BH-BIG-09)
- [x] M6-3 Clean-up of unreferenced attachments after 90 days (ARCHITECTURE §5.1, D-65)
- [x] M6-4 Large attachments in chunks instead of through the web view (R-27, D-68)

### M7 – Databases and views
- [x] M7-1 Design document [DATABASES.md](DATABASES.md) (D-69)
- [x] M7-2 Collections, schema and system properties (DB-01, DB-02, DB-13, DB-33)
- [x] M7-3 Text, number, select, multi-select, date and checkbox values with lossless type changes (DB-04…07, DB-09,
  DB-10)
- [x] M7-4 Virtualised table view and the *large collection* data set (DB-18, BH-BIG-07)
- [x] M7-5 Board view (DB-19, BH-DND-12)
- [x] M7-6 Several views, filters and sorting (DB-25, DB-26, DB-28, D-72)
- [x] M7-7 Records as pages (DB-32, DB-04, D-71)
- [x] M7-8 CSV import and export (IO-06, IO-12)

### M8 – Canvas and pen
- [x] M8-1 Spike: rich-text containers on the canvas (CV-02, R-18)
- [x] M8-2 Canvas capsule: Excalidraw loaded lazily, local fonts, no CDN fallback, CSP (D-05)
- [x] M8-3 Yjs adapter for canvas elements with persistence and tests
- [x] M8-4 Canvas pages with a growing surface and zoom (CV-01, CV-05, CV-06)
- [x] M8-5 Text containers and media on the canvas (CV-02…04)
- [x] M8-6 Pen: pressure, pen palette, stroke eraser, lasso (INK-01, INK-03, INK-05, INK-07)

### M9 – Import
- [x] M9-1 Import framework: background job, progress, cancel, report, quarantine (IO-10, BH-BIG-10)
- [x] M9-2 Import of Markdown/CSV export archives (IO-01); the test material is a small self-made sample export (D-28)

### M10 – Local release builds (v1.0)
- [x] M10-1 Script for local release builds (D-24)
- [x] M10-2 `release.yml` for three platforms, unsigned (RELEASE.md §2, D-23)
- [ ] M10-3 Release v1.0 after the manual checklist

---

## After v1.0

### M11 – Before distribution
- [ ] **M11-1 Trademark check** at DPMA and EUIPO (word mark, classes 9 and 42); research done (D-86), name al:turing
  chosen (D-101); bundle ID and domain become final afterwards (D-16).
- [ ] **M11-2 Legal review:** naming of foreign formats in import functions, patents, license notices (the notices in
  About are done, D-87), the contributor license agreement and the rules for name and logo (`CLA.md`, `TRADEMARKS.md`,
  D-143).
- [x] M11-3 Renaming with migration of existing data – done as M22-2.

### M12 – Code signing and automatic updates (only for distribution, D-24)
- [ ] M12-1 Decision per option (RELEASE.md §3/§4): Apple Developer Program and notarisation, Windows signing, update
  channel
- [ ] M12-2 Signing in `release.yml` for the chosen options
- [ ] M12-3 Auto-updater with an own signing key, update checks only after consent (SET-10), backup before an update

### M13 – Very large pages (D-19)
- [x] M13-1 Measurement of real large pages against BH-BIG-01…03 (TESTING.md §3)
- [x] M13-2 Spike: reading view with virtualisation (S6, D-88)
- [x] M13-3 Reading view above 2,000 blocks: first screen of 10,000 blocks in 171–191 ms; notice from 5,000 blocks

### M14 – Links and organisation
- [x] M14-1 Backlinks and unlinked mentions (NAV-16, D-89)
- [x] M14-2 Favorites (NAV-06, D-90)
- [x] M14-3 Recently visited and edited (NAV-07, D-97, DS-T40)
- [x] M14-4 Search for parts of words with a trigram index (D-10, SR-04, D-98)
- [x] M14-5 Design of paragraph markers ([MARKERS.md](MARKERS.md), D-99)
- [x] M14-6 Paragraph markers (D-99, DS-T42)
- [x] M14-7 Marker overview and marker search (NAV-21, SR-10, D-100, DS-T43, DS-T44)
- [x] Review of M14 (DS-T45)

### M18 – Own look (D-91, D-92, [DESIGN.md](DESIGN.md))
- [x] M18-1 Colours, title font, surfaces, radii, shadows and motion as tokens; contrast checked (WCAG AA)
- [x] M18-2 Restructured sidebar
- [x] M18-3 Start page (SET-13)

### M19 – Calendar and upcoming events (D-93; DB-21, NAV-23, NZ-09)
- [x] M19-1 Spike and design (S7): events as a collection, own ICS reader
- [x] M19-2 Calendar with month, week and list; own events
- [x] M19-3 Events linked with pages, calendar view of collections (DB-21), all-day switch
- [x] M19-4 Upcoming events in the sidebar and on the start page
- [x] M19-5 ICS calendar files (DS-T39)
- [ ] M19-5b ICS subscriptions: read-only, fetched by the core, switched on per subscription (deferred)
- [ ] M19-6 macOS calendars through EventKit, after consent in the system dialog
- [ ] M19-7 System calendars on Windows and Linux
- [x] M19-8 Deep links `alturing://open?workspace=…&page=…[&block=…]` (NAV-23, D-107, BH-FOC-09)

### M20 – Areas in the sidebar (NAV-03, D-95)
- [x] M20-1 Areas as top-level pages with colour and icon
- [x] M20-2 Fixed sections: upcoming, favorites, pages with areas

### M21 – Tabs (NAV-18, KB-25, D-96)
- [x] M21-1 Tabs with their own history, restored after a restart
- [x] Review of M18 to M21

### M22 – al:turing: name and design (D-101, D-102, [TURING.md](TURING.md))
- [x] M22-1 Developer guide [DEVELOPMENT.md](DEVELOPMENT.md); machine-specific tool settings stay local (D-102)
- [x] M22-2 Renaming to al:turing with the identifier `de.alturing.desktop` and migration of existing data (D-103,
  DS-T46)
- [x] M22-3 Turing terms in the interface – tried and removed again; the list of terms remains in TURING.md §2
- [x] M22-4 Own design concept “tape and head” (D-105)
- [x] M22-5 Design implemented: tokens, sidebar, pages, calendar, empty views, app icon
- [x] Review of M22

### M23 – ENIGMA: password manager ([ENIGMA.md](ENIGMA.md), D-106)
- [x] M23-1 Design and threat model
- [x] M23-2 Vault in the core (DS-T48 to DS-T53)
- [x] M23-3 Password manager interface
- [x] M23-4 Import, export and backup of the vault (DS-T54)
- [x] Review of M23 (security first)

### M16 – Templates (TPL-01 to TPL-08, D-108, [TEMPLATES.md](TEMPLATES.md))
- [x] M16-1 Design
- [x] M16-2 Page templates (TPL-01, DS-T55)
- [x] M16-3 Placeholders (TPL-03)
- [x] M16-4 Daily note (TPL-05, KB-29)
- [x] M16-5 Record templates (TPL-02, DS-T56)
- [x] M16-6 Starter templates (TPL-07)
- [x] M16-7 Canvas backgrounds (TPL-08, DS-T57)
- [x] M16-8 Content button (TPL-06, D-111)
- [x] M16-9 Scheduled creation (TPL-04, D-112, DS-T58)
- [x] Review of M16

### M24 – Calculator for IT tasks (D-113)
- [x] M24-1 Uniform quick access; “Password manager” as the interface name of ENIGMA
- [x] M24-2 Calculator with number systems, IPv4, subnetting, IPv6 and units

### M25 – Theme switch and version 0.2.0 (D-114)
- [x] M25-1 Light and dark switch without a white flash
- [x] M25-2 Version in the status bar with details
- [x] M25-3 Version 0.2.0

### M26 – Mail ([MAIL.md](MAIL.md), D-115, D-116)
- [x] M26-1 Design and threat model
- [x] M26-2 Core: accounts, IMAP, SMTP, TLS only (DS-T59, DS-T61)
- [x] M26-3 Encrypted mail cache (DS-T60)
- [x] M26-4 Interface: accounts, folders, list, reading pane
- [x] M26-5 Writing, replying, forwarding, attachments
- [x] Review of M26 (security first)

### M27 – Bringing documents in ([IMPORT.md](IMPORT.md), D-117 to D-120)
- [x] M27-1 PDF reading with pdf.js and layout analysis; pages as pictures
- [x] M27-2 `.docx`, `.html`, `.mht`, `.md`, `.txt` and `.enex`
- [x] M27-3 Dialog and insertion as one undo step
- [x] M27-4 “Bring over from other programs …” by kind of program (D-120)

### M28 – Interface redesign (D-127)
- [x] M28-1 Design system tokens
- [x] M28-2 Window layout with a fixed header
- [x] M28-3 Sidebar
- [x] M28-4 Command palette
- [x] M28-5 Start page
- [x] M28-6 Editor and page view
- [x] M28-7 Password manager
- [x] M28-8 Calendar, mail, markers, calculator, collections, templates and settings
- [x] M28-9 Motion, focus and window sizes; visual check in light and dark
- [x] Review of M28

### M29 – Data check (OFF-06, DS-08, D-128)
- [x] M29-1 Core: full integrity check and every attachment against its checksum (DS-T62)
- [x] M29-2 Command, IPC, fake backend and settings
- [x] M29-3 Measurement: 20,000 pages and 195 MB of attachments in 13 s
- [ ] M29-4 Checklist 66 in the built app

### M30 – Customising (D-129, D-131)
- [x] M30-1 Accent colour
- [x] M30-2 Transparency (macOS)
- [x] M30-3 Workspace icon
- [x] M30-4 Settings and tests
- [ ] M30-5 Checklist 67 in the built app
- [x] M30-6 Customisable sidebar (D-131)
- [ ] M30-7 Checklist 68 in the built app

### M31 – Page outline (NAV-17, D-132)
- [x] M31-1 Headings from the page document
- [x] M31-2 Outline beside the text or as a menu
- [ ] M31-3 Checklist 69 in the built app

### M32 – Duplicating pages (NAV-14, D-133)
- [x] M32-1 Pages and canvases, with or without subpages
- [x] M32-2 Collections (DS-T63); review of M32
- [ ] M32-3 Checklist 70 in the built app

### M33 – Feature review I (D-134)
- [x] M33-1 Inventory and plan
- [x] M33-2 Settings in categories
- [x] M33-3 Editor settings (ED-36, SET-03, SET-05 in part)
- [x] M33-4 Interface size (KB-24, SET-03)
- [x] M33-5 First day of the week (SET-12 in part)
- [x] M33-6 Keyboard shortcuts overview (SET-08 in part)
- [x] M33-7 Notice box (ED-09)
- [x] M33-8 Syntax highlighting (ED-12)
- [x] M33-9 Review of M33

### M34 – Feature review II (D-135)
- [x] M34-1 Formulas (ED-16)
- [x] M34-2 Status property (DB-08)
- [x] M34-3 Grouping (DB-29)
- [x] M34-4 Column calculations (DB-30)
- [x] M34-5 List and gallery views (DB-20, DB-22)
- [x] M34-6 Cover pictures (ED-35)
- [x] M34-7 Review of M34

### M35 – Profiles and workspace picture (D-136)
- [x] M35-1 Workspace picture
- [x] M35-2 Profiles (DS-T64)
- [x] M35-3 Review of M35

### M36 – Search, fields and dates (D-137)
- [x] M36-1 Search operators (SR-06)
- [x] M36-2 Search filters (SR-07)
- [x] M36-3 URL, email and phone properties (DB-11)
- [x] M36-4 Search in a collection view (DB-35)
- [x] M36-5 Dates in text (ED-25)
- [x] M36-6 Date format (SET-12)
- [x] M36-7 Review of M36

### M37 – Logo and version 0.3.0 (D-138, D-139, D-140)
- [x] M37-1 Logo, free-standing and as a macOS tile; `npm run icons`
- [x] M37-2 Versioning (Semantic Versioning, RELEASE.md §1) and version 0.3.0
- [x] M37-3 App icons from the artwork in `assets/`: desktop icon, Windows installer icon, brand image in the README

### M38 – Brand look (D-141)
- [x] M38-1 Colours, shapes and cards after the brand image; logo next to the workspace name; start page with cards
- [x] M38-2 Review of M38

### M39 – Public source release (D-142)
- [x] M39-1 Documentation and requirements in English
- [x] M39-2 License, security policy and contribution notes
- [x] M39-3 Clean source export for the public repository
- [x] M39-4 Review of M39
- [x] M39-5 License GPL-3.0-only, rules for name and logo, contributor license agreement (D-143)

### M40 – Feature review III (D-144)
- [x] M40-1 Inventory and plan
- [x] M40-2 Page tags: storage, row below the title, overview (NAV-22)
- [x] M40-3 Tags in search, export and import (NAV-22)
- [x] M40-4 Read-only pages (ED-40)
- [x] M40-5 Print and PDF (IO-14)
- [x] M40-6 Archive (NAV-27)
- [x] M40-7 Superscript and subscript (ED-19)
- [x] M40-8 Review of M40

### M41 – Relations between records (DB-15, D-145)
- [x] M41-1 Design and plan
- [x] M41-2 Relation values: storage, projection, write API and reading with titles
- [x] M41-3 Relations in the interface: property type, cells, cards, record page, filters
- [x] M41-4 Two-way relations: the reverse property and editing from both sides
- [x] M41-5 Copies and exchange: duplicating collections, CSV and Markdown export, archive round trip
- [x] M41-6 Review of M41

### M42 – The app on Windows (D-146)
- [x] M42-1 System scroll bars and font, window size and start, browser keys and menu held back, mouse side buttons,
  print title
- [ ] M42-2 Checklist 99 in the built app on Windows

### M43 – HTML export (IO-13, D-147)
- [x] M43-1 Decision
- [x] M43-2 Page renderer in the core: blocks, lists, toggles, tables, images, files, formulas, dates, markers, safe
  links
- [x] M43-3 The export as a site: `index.html`, navigation, collections as tables; command, sidebar and settings
- [x] M43-4 Review of M43

### M44 – Saved searches (SR-12, D-148)
- [x] M44-1 Decision
- [x] M44-2 Saved searches in the workspace document; saving and running them in the search dialog
- [x] M44-3 The list in the sidebar with renaming and deleting; the command palette
- [x] M44-4 Review of M44

### M45 – Custom keyboard shortcuts (SET-08, D-149)
- [x] M45-1 Decision
- [x] M45-2 Changing the window's own keys in the overview: recording, rules, conflicts, stored per device; every
  place that shows or registers a key follows
- [x] M45-3 Keys for the commands of the command palette
- [x] M45-4 Export and import of the shortcuts as a file; resetting all
- [x] M45-5 Review of M45

### Later (should, order open)
- M15 Sync between own devices (OFF-08, OFF-09): a design document first, then a folder-sync prototype
  (ARCHITECTURE §6)
- M17 Further should features from REQUIREMENTS.md (for example protected areas, OFF-10)

### Could
- Import of notebook archives (IO-03, D-25): only with a finished library under an allowed license and only after the
  legal questions (patents, protocol licensing) are settled; no own parser. Until then: PDF, or copy and paste.
- Further could features from REQUIREMENTS.md
