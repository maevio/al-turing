# Decisions

Every decision has a number (D-xx), so code, roadmap and other documents can refer to it. Entries follow the schema
**Context → Decision → Reasons → Alternatives → Consequences**; earlier entries use a shorter form. A decision is never
deleted: a later decision supersedes it, or an **Addendum** records a change in place.

Versions of dependencies are those checked when a decision was taken. Measurements come from the feasibility tests in
[SPIKES.md](SPIKES.md) unless an entry says otherwise.

## Index

| ID | Decision | Status |
|---|---|---|
| D-01 | Legal framework: clean room | accepted |
| D-02 | App shell: Tauri 2 | accepted |
| D-03 | Interface: React + TypeScript + Vite | accepted |
| D-04 | Block editor: BlockNote | accepted |
| D-05 | Canvas and pen: Excalidraw (after the MVP) | accepted |
| D-06 | Storage: SQLite in the Rust core | accepted |
| D-07 | CRDT: Yjs + yrs | accepted |
| D-08 | Data model: CRDT documents are the truth | accepted |
| D-09 | Durability: WAL + FULL + fullfsync + group commit | accepted |
| D-10 | Full-text search: FTS5 with `unicode61` | accepted |
| D-11 | Binary IPC for CRDT updates | accepted |
| D-12 | Rust core as its own crate | accepted |
| D-13 | UI components: Mantine + Lucide, own theme | accepted |
| D-14 | Tooling | accepted |
| D-15 | License policy | accepted |
| D-16 | Name and design (preliminary) | accepted |
| D-17 | Languages | accepted |
| D-18 | Platform order | accepted |
| D-19 | Very large pages | accepted |
| D-20 | Data location | accepted |
| D-21 | Version history | accepted |
| D-22 | Tool caches | accepted |
| D-23 | GitHub and CI | accepted |
| D-24 | Code signing and automatic updates: not yet | accepted |
| D-25 | Import of notebook archives: only “could” | accepted |
| D-26 | No further analysis of other products | accepted |
| D-27 | License of the app itself | superseded by D-143 |
| D-28 | Test material for imports | accepted |
| D-29 | Cleaning up the spikes | superseded by D-123 |
| D-30 | Advisories for Rust dependencies | accepted |
| D-31 | Validating the CI workflows | accepted |
| D-32 | npm install scripts | accepted |
| D-33 | Merging CRDT updates in Rust before applying them | accepted |
| D-34 | Document ID in the body of binary IPC messages | accepted |
| D-35 | App data during development | accepted |
| D-36 | Trash without automatic deletion | accepted |
| D-37 | TypeScript strictness | accepted |
| D-38 | No React StrictMode | accepted |
| D-39 | Block types in the MVP editor | accepted |
| D-40 | Insert menu, block handle and dragging blocks | accepted |
| D-41 | Pictures in the editor through the attachment store | accepted |
| D-42 | Links and page links | accepted |
| D-43 | Pasting, undo steps and select all | accepted |
| D-44 | Navigation, history and focus | accepted |
| D-45 | Save status, error notice and rescue file | accepted |
| D-46 | Large pages: notice and “Split page from here” | accepted |
| D-47 | Nesting by dragging | accepted |
| D-48 | Undo history across page switches | accepted |
| D-49 | Search indexer | accepted |
| D-50 | Search query | accepted |
| D-51 | Quick switcher | accepted |
| D-52 | Global search and jumping to the match | accepted |
| D-53 | Search inside a page | accepted |
| D-54 | Indexer: retries and returning pages (review of M4) | accepted |
| D-55 | Version history implemented | accepted |
| D-56 | Lossless export and import | accepted |
| D-57 | Markdown export | accepted |
| D-58 | Settings: storage location, backups, network | accepted |
| D-59 | First start, several workspaces, start time | accepted |
| D-60 | Outside changes to the database | accepted |
| D-61 | Hardening and version 0.1.0 | accepted |
| D-62 | Comparing versions, bringing back single blocks | accepted |
| D-63 | Integrity check in the background, notice after start | accepted |
| D-64 | Salvage from a damaged database | accepted |
| D-65 | File attachments as blocks, opening with the system app | accepted |
| D-66 | Previews and loading by visibility | accepted |
| D-67 | Cleaning up unused attachments – only with a confirmation | accepted |
| D-68 | Large attachments in chunks; drag and drop through the webview | accepted |
| D-69 | Data model of collections | accepted |
| D-70 | First stage of collections | accepted |
| D-71 | Record values | accepted |
| D-72 | Table view and queries | accepted |
| D-73 | Board and manual order | accepted |
| D-74 | Views, filters and sorting | accepted |
| D-75 | Record as a page | accepted |
| D-76 | CSV and collections in the export | accepted |
| D-77 | Text containers on the canvas: embedded editor islands | partly superseded by D-81 |
| D-78 | Canvas capsule: Excalidraw without network, loaded on demand | accepted |
| D-79 | Canvas in the document: elements as values, the document decides | accepted |
| D-80 | Canvas page | accepted |
| D-81 | Text containers and media on the canvas | accepted |
| D-82 | Pen, eraser and lasso | accepted |
| D-83 | Import framework: read first, then land at once | accepted |
| D-84 | Importing a Markdown archive | accepted |
| D-85 | Local release build | accepted |
| D-86 | Trademark search for the former working name | accepted |
| D-87 | License notices in the app and legal pre-check | accepted |
| D-88 | Very large pages: a read view first, the editor on request | accepted |
| D-89 | Backlinks and mentions | accepted |
| D-90 | Favourites as a field of the page | accepted |
| D-91 | Appearance, calendar, areas and tabs | accepted |
| D-92 | Own look “paper sheets” | superseded by D-105 |
| D-93 | Calendar: own events as a collection, other calendars read-only | accepted |
| D-94 | The webview's built-in undo never touches pages | accepted |
| D-95 | Areas: top-level pages with colour and symbol | accepted |
| D-96 | Tabs above the page | accepted |
| D-97 | Recently visited and edited | accepted |
| D-98 | Substring search with a trigram index | accepted |
| D-99 | Block markers: an own mapping next to the content | accepted |
| D-100 | Marker overview, search by markers and export | accepted |
| D-101 | The name al:turing and terms after Alan Turing | accepted |
| D-102 | The developer guide | accepted |
| D-103 | Renaming to al:turing – identifier, folders, data migration | accepted |
| D-104 | The indexer never writes an older state | accepted |
| D-105 | Look “tape and head” | accepted |
| D-106 | ENIGMA: the vault as a separate encrypted file | accepted |
| D-107 | Deep links with the scheme `alturing://` | accepted |
| D-108 | Templates are pages with a flag | accepted |
| D-109 | Record templates in a projection of their own | accepted |
| D-110 | Canvas background in the canvas document, drawn behind the scene | accepted |
| D-111 | Content button as a block, template content through a context | accepted |
| D-112 | Schedules in the workspace document, run by the interface | accepted |
| D-113 | Calculator for IT tasks, a calmer interface, “Password manager” instead of ENIGMA | accepted |
| D-114 | Theme switch and version display | accepted |
| D-115 | Mail: IMAP and SMTP over TLS, credentials in the vault, an encrypted cache | accepted |
| D-116 | Mail interface: links outside the frame, no lock when leaving | accepted |
| D-117 | Reading documents with pdf.js and mammoth | accepted |
| D-118 | Two ways to take over a PDF, and the layout analysis | accepted |
| D-119 | Document import in the frontend: placement, undo, no own notebook parser | accepted |
| D-120 | The import menu names kinds of programs, not products | accepted |
| D-121 | Windows installer on demand from CI | accepted |
| D-122 | No inline styles in index.html; Tauri leaves `style-src` unchanged | accepted |
| D-123 | Feasibility test code removed from the repository | accepted |
| D-124 | Patched transitive dependencies of the canvas through `overrides` | accepted |
| D-125 | A failed backup in the status bar | accepted |
| D-126 | Views load on demand, each with its own error boundary | accepted |
| D-127 | Interface redesign: flat surfaces, header bar, command palette | accepted |
| D-128 | Checking the data on request: a report instead of a repair | accepted |
| D-129 | Customising the interface: accent colour, translucency, workspace symbol | accepted |
| D-130 | chrono and chrono-tz: accepting the “unmaintained” advisories for now | accepted |
| D-131 | Sidebar: arranging the entries between start page and pages | accepted |
| D-132 | Page outline (NAV-17) | accepted |
| D-133 | Duplicating a page (NAV-14) | accepted |
| D-134 | Feature review I (M33) | accepted |
| D-135 | Feature review II (M34) | accepted |
| D-136 | Profiles and the workspace picture (M35) | accepted |
| D-137 | Search, fields and dates (M36) | accepted |
| D-138 | Logo “leaf with tape” (M37-1) | superseded by D-140 |
| D-139 | Versioning scheme and version 0.3.0 (M37-2) | accepted |
| D-140 | App icons from the project's artwork (M37-3) | accepted |
| D-141 | Design after the brand image (M38-1) | accepted |
| D-142 | Public source release (M39) | partly superseded by D-143 |
| D-143 | License GPL-3.0-only, trademark rules and contributor agreement (M39-5) | accepted |
| D-144 | Feature review III: tags, read-only pages, printing, archive (M40) | accepted |
| D-145 | Relations between records (M41) | accepted |
| D-146 | The app on Windows (M42) | accepted |
| D-147 | HTML export (M43) | accepted |
| D-148 | Saved searches (M44) | accepted |
| D-149 | Custom keyboard shortcuts (M45) | accepted |

---

## D-01 Legal framework: clean room

**Context:** The app combines ideas that are common in note-taking and wiki apps. No third-party intellectual property
may enter it.
**Decision:** The requirements ([REQUIREMENTS.md](REQUIREMENTS.md)) were written from public documentation and package
metadata only; the analysis was kept apart from this repository. No program code was decompiled, and the analysed
programs were not run. Code, assets, texts and names of other products never enter the project.
**Reasons:** It separates *what the app should do* (allowed) from *how others built it* (risky). Observing how a program
works is permitted under § 69d (3) of the German Copyright Act; decompiling was never needed.
**Consequences:** The rules are in [DEVELOPMENT.md](DEVELOPMENT.md) (“Third-party material”). This is not legal advice.

## D-02 App shell: Tauri 2

**Context:** A desktop app for macOS, Windows and Linux – fast, small and offline.
**Decision:** Tauri **2.x** (checked: `tauri` 2.12.5, `@tauri-apps/cli` 2.12.4; MIT OR Apache-2.0).
**Reasons:**
- It uses the operating system's webview → a small bundle (S1: 4 MB; S2 with editor and canvas: 21 MB) and little memory.
- The backend is Rust: memory-safe and well suited for the data core (SQLite, CRDT, backups).
- S1 confirmed it: build in 1:51 min, React renders ~90 ms after navigation, ~100 MB RAM in the main process.
- Good official plugins (updater, single instance, dialog), actively maintained.

**Alternatives:**
- *Electron* (MIT): one Chromium engine everywhere (fewer webview differences), but bundles above 100 MB, more memory and
  a Node backend instead of Rust. Rejected.
- *Tauri 3* (alpha): adds Chromium (CEF) as an optional engine. Not stable yet → re-evaluate later. It is also the way out
  should WebKitGTK cause problems on Linux (RISKS R-04).
- *Flutter / native UI*: no mature block editor available. Rejected.

**Consequences:** Three different webviews (WKWebView, WebView2, WebKitGTK) → UI tests on all three in CI.

## D-03 Interface: React + TypeScript + Vite

**Decision:** React 19 (MIT), TypeScript 6 (Apache-2.0), Vite 8 (MIT).
**Reasons:** BlockNote and Excalidraw are both React components. With Svelte (leaner and technically appealing) both
would need React islands: two frameworks and twice the complexity. React also has the largest body of examples and help,
which matters for long-term maintenance.
**Alternatives:** Svelte 5 and Vue (rejected because of the React components), Solid (ecosystem too small).
**Consequences:** No React `StrictMode` around the editor (the double mount created two editors on one document in the
spike); see D-38.

## D-04 Block editor: BlockNote

**Context:** The editor needs blocks (paragraphs, headings, lists, to-dos, tables, code, pictures …), dragging blocks, a
slash menu and a CRDT binding.
**Decision:** BlockNote **0.56** (`@blocknote/core`, `@blocknote/react`, `@blocknote/mantine`; **MPL-2.0**), built on
TipTap 3 / ProseMirror (MIT). The packages `@blocknote/xl-*` (multi-column layout, PDF/DOCX export, AI) are
**forbidden**: their license is “GPL-3.0 OR PROPRIETARY”.
**Reasons:**
- It provides the block interaction ready-made: drag handle, slash menu, nested blocks, formatting toolbar.
- Native Yjs binding (`CollaborationExtension`) and a versioning extension in the MPL core.
- S2: integration with Yjs and persistence works; 301 updates saved and restored correctly.
- Actively maintained, with releases every month or two.

**MPL-2.0 in short:** file-level copyleft. BlockNote may be used unchanged in a closed-source app; whoever changes a
**BlockNote file itself** must publish exactly that file. → Rule: never patch BlockNote; extend it with extensions and
own blocks.
**Alternatives:**
- *TipTap directly* (MIT): even freer, but the block interface (handles, menus, drag and drop) would have to be built –
  weeks of work. It stays the **fallback**: BlockNote stores a ProseMirror/Yjs format TipTap can read.
- *Lexical* (MIT): a good framework, but no official Yjs persistence without a server provider, and no block interface.
- *An own editor*: unrealistic.

**Consequences:** BlockNote is **0.x** and its API changes (in the spike the `collaboration` option became
`CollaborationExtension`). Therefore: pin exact versions, only `src/features/editor/` imports BlockNote, update
deliberately. Multi-column layout and PDF/DOCX export would have to be built in-house.
**Addendum (M39-5):** with the app under GPL-3.0-only (D-143), BlockNote becomes part of a larger work under the GPL,
which MPL-2.0 allows in section 3.3: no BlockNote file carries the notice “Incompatible With Secondary Licenses”. The rule
never to patch BlockNote stays. `@blocknote/xl-*` stays forbidden: GPL code of others would rule out other license terms
for the app later.

## D-05 Canvas and pen: Excalidraw (after the MVP)

**Decision:** Excalidraw **0.18.1** (MIT) for free-form canvas pages, drawings and pen input (freehand with pressure).
It arrives with milestone M8 and is loaded through `import()` only when needed.
**Reasons:** Mature, MIT, pressure-sensitive freehand, shapes, text, pictures, export; the scene is JSON with element
versions, which maps well onto a CRDT. S2: it runs in the Tauri webview, and elements can be created through the API.
**Conditions from S2:**
1. Ship the fonts locally (`EXCALIDRAW_ASSET_PATH`); Excalidraw still appends a CDN fallback URL to every font, which the
   strict CSP blocks (230 attempts per start) → remove the fallback URL at build time.
2. The fonts are under **SIL OFL 1.1**, which is allowed for fonts (D-15). Leave out the 12 MB CJK font.
3. Excalidraw brings diagram and formula libraries along → lazy loading is mandatory.
4. There is no Yjs binding → an own adapter (elements in a `Y.Map` by ID, conflicts resolved by element version).

**Alternatives:**
- *tldraw*: technically strong, but its license **requires a license key for production use** → excluded.
- *An own canvas* on `perfect-freehand` (MIT) with Canvas/SVG: full control, much more work. The fallback.

**Risk:** Excalidraw rarely publishes stable npm versions while developing actively → RISKS R-03.

## D-06 Storage: SQLite in the Rust core

**Decision:** One SQLite file per workspace, accessed **only from Rust** through `rusqlite` (MIT) with bundled SQLite
(public domain, FTS5 included). The frontend never touches the database directly.
**Reasons:** SQLite is the most robust embedded storage format available (transactions, WAL, integrity check, online
backup). Access from Rust allows one central, testable write path with clear guarantees.
**Alternatives:** `tauri-plugin-sql` (SQL from the frontend – write logic scattered across TypeScript, harder to secure);
one file per page (readable, but atomic multi-file changes and search are hard); IndexedDB in the webview (durability not
controllable enough).
**Consequences:** Export functions (Markdown, JSON) are mandatory so the data is never locked into one format.

## D-07 CRDT: Yjs + yrs

**Context:** Sync comes later, but the architecture must allow it from the start. CRDTs let two devices change data
offline and merge the changes automatically later.
**Decision:** **Yjs 13.6** (MIT) in the frontend, **yrs 0.28** (MIT, the Rust port of Yjs) in the core.
**Reasons:**
- BlockNote/TipTap work with Yjs directly (through `y-prosemirror`); every edit automatically becomes a Yjs update.
- yrs reads the same binary updates in Rust. **S2 proved it:** updates from JavaScript → stored in Rust, merged with yrs,
  text extracted, sent back → the document is **identical** (`roundTripEqual: true`).
- The largest ecosystem, in production use for years.

**Alternatives:** *Automerge 3* (MIT; a very clean model with a Rust core, but a less mature ProseMirror binding and no
BlockNote integration); *Loro* (MIT; modern, with a tree CRDT supporting real moves, but younger and without BlockNote
integration).
**Consequences:** Yjs 14 has been announced. → Store the format versioned and keep regular plain-text exports
(RISKS R-05).

## D-08 Data model: CRDT documents are the truth

**Decision:** The **single source of truth** are CRDT documents, stored as an append-only log of Yjs updates plus
snapshots. All other tables (page list, search index, backlinks) are **projections** that can be recomputed from the
documents at any time. There is one *workspace document* (page tree, titles, icons, trash) and one *page document* per
page (content). Details: [ARCHITECTURE.md](ARCHITECTURE.md).
**Reasons:** Sync needs exactly one kind of change (CRDT updates). A broken index is harmless because it can be rebuilt.
An append-only log never overwrites existing data.
**Alternatives:** A classic relational model with one row per block (easy to query, but sync conflicts would have to be
solved by hand); everything in one large Yjs document (simple, but slow with 10,000 pages).

## D-09 Durability: WAL + FULL + fullfsync + group commit

**Decision:** `journal_mode=WAL`, `synchronous=FULL`, `fullfsync=ON`, `checkpoint_fullfsync=ON`. Updates are written
**immediately**; while a write is running, the frontend collects new updates and sends them together afterwards (group
commit). The interface shows “saved” only after Rust confirms.
**Reasons (S3):** On macOS a plain `fsync` does not guarantee the data is on the SSD; only `F_FULLFSYNC` does. Cost: ~4 ms
per transaction instead of 0.1 ms – unnoticeable with group commit. Crash test with `kill -9`: 0 lost confirmed changes in
25 rounds.
**Alternatives:** `synchronous=NORMAL` (faster, but the last changes can be lost on power failure – contradicts “never
lose data”); debouncing by 300–1000 ms (a data-loss window if the webview crashes).

## D-10 Full-text search: FTS5 with `unicode61`

**Decision:** An FTS5 table with `tokenize='unicode61 remove_diacritics 2'`, prefix search (`word*`), ranking with `bm25`
and excerpts through `snippet()`. An additional **trigram index** for parts of compound words (“notiz” finds
“Besprechungsnotizen”) follows after the MVP (D-98).
**Reasons (S3, 10,000 pages / 42 MB of text):** `unicode61` searches in 0.05–14 ms, index 74 MB, build 2.2 s, tolerant of
umlauts. Trigrams find parts of words but are 2–4× slower and twice as large (159 MB).
**Alternatives:** Tantivy (MIT, a Rust search engine – more powerful, but a second store next to SQLite); search in the
frontend (MiniSearch, FlexSearch – too much memory with 10,000 pages).
**Consequences:** Rust extracts the text with yrs (S2: 7–10 ms per page with 300 blocks, 36 ms with 10,000 blocks),
debounced in the background, not on every keystroke.
**Addendum (SR-04):** Umlauts and their transcriptions count as equal (ä/ae, ö/oe, ü/ue, ß/ss); `remove_diacritics` only
maps ä → a. The core therefore normalises text **and** query symmetrically before FTS5 (ae/oe/ue → a/o/u, ß → ss, then
diacritics removed). This is deliberately a little fuzzy (rare false matches such as “Feuer” ↔ “Fuer”), but “Kuehlschrank”
reliably finds “Kühlschrank”. Snippets come from the original text.

## D-11 Binary IPC for CRDT updates

**Decision:** Yjs updates travel to Rust as raw `Uint8Array` bodies (`InvokeBody::Raw`); for loading, Rust answers with
`tauri::ipc::Response` (an ArrayBuffer). All other commands use JSON.
**Reasons:** No detour through JSON number arrays (≈ 4× larger and slower). It works directly in S2. The document ID moved
from a header into the body (D-34).

## D-12 Rust core as its own crate

**Decision:** A Cargo workspace with `crates/notiz-core` (storage, CRDT, search, backup, export – **without** Tauri) and
`src-tauri` as a thin shell that only passes commands to the core.
**Reasons:** The core can be tested quickly with `cargo test` and without a window (essential for the data-safety tests);
the same core can later drive a sync server or a command-line tool (export, repair). The product name lives only in
`tauri.conf.json` and one UI constant, so renaming is cheap.

## D-13 UI components: Mantine + Lucide, own theme

**Decision:** Mantine (MIT; BlockNote 0.56 supports Mantine 8 and 9 – we use 9) as the component library, icons from
Lucide (ISC), system fonts, and an own theme (colours, spacing, radii) as design tokens in `src/ui/`.
**Reasons:** BlockNote ships a Mantine variant; a second UI library would duplicate it.
**Alternatives:** BlockNote's shadcn/ui variant (needs Tailwind and many copied components – more maintenance).

## D-14 Tooling

| Purpose | Tool | License |
|---|---|---|
| TS/JS lint and format | Biome 2.x | MIT OR Apache-2.0 |
| Rust format and lint | rustfmt, clippy | MIT OR Apache-2.0 |
| TS unit tests | Vitest + happy-dom + Testing Library | MIT |
| UI and end-to-end tests | Playwright | Apache-2.0 |
| Rust tests | cargo test, proptest, tempfile | MIT OR Apache-2.0 |
| Rust license and advisory check | cargo-deny | MIT OR Apache-2.0 |

**Why Biome instead of ESLint + Prettier:** one tool, one configuration file, very fast – simpler to maintain.

## D-15 License policy

**Decision:**
- **Allow list:** MIT, MIT-0, Apache-2.0 (also `WITH LLVM-exception`), BSD-2-Clause, BSD-3-Clause, ISC, MPL-2.0, Zlib,
  0BSD, CC0-1.0, Unlicense, Unicode-3.0 (and Unicode-DFS-2016), BSL-1.0; **SIL OFL 1.1 for fonts only**.
- Any further permissive, OSI-approved or equivalent public-domain license is allowed, with an entry here and in
  THIRD_PARTY_LICENSES.md. This covers `target-lexicon` (Apache-2.0 WITH LLVM-exception) and `robust-predicates`
  (Unlicense).
- For “A OR B” an allowed variant is chosen (for example `r-efi`: MIT instead of LGPL).

**Forbidden:** copyleft (GPL, LGPL as the only option, AGPL, SSPL, EUPL and the like), commercial licenses and licenses
requiring keys or fees (BUSL, “Commons Clause”, the tldraw license), and unclear cases (no or contradictory license
information) – then an alternative is needed.
**Result of the first check:** 319 npm runtime packages and 460 Rust crates – **no GPL/AGPL**. Details:
[THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md).
**Consequences:** CI checks this on every push (`cargo deny check licenses`, `npm run check:licenses`).
**Addendum (M26):** `cargo deny` only checks the app's target platforms (macOS, Windows and Linux on x86_64 and aarch64;
`[graph] targets` in `deny.toml`). Reason: `rustls-platform-verifier` brings the root certificates `webpki-root-certs`
(CDLA-Permissive-2.0, a data license) only for WebAssembly; they never reach a build of the app. `self_cell`
(Apache-2.0 OR GPL-2.0-only) is used under Apache-2.0.
**Addendum (M33-8):** The TOML and YAML grammars for syntax highlighting (textmate/toml.tmbundle,
textmate/yaml.tmbundle) are under the TextMate bundle license, which allows copying, use, modification, sale and
distribution without conditions and without warranty. That counts as equivalent to public domain and is allowed (record
in THIRD_PARTY_LICENSES.md). Grammars without a license (GLSL) or under GPL (Nginx, Gnuplot) stay out (D-134).
**Addendum (M39-5):** the allow list stays permissive although the app is under GPL-3.0-only (D-143). All shipped
packages were checked for compatibility with GPL-3.0: the MPL-2.0 packages (BlockNote, cssparser, selectors, dtoa-short,
option-ext, the Terraform grammar) carry no notice “Incompatible With Secondary Licenses”; Apache-2.0, BSL-1.0,
Unicode-3.0, CC0-1.0, Zlib and the TextMate bundle license are compatible; OFL-1.1 fonts are separate files. Where a
package offers a choice, the permissive license stays chosen (jszip: MIT, self_cell: Apache-2.0, r-efi: MIT). Copyleft
stays forbidden, so that the app can still be licensed under other terms ([CLA.md](../CLA.md)).

## D-16 Name and design (preliminary)

**Decision:** Working title **“Blattwerk”** with the bundle ID `de.blattwerk.desktop`; an own design (warm paper white
or dark slate, forest green accent, system fonts, Lucide icons, an own app icon). No design that resembles another
product. Before any distribution the name is checked at DPMA and EUIPO (M11-1); the bundle ID becomes final together with
a domain, because a changed bundle ID is a new app for macOS.
**Addendum:** The app is called al:turing (D-101, D-103).

## D-17 Languages

**Decision:** Code, comments, commit messages and identifiers in English. The interface is German and English through a
small i18n module (texts in JSON, no texts in code).
**Addendum (M39):** The documentation is in English (D-142).

## D-18 Platform order

Development and manual tests happen on macOS (Apple Silicon). Windows and Linux are built and tested in GitHub Actions
**from milestone M0**, so webview differences show up early.

## D-19 Very large pages

**Context (S2, part 2):** 2,000 blocks: editing in 7 ms (smooth). 10,000 blocks: 35 ms p50 / 66 ms max (noticeable),
building the page ~3.5 s. The requirements ask for a first screen within 300 ms and typing within 50 ms p95 for a
10,000-block page, with incremental loading (BH-BIG-01…03) and a notice only from 20,000 blocks (BH-BIG-06).
**Decision:** No own editor virtualisation for the MVP (BlockNote/ProseMirror always render the whole document). The
targets apply up to 2,000 blocks (performance test in CI). Above that, a subtle notice from ~3,000 blocks offers “Split
page from here”, and large insertions (imports) run in chunks with progress. BH-BIG-01…03 for 10,000 blocks are
**deliberately** not met in the MVP; optimising larger pages is a milestone of its own (M13, D-88).

## D-20 Data location

**Decision:** The live database lives in the app data folder (macOS: `~/Library/Application Support/<bundle-id>/`).
Backups may be copied to any folder (also cloud folders or external drives).
**Reasons:** Cloud sync services (iCloud Drive, OneDrive, Dropbox) can copy or replace an open SQLite file in the middle
of a write → risk of corruption. Finished backup files are closed and safe to copy. The app warns when a workspace is
opened in a known cloud folder.

## D-21 Version history

**Decision:** Automatic snapshots per page (after 5 minutes of rest, at the latest every 30 minutes of active editing,
when leaving the page and before risky operations – BH-SAVE-08), named versions on request. Restoring writes the old
content as a **new change** (after an automatic snapshot “Before a restore”) – history is never rewritten. Retention:
ARCHITECTURE.md.
**Reasons:** It works the same with later sync, and nothing is lost when restoring.

## D-22 Tool caches

**Decision:** `CARGO_HOME`, the npm cache and the Playwright browsers can be redirected through environment variables
(`CARGO_HOME`, `npm_config_cache`, `PLAYWRIGHT_BROWSERS_PATH`), so a development machine can keep all tool caches in one
chosen folder. The Rust toolchain itself (rustup) is only read.
**Reasons:** Development leaves the rest of the system untouched; switching back to the defaults is one variable.
**Addendum (M39-3):** Without `PLAYWRIGHT_BROWSERS_PATH`, the Playwright scripts use a `.toolcache` folder next to the
checkout when one exists (`scripts/toolcache.mjs`); otherwise, and always in CI, Playwright keeps its default location.

## D-23 GitHub and CI

**Decision:** The CI workflow (M0-3) is written from the start and validated (D-31); until it runs on GitHub,
`npm run test:all` replaces it locally.
**Consequences:** Windows and Linux builds are tested once the repository is on GitHub (RISKS R-04).
**Addendum:** Development happens in a private repository whose CI runs on all three platforms; the public source
repository receives clean exports (D-142).
**Addendum (CI runner for macOS):** the check on macOS runs on GitHub's Intel runner (`macos-26-intel`) instead of
`macos-latest`. For days the Apple Silicon runners took no job (“not acquired … even after multiple attempts”, with
GitHub's notice of capacity constraints for macOS arm64), so every run failed on macOS while all other jobs passed. The
Intel runner has more memory (14 GB instead of 7 GB) for the Rust build. Alternatives: waiting for capacity (no
check until then), a macOS job that may fail without failing the run (a real macOS error would go unnoticed).
Consequences: the code is checked on Intel in CI and on Apple Silicon locally before every commit; once GitHub retires
its Intel images, the check goes back to `macos-latest`. The release build (`release.yml`) stays on `macos-latest`. The
Intel runner is slower, so time limits in unit tests allow ten times the value on CI runners (`src/test/timing.ts`,
TESTING.md §3) and stay strict locally.

## D-24 Code signing and automatic updates: not yet

**Decision:** No signing and no automatic updates while the app is not distributed. macOS builds get an ad-hoc signature
(free, required to start on Apple Silicon); updates are installed by hand. Distribution comes with milestone M12, with
the options from RELEASE.md: Apple Developer Program, Windows signing, an updater with an own key and a release channel
for binaries.
**Consequences:** `tauri-plugin-updater` is not included until then – no network access, nothing to maintain.

## D-25 Import of notebook archives: only “could”

**Decision:** Not in the MVP and not part of v1.0. Later only with a **finished library under an allowed license** (an
unchanged dependency, its source never used as a template) and only once the legal situation (patents, in particular the
packaging protocol specification) is settled. No own parser.
**Deviation from the requirements:** IO-03 is a “must” in REQUIREMENTS.md; for this project it is a **could**. Until
then, such content comes in through PDF export and copy and paste (BH-CP rules), and since M27 through the document
import (D-119).

## D-26 No further analysis of other products

**Decision:** The requirements written from public documentation are sufficient and the cleanest solution legally; no
further analysis of other programs takes place.

## D-27 License of the app itself

*Superseded by D-143: the app is licensed under GPL-3.0-only.*

**Decision:** **Proprietary, all rights reserved.** `package.json` has `"license": "UNLICENSED"` and `"private": true`,
`Cargo.toml` has `publish = false`.
**Reasons:** The safest and simplest choice: switching to an open-source license later is always possible, the other way
round is not (rights once granted cannot be taken back). It is compatible with all allowed dependencies, MPL-2.0
included, as long as their files stay unchanged (D-04).
**Addendum (M39):** The public repository carries a `LICENSE` file stating “All rights reserved” with the copyright of
maevio; publishing the source grants no rights of use (D-142).

## D-28 Test material for imports

**Decision:** Development never accesses accounts of other services. Import tests use a small, hand-made sample export
(Markdown and CSV, harmless test content) in `fixtures/import-synthetic.zip` and otherwise synthetic archives built from the format
description.
**Reasons:** No personal data in the repository and no account access, yet realistic test material.

## D-29 Cleaning up the spikes

**Decision:** The build artefacts of the spikes (`node_modules/`, `target/`, `dist/`, test databases, copied fonts,
together ~1.7 GB) were deleted; source, lock files and results stayed so every spike could be rebuilt.
**Status:** replaced by D-123 (the spike code is no longer in the repository).

## D-30 Advisories for Rust dependencies

**Context (M0-2):** `cargo deny check advisories` reported RUSTSEC-2024-0370: `proc-macro-error` is unmaintained. This is
**not** a vulnerability; the crate is only used at compile time, deep inside Tauri's Linux GTK bindings (gtk-rs 0.18),
and cannot be replaced by the project.
**Decision:** `unmaintained = "workspace"` in `deny.toml`: vulnerabilities **always** fail the check; “unmaintained”
fails only for direct dependencies. Single exceptions (`ignore`) only with an entry here.
**Reasons:** The safest variant that stays workable; deep transitive cases are solved by the Tauri project.
**Consequences:** Check with every Tauri update whether the advisory has disappeared.

## D-31 Validating the CI workflows

**Context (M0-3):** `actionlint` would need a system-wide installation or an npm package unmaintained since 2022;
`action-validator` is under GPL-3.0 (forbidden).
**Decision:** `scripts/validate-workflows.mjs` validates all workflows against the SchemaStore JSON schema (Apache-2.0,
stored in `scripts/schemas/`, usable offline) with `ajv` (MIT) and `yaml` (ISC), and requires every action to be pinned
to a version (`@vN`) or a commit hash. It runs in `npm run lint` and in CI.
**Limit:** Expressions such as `${{ … }}` are not checked as deeply as by actionlint; the real check is the run on GitHub.

## D-32 npm install scripts

**Context:** npm 11 asks before packages run install scripts. The only case so far: `fsevents` (an optional file
watcher on macOS that ships prebuilt binaries).
**Decision:** Install scripts are refused by default (`allowScripts` in `package.json`, `fsevents: false`); an exception
needs a reason recorded here.
**Reasons:** Install scripts are a typical supply-chain attack vector (RISKS R-17).

## D-33 Merging CRDT updates in Rust before applying them

**Context (M1-3):** The property test DS-T11 found a case in which yrs 0.28 never fully integrates updates with
insertions in the middle of a text when they are applied **one by one and in a different order** than created: of six
characters, three arrived – without duplicates and regardless of the number of transactions. Merged first with
`yrs::merge_updates_v1` and applied once, the result is always right (2,000 random cases).
**Decision:** The core never applies several updates one by one; it merges them first (`update_log::load_doc`). Every
future place that applies updates in Rust (indexer cache, import, sync) must do the same and gets a DS-T11-style test.
**Consequences:** Risk R-20. The minimal case is kept in `crates/notiz-core/tests/convergence.proptest-regressions`;
reporting it upstream is still open.

## D-34 Document ID in the body of binary IPC messages

**Context (M1-9):** D-11 planned the document ID in a header of the IPC message, but Tauri's test mocks (`mockIPC`) do
not pass headers on, so the fake backend could not identify the document.
**Decision:** The frame format `u16 little-endian length | document ID (UTF-8) | Yjs update`, implemented in
`src/core/ipc/frame.ts` and `src-tauri/src/commands/frame.rs`, both tested (including an identical byte layout).
**Consequences:** The real app and the fake backend behave the same; this replaces the header variant of D-11.

## D-35 App data during development

**Context (M1-9):** From M1-9 the app creates a workspace at start, by default in the app data folder. macOS also creates
cache folders for every app with a webview (`~/Library/WebKit/<bundle-id>`, `~/Library/Caches/<bundle-id>`), which
cannot be redirected.
**Decision:** Debug builds use `NOTIZ_DATA_DIR` when it is set (for example `target/dev-data` in the project), so the
workspace and journal of development stay inside the project. The cache folders macOS creates are accepted.

## D-36 Trash without automatic deletion

**Context (M2-6):** The roadmap mentioned a period of 30 days (adjustable, at least 7). Emptying the trash automatically
after that period would delete without an explicit confirmation, which DEVELOPMENT.md forbids.
**Decision:** Pages stay in the trash until the user deletes them permanently. After the period (30 days by default,
never below 7, adjustable since M5-4) the trash offers “Delete expired permanently” – again with a confirmation dialog.
Permanent deletion removes the pages from the page tree; their content documents stay in the database (and in backups)
until an own clean-up function removes them. Permanent deletion can still be undone right afterwards with Cmd/Ctrl+Z in
the page tree.
**Reasons:** The safest variant; the user stays in control.

## D-37 TypeScript strictness

**Context (M3-1):** Besides `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` were enabled. The
BlockNote 0.56 types are not written for `exactOptionalPropertyTypes`; `BlockNoteView` could not be used without casts.
**Decision:** `exactOptionalPropertyTypes` is off; `strict` and `noUncheckedIndexedAccess` stay.
**Reasons:** Better one option less than hidden casts at the library boundary.

## D-38 No React StrictMode

**Context:** StrictMode around the editor is forbidden (the double mount binds two editors to one Yjs document, spike
S2), and React cannot switch StrictMode off for a subtree.
**Decision:** The app renders without StrictMode; tests and lint cover the other checks.

## D-39 Block types in the MVP editor

**Context:** BlockNote ships picture, video, audio and file blocks. Without our attachment store they would embed files
through web addresses – blocked by the strict CSP and contrary to local-first.
**Decision:** The editor schema (`features/editor/schema.ts`) contains only paragraph, heading, bullet list, numbered
list, to-do, toggle list, quote, code, table and divider. Media blocks come back through the attachment store (M3-4); a
test ensures they are absent until then.
**Consequences:** Quotes are created with Cmd/Ctrl+Alt+Q (BlockNote has no `> ` input rule) and through the insert menu.
The editor's look comes from our tokens (`features/editor/theme.ts`), not from the default styling.

## D-40 Insert menu, block handle and dragging blocks

**Context:** BlockNote provides the insert menu (“/”), the block handle and block dragging. Gaps: no duplicate and no
“turn into” in the handle menu; the German texts split collapsible headings over two differently named groups; no
nesting by dragging (BH-DND-03); after dragging and menu actions the focus is not in the text.
**Decision:**
- Insert menu = BlockNote's menu with our schema (headings 1–3 only, ED-03) and one correction: collapsible headings are
  listed under “Headings”, and every group appears exactly once (`features/editor/slashMenu.ts`).
- Handle menu: turn into, duplicate, delete (own actions in `blockActions.ts`, applied to all selected blocks when the
  block belongs to the selection), plus colours and table header row/column from BlockNote.
- Dragging: BlockNote's own function (single and multiple blocks, IDs kept, one undo step). **Nesting by dragging** needs
  own drop logic with a matching drop indicator → task M3-11 (D-47).
- **Undo outside the text:** with the focus on the handle, the handle menu or nowhere, the editor routes Cmd/Ctrl+Z and
  redo to its own undo (`historyKeys.ts`). Otherwise the webview's undo applies and, in WebKit, takes back more than the
  last action. Moving the focus into the text after menu actions was rejected: Chromium then leaves the handle at the old
  block.

## D-41 Pictures in the editor through the attachment store

**Context:** BlockNote's picture block stores a `url` and loads the picture from there. For local-first and the strict
CSP, neither a web address nor a file path may be stored in the document.
**Decision:**
- Inserted pictures (file dialog, clipboard, dragging) go byte-exact into the attachment store through `put_attachment`
  (SHA-256, atomic, deduplicated, MED-03). The file is durable before its database row exists.
- The document stores only `attachment:<sha256>`. For display, `load_attachment` returns the bytes (verified against the
  hash in Rust) with their MIME type; the editor shows them as a `blob:` URL (allowed by the CSP). Every picture is loaded
  once per session; pictures are immutable. No own URL protocol and no asset access to file paths – the same path works
  in web mode with the fake backend.
- Binary format in both directions: the existing frame `u16 length | header | payload` (header = JSON with type and name
  or MIME type).
- The file panel of new picture blocks offers only “Upload”, not “Embed” (web address). Alternative text = file name.

## D-42 Links and page links

**Context:** BlockNote opens clicked links with `window.open` – in a desktop app the page would load in the app window or
not at all. ARCHITECTURE §8 requires links to open in the system browser after a confirmation.
**Decision:**
- A plain click on a link only places the cursor. Cmd/Ctrl+click or “Open in browser” in the link toolbar shows a
  confirmation with the full address; only then does the Rust command `open_external` open it with the system's default
  program. Only `http`, `https` and `mailto` are allowed (checked in Rust and in the frontend; `tel` since M36-3, D-137).
- `tauri-plugin-opener` is used only from Rust; the capabilities stay at `core:default`, so the frontend cannot call the
  opener itself.
- A navigation guard (`external::navigation_guard`) forbids the webview any navigation away from the app.
- **Page links** are an own inline element `pageRef` that stores only the page ID and always shows the live title from the
  workspace (renaming and moving break nothing; in the trash → struck through with a notice; permanently deleted → “Page
  not found”). Inserted with `[[` or “Page link” in the insert menu.
- A page created from that menu becomes a **subpage of the current page** and does not open (the user stays in the text).

## D-43 Pasting, undo steps and select all

**Context:** BlockNote provides pasting from HTML and Markdown, internal copies and undo through Yjs. But Yjs merges all
changes within 0.5 s into one step, and some paste rules of the requirements were missing.
**Decision:**
- **Undo steps** (`undoSteps.ts`): continuous typing in a block stays one step (until a 0.5 s pause). Every other change –
  Markdown shortcuts, formatting, pasting, dragging, cutting, block actions – is a step of its own, as are typing after a
  cursor jump and switching between inserting and deleting (BH-UR-02, -08, -09). Implemented with `stopCapturing()` on the
  Yjs undo manager before the change reaches Yjs.
- **Pasting** (`paste.ts`): HTML wins over Markdown-like plain text (BH-CP-03). Word lists become real lists (BH-CP-07).
  Tab-separated text becomes a table (BH-CP-08). Plain text with unambiguous Markdown syntax is pasted in two steps – raw,
  then converted – so the first undo restores the raw text (BH-CP-10). Other plain text is never guessed as Markdown.
  “Paste as plain text” with Cmd+Option+Shift+V or Ctrl+Shift+V (KB-09).
- **Pictures with web addresses** from pasted HTML keep their address but are never loaded (BH-CP-18).
- **Select all** in two stages (BH-SEL-04): first the block's text, then the page.

## D-44 Navigation, history and focus

**Context:** NAV-08/KB-23 ask for back and forward as in a browser, BH-FOC-07/-08 for restoring cursor, scroll position
and the last open page, BH-FOC-01/-05 for specific focus and Enter rules.
**Decision:**
- The **history** (`features/workspace/history.ts`) lives in memory only (at most 100 entries); pages in the trash are
  skipped. Shortcuts: Cmd+[ / Cmd+] on macOS (by key position, so they sit in the same place on a German keyboard),
  otherwise Alt+← / Alt+→.
- The **last open page** and the **cursor and scroll position per page** (at most 200 pages) are remembered as device
  view state in `localStorage` – no user data. The cursor is stored as block ID + character offset, so it finds its place
  after changes.
- After back/forward, after Enter in the title and when naming a **new** page in the tree, the focus moves into the text.
  A click into the page tree leaves the focus there (keyboard operation of the tree).
- Enter in the middle of a heading or quote: both parts keep the type, child blocks go to the second part (BH-FOC-05).

## D-45 Save status, error notice and rescue file

**Context:** OFF-12 and BH-SAVE-04/05 require an always visible save status and an error notice with cause and remedy
that does not disappear by itself.
**Decision:**
- **Status bar:** “All changes saved” appears only after Rust confirms and 0.3 s without a new change; “Saving …”, errors
  and “Saved in the emergency journal” appear at once. Next to it the time of the last backup (`backup_status`, re-read
  every 60 s).
- **Notice** at the top of the content (`role="alert"`) with cause and remedy per error kind (full, no permission, locked,
  damaged, other) and technical details. It stays across page switches and can only be closed once saving works again.
- **Rescue file** (“Save unsaved changes to a file”): all loaded documents as Markdown plus a comment with the full Yjs
  state each (base64, marker `blattwerk-recovery v1`). The location is chosen in the system dialog – for example a USB
  stick when the disk is full. Rust writes it atomically (`save_rescue_file`); `tauri-plugin-dialog` is used only from
  Rust, the frontend gets no file permissions.

## D-46 Large pages: notice and “Split page from here”

**Context:** D-19 plans a notice from ~3,000 blocks and splitting as one undo step instead of a virtualised editor.
**Decision:**
- From 3,000 blocks a subtle notice with instructions appears above the editor.
- “Split page from here” in the block handle menu (top-level blocks only, not the first): the blocks from there move with
  their IDs and children to a new page “<title> (part 2)” right after the current page. Only once the new page is durably
  saved are the blocks removed from the old page – a failure loses nothing.
- Undo in the old page brings the blocks back **and** moves the new page to the trash (instead of deleting it); redo
  splits again and restores the page from the trash. Linked through a marker on the Yjs undo step.

**Measurements (real app, debug build, MacBook Air M2):** 2,000 blocks = 550 KB, saving 19 ms, loading 70 ms; 10,000
blocks = 2.7 MB, saving 68 ms, loading 330 ms; a keystroke writes 20 bytes and is durable after ~10 ms regardless of the
page size (BH-BIG-05).

## D-47 Nesting by dragging

**Context:** BH-DND-03 requires a block dragged onto the indented area below another block to become that block's last
child, with a drop indicator showing exactly that (BH-DND-02). BlockNote 0.56 only drops into toggle blocks, and then as
the first child.
**Decision:** An own editor extension `nestOnDrop.ts`, without changing BlockNote:
- Pointer in the **lower half** of a block and **at least 24 px right** of the text start → an indented indicator below
  the block, BlockNote's sibling line hidden meanwhile. On drop the dragged blocks (also several selected ones) become the
  last children, IDs kept, one transaction = one undo step. Nothing can be dropped into itself or its own child.
- Otherwise BlockNote's normal move applies.
- While a block is dragged, BlockNote's formatting toolbar is hidden: it appeared above the dragged block and caught
  indicator and drop there.

**Consequence for tests:** BlockNote's handle has an intent delay (350 ms); tests hover blocks step by step, wait for the
handle and operate submenus with the keyboard.

## D-48 Undo history across page switches

**Context:** BH-UR-06 requires the undo history of a page to survive switching to another page and back within a session.
Editor and document used to be torn down on every switch.
**Decision:** The **8 most recently used pages** stay mounted but invisible (`app/PageStack.tsx`). Editor, Yjs document
and undo history stay intact without changing BlockNote. Only the visible page reacts to global keys, scrolling and focus
requests. Older pages are unloaded only after their changes are saved; pages in the trash drop out at once.
**Limits:** After more than 7 other pages, a language switch or a restart the history of a page starts anew. The number
can be changed through `ui.keepPages` in `localStorage`; more kept pages cost memory, especially for very large pages.

## D-49 Search indexer

**Context:** M4-1 – text, titles and page links should become searchable by themselves (D-10) without slowing down typing.
**Decision:**
- An own background thread (`indexer.rs`) with its own read connection; writes go through the writer thread only. Every
  saved update reports its document; indexing happens after 1 s of quiet, at the latest 2 s after the first change.
- `index_state` records per document up to which update it is indexed. At start the indexer catches up with everything
  saved afterwards (for example after a crash between saving and indexing). On errors the state stays and the indexer
  retries; the error can be queried (`search_index_error`).
- A projection table `page_text` (migration 0003) holds the **original text** for excerpts; `page_fts` has the same
  `rowid` and holds the **normalised** text, so a page can be replaced without searching the index.
- Each round handles the page tree first (titles, page projection), then the pages. Documents without an entry in the
  tree are not indexed; pages in the trash are (the search hides them, and a restored page is found again at once).
- The text extraction reads BlockNote's structure with yrs; a fixture created by the real editor guards the format.

## D-50 Search query

**Context:** M4-2 – whatever is typed into the search field must never cause an FTS5 syntax error, and results should be
ranked (SR-03) and shown with an excerpt.
**Decision (`search.rs`):**
- Input = words and “phrases” in quotes (an open quote runs to the end). Every piece is normalised (D-10) and quoted as an
  FTS5 string, so operators such as `AND`, `NEAR(`, `*`, `-` and `:` are ordinary text. Pieces without letters or digits
  are dropped. All pieces must occur (AND).
- The last word is a prefix while the input does not end in a space or quote (typing).
- Ranking: matches in the title first, otherwise `bm25` with title weight 10.
- Pages in the trash and everything below them are left out (a recursive query that terminates even with cycles).
- Result per page: title with highlights, path (titles of the ancestors), an excerpt of ~160 characters starting shortly
  before the first match, highlights of whole words – all from the original text, so “kuehl” highlights “Kühlschrank”.
- Benchmark with 10,000 pages: p95 16–21 ms (release build). The fake backend applies the same rules in a simple form
  (`src/test/fakeSearch.ts`).

## D-51 Quick switcher

**Context:** NAV-09/KB-02 – open pages by title with the keyboard, results before the next keystroke (PF-02).
**Decision:** The title search runs in the frontend over the page tree (no Rust call per key). Ranking: exact title >
title start > word start > contained > letters in order (fewer gaps and word starts count more); all typed words must
match; ties → shorter title, then alphabetical. Umlaut spellings count as equal, as in the full-text search (`fold.ts`
mirrors `search_text.rs`). Empty input shows the recently opened pages. Enter opens the page with the cursor in the text;
Escape returns the focus. 20,000 titles take less than 50 ms per query (unit test).

## D-52 Global search and jumping to the match

**Context:** SR-01/SR-03/KB-03 – search all pages, results while typing, a result opens the page at the match.
**Decision:** A dialog (Shift+Cmd/Ctrl+F) queries the core (`search`, D-50) on every input without delay; outdated answers
are dropped. Each result shows title, path and highlighted excerpt; Enter before results arrive opens the best one once
they are there. On opening, the editor selects the first word of the page that starts with a search word (same folding as
the search) and scrolls it into view – after restoring the page's cursor and scroll position. If the match is only in the
title, the cursor stays where it was. Escape returns the focus (BH-FOC-10).
**Character ranges:** The core counts highlights in Unicode characters, the browser in UTF-16 units; the interface
converts (`charRanges.ts`), otherwise highlights after an emoji would shift. The same bug was found and fixed in
`fold.ts`.

## D-53 Search inside a page

**Context:** SR-02/KB-04/BH-BIG-04 – highlight matches in the open page and jump between them, also in collapsed blocks
and large pages.
**Decision:**
- A bar at the top of the page that stays visible while scrolling. Cmd/Ctrl+F opens it, Enter/Cmd+G/F3 jump forward,
  with Shift backward, wrapping around. Escape closes it, leaving the current match selected with the cursor there;
  without a match the focus returns to where it was (BH-FOC-10).
- Matches are substrings **anywhere in a word** (like a browser search), with the same folding as the global search. A
  match may cross formatting changes (“**Kühl**schrank”), but not page links or block boundaries.
- Highlights are decorations only (ProseMirror decorations): document, saving and undo history stay untouched.
- Collapsed blocks (BH-BIG-04): the counter includes their matches; jumping there expands the surrounding blocks through
  the editor's toggle button (expansion is view state of the library, not document content). The editor renders the
  whole page, so the search finds all matches; 3,000 blocks take < 200 ms (unit test).
- New direct dependencies `prosemirror-view` and `prosemirror-model` in exactly the versions BlockNote brings (one copy,
  otherwise decorations have no effect), MIT. New colour tokens `findHit`/`findCurrent`, checked in light and dark.

## D-54 Indexer: retries and returning pages (review of M4)

**Decision:**
- When a page (re)appears in the page tree – for example through undo and redo of its creation – its content is
  re-indexed in the same round; before, it was found only by its title until its text changed.
- Errors while catching up after start and during a rebuild are reported (`search_index_error`) instead of swallowed.
  Failed documents are retried after 30 s, not only after the next change; the error disappears only when a round
  succeeds completely.
- `load_doc` reads snapshot and later updates in **one** query. Two separate queries could have missed updates between
  two snapshots once compaction runs in parallel; the change closes the gap before compaction is used in production.
- Search inside a page re-scans the whole page on every change while the bar is open (~15 ms for 3,000 blocks, ~50 ms for
  10,000) – enough for the MVP; an incremental variant is only needed when very large pages become common (R-22).

## D-55 Version history implemented

**Context:** M5-1 – OFF-03/BH-SAVE-08 following D-21: versions per page, preview, named versions, restore.
**Decision:**
- **Automatic versions in the core** (thread `versioner`): 5 minutes after the last change, at the latest 30 minutes after
  the first one, when leaving a page (the frontend waits for saving and calls `version_point`) and when quitting. A version
  is stored only if the page changed since its last version; then the retention rules (D-21) apply.
- **Named versions** through “Name current state” (up to 100 characters); unsaved changes are saved first.
- **Restoring in the frontend on the Yjs document:** load the version and prepare copies → wait until everything typed
  is saved (at most 10 s, otherwise abort) → the core saves “Before a restore” → the old content replaces the current one
  as **one** new change. Copies (Yjs `clone`) keep block IDs, formatting, links and pictures exactly. If a step fails, the
  page stays unchanged. Cmd+Z does not undo a restore (the editor tracks only typing) – the version “Before a restore”
  covers that.
- **Preview** with the real editor, read-only, on a copy of the state.
- BlockNote's built-in versioning (`YjsVersioningExtension`) was evaluated and not used: it ties the history to the editor
  and an own storage contract, while our versions live in the core and also cover canvases and collections.
- Comparing two states and restoring single blocks followed in M5-8 (D-62).

## D-56 Lossless export and import

**Context:** M5-2 – IO-15/DS-T18: a documented, versioned format; a re-import yields an identical data set.
**Decision:**
- A **ZIP archive** with `manifest.json`, one JSON file per page and the attachments unchanged
  ([EXPORT_FORMAT.md](EXPORT_FORMAT.md)). Every operating system opens ZIP without extra software. Library `zip` with
  Deflate only (MIT; dependencies MIT/Apache-2.0/Zlib, allowed under D-15).
- **Page content as a readable tree** (elements with attributes, text with formatting), not as Yjs binary data, so the
  format can be understood without the app. The import builds new documents from it; round trip and rendering are tested
  (Rust: byte-identical round trip and canonical content comparison; Vitest: BlockNote shows the imported page with the
  same blocks as the original).
- **Deterministic:** the same data yields the same archive (fixed order and timestamps, sorted keys, no export date) – the
  basis for the rule that unaffected elements stay byte-identical.
- **Import only into a workspace without pages**; IDs are kept, so page links keep working. If pages or documents with
  the same ID exist, the core refuses. The whole archive is checked first, then attachments are stored, then everything
  else in one transaction: all or nothing.
- Paths are chosen in system dialogs from Rust; the frontend sees no path in advance and has no file permissions. The
  export reads through its own connection in one read transaction (a consistent state while saving continues).
- Values that are `undefined` (for example a picture width) are omitted instead of exported as `null` – equivalent for
  the editor, `null` would not be (found by a test).
- **Not included:** version history (pages rebuilt from JSON get a new CRDT history), device and workspace IDs,
  projections.

## D-57 Markdown export

**Context:** M5-3 – IO-11: a page, a subtree or everything; pictures as files, links as relative links, readable file
names without ID suffixes; folder structure = page tree.
**Decision:**
- **One ZIP instead of writing into a folder:** written atomically, it never overwrites the user's files. Unpacking
  yields the folder structure.
- **In the core (Rust)** from the same content tree as the lossless export; deterministic and tested with golden files.
  BlockNote's own (lossy) Markdown conversion is not used: it knows neither our page links nor our attachments and would
  not run without the interface.
- Folder rule: `Page.md` plus a folder `Page/` for subpages. Names: the title, sanitised for all three operating systems,
  duplicates (ignoring case) get “ (2)”. Pictures go into an attachments folder; only pictures of exported pages.
- No front matter as long as pages have no properties; the title is written as `# Title`. What Markdown cannot represent
  is listed in EXPORT_FORMAT.md.

## D-58 Settings: storage location, backups, network

**Context:** M5-4 – SET-01, SET-06, SET-10, OFF-01, OFF-05 and D-20.
**Decision:**
- **Device settings** live in `settings.json` in the app's configuration folder (development: in `NOTIZ_DATA_DIR`),
  written atomically, never in the workspace (its location is itself a setting). A damaged file is an error – silently
  falling back to defaults could open another, empty workspace.
- **Storage location:** shown with its kind (this computer / cloud service / network drive / external drive, detected
  from the path, `location.rs`) and a warning for risky places (D-20). **Moving:** choose a folder → the app creates its
  own subfolder there (`alturing`; formerly `Blattwerk`), never writing into the chosen folder directly → check (empty,
  not inside the workspace) → close, copy every file atomically and compare by SHA-256 → open at the new place → only then
  save the setting. On any error the app reopens the old place. **The old folder is never deleted** (a notice tells the
  user).
- If a chosen location is missing at start (external drive not connected), the app starts **without** a workspace and
  says why – instead of silently creating a new, empty one. The default location can be restored.
- **Backups:** automatic at the chosen interval (15 minutes to daily, hourly by default), only after changes; “Back up
  now”; a list with **Check** (test restore: hash, integrity check) and **Restore** (the current state is backed up first
  and also copied to `recovered/`; then the interface reloads). Retention stays the fixed grandfather-father-son rule; an
  adjustable count (SET-06) would be another way to delete backups and is deliberately not built.
- **Second location:** `<location>/alturing-Backups/<workspace ID>/` receives the newest backup (with its own list and
  the same rotation, removing only backups it copied itself) and all attachments (never deleted). Cloud folders are fine
  here (closed files, D-20).
- **Network and privacy:** a page with the promise “no account, no telemetry, no connection on its own” and the future
  network features as switched-off, saved switches.
- Entry: the gear at the bottom of the sidebar and Cmd/Ctrl+,.

## D-59 First start, several workspaces, start time

**Context:** M5-5 – welcome view, creating and opening workspaces (NAV-25), backup before migration (OFF-13), fast start
(OFF-14), DS-T08.
**Decision:**
- **Welcome view** only while the workspace is empty and the view was never answered (a flag in the device settings):
  create the first page, import an export or open an existing workspace; “Later”. Existing workspaces never see it.
- **Workspaces:** a switcher at the top of the sidebar. “New”: name first, then location; the app creates a folder with
  that name (only new or empty). “Open”: only folders containing a workspace – never silently a new, empty one.
  Switching: back up (if changed) and close the open one, open the other, only then remember it; on any error the
  previous one opens again. Known workspaces are stored in the device settings, and `switch_workspace` accepts only
  those paths.
- **OFF-13** was already implemented (`db::open` backs up before every migration). **DS-T08:** sample databases of every
  schema version live in `fixtures/`, created with the migrations of their time; the test opens each with today's app and
  checks migration, contents, versions, search and the backup before. Before every new migration the sample database of
  the then current version is added (`UPDATE_FIXTURES=1`).
- **OFF-14:** measuring points “workspace ready” and “first page editable” in the frontend, process start from Rust; the
  self-test `startup` measures in the real app.
- Not yet: restoring a backup “into a new workspace” (OFF-05) – a backup carries its workspace's ID, and two workspaces
  with the same ID would share the emergency journal; that needs a new ID on restore.

## D-60 Outside changes to the database

**Context:** M5-6 – BH-SAVE-09/OFF-07: if another program (typically a sync service) changes the files while the app
runs, the app must notice, must never overwrite silently, and merges or keeps both states.
**Decision:**
- Before **every write** the writer thread checks the identity of the database file (macOS/Linux: device + inode,
  Windows: creation time) and `PRAGMA data_version` of its connection (`watch.rs`); a watcher also checks every 2 s.
- **Written from outside** (another process, same file): SQLite keeps it consistent and CRDT changes add up – nothing is
  lost. The interface reloads the open documents and shows a notice.
- **File replaced:** writing on would go into the detached old file and be gone at the next start. So the writer refuses
  and saving goes to the emergency journal. Then: the own state is copied through the backup API to
  `recovered/<time>-own-state.sqlite`, the database is closed, **the own WAL/SHM files are moved next to the copy**, the new
  file is opened (replaying the journal) and the own state is merged into it through the CRDT (`merge_from`: missing
  documents created, otherwise only missing updates appended). The interface also resends the full state of all open
  documents (harmless thanks to the merge) and shows where the own state is.
- **Found in testing:** SQLite no longer folds the WAL file into a moved database on close and leaves it behind. Next to
  the new file it would be read as part of it – the outside changes would be invisible, and a later checkpoint would
  corrupt the file. The watcher therefore remembers the identity of `-wal`/`-shm` when opening and moves only files proven
  to be its own (never deletes).
- Limits: if the replacing file is a different workspace (another ID), queued journal entries for the own workspace stay
  where they are; the own state is in `recovered/` and in the open pages. If the app crashes while the file is replaced,
  SQLite may apply the leftover WAL file to the foreign file at the next start (R-23) – one more reason the app warns
  against sync folders (D-20, D-58).

## D-61 Hardening and version 0.1.0

**Context:** M5-7 – data sets, DS tests, measurements, a local ad-hoc signed build, changelog; review of M5.
**Decision:**
- **Test data generator** as a Rust example (`crates/notiz-core/examples/generate_testdata.rs`, never shipped),
  reproducible through a seed, writing a data folder for `NOTIZ_DATA_DIR`. *Small* as in the requirements; *large* with
  20,000 pages, ~1 million blocks and 20,000 attachments of 10 KB each by default (`--attachment-bytes 524288` for the full
  10 GB).
- **Measurements** of the core operations in release mode with `--measure` (opening, index build, search, loading a page,
  backup); the interface's start time with the self-test `startup` (debug build, because `NOTIZ_DATA_DIR` and self-tests
  only work there – they must have no effect in a shipped app).
- **Ad-hoc signature** through `bundle.macOS.signingIdentity = "-"` (no account, D-24); the first start needs right-click →
  Open. The version 0.1.0 lives in `package.json`, `tauri.conf.json` and the Cargo workspace.
- Review of M5: file name suggestions moved into the translations; a brake against repeatedly reopening after “file
  replaced” (at most once a minute; meanwhile writing stays blocked and goes to the journal) for file systems with
  unstable file identities (R-24); DS-T07 also checks attachments; DS-T23 added.

## D-62 Comparing versions, bringing back single blocks

**Context:** M5-8 – the rest of OFF-03 (D-55): two states with highlighted differences; bringing back single blocks.
**Decision:**
- **Comparison in the version dialog** through the switch “View | Compare”: on the left the chosen state, on the right
  “Compare with” (the current state by default, or any other version).
- **Matching by block ID** instead of by text: an edited block stays one row, its changed words are marked (`<del>`/`<ins>`,
  not only by colour). Moved blocks are found through the longest sequence of common blocks in the same order
  (O(n log n), 20,000 blocks in under 0.5 s); indenting and outdenting count as moved. Changes of type or formatting count
  as changed, even with the same text. Long unchanged stretches collapse (one block of context each). The view is a simple
  table of its own (type + text), not the editor: two editors side by side would be slow for large pages and could not
  mark differences.
- **Bringing back single blocks** only into the current state: an existing block gets its old content (type, properties,
  formatted text) back while its children stay; a removed block returns with its removed children after the nearest
  earlier sibling that still exists, otherwise at the start of its parent, or – if that is missing too – in its place.
  Block IDs stay unique. Every restore is a change to the Yjs document (copies through `clone`, as in D-55).
- **Safety:** before the first block is brought back in an open dialog, the state is saved as the version “Before a
  restore”; further blocks in the same dialog build on it. Cmd+Z does not undo it (as in D-55).

## D-63 Integrity check in the background, notice after start

**Context:** M5-9 – PF-01 (start ≤ 1 s regardless of the data size). Opening *large* took 0.40 s warm, spent in
`quick_check` (which reads the whole 202 MB file) and above all in cleaning up temp files in 17,450 attachment folders
(0.38 s).
**Decision:**
- **Check in the background, write lock until the result:** if the start needs no write (schema current, IDs and page tree
  present, journal empty), the core opens without waiting and runs `quick_check` on its own read connection. The writer
  thread waits for the result before **every** write; saves queue meanwhile (“Saving …”, under 1 s). Reading before is
  harmless; writing into an unchecked file never happens. If the start must write (migration, new database, replaying the
  journal, creating the page tree), the check runs first as before.
- **Corruption found after start:** all writes are refused and go to the journal. The app shell (thread
  `integrity-watch`, every 0.5 s) closes the workspace and reopens it with the check first: damaged file to `recovered/`,
  newest verified backup restored, journal taken over (as DS-T06 at start). The window saves pending changes and reloads.
  If the check cannot run (for example a read error), writing stays blocked and a notice asks for a restart; no backup is
  restored, because no corruption is established.
- **At most 30 s of waiting** (review of M5): if the check takes longer (slow or hanging drive), writes are refused and go
  to the journal instead of waiting forever; once the check passes, saving resumes.
- **Temp files of attachments** are cleaned up in the background, sparing those of the running process.
- **Notice after start (BH-SAVE-07):** `take_startup_notice` reports once per opening what the start did (backup restored
  because of damage or a missing file, changes taken over from the journal, journal not yet replayable); the interface
  shows it with the folder of the damaged file.
- **Result:** opening *large* in 5.7 ms instead of 0.40 s (release, warm), the check done after ~0.6 s in the background;
  interface usable after 0.67–0.73 s (debug build) – as fast as with *small*.

## D-64 Salvage from a damaged database

**Context:** M5-10 – R-25: after restoring a backup (DS-T06) all changes since the backup were missing, and journal entries
building on them stayed invisible (Yjs waits for the missing predecessors).
**Decision:**
- **After every restore** (at start or after the background check) `salvage` reads the damaged file in `recovered/`
  **read-only** and merges every readable document into the restored state through the CRDT (like `merge_from`, D-60) –
  **before** the journal is replayed. Each document is read like a normal load (newest version + later changes), so the
  versions saved at quit help too.
- **Unreadable documents** are skipped and reported with their title from the page tree; for them the backup's state
  applies. If the page tree itself is unreadable, the notice says that newer pages may be missing. If the file cannot be
  read at all, that is reported **once**. Salvage never makes opening fail; the damaged file stays unchanged.
- **Without a valid backup** the readable documents go into the new, empty database, which takes over the workspace's
  identity (ID – the journal is named after it –, name and, if readable, the page tree).
- **Cost:** every document is read in both files; at most ~6 s for *large* (release), only in the rare case of a restore.

## D-65 File attachments as blocks, opening with the system app

**Context:** M6-1 – MED-02: any file as a block with name, type and size, opened with the default app.
**Decision:**
- **The library's block format** (type `file`, properties `name`, `url`, `caption`) with an own rendering
  (`AttachmentBlock.tsx`): icon, name, type (file extension) and size from the attachment table, buttons “Open” and “Show
  in folder”. Stored like pictures in the attachment store (`attachment:<sha256>`, byte-exact, MED-03). Dropped files:
  pictures become picture blocks, everything else file blocks (BH-DND-09).
- **Opening through a read-only copy:** the core writes the attachment with its sanitised original name into its own
  folder (`<cache>/opened/<hash prefix>/<name>`) and opens it with the default app. Read-only, because attachments are
  immutable: an app should not save changes into a copy that could be mistaken for the original – it asks for a new place
  instead. A changed copy is never overwritten (a new copy goes next to it). The name cannot leave the folder.
- **Files that start programs** (extensions such as `.app`, `.command`, `.sh`, `.exe`, `.bat`, `.ps1`, `.jar`, `.lnk`,
  `.chm`, `.inf`, `.xll`; list in `opening.rs`) are **never** opened by the app; “Show in folder” shows the copy, and a
  notice explains why. The check uses the name of the copy actually written – what the system sees.
- The **search** finds file blocks by name and caption; the **Markdown export** links the file in the attachments folder.

## D-66 Previews and loading by visibility

**Context:** M6-2 – BH-BIG-09: previews first, the original only when needed; memory must not grow linearly with the
number of pictures on a page. The editor used to load every picture of a page completely as a `blob:` on opening (D-41)
and never released it within a session.
**Decision:**
- **Previews in the core** (`previews.rs`, library `image` 0.25 with PNG/JPEG/GIF/WebP only, MIT OR Apache-2.0): photos
  (JPEG, PNG, WebP) whose longer side exceeds 1600 pixels are scaled down for display (enough for the page width on Retina
  screens), created once and stored in the cache folder (`<cache>/previews/<hash>-1600-v1.jpg|png`). Camera orientation
  (EXIF) and colour profile are kept; transparency becomes PNG, otherwise JPEG (quality 85). Small pictures, GIFs
  (animation) and other formats (for example SVG, HEIC) are shown as originals, as is anything unreadable. The original
  stays unchanged (MED-03) and is what export, copying and “Open” use. The library's built-in limits protect against
  oversized pictures.
- **An own app protocol `bwfile://`:** the window loads pictures directly from the attachment store without a detour
  through JavaScript (no bytes, no `blob:` copies). The CSP allows it under `img-src`; the hash is checked as always. Web
  mode (tests) keeps `blob:` URLs.
- **Loading by visibility** (an own picture block in the library's format, `ImageBlock.tsx`): a picture gets its address
  only when it is less than two screen heights away from the visible area and gives it up further away; its size stays
  reserved, nothing jumps.
- **Result in the real app:** a page with 12 photos (3000 × 2000): one picture loaded at the top, one at the end, three
  requests in total, all as previews (1600 × 1067, ~53 KB).

## D-67 Cleaning up unused attachments – only with a confirmation

**Context:** M6-3 – ARCHITECTURE §5.1: attachments are deleted only after 90 days without a reference from any page and
any kept backup; DEVELOPMENT.md: no user data is deleted without an explicit confirmation.
**Decision:**
- An attachment is **in use** while the current state of a page (also in the trash), a version or a kept backup names it.
  Each document's state is read, not its change log, which contains every attachment ever inserted until compaction.
- **Scan** in the background at most once a day (first 3 minutes after start) and on request, on own read connections.
  What a backup names is cached per backup (by checksum) – backups never change. An unreadable backup aborts the scan:
  whatever it might name must not be deleted.
- A note “unused since” in the table `attachment_unused` (migration 0004), set by the first scan that finds the attachment
  unused; using or inserting it again removes the note.
- **Deletion only after a confirmation** in Settings → Storage, and only for attachments unused for at least 90 days. Right
  before, a new scan runs; note and rows are removed in one transaction on the writer thread, then the files. If the same
  content is inserted again at that moment, `put_attachment` writes the file anew. Copies at the second backup location
  stay. The re-scan of pages and versions runs in the same job on the writer thread as the deletion, so no save gets in
  between.
- The **cache** (no user data) cleans itself: unchanged open copies after 7 days, previews after 90 days without display.
  Changed open copies stay.
- **Cost:** about 3.5 s per database state for *large* (release), every backup only once.

## D-68 Large attachments in chunks; drag and drop through the webview

**Context:** M6-4 – R-27: inserted files went through the web interface to Rust as a whole (several GB → memory full).
The roadmap suggested taking files over by path in the core.
**Finding:** The window setting `dragDropEnabled` was on (Tauri's default). Then Tauri intercepts every drag over the
window and reports only file paths as its own event, so the webview never sees the drop. The editor, however, relies on
the webview's drag and drop (moving blocks by the handle, dropping files, BH-DND-01/09). The UI tests run in a browser
and could not notice.
**Decision:**
- `dragDropEnabled: false`: drag and drop goes through the webview again – blocks and files from the Finder. A file dropped
  outside the editor opens nothing (the navigation guard allows no `file:` URL).
- **No paths:** the webview does not expose file paths for security reasons. Instead, files above 8 MB travel **in
  chunks** (`upload_begin`, `upload_chunk`, `upload_finish`, `upload_abort`): the interface reads one chunk at a time; the
  core writes it into a temp file in the attachment folder while computing the checksum, then renames it to the hash
  (atomic, with `fsync`). Aborted or failed uploads delete the temp file; leftovers after a crash are cleaned up at the next
  start. The same content is stored once.
- Result in the real app: 256 MB in 32 chunks in 3 s (debug build).

## D-69 Data model of collections

**Context:** M7-1 – collections (DB-01…36) must fit the CRDT model, show *large collections* (100,000 records) quickly
(BH-BIG-07) and must not slow down the start (PF-01). Details in [DATABASES.md](DATABASES.md).
**Decision:**
- Collection = page (kind `database`) + **collection document** (schema, options, views). Record = **a page document of
  its own** with blocks, `record` (collection, title as `Y.Text`, trash) and `values`.
- **Records are not part of the page tree** (workspace document): otherwise it would grow by up to 100,000 entries per
  collection, all loaded at start.
- Values: text as `Y.Text` (character-exact), single values as JSON with a type tag, sets (multi-select, files,
  relations) as nested `Y.Map` (add wins, checked in spike S4). Formulas and aggregations live only in the projection. A
  type change rewrites no values (the raw value stays, conversion happens on read).
- **Views from SQL projections** (`record`, `record_value`, `record_link`, `collection_property`): spike S4 with
  100,000 × 30 values – every query ≤ 65 ms, 209 MB.
- **Write API in the core** for values, titles, creating, trash and bulk changes: document and projection in one
  transaction, inverse operations for undo. The interface changes schema and views directly in the collection document.
- For single values set concurrently, Yjs decides deterministically (by device ID, not by clock) – enough for BH-OFF-05,
  where “the later change wins” is only a suggestion.

## D-70 First stage of collections

**Context:** M7-2 – creating a collection, managing the schema, system properties (after D-69).
**Decision:**
- **Write API** `create_records`, `set_record_title`, `trash_records` in the core: document and projection in one
  transaction. Title changes apply only the difference to the `Y.Text` (test: a concurrent change from a second device
  stays character-exact). The core writes timestamps as floating-point numbers like the frontend – large integers would
  arrive in JavaScript as `BigInt`.
- **The indexer** also maintains the projections `record` and `collection_property` for changes that do not come through
  the write API (schema from the frontend, versions, merging, journal, import); `rebuild_collections` rebuilds them.
  Records stay out of the search until M7-7.
- **System properties** (DB-13) are the fixed columns “Created” and “Modified” (from the document and its last change),
  not schema entries. Hiding and moving them is decided with views (M7-6).
- **Interface:** a “New collection” button in the sidebar; the collection page shows the records (title, created,
  modified, the collection's trash) and the properties (add, rename, move up/down, delete and restore). The page title is
  now a shared component (`features/workspace/PageTitle.tsx`).

## D-71 Record values

**Context:** M7-3 – text, number, select, multi-select, date, checkbox (after D-69, DATABASES.md §4, §7).
**Decision:**
- **Sets in a map of their own**, `valueItems`, at the top level of the record document instead of nested in `values` as
  first designed. Found in testing: a nested set has to be created first, and of two created concurrently only one
  survives – the other one's entries would be lost. For the same reason `addProperty` creates the `options` map right away.
- **One value per call** (`set_record_value`) instead of `set_values` as planned: the table needs no more for now. Several
  values in one transaction come with the first bulk change (paste, board, CSV), with a test.
- **Type change:** the interface first shows a preview from the projection, then saves a **named** version of the
  collection document (“Before changing the type of …” – named, so it is never cleaned up and reads well in the history),
  and only then changes `type`. If the version fails, nothing changes. Values are not rewritten; `records()` converts on
  read. What cannot be converted appears as “Old value: …” and stays stored.
- **`refresh_collection`:** the frontend writes the schema, the conversion reads the projection. After a type change the
  view must not wait for the indexer, so it saves and has the schema projected at once. Values of a property the projection
  does not know yet are shown unchanged, not omitted.
- **Numbers:** comma or point as decimal separator; “1.234,5” is not a number, because thousands and decimal separators
  cannot be told apart reliably. Percent is stored as entered (42 = “42 %”). Currencies: EUR, USD, GBP, CHF.
- **Dates:** the browser's fields (`date`, `datetime-local`), no new dependency. Days without a time zone, points in time
  as ISO with offset plus time zone name; sorting uses UTC. Switching off “Include time” only changes the display.
- **Formatting in text values (DB-04) comes with M7-7** (record as a page), because a table cell would need a small editor
  for it. `Y.Text` can carry attributes, and `replace_difference` leaves unchanged parts and their attributes alone; the
  format needs no change.
- **Undo for values** comes with the table's history (M7-4); `set_record_value` returns the previous value for it.

## D-72 Table view and queries

**Context:** M7-4 – a table that also carries 100,000 records (DB-18, BH-BIG-07), with its own history (BH-UR-01,
BH-UR-03).
**Decision:**
- **`query_view` in the core** (`collection/query.rs`) answers “which records, in which order, which slice” from the
  projections, with bound parameters instead of values in the SQL text. Multi-level sorting and filters (AND) already exist
  there because the measurement needs them; their interface comes with M7-6. In M7-4 a click on the header sorts by one
  column (ascending, descending, none).
- **Empty values always come last**, in both directions. The core decides where a new record appears (`record_position`):
  with “Created, descending” at the top, with a checkbox among the unchecked ones, with a filter perhaps not at all.
- **Sort columns follow the display.** `num` and `txt` in `record_value` come from the converted value, `json` stays the
  stored one. Otherwise a column changed from text to number would keep sorting like text. On a type change
  `store_properties` recomputes the rows of that property; the documents stay untouched (D-71).
- **Text order:** an own collation `bw_text` (`text_order.rs`) that ignores case and accents and sorts “ß” as “ss”,
  registered only on read connections. No index depends on it; the database stays readable without it.
- **One index `value_sort` per property instead of two sorted indexes** (migration 0007): the first sort took over 2 s
  with a cold system cache, because one lookup per record in the primary key touched almost the whole value table. The
  indexes from spike S4 did not help: records without a value must stay in the list (`LEFT JOIN`). `value_sort` keeps the
  values of a property together. The plan is pinned with `INDEXED BY`: a materialised subquery without an automatic index
  ran in quadratic time and hung.
- **Read cache of 64 MB** on the read connections (only an upper limit; durability is not affected).
- **Real table elements with CSS grid**, fixed row height and plain input fields instead of Mantine components in the
  cells: one screen holds hundreds of them. The focused row stays mounted while scrolled away, otherwise typed text would be
  lost.
- **Order and column widths** live in `views.default` of the collection document. The title column is always pinned, the
  column order follows the schema. Toggling the pin and reordering per view come with M7-6.
- **One history per collection page** (`actionHistory.ts`): values and records through the write API, schema and view
  through a `Y.UndoManager`, merged in the order they happened. Undoing “new record” moves the record to the trash; nothing
  is deleted. While typing, undo first takes back the typed text – handled by the app, because WebKit's own undo takes back
  more. After an undo the table scrolls to the changed row (BH-UR-04); it does not restore the cursor yet.
- **The trash of a collection** shows the first 200 entries and the total.

## D-73 Board and manual order

**Context:** M7-5 – board view (DB-19, BH-DND-12), before freely created views exist (M7-6).
**Decision:**
- **Two fixed views for now:** `views.default` (table) and `views.board`, with a switch above the view. The computer
  remembers which one is shown (`localStorage`), not the collection. M7-6 turns them into freely created views with the
  same fields.
- **One query per column**, each with a count and the first 50 cards; “Load more” fetches 50 more. A column with 50,000
  cards costs no more than one with 50. A virtualised column is not worth it.
- **The column “No selection” catches everything** that matches no active option: empty values, deleted options and old
  values of another type. Nothing falls off the board.
- **Positions instead of sort keys:** `manualOrder` is a `Y.Map<recordId, number>` on the same scale as the creation time
  (the draft used strings like `sortKey`). Only moved cards need an entry; all others stand at their creation time, and a
  moved card goes midway between its new neighbours. When there is no room left, the loaded cards of the column are
  redistributed. To keep that rare, records created together are spaced 1 ms apart.
- **Projection `view_position`** (migration 0008), so sorting stays in SQL and the indexer and `rebuild` maintain it.
- **One history step:** value and position are undone together. The interface therefore writes positions with its own
  origin, which the `Y.UndoManager` does not track. Steps can outlive the view that made them (switching from table to
  board), so the history itself now notifies the visible view (`subscribe`).
- **Keyboard:** Alt + arrow keys move a card, Enter edits its title.
- **WebKit:** the dragged card stays in the document, dimmed (otherwise WebKit cancels the drag), and the title is not a
  `<button>` (WebKit starts no drag there).

## D-74 Views, filters and sorting

**Context:** M7-6 – any number of named views (DB-25), filters per type (DB-26), multi-level sorting (DB-28).
**Decision:**
- **A view is an entry in `views`** with name, layout, order, filters, sorting, columns, widths and manual order. A
  collection without an entry shows a table; the entry is created at the first change, so opening writes nothing. The board
  from M7-5 is now such a view; there is no default board anymore.
- **Which view is open** is remembered by the computer, not the collection (D-73). Otherwise, with sync, one device would
  switch the other's view.
- **Deleting a view sets a flag** (`deletedAt`) and can be undone; the last view stays.
- **A view stores filters in its own form** (`StoredFilter`); only a query turns them into conditions for the core
  (`viewFilters.ts`). Unfinished filters and filters on deleted properties are kept and simply have no effect; “today” or
  “this week” are computed with the local date at query time. Conditions are combined with AND; groups with OR (DB-27,
  “Should”) follow later.
- **Date filters compare the calendar day as text** (`txt`), not the number: a point in time counts on the day it was
  entered in its time zone, a day without time is always exactly that day (G6). With UTC a filter “on 6 November” would be
  off by a day depending on the time zone. “Created” and “Modified” are real points in time and count from local midnight.
- **Multi-level sorting:** in the “Sort” dialog, or shift-click on a column header adds a level.
- **Columns** can be shown, hidden and reordered (arrows) per view, “Created” and “Modified” included; new properties go to
  the end. The title column can be unpinned but not hidden. Cards use the same list, at most four values. Reordering by
  dragging the column header is still missing.
- **Moving rows by hand** (DB-28): the handle at the title or Alt + arrow keys, as long as the view is not sorted; otherwise a
  notice explains why not. The order is the same as on the board (D-73). When there is no room, only the two neighbours are
  considered here: with rows from the same millisecond another row may shift along, which no longer arises since M7-5.
- **A new record that does not match the filter** is not shown, and a notice says so. Pre-filling filter values (the record
  taking over the filtered option) comes only if it is missed in daily use.

## D-75 Record as a page

**Context:** M7-7 – opening records (DB-32); records in search, page links and trash; formatting in text values (DB-04).
**Decision:**
- **Two ways, one page:** `RecordPage` shows title, values and blocks, both in the peek (a drawer next to the view) and as a
  full page. The part shared with normal pages (loading, versions, editor) is `PageBody`. Only the editor folder knows
  BlockNote.
- **Opening by ID:** `select(id)` opens pages from the tree directly and asks the core about everything else
  (`record_info`). Back/forward and reopening after start work for records too. The quick switcher does not list them.
- **Search:** title, text values and blocks of a record are indexed. Its location is the collection; it is hidden while it
  or the collection is in the trash. Migration 0009 has the indexer catch up existing records once.
- **Page links:** `[[` offers records as well as pages (`find_records`); a link asks the core for title and state and asks
  again whenever another page opens, so a title changed elsewhere appears then.
- **Trash:** the main trash also lists records with their collection (the first 200). Permanent deletion only after a
  confirmation and only from the trash; the core rejects anything else. It sets a flag in the document; the document stays,
  as with deleted pages, and a rebuild does not bring the record back. The number next to “Trash” still counts only pages:
  otherwise it would have to be re-queried on every record change.
- **Two histories:** title and values have their own (active while the focus is in the header), the blocks use the editor's.
  A history belongs to the open page: closing the peek ends it, like closing a page. Only moving to the trash goes into the
  collection's history, which lasts for the session (`historyOf`), because the page is closed afterwards.
- **Versions of a record** use the same view as pages and restore the **blocks**. Title and values stay unchanged; restoring
  values is still missing.
- **Formatting (DB-04):** a value type `RichText` with ranges per style (bold, italic, strikethrough), stored in the
  `Y.Text` as attributes, as in the editor. A change as plain `Text` leaves the formatting in place, so the table keeps its
  plain fields and a formatted value keeps its formatting. Formatting happens on the record page (Cmd/Ctrl+B, +I,
  +Shift+X) in a single-line `contenteditable` field; the table displays formatted values. Text is never inserted as HTML.
- **Merging at the edge:** if another device types exactly at the start of a formatted range, the typed text may take on the
  formatting. The result is the same on all devices and nothing is lost.

## D-76 CSV and collections in the export

**Context:** M7-8 – CSV in both directions (IO-06, IO-12), collections in the Markdown export. Found on the way: since M7-2
the lossless export (IO-15) and the Markdown export aborted with an error as soon as a collection existed. Nothing was lost
(backups were not affected), but the data could no longer be exported – and records would not have been included anyway.
**Decision:**
- **Export format version 2** with `collections/` and `records/` ([EXPORT_FORMAT.md](EXPORT_FORMAT.md)). Maps and texts are
  written generically (`$map`, `$text`) instead of field by field: whatever a document contains comes back, including fields
  of future versions. The round trip stays byte-identical; version 1 archives can still be imported.
- **Records are read and written one at a time**, never collected: with 100,000 of them memory would run out. Which
  documents are records is determined from the documents themselves, not from the projection, which may lag behind.
- **Large integers become floating point on import:** otherwise times like `createdAt` arrive in the frontend as `BigInt`
  and are no longer numbers. This already affected the page tree after a version 1 import.
- **An own CSV reader instead of a library:** RFC 4180 is small, and what goes beyond it (detecting the delimiter,
  Windows-1252) was needed anyway. A property test (proptest) ensures that whatever is written comes back exactly.
- **The webview never names a file:** the core remembers the file chosen in the system dialog; the interface only receives a
  preview and says which column goes where. At most 1 GB.
- **Import flow:** the interface creates new properties and missing options in the collection document and saves them; then
  the core creates all records in **one** transaction. What does not fit stays as text and appears as an “old value”. Undo
  moves all imported records to the trash together; the created properties are a step of their own. Progress and
  cancelling come with the import framework (M9-1).
- **“New collection” from CSV** means: create a collection, then “Import CSV”. A separate menu entry would save only one
  click.
- **Formulas in cells:** a field starting with `=` is written unchanged. The export reproduces the data exactly, and the data
  is the user's own. EXPORT_FORMAT.md documents this.
- **Exporting a large data set** uses its own read connection and sorts once: ranges per page would make it quadratic and
  hold up the app's reads.

## D-77 Text containers on the canvas: embedded editor islands

**Context:** M8-1, R-18 – Excalidraw only knows plain text, CV-02 asks for blocks (spike S5).
**Decision:**
- **A container is an Excalidraw element of type `embeddable`**, whose content is drawn by `renderEmbeddable`. Containers
  thereby take part in selection, moving, resizing, stacking order and lasso without the app re-implementing any of it. The
  alternative, an own layer above Excalidraw, would have to rebuild all of that.
- ~~The content of each container is a block document of its own~~ → replaced by D-81: the blocks live in the canvas
  document.
- **The editor is created only on activation**; otherwise the container shows its text as a simple view. 100 editors
  already cost 2.6 s in WebKit, and the requirements reckon with 500 containers.
- **The container stops key events** (`keydown`, `keyup`, `wheel`); otherwise Excalidraw would handle them.
- **Large canvases:** at 100 % everything stays smooth. At 10 % zoom with 50,000 strokes a frame takes 0.5–1 s, and
  Excalidraw offers no simplified rendering, so the target of BH-BIG-08 (50 frames/s) is missed there. This is accepted:
  the number is a suggestion in the requirements, that many strokes zoomed out that far are the rare case, and an own
  drawing layer would be a project of its own. Recorded as risk R-26; the fallback remains D-05 (own canvas).

## D-78 Canvas capsule: Excalidraw without network, loaded on demand

**Context:** M8-2 – implementing the conditions from D-05 (S2).
**Decision:**
- **Loading:** `features/canvas/CanvasView.tsx` loads `CanvasSurface.tsx` with `import()`. Only this folder knows
  Excalidraw. `npm run check:bundle` (also in CI) checks the finished build: Excalidraw is not in what every app start
  loads, no CDN address, Excalifont present, Xiaolai absent.
- **CDN address:** the Vite plugin `scripts/vite-excalidraw.ts` removes it from Excalidraw's code, both when building and
  when pre-bundling in development mode. The package's own files stay untouched. If the address shows up elsewhere after an
  update, the build aborts (and a test fails). Other addresses in the package (help links, recognising video links) stay as
  text: they load nothing on their own, and the CSP blocks them.
- **Fonts** are served as files from the app (`/excalidraw-assets/fonts/`). Without Xiaolai, Chinese, Japanese or Korean
  text asks for it locally once and is shown in the system font; on another computer it may therefore look different.
- **Switched off** in Excalidraw's menu: load, save, export, clear canvas, canvas background and theme. The canvas saves
  through the app's storage (M8-3).
- **Checked:** a production build in Chromium and WebKit under the app's CSP: no outgoing request, no CSP violation, text in
  Excalifont. `wasm-unsafe-eval` is not needed: Excalidraw uses WebAssembly only for font subsetting on export, which the
  app does not offer.

## D-79 Canvas in the document: elements as values, the document decides

**Context:** M8-3 – Excalidraw knows only a list of elements, while storage is the CRDT (D-05, condition 4).
**Decision:**
- **Shape:** the document (kind `canvas`) has two root maps. `elements`: per element ID one value with all fields except the
  points. `points`: per stroke its points and pressures. They are separate so that moving writes only a few bytes: a stroke
  with 2,000 points costs over 10 KB when drawn and under 300 bytes when moved.
- **Not one map per field:** 50,000 strokes with 30 fields each would be 1.5 million CRDT entries. The price: if two devices
  change the same element at the same time (one the colour, the other the position), one of them wins entirely. Strokes are
  never lost: they are a set with their own IDs (SY-02).
- **The document decides, not the element version:** unlike D-05, the binding compares no versions. Yjs picks the same
  winner on all devices when the same key is set concurrently; a second criterion next to it could make devices diverge.
  When applying a change, the element gets a higher version locally, because Excalidraw detects changes by it; that number
  is not written back. A test with random sequences checks that two devices end up showing the same.
- **One exception:** an element with unsaved changes (being dragged) stays as it is. Its save comes next and wins.
- **Writing happens at the end of a gesture,** not on every movement: a stroke grows with every point and would otherwise
  write all its points again and again. If the page is closed mid-gesture, what exists is saved. If the app crashes
  mid-stroke, that one stroke is missing – acceptable, since it is the input of that very moment.
- **Deleted elements** stay in the document (flag `isDeleted`, as in Excalidraw) but are not loaded into the scene on
  opening: otherwise they would cost memory and time for years.
- **Opening writes nothing.** Excalidraw's repairs on load (`restoreElements`) do not count as a change.
- **Undo** stays Excalidraw's own history: it applies to the open page, and its results are saved like any change. Changes
  applied from outside are not a step in it.
- **In the core:** the export (format 3, `canvases/<id>.json`) carries the maps unchanged; search and Markdown export read
  the texts in reading order (`canvas.rs`). Markdown has no notion of a surface, so a canvas appears there only as its
  text; drawings are part of the lossless export (an open format and images: IO-16, “Should”).

## D-80 Canvas page

**Context:** M8-4 – CV-01, CV-05, CV-06.
**Decision:**
- **Equal to the block page:** same tree, same title, same version history, same loading and releasing
  (`usePageDocument`), same search and exports (D-79). A new canvas is created with a button next to “New collection”.
- **Surface:** Excalidraw's surface has no edge, not even in negative coordinates, so “growing” needs no work (CV-05,
  BH-CV-05); whatever lies far out is brought back by “Show all”. There is no visible frame and no scroll bars.
- **Zoom (CV-06):** continuous with trackpad, Ctrl + mouse wheel and buttons, 10 % to 3000 %, around the pointer (so
  BH-CV-06 holds). Two own shortcuts at the top right: “Show all” and “100 %”. The viewport is not saved: on opening, the
  page shows its content.
- **Hidden:** Excalidraw's main menu, library, help and “More tools” (through CSS, as there are no switches for them). They
  lead to files, the project's website or online services. The help shortcut stays; its links open nothing in the app.
- **Versions:** shown as a read-only canvas; restoring writes the old state as a new change and marks later elements as
  deleted (`restoringCanvas`). There is no comparison for canvases.
- **Pictures** stay switched off as a tool until M8-5.

## D-81 Text containers and media on the canvas

**Context:** M8-5 – CV-02, CV-03, CV-04; builds on D-77 and changes one point there.
**Decision:**
- **The blocks of a container live in the canvas document** (`container:<element ID>`, an XML fragment of its own), not in
  a separate document as planned in D-77. Separate documents would have needed a life cycle per container: creation through
  the core, trash, export, indirect search, versions that do not match the canvas. This way a version of a canvas also
  restores its texts, search finds the canvas itself, and `[[` links originate from the canvas. The price: a canvas loads
  all its texts at once – no problem for text; pictures are attachments stored outside.
- **Without an editor a container shows plain text** (`StaticContainer`), read directly from the loaded fragment. The editor
  is created when working inside it (D-77). The simple view does not show inline formatting (bold, colours).
- **Creating:** click on an empty spot and type (BH-CV-01), double-click on an empty spot, or the tool “Text container” (key
  T) and a click. Right after a click on empty space, letters are therefore text, not shortcuts (R does not start a
  rectangle then), as the requirements ask. Otherwise shortcuts work as usual.
- **Excalidraw's own text tool is hidden:** two kinds of text would be confusing. Labels on shapes (double-click on a shape)
  stay. Plain texts still count for search and export.
- **Entering and leaving:** double-click or Enter enters, Escape or a click elsewhere leaves. Leaving an empty container
  removes it without an undo step of its own (BH-CV-03). After entering, the cursor is at the end of the text.
- **Size:** the height follows the content; the width is 360 points or set by hand. Deviation from BH-CV-02: the width does
  not grow by itself up to a maximum while typing.
- **Copying** within the canvas gives the copy its own blocks (`adoptCopies`). Copied from another canvas, a container
  arrives empty: the clipboard carries only the element.
- **Pictures** are Excalidraw image elements; the file is a normal attachment, and the `fileId` is `attachment:<hash>`. The
  clean-up thereby counts them as used (D-67) without knowing about canvases. Excalidraw receives the app's address instead
  of the bytes (D-66), so no large data is held in memory. Pictures inserted through the image tool are stored as originals
  but shown in Excalidraw's scaled-down version during the running session.
- **Other files** become a container with a file block, as on a page (CV-04). Document pages (MED-05, “Should”) are still
  missing.
- **Dropping and pasting** are handled by the page before Excalidraw: several files are placed offset (BH-DND-10), text
  becomes a container (BH-CP-15). Copied canvas elements stay Excalidraw's business.
- **A small transformation of Excalidraw's code at build time:** containers technically need a link but should not show a
  link icon. The Vite plugin removes the icon and its click area for containers; a test checks this against the installed
  version.

## D-82 Pen, eraser and lasso

**Context:** M8-6 – INK-01, INK-03, INK-05, INK-07.
**Decision:**
- **Pen:** Excalidraw's freehand tool. It reads the pressure of a real pen and stores it with the points (`pressures`,
  D-79); with a mouse the stroke is even. It stores no timestamps per point (BH-INK-02, “Should”).
- **Palette (INK-03):** five pens below the surface, selected with one click. Colour (six presets) and width (continuous) are
  set per pen. The palette belongs to this computer (`localStorage`, like the language), not to a page; colour and width are
  stored in every stroke. Excalidraw's properties panel is hidden while drawing; with strokes selected it appears and
  changes colour and width afterwards (INK-08).
- **Eraser (INK-05):** Excalidraw's eraser removes whole elements; one pass is one undo step. It also removes shapes. Text
  containers and pictures stay: their edge is easily crossed by accident, and they hold more than a line. They are removed
  by selecting them and pressing Delete. This is enforced afterwards (`keepFromEraser`), because Excalidraw has no switch for
  it; undo then shows a step that changes nothing for them.
- **Lasso (INK-07):** Excalidraw 0.18.1 has none, so the app adds a layer above the surface that only draws the outline. Rule
  according to BH-SEL-09: a stroke is selected from 60 % of its points inside, everything else only when entirely inside;
  locked elements never. The result is a normal selection: moving, scaling, rotating, copying and deleting come from
  Excalidraw, each as one step, and stroke widths stay the same when scaling (BH-INK-07). The lasso does not select groups as
  a whole, only what lies inside.

## D-83 Import framework: read first, then land at once

**Context:** M9-1 – IO-10 (own area, undoable as a whole, report with locations), BH-BIG-10 (background, progress,
cancel), BH-UR-12.
**Decision:**
- **Two phases:** a source (`ImportSource`) reads everything and collects pages and findings in memory; this takes time,
  shows progress and can be cancelled at any moment. Then everything lands in **one** transaction. Cancelling or an error
  leaves no page behind, and this last step stays short even for large imports.
- **Attachments** go into the attachment store while reading. If the import is cancelled, they are unused attachments like
  any other, and the clean-up offers them after 90 days (D-67). Deleting them right away would be risky: the same file could
  have been inserted elsewhere at the same time.
- **No snapshot beforehand** (unlike ARCHITECTURE §6 for risky operations): an import only adds, and existing documents are
  not touched.
- **Computation happens before saving**, on the background thread; the transaction only writes. The rows of large tables are
  still created inside it (as in the CSV import, M7-8).
- **The own area is a normal page** with the flag `importRoot` in the tree; everything imported lies below it. Its pages can
  be dragged out once they are wanted elsewhere. A table of its own or a quarantine mode would be more machinery without more
  use.
- **The report is the content of this page:** found, exported and backed up like any text, without a new table. It is
  written in the interface language of the import. The texts come from the interface; the core reports finding codes only.
- **Undo** moves this page with everything below it to the trash after a confirmation (BH-UR-12): deleting is a flag here
  too, and what existed before is never touched. Attachments disappear only after permanent deletion, through the clean-up.
- **In the background:** progress and cancel live in the status bar while work goes on. At the end nothing opens by itself
  (the user may be mid-sentence); the status bar offers “Open”. One import at a time.
- **Sort keys in the core:** the core creates them in the format of the frontend library (`sort_key.rs`), so imported pages
  can be moved there normally.

## D-84 Importing a Markdown archive

**Context:** M9-2 – IO-01. The format has no specification, and no real exports were available (D-28): testing uses
synthetic archives built from the format description only.
**Decision:**
- **Parsed in the core** with `pulldown-cmark` (MIT), not with the editor's Markdown reader: the import runs in the
  background without an open editor. That the blocks fit the editor is checked by the self-test `import-ui` in the real app.
  This matters, because the editor would discard what it does not understand.
- **Structure:** the ID at the end of file names is dropped. The title comes from the first heading, otherwise from the file
  name; the first heading counts as the title only if it matches the file name, otherwise it stays text. A folder belongs to
  the file of the same name; a folder without a file becomes an empty page. Multi-part exports are read together – but only
  if the archive itself contains no pages, only one level deep and at most 4 GB in total: a ZIP file next to pages is an
  attachment like any other.
- **Tables:** a CSV file becomes a collection; the `_all` file takes precedence. Types are guessed by the same detection as
  in the CSV dialog; a confirmation dialog per table (IO-06) is deliberately left out here, since an archive can contain
  dozens. Types can be changed afterwards (D-71). Cells that do not fit stay text and are listed in the report.
- **Rows as pages:** a page in the table's folder belongs to the row with its title. Its header lines `Column: value` are
  dropped if the column exists. If no row matches, it becomes a page of its own and is listed in the report. With equal
  titles, order decides.
- **Links** to pages and rows become real page links, including links to either CSV file of a table. Links to files become
  attachments (a picture or file block after the paragraph). Only `http`, `https` and `mailto` stay as addresses, because a
  foreign archive can contain anything (`javascript:`); pictures from the network are never loaded (BH-CP-18). A link
  without a target keeps its text and is listed in the report.
- **A file that cannot be stored** (disk full) ends the import without a visible result: it is not a missing link.
- **Files nobody references** land on the page of their folder; if there is none (top of the archive, or the folder of a
  table or row), they are only listed in the report. Subpages of a row go below the table, with a note in the report.
- **HTML** (callouts and the like) becomes its text, noted once per file in the report. Headings from level 4 become level
  3, because a page has three levels (ED-03).
- **Limits:** text up to 64 MB, files up to 1 GB, because they are held in memory while reading; larger ones are listed in the
  report. Lists deeper than 16 levels are flattened. Paths leading out of the archive are not read.
- **Formulas and relations** cannot be delivered by such an archive (it holds only computed text): they arrive as text. They
  cannot be recognised, so the report does not list them individually.

## D-85 Local release build

**Context:** M10-1, D-24.
**Decision:** a script instead of a manual checklist. It first checks everything that needs no change (version number
newer, nothing uncommitted, tag unused, changelog section not empty) and only then writes. On the Mac only the `.app` is
built; it is what gets installed by hand, and a disk image costs minutes more. Commit and tag come only at the end, after
the checks and the build have passed, and stay local. Details in [RELEASE.md](RELEASE.md).

## D-86 Trademark search for the former working name

**Context:** M11-1 – the app was developed under the working name “Blattwerk”, which had to be checked before
distribution. The search used TMview, the trademark search tool of the European trademark offices (without legal effect,
according to the tool itself). This is not legal advice; a professional check before distribution remains advisable.
**Result:** for a note app, classes 9 (software) and 42 (software services) matter.
- A registered mark of the same name in an EU member state covers computer programs and software (classes 9 and 42) – the
  same name for the same goods: a clear conflict, at least in that country.
- An EU word mark of the same name covers construction and product design in class 42 – a remote similarity, but EU-wide.
- Germany: no valid mark of that name in class 9.
**Decision:** private use is unaffected, but the app gets **a different name** before distribution (“choose a new name on
conflict”). A new name changes the bundle ID and thus the data folder of the app; migrating existing data is part of the
renaming (M11-3, done as M22-2 with a test, D-103).
**Addendum (M11-1): further candidates.**
- About 130 invented English names (pen, ink, leaf and page combined with woodland and landscape words) were checked with
  a “contains” search per name and a look at whether `<name>.com` has a name server; many otherwise free names are
  registered or parked. Limits: the search finds neither similar-sounding marks nor marks contained in only part of a
  name; a free domain is a hint, not proof; company registers, app stores and social networks were not checked.
- **“Enigma”:** registered for computer software in Germany and the EU (classes 9 and 42) – the same sign for the same
  goods. Compounds such as “Enigma Notes” keep “Enigma” as the dominant part. Not used as a product name; it remains the
  internal name of the password module ([ENIGMA.md](ENIGMA.md)).
- **“Turigma”:** no mark in Germany or the EU; the same name is registered in the UK for health services only (class 44),
  a similar-sounding mark exists in the USA for software, and the `.com` domain is taken. Not clearly free.
- The name finally chosen is al:turing (D-101); its trademark check is still open (M11-1).

## D-87 License notices in the app and legal pre-check

**Context:** M11-2 – whoever receives the app must be able to read the licenses of the software shipped with it. This is
not a legal review in the narrow sense; it records what could be checked and implemented.
**Decision:**
- **“About” in Settings** lists everything that ships: runtime npm packages, Rust crates (including build-time ones –
  rather one too many), the canvas fonts. Each package shows the license texts it ships itself (LICENSE, COPYING, NOTICE)
  and the address of its source code. MPL-2.0 (BlockNote) requires the latter: it must say where the source is available.
- **Packages without a license file of their own** (84, for example Excalidraw and the Radix packages) show the standard
  text of their license from the SPDX list (`scripts/licenses/texts/`). The copyright line is then missing, because the
  package ships none.
- **Generated at build time**, not maintained by hand: a Vite plugin builds the list from `package-lock.json` and
  `cargo metadata`. It is a separate chunk (about 1 MB) loaded only when “About” opens. A file fetched at runtime would not
  pass the CSP.
- **The same inventory** serves the license check (`scripts/licenses/inventory.mjs`): what is checked is what is shown.
**Pre-check (not legal advice):**
- **Third-party product names:** code, interface and documentation name no other note-taking products. The import is
  called “Markdown archive … (also from other apps)” and names no vendor.
- **Patents:** the app plays no media itself and ships no codecs; pictures, video and audio are displayed by the system
  component (webview). It reads open formats (Markdown, CSV, ZIP with Deflate, JSON). No patent search was done.
- **Open for a professional review before distribution:** missing copyright lines of packages without a license file, the
  fonts (the OFL requires crediting the font authors), the trademark situation (D-86).
- **Addendum (M38-1):** npm installs the same version of a package in several places; the list therefore showed six
  packages two or three times, and the interface received duplicate keys. `buildNotices` now merges only entries that are
  identical in everything (license, texts, source): no notice is dropped, and each entry appears once (test in
  `scripts/licenses/notices.test.mjs`).

---

## Feasibility results (summary)

| Assumption | Result | Effect on the plan |
|---|---|---|
| Tauri 2 builds and starts on an Apple M2 Mac | ✅ 1:51 min build, 4 MB, ~90 ms to first render | none |
| Editor + canvas + SQLite + CRDT together | ✅ everything works, JS↔Rust round trip identical | lazy loading of the canvas, CDN fallback removed |
| Canvas offline | ✅ with local fonts and a strict CSP | the CSP stays mandatory; OFL question |
| Full-text search with 10,000 pages | ✅ 0.05–14 ms | FTS5 `unicode61`, trigram optionally later |
| Autosave cost with a real flush | ✅ ~4 ms | group commit instead of debouncing |
| No loss on a hard kill | ✅ 0 of 25 | the crash test becomes part of the test suite |
| Very large pages | ⚠️ sluggish from ~3,000 blocks | warning + “Split page” (D-19) |
| BlockNote API stable | ⚠️ changes between versions | capsule module, exact versions (D-04) |

## D-88 Very large pages: a read view first, the editor on request

**Context (M13-1, spike S6):** in the app a page with 10,000 blocks needs 10–15 s to the first screen, one with 2,000
blocks about 1 s. Over 99 % of that is building the editor for all blocks (BlockNote/ProseMirror always render the whole
document, D-19); the app's system WebKit is 3–4 times slower here than the test browsers (cause open,
[SPIKES.md](SPIKES.md) S6). Once the editor is built, typing (p95 23 ms) and scrolling (60 frames/s) meet their targets
even with 10,000 blocks.
**Decision:**
- Pages with more than **2,000 blocks** open in a **read view**: the same rendering as in the editor (HTML from BlockNote
  with its styles), virtualised with `@tanstack/react-virtual`; only the visible blocks are built. Target: first screen
  ≤ 300 ms, scrolling ≥ 50 frames/s (BH-BIG-01, BH-BIG-03).
- A click into the text (or “Edit”) builds the editor and puts the cursor at the clicked spot; beforehand the view says that
  this takes a few seconds for large pages. It takes as long as opening used to, but only when really editing. Afterwards
  the editor stays, as on any open page.
- Find in page (Cmd/Ctrl+F) and jumping from the search to a hit (BH-BIG-04) switch to the editor.
- Links and page links work in the read view (with the same confirmation before opening a link).
- The read view writes nothing; the storage path is untouched. If the page changes elsewhere, it shows the new state.
- **Not chosen:** editing by sections (mirroring two documents or a new page format – a data-loss risk and a large
  rebuild), an own virtualised editor, building the editor unasked in the background (blocks the interface for several
  seconds while reading).
- The threshold of the split notice (BH-BIG-06) rises from 3,000 to **5,000 blocks** (M13-3): opening is now fast at any
  size, and so is typing; only preparing the editor stays slow, more than about 6 s from 5,000 blocks. The 20,000 of the
  requirements assume an editor that never builds the whole page.
**Reasons:** the only way to BH-BIG-01 with the chosen editor without changing the page format or the storage path.
Reading and searching large pages is instant, editing as fast as before.
**Implementation (M13-3):** `PageContent.tsx` decides on opening (blocks counted in the Yjs document, without an editor),
`ReadView.tsx` shows the rows, and `readModel.ts` delivers the blocks as ProseMirror JSON (y-prosemirror), the numbers of
numbered lists and placeholders for page links, pictures and files. The view fills these with the app's components
(`PageRefView`, `LazyImage`, `AttachmentCard`), because the editor library renders them empty outside the app. Measured in
the real app with 10,000 blocks: first screen **171–191 ms** (before: 15 s), scrolling 54–56 frames/s without blank areas,
click to editable 11.5–15.2 s, then typing p95 22 ms ([TESTING.md](TESTING.md) §3).

## D-89 Backlinks and mentions

**Context (M14-1, NAV-16):** below a page, all pages and blocks linking to it are listed with an excerpt, plus mentions of
the title without a link as suggestions. Until then the core only knew “page A links to page B” (`page_link`).
**Decision:**
- The link index stores per link the **block** (ID of the innermost `blockContainer`) and its **text line**; page links
  inside it are stored as U+FFFC, target ID, U+FFFC, so the display inserts the current titles (titles are never stored).
  Migration 0010 recreates the table; it is derived (DS-09), and the indexer refills it in the background.
- The command `backlinks` first brings the index up to date (a link just set appears at once) and returns links from
  visible pages and records (the trash and everything below it stay out, as in search) plus up to 20 **mentions**: pages
  whose text contains the whole title as a phrase (through the full-text index, so also in other spellings such as “ae” for
  “ä”) and that do not link yet; titles under 3 characters have none.
- **“Link”** replaces the first mention in exactly the title's spelling (whole words, any case) with a page link, directly
  in the other page's Yjs document through the document manager (the normal storage path; an open editor of that page picks
  it up); formatting after it stays. If the title appears only in another spelling, the app says so instead of guessing.
- A click on a text line opens the page with the cursor at the start of the block (focus request with `blockId`).
**Reasons:** backlinks come from the existing index without a second storage place; linking changes only what the user
explicitly clicks, and only unambiguous places.

## D-90 Favourites as a field of the page

**Context (M14-2, NAV-06):** pinning pages in an own order. A separate list in the workspace document would be the obvious
choice, but the lossless export writes only the fields of each page from the page tree ([EXPORT_FORMAT.md](EXPORT_FORMAT.md))
– a separate list would be lost on export and import.
**Decision:** the place among the favourites is a field of the page, `favoriteKey` (a fractional key like `sortKey`, byte
comparison, ties broken by ID); without it the page is not a favourite. Export and import carry it like any field (DS-T18
checks it), a page in the trash keeps it and reappears in its place after restoring, and changes from two devices merge per
page. Pinning through the star next to the title, the row menu in the tree or **Cmd/Ctrl+Shift+D** (like a bookmark);
reordering by dragging or Alt+arrow; undo in the page tree covers it. Records cannot be pinned for now (they are not part of
the page tree).
**Reasons:** no new storage place, no special case for export, trash and sync.

## D-91 Appearance, calendar, areas and tabs

**Context:** the next stage calls for an own, modern and unmistakable look with a familiar layout; a calendar that is
connected everywhere and couples locally with the calendars of macOS, Windows, Outlook, Linux and Google, reachable from
an icon at the top left below the workspace; upcoming events; clear categories (favourites, personal …) under an own
concept; tabs above pages.
**Decision:**
- **Clean room:** the design is developed from the requirements alone; no other application is examined
  ([DEVELOPMENT.md](DEVELOPMENT.md), “Third-party material”). The requirements already cover most of it: areas with colour
  and symbol (NAV-03), tabs (NAV-18, KB-25), calendar view (DB-21), start page (SET-13), deep links (NAV-23). The look is
  created independently (D-92).
- **The calendar is coupled only locally** (NZ-09: no network requirement): own events in the workspace, system calendars
  through the interfaces of the operating system (Google, Outlook and iCloud accounts set up there come along), ICS files.
  ICS subscriptions (an address offered for example by Google or Outlook) need the network: only after explicit activation
  per subscription, read-only, fetched by the core (the interface's strict CSP stays) – to be decided later. A direct
  connection to Google or Microsoft accounts (OAuth) would need developer accounts with these companies and is not planned.
- **Order:** M18 (appearance) → M19 (calendar) → M20 (areas) → M21 (tabs), then M14-3 ff.

## D-92 Own look “paper sheets”

*Superseded by D-105; layout, spacing and sidebar still apply.*

**Context (M18-1):** D-16 set warm paper white, forest green and system fonts. The goal is a modern, distinctive design
that is recognisable.
**Decision** (details in [DESIGN.md](DESIGN.md)):
- **Image: paper sheets on a desk.** The window background is a tinted desk pad; sidebar and page are two floating sheets
  with large radii and a soft shadow, set a little apart from the window edge. Tabs (M21) become index tabs growing out of
  the top of the sheet.
- **Colours:** forest ink (deep green) as the primary colour, amber as the second colour for highlights (today, favourite
  star, marks), warm greys instead of neutral grey; dark mode as “night forest” (a greenish dark) instead of slate. All
  text/background pairs meet WCAG AA (a test checks it).
- **Type:** interface and body text stay in the system font (fast, familiar); page titles, headings in the editor and large
  titles (start page, calendar month) use **Fraunces**, a soft variable serif (SIL OFL 1.1, bundled, no network). This gives
  the app its signature.
- **Shapes and motion:** radii 6/10/16 px, symbol tiles (rounded squares in an area's colour) for quick access and areas,
  short transitions (160 ms) that disappear with “reduce motion”.
**Reasons:** recognisable and independent (no design taken from other products), in keeping with the former working name
and calm; a single additional font and no other new components.

**Addendum (M18-3): start page “Today”.** Instead of “Welcome”, the app shows a start page when no page is open: the date
and a greeting by time of day in the title font, below them the cards “Upcoming” (the same list as in the sidebar, up to 8
events), “Recently used” (pages from this session, filled up with recently changed ones; persistent with M14-3) and
“Favourites”. It is an app view like the calendar (`view:home`: back/forward, restored at start) and has the row “Start page”
in quick access with the only filled tile in forest ink. The start page deliberately has no buttons with the same names as
in the sidebar (“New page”), so keyboard and screen reader users do not meet two identical targets. The setting “on start:
last page or start page” (SET-13) comes later.

## D-93 Calendar: own events as a collection, other calendars read-only

**Context (M19-1, spike S7):** a calendar connected everywhere that also shows the system's calendars; NZ-09 requires
coupling without a network requirement (D-91).
**Decision:**
- **Own events are records of a collection “Events”**, created with the first event (a normal entry in the page tree that can
  be renamed and moved; its ID is stored in the workspace metadata). Properties: “Time” (date, with time and end, time zone
  according to G6) and “Location”. The record's page doubles as the notes for the event. Storage path, export and import,
  search, trash and undo apply without anything new.
- **Connected everywhere:** every collection with a date property appears in the calendar as a coloured calendar of its own
  (DB-21), shown or hidden per device. The core delivers all date values of a period across all collections from
  `record_value` (index `value_by_num`).
- **Other calendars read-only** (at first): ICS file, ICS subscription (network only after activation per subscription,
  D-91), the macOS calendar through EventKit (M19-6); Windows and Linux later (M19-7). Their settings are per device and are
  not part of the workspace export (subscription addresses often contain a secret key). Their events appear with a lock;
  “Create notes” creates an own event linked to the source (later).
- **ICS is read by an own small reader:** the library `icalendar` needed 2.8 s for 5,000 events, the own reader 10 ms with
  the same result. Recurrences are expanded by `rrule`, time zones come from `chrono-tz` (both MIT/Apache-2.0), Windows time
  zone names are mapped through the CLDR table (Unicode-3.0).
- **Display** in the system's time zone; all-day events are floating days (G6).
- Recurrence for own events comes later (collections do not support it yet).
**Reasons:** reuse as much as possible and add nothing to the storage path; data from other sources is never changed.

**Addendum (M19-2):**
- “Time” is created with “Include time” and “Range”. All-day events stay floating days (G6). So that they do not turn into
  “00:00” when edited, a date field with time shows a stored whole day as a day – in all collections. Switching works by
  clearing the field for now; an “All day” switch follows in M19-3.
- **Moving** (BH-DND-13): drag an event to another day (month, week) or move it with Alt+arrow (±1 day, ±1 week). Only the
  date changes. A point in time from the device's own time zone keeps its clock time across a daylight saving change; one
  from another time zone keeps its offset; unreadable values stay untouched. In the week view, dragging changes only the
  day; changing times by dragging comes later.
- **Undo** in the calendar: an own list of moves for the running session, as with collections (Cmd/Ctrl+Z,
  Cmd/Ctrl+Shift+Z).
- **Deleting** through the trash button on the event's page; the calendar does not show records in the trash.
- The month is a real table (column headers, cells with the full date) – screen readers read it without extra roles.

**Addendum (M19-3):**
- **Calendar as a view of a collection** (DB-21): a new view type next to table and board. It shows the records by a chosen
  date property as month or week; both settings are stored in the view (and travel with the collection). The view's filters
  apply, sorting and columns do not. At most 2,000 records are loaded per period, newest first (with 366 days of look-back
  as in the core, so running multi-day entries appear); beyond that a notice asks for a filter. Dragging and double-click
  write into the collection's undo list.
- The workspace calendar and the collection view share header, views and moving (`CalendarHeader`, `CalendarBody`,
  `useEventMoves`); undo restores the value the core had before the change.
- **An “All day” switch** on a record's page, for date properties with time: times → the days they cover; days → 09:00 to
  10:00 (an end only with “Range” or an existing end).
- **Linking** already existed: `[[` finds records (DB-32), and an event's page shows backlinks (D-89).
- **Deep links (NAV-23) waited for the final name** (D-86, M11-3): the URL scheme carries the app name, and links created
  before a renaming would point nowhere. Hence a task of its own, M19-8, after M11-3.

**Addendum (M19-4):**
- **“Upcoming”** sits in the sidebar above the favourites: the next 7 days, at most 6 entries (then “n more in the
  calendar”), grouped by today, tomorrow and weekday. Each event appears once, under the first day it is visible (running
  multi-day events under “Today”); past ones drop out. The section appears as soon as own events are set up or something is
  upcoming, and collapses like the others.
- It follows the calendar's legend: hidden collections are missing here too (a shared setting per device,
  `calendarPrefs.ts`).
- **Kept current:** the IPC layer reports every change to records (`recordWrites`); changes in the page tree, window focus
  and a one-minute timer are added. Queries are bundled after 300 ms.
- **Colours per collection** now depend on its ID instead of the order of loaded events – the same in calendar, legend and
  “Upcoming”, also on other devices.

**Addendum (M19-5): calendar files.**
- “Add calendar file” in the calendar picks an ICS file. The app stores **its own copy** in the data folder
  (`calendars/<id>.ics`, written atomically) and remembers the source in this device's settings (not in the workspace, not
  in the export). The calendar stays visible when the original moves. The original file is never changed (DS-T39). Name: what
  the file calls itself (X-WR-CALNAME), otherwise the file name.
- Each calendar file has a menu in the legend: “Reload” (from the original; if that fails, the copy stays) and “Remove …”
  (with confirmation; removes only the app's copy).
- Its events are **read-only**: drawn outlined and not movable; a click shows title, time, location and origin. They also
  appear under “Upcoming” and on the start page; the legend hides them like collections.
- **Reader** (`ics/`): time zones as IANA name, Windows name (CLDR mapping) or legacy Mozilla path; recurrences expanded in
  the event's zone (09:00 stays 09:00 across a daylight saving change); EXDATE, RDATE, RECURRENCE-ID, STATUS:CANCELLED,
  DURATION. Errors in the file leave the rest readable: unknown zone → the device's zone, unreadable rule → the event appears
  once, no start → omitted. Limits: 50 MB per file, 2,000 occurrences per event and 5,000 per period.
- In web mode (tests) the fake backend reads only simple events; the real reader is tested in Rust.
- **Subscriptions** (network, switched on per subscription) are a task of their own, M19-5b.
- **Addendum (review M18–M21):** IDs of calendar sources are validated (letters, digits and hyphens only) before they become
  part of a file name, and “Remove” accepts only known sources – otherwise a crafted ID (“../…”) could have hit a file outside
  the calendar folder. Frequent recurrences (secondly to weekly) without a fixed count are no longer iterated from the first
  event but from shortly before the shown period (in whole steps, so the events stay the same); a count above 100,000 counts
  as unlimited. Before, a file with “every second since 1900” could keep the app busy forever.

## D-94 The webview's built-in undo never touches pages

**Context (found through a flaky E2E test):** if Cmd/Ctrl+Z arrived before the editor of a page just opened had taken over
the keyboard, the webview ran its own undo. That takes back the last typing anywhere in the document – even in a hidden
page: the text of a container on a canvas in the background was shortened and saved (in about every tenth test run, already
before M18).
**Decision:** an app-wide guard (`app/NativeUndoGuard.tsx`) catches Cmd/Ctrl+Z and redo that nobody handled on the way to
the window and prevents the built-in undo. Exception: plain input fields (titles, cells), whose typing the webview may take
back itself. All parts of the app handle their own undo anyway (editor, collections, calendar, page tree).
**Reasons:** undo may only take back what the user sees (BH-UR-06); a silent change to another page is a data error. The E2E
test “undo on another page leaves a container on a hidden canvas alone” is now stable (24 of 24 runs).

## D-95 Areas: top-level pages with colour and symbol

**Context (M20-1, NAV-03; clear categories such as personal and work, D-91):** the sidebar should be clearly structured
without a second ordering system next to the page tree.
**Decision:**
- An **area is a page at the top of the tree with a colour and a symbol** (two fields in the page entry: `areaColor`,
  `areaSymbol`). It remains a page: it opens (room for an overview or notes on the area), pages lie below it, and trash,
  export, import, search, favourites and moving apply unchanged. There are no new storage paths.
- Created through the icon next to “Pages” (“New area”: name, one of eight calm colours, one of twelve symbols); any
  top-level page becomes an area through its menu (“Make it an area …”), and “Dissolve area” turns an area back into a plain
  page. If an area slips below another page, it is shown like a page; at the top it is an area again.
- **Hiding** is a choice of this device (`ui.sidebar.hiddenAreas`); “n hidden – show” below the tree shows them temporarily
  (dimmed), and the menu shows them again permanently. Search and quick switcher still find their pages.
- The user decides the order, as for all pages (dragging); areas are not sorted to the top automatically, so a drop lands
  where it is seen.
**Reasons:** a single tree stays easy to understand and to sync; colour and symbol make the structure visible at a glance
without storing data differently.

## D-96 Tabs above the page

**Context (M21-1, NAV-18, KB-25; tabs at the top, D-91).**
**Decision:**
- Navigation consists of **tabs**; each shows a page, an app view (calendar, start page) or the start page and has **its
  own back/forward history** (`tabs.ts`, a pure model with tests). There is always at least one tab; closing the last one
  shows the start page.
- The **tab bar appears from two tabs on**, in the row of back/forward; the “New tab” button is always there. The bar costs
  no space while it is not used.
- Opening in a new tab: Cmd+click (Mac) or Ctrl+click (Windows/Linux) and middle-click on entries in the page tree, in the
  favourites and on page links in the text. On the Mac, Ctrl+click is the context menu and stays so.
- Keys: Cmd/Ctrl+T opens a new tab with the quick switcher, Cmd/Ctrl+W closes the tab, Ctrl+Tab and Ctrl+Shift+Tab switch;
  middle-click on a tab closes it; tabs can be dragged.
- **Remembered** are the tabs' pages and the active tab (per device, `ui.tabs`); the histories last for the session. Pages
  that no longer exist become the start page. The pages of all tabs stay loaded, so undo per page survives switching back
  (BH-UR-06).
- If a page lands in the trash, its tabs show the start page.
**Open:** whether Cmd+W in the built macOS app closes only the tab and not the window depends on the system menu; only the
built app shows it (checklist item 41 in [TESTING.md](TESTING.md)).

## D-97 Recently visited and edited

**Context (M14-3, NAV-07):** a chronological list beyond the session, in the sidebar and in the quick switcher.
**Decision:**
- **Visited** is a matter of this device: the most recently opened pages (at most 50) in `ui.recent`.
- **Edited** comes from the core: a small table `page_activity` (migration 0011) holds per document the time of its last
  content change. The indexer sets it from the newest entry in the change log when indexing (never backwards); the
  migration pre-fills it from the log (already compacted documents get the compaction time, an approximation). The table is
  derived but is **not** cleared when the search index is rebuilt, because the times of old changes are no longer readable
  after compaction. Compacting is not a change (DS-T40). Only content counts, not title changes; records are not part of
  the tree and do not appear here.
- **Display:** a section “Recent” in the sidebar (between favourites and pages) with the choice “Visited | Edited”
  (remembered per device) and five entries; without input, the quick switcher shows the visited pages first, then the
  edited ones; the start page does the same under “Recently used”. Pages in the trash are left out everywhere.

## D-98 Substring search with a trigram index

**Context (M14-4, D-10, SR-04):** the search found only words and word beginnings; a search for “notes” did not find
compound words such as “meetingnotes” (frequent in German).
**Decision:**
- A second FTS5 index `page_trigram` (migration 0012) with the built-in **trigram tokenizer** over the same normalised title
  and text (umlaut spellings as before, case and accents ignored). It stores **no text of its own** (contentless, same rowid
  as `page_text`), which halves its size. The indexer maintains it together with `page_fts`; the migration fills it from
  `page_fts`.
- **Ranking:** the previous hits first (whole words and word beginnings, title before text), then pages that contain the
  words only as part of longer words (again title before text); for these only the matching part is highlighted. Substrings
  need at least three characters; shorter words stay with whole-word search. Phrases in quotes stay together.
- **Measurement:** synthetic data (10,000 pages × 300 words): substring searches p95 27–37 ms, database 86 → 125 MB. Test
  data *large* (20,000 pages): search p50 20 / p95 30 ms (unchanged), database 427 → 604 MB, rebuilding the whole search
  index 35 s instead of 8 s (only needed after corruption), first opening after the update once about 9 s (migration and
  the backup before it). With its own text the database would have been 788 MB.
- In web mode (tests) the fake search stays with whole words; substring search is tested in Rust.

## D-99 Block markers: an own mapping next to the content

**Context (M14-5, NAV-20/21, SR-10):** markers on paragraphs with a symbol, several per paragraph, checkable, and renaming
applies everywhere. Design: [MARKERS.md](MARKERS.md).
**Decision:**
- Definitions live in the workspace document (`markerDefs`), assignments per page in an own Yjs map (`blockMarkers`: block
  ID → markers) – **not** as a block property in the editor schema. This keeps the data independent of the editor library
  (no redefinition of built-in blocks, no patching) and lets two devices set different markers on the same paragraph without
  conflict. The price: copy and paste carry no markers (new block ID); moving keeps them.
- A default set with fixed IDs (task (checkable), important, question, idea, remember, later, critical, quote), symbols from
  Lucide; custom markers on top.
- Displayed as a decoration on the paragraph (the technique of “find in page”); Cmd/Ctrl+J opens the picker (digits 1–9
  toggle); setting and removing are undo steps of the page.
- An overview as the app view `view:markers` and a projection `block_marker` in the core (M14-7); the Markdown export writes
  ` #name`.
- **No spike of its own:** the building blocks already run in the product (ProseMirror decorations through
  `createExtension`, Yjs maps in page documents, focus requests with a block ID for backlinks). The two remaining risks –
  undo through `addToScope` and carrying markers along when a page is split – are checked first with tests in M14-6.

**Addendum (M14-6, implemented):**
- **Undo:** the app changes markers with the same origin as the editor (`ySyncPluginKey`) and adds `blockMarkers` to the
  scope of the page's undo manager; a separate step starts before and after each change. Cmd/Ctrl+Z thus takes back setting,
  removing and checking one by one, without taking typing along.
- **Splitting a page:** the new page gets a copy of its blocks' assignments; the old page keeps its entries, so undo brings
  the blocks back *with* their markers.
- **Display:** the symbols stand before the first letter of the paragraph instead of in the column of the block handle –
  handle and “+” already sit there, and narrow windows would leave no room. Only text blocks (paragraph, heading, list,
  quote …) show them; an assignment on a table or picture stays stored but is not drawn.
- **Picker:** Cmd/Ctrl+J and “Marker …” in the block menu open the same menu; digits already work while the focus is still
  moving to the menu (otherwise the digit would land in the text). Before opening, the app reconciles the editor's
  selection with the browser's: a quick Cmd/Ctrl+J right after a click or the End key otherwise hit the previous paragraph.
  Filtering by typing and “New marker …” in the menu are left out for now; new markers are created in “Manage markers …”.
- **Cmd/Ctrl+Enter** checks or unchecks the first checkable marker of the paragraph; without one the key stays with the
  editor (leaving a code block).
- **Default set:** created when the menu opens for the first time, with names in the app's language at that moment;
  afterwards they are ordinary entries that can be renamed.
- **Screen readers:** the menu entries are menu items (the UI library sets the role), so the state is part of the name
  (“Important (set)”) and the digit is exposed as `aria-keyshortcuts`. Checkable symbols in the text are checkboxes with
  names (“Task (open)”).

## D-100 Marker overview, search by markers and export

**Context (M14-7, NAV-21, SR-10, ED-06):** all marked places and open tasks across all pages, grouped by marker, page or
date, with checking and jumping to the place; search by markers; markers in the export.
**Decision:**
- **Projection `block_marker`** (migration 0013): per page the indexer reads the markers of existing blocks and every
  checklist entry (open or done) together with the block's text line. Derived and rebuildable (DS-09). Because old pages
  contain checklists too, the migration re-indexes all documents once in the background (like 0010); for *large* this
  takes about as long as a search index rebuild (~35 s), and the app stays usable.
- **Overview** as the app view `view:markers` (“Markers” in the sidebar, also in tabs). “Tasks (checklists)” first, then
  the markers in their order. **Date** means when the page was last edited (today, yesterday, 7 days, earlier) – markers
  carry no time of their own, and a field just for that would cost storage per assignment without a clear gain. Done
  entries are hidden; “Show done” brings them back (remembered per device). At most 5,000 places, open ones first; the view
  reports when there are more.
- **Checking in the overview** writes into the page document (like a click in the page; an open editor follows through
  Yjs). It is not a step in the page's undo, because the page need not be open.
- **Search:** `#name` in the global search (the beginning of the name is enough; case and accents are ignored, spaces
  written as `-`) shows the paragraphs with this marker, other words filter the text, and choosing a hit jumps to the
  paragraph. A `#word` that names no marker stays part of the normal text search (real hashtags in the text).
- **Markdown export:** ` #name` at the end of the block text (lowercase, umlauts kept, spaces and symbols as `-`), checked
  checkable markers as ` #name/done` (the word in the app's language). Code, tables and pictures get none.
- **Archive (lossless), format 4:** pages carry their other maps (`blockMarkers`), the manifest carries the workspace's other
  maps (`markerDefs`). **Bug found:** since M14-6 exporting a page with markers aborted (“unknown content”), and the
  definitions would have been lost on import; neither ever reached a shipped version. Older apps reject format 4 instead of
  silently dropping markers. Test DS-T43.
- Checklists in text containers of a canvas are not (yet) part of the overview.

**Addendum (review M14):**
- The export reads the other roots of a document as maps. A root that is not a map (list, text, a second XML fragment)
  would silently have come out as an empty map – now the export aborts with “unknown content” instead of writing a gap
  (pages, records, collections; canvases may have their text containers). Test DS-T45.
- Cmd/Ctrl+J opens the markers only from the text (not from find in page); in a code block Cmd/Ctrl+Enter stays with the
  editor (leave the block), even if it carries a checkable marker.
- Open: the read view of large pages (D-88) shows no marker symbols yet; they appear once the editor is built.

## D-101 The name al:turing and terms after Alan Turing

**Context (M22):** the app is called **al:turing**; design and structure honour Alan Turing and make his terms, machines
and ideas recognisable (calendar = ORDINAL, workspace = UNIVERSAL MACHINE, password manager = ENIGMA).
**Decision:**
- Displayed as “al:turing”; technically `alturing` (Windows forbids `:` in file names), app identifier
  `de.alturing.desktop`. The app was first called “el:turing” and became “al:turing” before its first release (the folder of
  the old working title is still taken over directly, D-103). The trademark check of “al:turing” is still open (M11-1).
- Areas named after Turing (list in [TURING.md](TURING.md) §2), in the interface with **the term as the title and a short
  explanation below**, in German or English. **Addendum (M22-3):** removed again – the terms in amber above the area names
  did not work out; the areas keep their plain names (calendar, search …). The list remains as a reference. The design
  becomes fully independent and without gold (D-105).
- **ENIGMA** names only the password manager within the app, never the product (in the interface it later became “Password
  manager”, D-113). The registered German mark “Enigma” for security software (D-86) is known; the internal name was chosen
  deliberately. Before distribution it is checked again, as are “al:turing” and “Turing” (classes 9/42).
- Design “Universal Machine”: own shapes and colours after Turing's machines and ideas (tape, punched tape, Bombe drums,
  morphogenesis), no photos, logos or third-party graphics.
- Implemented as M22 (documentation, name, terms, design) and M23 (ENIGMA).

## D-102 The developer guide

**Context (M22-1):** the working rules of the project need one place that code comments, CI and documentation can point to.
**Decision:** the rules form the developer guide [DEVELOPMENT.md](DEVELOPMENT.md); code, CI and documentation refer to it.
Machine-specific tool settings stay local and are not part of the repository.

## D-103 Renaming to al:turing – identifier, folders, data migration

**Context (M22-2):** the name changes the app identifier and with it the folders in which the operating system keeps the
app's data; without a migration the app would start empty.
**Decision:**
- `productName` `alturing` (file and package names), window title and display name “al:turing”; on macOS a
  `src-tauri/Info.plist` shows “al:turing” in the Dock and the menu bar (checked in the built bundle). App identifier
  `de.alturing.desktop`.
- **Migration:** at the first start under the new identifier the app copies the folders of the old identifier
  `de.blattwerk.desktop` (data and settings; on Linux two folders) **once** into the new ones – only if the old one has data
  and the new one has none. Copied, never moved; each entry first under a temporary name, then renamed; files flushed to
  disk. An interrupted migration is completed at the next start. Afterwards stored paths (workspaces, second backup
  location, calendar originals) point into the new folder. If the migration fails, the app opens nothing and reports the
  error instead of starting empty. Test DS-T46. The cache is not taken over (it can be rebuilt).
- Not taken over: the webview's view settings (language, tabs, expanded pages, recently visited) – device settings without
  user data that start fresh.
- New folders in freely chosen places are called `alturing` and `alturing-Backups`; existing `Blattwerk` and
  `Blattwerk-Backups` folders are still recognised and used. File names (export, rescue file) contain no colon.
- **Unchanged** stay stored internal identifiers: the link address of canvas containers
  (`https://blattwerk.invalid/container/…`, stored in documents), the image scheme `bwfile:` and the identifier of rescue
  files – changing them would make existing data unreadable.
- The app icon (a leaf) is redrawn with the new design (M22-5).
- **Addendum (review M22):** while copying, a marker `.notiz-adopt-pending` lies in the new folder; a start that ends midway
  copies the rest next time, even if the new folder already holds parts (before, the migration was then never completed). If
  an entry of the old folder changes during copying (size or modification time, probably because the app under the old name
  is still open), nothing is taken over and a message asks to close it; a database copied at two points in time would not fit
  together. The stored paths are updated at every start, so even an abort between copying and saving leaves nothing in the old
  folder.

## D-104 The indexer never writes an older state

**Context:** in CI on Windows a record was once missing from a view filtered by date. The core writes values into the
projection (`record_value`) immediately; if the background indexer read the same record shortly before and wrote
afterwards, it overwrote the fresh projection with the older state – until its next round.
**Decision:** before writing, the indexer compares (in the same write transaction) the newest stored change with the state it
read; if a newer change exists, it writes nothing for this document and leaves it for the next round (its index position
stays behind, so nothing is lost). Test DS-T47.

## D-105 Look “tape and head”

**Context (M22-4):** with the name al:turing the app gets a fully independent look – fitting Turing, but without gold or
amber and without third-party or stock images. The previous image “paper sheets” (D-92: forest ink, amber, serif font) no
longer fitted.
**Decision:**
- The guiding image is the machine from Turing's paper: a **tape** of cells and a **head** that shows where one is. From it
  come a fine cell grid on the background, a cobalt triangle as the head at the selected row, and on the start page today's
  date as a binary number on a short tape. All of them are own, simple shapes.
- Colours: **cobalt** as ink (`#2145c4` light, `#8eadff` dark), **signal** in teal (`#0b7a84` / `#4cc9c0`) for what stands
  out (today, favourites, markers), cool greys, a blue-black dark mode. Contrasts are still tested (AA).
- Fonts: **Space Grotesk** for titles, **IBM Plex Mono** for code and digits (both SIL OFL 1.1, fonts only, bundled through
  Fontsource, no network connection); Fraunces is dropped.
- Tighter radii (4/6/10 px instead of 6/10/16): precise like a machine instead of soft like paper.
- A new app icon from an own drawing (`assets/app-icon.svg`): a tape with cells and a head. The Android and iOS files that
  `tauri icon` creates as well are not included (desktop only).
- The canvas keeps its own surfaces and pen colours (D-82); the pen ink “amber” is a drawing colour, not an interface
  colour.
- Details in [DESIGN.md](DESIGN.md).
- **Addendum (review M22):** the component library uses the accent colour in every mode (light `cobalt[6]`, dark
  `cobalt[3]` = `#8eadff`) through the virtual colour `ink`; the text colour on filled buttons is chosen per mode (white or
  black). Before, buttons and switches in dark mode were darker than links and selections.
- **Addendum (M22-5, refinement):** the page title is the largest line (headings in the text are smaller), list bullets are
  tape cells, empty views show a blank tape, the head on the start page runs over the tape once on opening, the tape adapts
  to narrow windows, there is spacing below the tab bar, and selected text is cobalt.
- **Addendum (D-113):** the tape below the greeting and the blank tape in empty views are dropped again.
- **Addendum (D-138):** the app icon is replaced by the logo “leaf with tape”, free-standing on a transparent background; on
  macOS as a tile.
- **Addendum (D-140):** the app icons are now generated from the artwork in `assets/`.

## D-106 ENIGMA: the vault as a separate encrypted file

**Context (M23-1):** the password manager ENIGMA (M23) needs storage that protects even when someone gets hold of the
workspace folder, a backup or a copy in the cloud.
**Decision:**
- The vault is **one file**, `enigma/vault.enigma`, in the workspace folder, fully encrypted and written atomically – not in
  the database. Search, versions, merging, rescue and archive export therefore never see it, and a database error cannot
  affect it. It moves with the folder.
- Scheme: Argon2id (128 MiB, 3 passes) derives the key from the master password, XChaCha20-Poly1305 encrypts content and
  data key, randomness comes from the operating system. Libraries from RustCrypto (`argon2`, `chacha20poly1305`, `hmac`,
  `sha1`, `zeroize`) plus `getrandom` and `unicode-normalization`, all MIT/Apache-2.0 (D-15). No own scheme.
- A data key sits between password and content; a password change creates it anew as well.
- No recovery path for a forgotten master password (deliberately: any back door would be a weakness).
- No plain-text export; CSV only as an import. No network, so no check against lists of leaked passwords.
- Lock timeout, the waiting time after failed attempts and the clipboard are handled in the Rust part, not in the interface.
- The clipboard is served by the library `arboard` (MIT/Apache-2.0) in the Tauri shell.
- The strength estimate is an own, cautious rule of thumb (no dictionary library): a hint, not proof.
- Details and threat model in [ENIGMA.md](ENIGMA.md).

## D-107 Deep links with the scheme `alturing://`

**Context (M19-8):** NAV-23 asks for an address for every page and block that opens the app at exactly that place from
outside (calendar, other apps, notes). The task waited for the final name (D-86); the name al:turing exists since M22-2,
the trademark check before distribution is still open (M11-1).
**Decision:**
- Scheme **`alturing`** (without a colon, like the file names). Should the name change after the trademark check,
  `alturing` stays registered as a second scheme, so existing links keep working.
- Form: `alturing://open?workspace=<ID>&page=<ID>[&block=<ID>]`. The IDs are the existing UUIDs; events are records and
  therefore pages (`page`). Only letters, digits and hyphens are accepted.
- A link **only opens** (no changing actions without a confirmation). If it belongs to another known workspace, a dialog
  asks whether to switch; unknown workspaces and missing pages or blocks are reported by a notice (missing block: the page
  opens with a hint at trash and versions, BH-FOC-09).
- Registration through the Tauri plugin `deep-link` (Apache-2.0 OR MIT) when the package is installed (macOS: Info.plist,
  Windows: installer, Linux: .desktop file). Development builds register nothing in the system; if the app is already
  running, `single-instance` hands the link over to it.
- The core reads the ID of another workspace read-only from its database (`meta.workspace_id`) without opening it.
- “Copy link” in the menu of a page (page tree), of a record page and in the block menu (“Copy link to paragraph”).

## D-108 Templates are pages with a flag

**Context (M16, TPL-01 to TPL-08):** templates need a place where they are edited, backed up, versioned, exported and
later synced, without getting in the way in the page tree or the search.
**Decision (details in [TEMPLATES.md](TEMPLATES.md)):**
- A page template is an entry in the workspace's `pages` directory with `template: true` and a content document of its
  own. The interface leaves it out of the tree, the core leaves it out of the projection `page` (and thus out of search,
  backlinks, markers, “Recently edited” and Markdown export). Backups, versions, the lossless export and the attachment
  clean-up cover it without any change.
- Applying copies at the level of the Yjs documents without an editor: new block IDs, markers included, placeholders
  replaced; canvas elements keep their IDs (they are only valid within one canvas, and elements refer to each other by
  them). The content is saved before the page appears in the tree.
- Page and canvas templates have no subpages; collections are not page templates (record templates cover them).
- The daily note carries `dailyNote: "YYYY-MM-DD"`; it is found through this field, not through its title or place.
**Rejected:** a separate list `templates` in the workspace (editor, trash, versions and export would need a second
binding, and a new export format); a document kind `template` of its own (a migration rebuilding the table `doc` because of
its check constraint); copying through the editor (slow, needs a visible instance, loses unknown block types).

## D-109 Record templates in a projection of their own

**Context (M16-5):** TPL-02 asks for several templates per collection with pre-filled values and content, one of them the
default for “New record”. Templates should be edited like records but never appear as records in a view, search, count,
calendar or export. The design in TEMPLATES.md (M16-1) planned a list `templates` in the collection document.
**Decision (details in [TEMPLATES.md](TEMPLATES.md) §7):**
- A record template is a record document with `record.template = true`. The core projects it into a table of its own,
  `record_template` (migration 14), instead of `record`. All queries that list records start from `record` and therefore
  leave templates out without a new condition; the values are in `record_value`, so the record page edits them unchanged.
  `record_info` and the trash dialog read both tables. The indexer does not add templates to search, links and markers.
- New records from a template (and templates from a record) are created in one transaction in the core (`copy_record`):
  the core copies symbol and values from the source, the blocks arrive as a Yjs update from the interface (the same copy as
  for page templates, D-108). The core rejects updates that touch more than blocks and their markers.
- The core delivers the list of a collection's templates from `record_template`; the default template is stored as
  `meta.defaultTemplate` in the collection document and syncs with the collection. A template in the trash does not
  apply but stays selected.
**Rejected:** a list `templates` in the collection document (a second source for name and trash next to the record document
that could diverge during sync); templates in `record` with a flag column (every existing and future query would have to
remember it – one forgotten filter shows templates as data); copying the values in the interface (many single steps, not
atomic).

## D-110 Canvas background in the canvas document, drawn behind the scene

**Context (M16-7):** CV-07 and TPL-08 ask for a background per canvas (blank, grid, lines, dots) with an adjustable
spacing that cannot be selected (BH-CV-13), changes no element position and is carried over by a template. Excalidraw has
a grid of its own, but it only knows squares and snaps new elements to it.
**Decision (details in [TEMPLATES.md](TEMPLATES.md) §9):**
- The background lives in the root map `background` of the canvas document with the keys `pattern` (`blank`, `grid`,
  `lines`, `dots`) and `spacing` (canvas units; offered are 16, 24 and 40). Without it the canvas is blank. Two separate keys,
  so two devices can change pattern and spacing independently; unknown values count as blank, and the spacing stays between
  8 and 200.
- The app draws it as a CSS pattern **behind** the scene, while Excalidraw draws a transparent background. The pattern
  follows panning and zoom (`onScrollChange`, `useCanvasBackground.ts`) and is thinned out at small zoom levels. Because it
  is not an element, selection, lasso and eraser cannot catch it, and a new spacing moves nothing. Excalidraw's grid
  (snapping) stays off.
- Page templates pass it on (`copyCanvas`), restoring a version restores it, and a version preview shows it. The lossless
  export carries it as part of the document; the Markdown export has no notion of a surface and leaves it out. There is no
  image export of canvases – “optional in the export” (CV-07) follows when there is one.
- Choosing a background is not an action in Excalidraw's undo list (it is a page setting, like the title).
**Rejected:** Excalidraw's grid (squares only, snaps, spacing not stored per canvas); the background as a locked image
element in the scene (selectable, part of lasso and versions as an element, would have to grow with the canvas); the
background in the workspace document next to the page (template and version copies would need a second path).

## D-111 Content button as a block, template content through a context

**Context (M16-8):** TPL-06 asks for a block that inserts prepared content when clicked. The editor must not know the
templates: `features/templates` builds on the editor (canvas → editor), and the reverse would create a cycle. “Content
button” is the project's own term.
**Decision (details in [TEMPLATES.md](TEMPLATES.md) §10):**
- A block `contentButton` without text content, with the properties `label` and `templateId`; the content always comes
  from a page template (the block stores no content of its own). An edited template thus changes all buttons that use it,
  and placeholders are replaced on click.
- The editor defines a React context (`TemplateContentContext`) with a function “copy of the content of template X”;
  `features/templates` provides it (`TemplateContentProvider` in `App.tsx`) and copies with `copyPage` into a fresh Y.Doc
  (new block IDs, placeholders, markers). Without the context the editor does not offer the button.
- Insertion goes through the editor (`insertBlocks` after the button), the blocks' markers with the editor's origin, both
  between two `stopCapturing` calls: one click is one undo step. Cmd/Ctrl+Z on the focused button (Chromium focuses it, and
  ProseMirror ignores keys from non-editable parts of a block) is forwarded to the editor by `useHistoryKeys`; text fields
  there keep their own undo, and keys already handled never run twice.
- Read view of large pages: a placeholder as for pictures, shown without effect. Markdown export: no text, so left out; the
  core needs no change.
**Rejected:** storing the content in the block itself (nested blocks as a template; double maintenance, placeholders and
markers would need their own paths); inserting at the level of the Yjs document like `copyPage` (would not be a step in the
editor's undo list); importing `features/templates` in the editor (dependency cycle).

## D-112 Schedules in the workspace document, run by the interface

**Context (M16-9):** TPL-04 asks for pages or records created from a template on a schedule, with missed dates caught up.
The app does not run permanently, and with sync (M15) two devices must not create the same date twice.
**Decision (details in [TEMPLATES.md](TEMPLATES.md) §11):**
- One schedule per template, as the map `schedules` in the workspace document (separate fields per entry): it works the
  same for page and record templates, is known immediately at start and reaches backups, export and sync without a new
  format. Recurrence: daily, weekly on chosen days, monthly on one day – enough for recurring pages without a rule language
  of its own.
- Run by the interface (`app/ScheduleRunner.tsx`) through the same paths as “New page from this” and “New record from …”:
  copy, placeholders (the date of the occurrence) and save order stay the same, and the core needs no change. Triggered at
  start, after changes, every minute and when the window becomes visible.
- `lastDone` is set only after saving (a crash at worst creates a duplicate, it never loses a date) and never goes
  backwards; pages carry the flag `scheduled` (“template/day”), which also counts pages in the trash.
- Catching up is limited to 31 occurrences per schedule (the newest): months without the app do not produce hundreds of
  pages, and the notice mentions what was skipped. A template in the trash pauses its schedule; the dates of that period are
  dropped.
- Created content is not a step in an undo list (own origin `schedule` when writing to the page tree): the user's Cmd+Z
  should not remove a page the app created.
- The trigger lives in `app/` because it connects page templates (`features/templates`) and record templates
  (`features/collections`); `features/templates` thus does not depend on `features/collections`.
**Open:** a flag per occurrence for records (the core writes the record part) – with M15; until then `lastDone` protects on
one device. Times of day and intervals such as “every two weeks” when needed.
**Rejected:** the schedule in the page template's entry (record templates are not part of the page tree); running in the
Rust core (copy and placeholders exist only in the interface, a second implementation would be double maintenance);
catching up all missed dates without a limit (a flood after a long break); dates only on the day itself without catching
up (the requirements ask for catching up).

## D-113 Calculator for IT tasks, a calmer interface, “Password manager” instead of ENIGMA

**Context (M24):** a calculator that also handles the calculations of IT work (IPv4 and IPv6, subnetting, number
systems). In addition three interface changes: calendar, today's note and new page in the same blue as the other quick
access entries, no cell squares below the greeting and in empty views, and “Password manager” instead of “ENIGMA” in the
interface.
**Decision:**
- A new view **Calculator** (`view:calculator`, `src/features/calculator/`) with six tabs: Calculate (expressions with a
  keypad, history and `ans`, degrees or radians, bit operations), Number systems (2, 8, 10, 16; bit patterns and two's
  complement in 8 to 64 bits; characters to numbers), IPv4 (network, broadcast, hosts, mask, wildcard, class, kind, binary
  with network and host part, reverse DNS, “is the address in the network?”), Subnetting (equal subnets by count, hosts or
  prefix; VLSM by demand, largest first; summarising; prefix table), IPv6 (shortening according to RFC 5952, expanding,
  scope, kind, reverse DNS, interface ID according to EUI-64, splitting) and Units (decimal and binary prefixes, bits and
  bytes, transfer time).
- The calculations are pure functions without dependencies (an own parser instead of `eval`, names looked up through a
  `Map`, so `constructor` and the like never count as functions; IPv6 and bit operations with `BigInt`). They run only in
  the interface: the calculator stores nothing in the workspace, and the core stays untouched. Only tabs and choices are
  remembered per device (`localStorage`, `ui.calculator.*`); the history lasts for the session.
- Long lists (subnets, IPv6 networks) show at most 256 rows and name the total: splitting a /8 into /30 must not stall the
  interface with millions of rows.
- Quick access: all places use filled cobalt tiles; the signal tiles are dropped.
- The tape with the date below the greeting and the blank tape in empty views are dropped (addendum to D-105); empty views
  show only their message. The drum windows on the password manager's lock screen are dropped as well.
- In the interface the area is called **Password manager** (“Passwortmanager” in German), without a typewriter font; code,
  file names (`vault.enigma`), commands and documentation keep the name ENIGMA. The trademark question (D-86) thus no longer
  arises for the interface.
**Rejected:** a calculator library (mathjs or similar): much larger than needed and without the IT calculations anyway;
calculating with `eval`/`Function` (a security risk, and the CSP forbids it); the calculator as a block on a page (that would
be a storage format; a view is enough).

## D-114 Theme switch and version display

**Context (M25):** a button for the light and dark theme and a more professional version display at the bottom centre.
Until then the theme always followed the system, and the status bar showed “Core 0.1.0” (in browser mode “Core
0.0.0-fake”) somewhere between the other entries.
**Decision:**
- An icon button in the status bar switches between light and dark; ⇧⌘L (Ctrl+Shift+L) does the same. Settings get the
  tab “Appearance” with Light, Dark and “Match system” (the system stays the default) and the language.
- The choice is stored per device through Mantine in `localStorage` (`mantine-color-scheme-value`), not in the workspace:
  the theme belongs to the screen, not to the notes, and stays when the workspace changes.
- `public/color-scheme.js` sets the theme before the first paint (an external file, because the CSP forbids inline
  scripts). The window itself follows through Tauri's `setTheme`; for that exactly one permission is added,
  `core:window:allow-set-theme`, called only from `src/core/ipc`.
- The version comes from `package.json` (kept in step with `Cargo.toml` and `tauri.conf.json` by `scripts/release.mjs`) and
  is inserted together with the build date by Vite. Browser mode thus shows the real number too; the core version is shown
  in the details card next to it as a cross-check.
- Version 0.2.0 sums up everything since 0.1.0 (templates, password manager, calculator, links from outside, appearance,
  theme switch). As with 0.1.0, the tag stays local so that `release.yml` does not start.
**Rejected:** a three-way switch in the status bar (too wide next to the language choice; “Match system” is a rare,
permanent choice and belongs in Settings); a commit ID in the display (the release commit is created only after the build
and would never match).
- **Addendum (M38-1):** “About” in Settings now also shows the version from `package.json` instead of the core's; it appears
  at once without waiting for the core. In browser mode the core stand-in reports the same number instead of
  “0.0.0-fake”: the core of a build always carries the app's version (`scripts/release.mjs` keeps `Cargo.toml` in step,
  D-139). The UI tests still check that the answer comes through IPC, using the row “Core”, which appears only after
  `app_info`.

## D-115 Mail: IMAP and SMTP over TLS, credentials in the vault, an encrypted cache

**Context (M26):** a mail area like a desktop mail client: adding own accounts, receiving and sending mail, with a high
level of security. Until then the app opened no connections except for features switched on explicitly. Design and threat
model: [MAIL.md](MAIL.md).
**Decision:**
- Mail is a switched-on feature: connections exist only once an account is set up and the vault is unlocked, and only to
  the servers of that account.
- **Credentials live in the password manager's vault** (ENIGMA), not in a file of their own and not in the system
  keychain: one master password, a reviewed scheme (Argon2id, XChaCha20-Poly1305), locking after idle time and after failed
  attempts already exist. The vault content moves to version 2 with `mailAccounts` and a random `mailKey`; older versions
  of the app reject it instead of losing the mail parts when writing. Mail can be used only while the vault is unlocked;
  working with mail counts as use.
- **Connections** only over TLS (rustls, TLS 1.2/1.3) with the certificate checked against the system trust store
  (`rustls-platform-verifier`, read-only). IMAP on 993 and SMTP on 465 with TLS from the start, otherwise STARTTLS as a
  must. There is no switch for plain text or for invalid certificates.
- **Libraries** (D-15): `async-imap` (MIT/Apache-2.0) for IMAP, `lettre` (MIT) only for SMTP and building messages, without
  native-tls, `mail-parser` (Apache-2.0/MIT) for reading, `ammonia` (MIT/Apache-2.0) for sanitising HTML, `tokio` as the
  runtime of a dedicated mail thread, `rcgen` only for test certificates. An own IMAP or MIME implementation would be more
  error-prone than these widely used libraries.
- **Cache** `mail/mail.sqlite` in the workspace folder, run by the mail thread alone. Headers, bodies, folder names and
  drafts are encrypted per entry with the `mailKey`; only IDs, UIDs, flags, date and size are stored in plain text. The
  encryption itself lives in the module `enigma` ([DEVELOPMENT.md](DEVELOPMENT.md)). The cache has its own SQLite connection
  behind a lock instead of the writer thread `db::Writer`: it is a separate file with exactly one writer, is not part of the
  workspace's user data (except drafts) and may be closed together with its key when the vault locks. The PRAGMAs are the
  same as in the workspace database, plus `secure_delete=ON`.
- **Display:** HTML mails are sanitised in the core and shown in an isolated `iframe` without scripts; external content
  (pictures, fonts, CSS) never loads. Links open only after a confirmation (D-42), attachments never by themselves (D-65).
- **Deleting** moves mail to the server's trash; only emptying that trash after a confirmation deletes permanently.
- **OAuth** (required by Microsoft for Outlook.com and Microsoft 365) is not part of the first version: the app would have
  to be registered with Microsoft or Google, which needs a developer account. Left open.
**Rejected:** credentials in the system keychain (different locking per platform, accessible to other programs of the same
user, not portable with the workspace); online only without a cache (slow, nothing readable without network, drafts would
be lost); showing HTML in the main window (a gap in the sanitiser would affect the whole app); POP3 (no sync of folders and
flags between devices).

## D-116 Mail interface: links outside the frame, no lock when leaving

**Context (M26-4/-5):** the mail interface shows sanitised HTML mails in an `iframe` without scripts (D-115). The plan was
to catch clicks on links in the frame from outside. Measured with Playwright: in WebKit – the app's engine on macOS – a frame
with `sandbox="allow-same-origin"` and without `allow-scripts` runs no event handlers, not even those attached from
outside, while Chromium runs them. A click there loads the linked page inside the frame. The password manager can lock
when its area is left.
**Decision:**
- After loading, the app removes every `href` in the frame (the frame can be read and changed from outside) and lists the
  links below the mail with their text and real address; up to five links the list is expanded. If the text shows a
  different web address than the target (not even a subdomain of it), the list says “Text shows a different address”.
  Addresses appear the way the browser loads them (`xn--` form). Opening only after a confirmation (D-42), `mailto:` as a
  new mail.
- The app measures the frame's height from outside when loading and whenever its width changes (ResizeObserver).
- Mail does not lock when its area is left, only after idle time: otherwise every switch to a page would interrupt writing
  and ask for the master password again. The vault stays open as long as its idle lock allows; fetching in the background
  does not count as use.
- The compose window saves drafts every 20 seconds and on closing (encrypted in the cache).
- Risky attachments (programs, scripts) are rejected by the open command before any copy is written.
**Rejected:** `allow-scripts` in addition to `allow-same-origin` so the handlers run (the combination lifts the isolation as
soon as a script slips through the sanitiser); HTML in the main window or in a shadow DOM (a gap in the sanitiser would
affect the whole app); invisible buttons over the links (positions shift with scrolling in the frame and line breaks, not
reliable); dropping links altogether (mails with confirmation or sign-in links would be unusable).

## D-117 Reading documents with pdf.js and mammoth

**Context (M27):** uploading PDFs onto new pages and taking over text and pictures with their formatting as if typed, plus
content from other note, wiki and task apps. Design: [IMPORT.md](IMPORT.md).
**Decision:**
- **PDF with pdf.js** (`pdfjs-dist` 6.5.438, Apache-2.0), loaded only when a PDF is imported. It is the most widely used
  free PDF reader for browsers, delivers text with position and font, pictures and link areas, and renders pages onto a
  canvas. Character maps, standard fonts and the image decoders (WebAssembly) are shipped by the app itself
  (`pdfjs-assets/`, `scripts/vite-pdfjs.ts`); their licenses (BSD-3, BSD-2, MIT, OFL for fonts only) are listed in
  `THIRD_PARTY_LICENSES.md`. Scripts in PDFs and XFA forms never run; the CSP stays unchanged, as pdf.js 6 needs no `eval`.
- **Word documents with mammoth** (1.13.0, BSD-2-Clause): it writes semantic HTML (headings from paragraph styles, lists,
  tables, footnotes, pictures) and leaves out the visual styling – exactly what a page should take over. Its dependency
  `duck` only declares “BSD”; its license file is BSD-2-Clause (entry in `scripts/licenses/overrides.json`). `jszip` is
  licensed “MIT or GPL-3.0”; MIT is chosen.
- **Web pages, web archives (.mht) and note exports (.enex)** are read by small own code through `DOMParser` and MIME
  according to RFC 2046/2557: the formats are openly described, and libraries for them would bring more code than benefit.
  MD5 for the pictures in `.enex` is own code according to RFC 1321, checked with its test vectors; it only serves to find
  pictures, not security.
**Rejected:** reading PDFs in the Rust core (the available libraries deliver text without reliable position and font, or are
AGPL-licensed); OCR for scans (large models, inaccurate results, not offline in good quality); a DOCX reader in the core
(mammoth is proven and writes exactly the HTML the editor reads).

## D-118 Two ways to take over a PDF, and the layout analysis

**Context (M27-1):** a PDF knows no paragraphs, lists or tables, only pieces of text with position and font. “Perfect as
text” can therefore only be approximated; some PDFs (designed flyers, forms) should look exactly like the original.
**Decision:**
- The dialog offers **“Text and pictures (editable)”** as the default and **“Pages as pictures (true to the original)”**.
  Pages without text are taken over as pictures in the first mode too and named in the findings.
- **“Also attach the original PDF as a file” is on by default:** whatever the analysis misses stays available, and the
  original can be opened at any time. The attachment costs only space in the attachment store.
- The **layout analysis** (`pdfLayout.ts`) is a pure, tested module without dependencies. It determines the body text size
  and the usual line spacing of the document and derives headings (three levels), paragraphs, lists, tables, alignment and
  code from them; headers and footers, page numbers, tiny and repeated pictures are dropped. Details:
  [IMPORT.md](IMPORT.md) §3.
- The result is **HTML** that the editor reads like a paste. The same rules as for pasting apply, and no separate mapping to
  blocks is needed.
**Known limits:** multi-column layout, text colours and underlines from PDFs, tables without clear columns.
**Rejected:** only page pictures (not editable, not searchable); text as a sequence of paragraphs without analysis
(headings, lists and tables would be lost); a PDF as a canvas with free-floating text boxes (looks like the original but is
not text that can be edited as if typed).

## D-119 Document import in the frontend: placement, undo, no own notebook parser

**Context (M27-3):** importing whole archives runs in the core in the background (D-83, D-84). A single document, by
contrast, usually belongs at a specific place on a page.
**Decision:**
- Documents are read **in the frontend**: pdf.js and mammoth are JavaScript, and the editor reads the result anyway. The
  readers (`src/features/import/documents/`) do not import the editor; only `src/features/editor/documentImport.ts` turns
  the result into blocks.
- **Placement:** a single part goes to the cursor (an empty paragraph is replaced) and is **one** undo step. Several parts
  (the notes of an `.enex` file) become subpages with a list of links at that place. Through the import menu a new page is
  created, or a page with `importRoot` and a report that can be moved to the trash as a whole (D-83).
- New pages are created together with their content (`createPage({ fill })`), so an empty page is never left behind.
- **Pictures** go into the attachment store while reading; a storage error aborts the import visibly instead of silently
  leaving pictures out. Cancelled imports leave at most unused attachments behind (D-67).
- A single Markdown file has no folder: pictures next to it stay as paths in the text; whole folders go through the archive
  import.
- **Native notebook files** are still not read (D-25). The way in is their export as PDF, `.docx` or `.mht`, which this
  import covers (IO-04).
**Rejected:** reading in the core through a new command (pdf.js exists only as JavaScript; two paths to the same result);
every import as a page of its own (uploading “onto new pages” is meant to bring the content into the page).

## D-120 The import menu names kinds of programs, not products

**Context (M27-4):** content from other note, wiki and task apps should be brought over. Code, interface and documentation
name no other note-taking products; only import functions may name a foreign file format factually.
**Decision:** the menu “Bring over from other programs …” (Settings → Export and import) describes programs by their kind
(notebook programs, wiki and workspace programs, note programs with an `.enex` export, task and project programs, Markdown
programs, word processors) and names, per kind, the export file and the way into the app. Formats appear under their factual
names (`.enex`, `.docx`, `.mht`, CSV, “Markdown & CSV”). Task programs go through the existing CSV import of a collection
(IO-06); a reader per program is not needed.
**Reasons:** the safest reading of the rules; describing programs by kind also covers programs that appear later.
**Rejected:** product names and logos in the menu (clean room, trademark law); readers for the online services of task
programs (network and accounts, both ruled out).

## D-121 Windows installer on demand from CI

**Context:** the app should run on a Windows PC without first installing Rust, Node.js and the C++ build tools there. The
release workflow (`release.yml`) starts only with a pushed tag, and it builds all three platforms (macOS minutes count
tenfold in private repositories).
**Decision:** a separate workflow `.github/workflows/windows-build.yml`, started only by hand (Actions → “Windows
installer” → “Run workflow”). On `windows-latest` it builds only the NSIS installer (per-user installation, without
administrator rights) and keeps it as an artifact of the run for seven days. No release, no tag, no signature (D-24). Lint
and tests do not run there again; they run in CI on every push.
**Consequences:** a run takes about 20 minutes of Windows time (counted double in private repositories). The version number
stays that of the last release until a new one is built; the build date is shown in the version card. Windows warns about a
downloaded, unsigned installer (SmartScreen).
**Rejected:** starting `release.yml` by hand (without a tag the release draft would be named after the branch); building all
three platforms every time (minutes); attaching the installer to every push (minutes and storage without benefit).

## D-122 No inline styles in index.html; Tauri leaves `style-src` unchanged

**Context:** the first start of the built app on Windows showed the interface without layout: the sidebar half as wide as
the window, buttons without shape, no spacing. Cause: since M25 `index.html` contained a small `<style>` block (dark window
parts before the first frame). When building, Tauri adds a nonce to every inline style and enters it in the CSP's
`style-src`. As soon as a nonce or hash is listed there, the browser ignores `'unsafe-inline'`, and all styles that Mantine
and the app insert at runtime (the variables `--bw-*` and `--mantine-*`) are blocked. Neither the development server nor the
browser tests show this.
**Decision:** the rule now lives in `public/color-scheme.css`, included through `<link>`. In addition `tauri.conf.json`
sets `"dangerousDisableAssetCspModification": ["style-src"]`: Tauri never changes `style-src`, so the CSP stays exactly as
configured. Security is unchanged: `style-src` already allowed inline styles before, and scripts (`script-src`) stay
protected by Tauri. A test (`src/app/indexHtml.test.ts`) prevents inline styles and scripts in `index.html`.
**Checks:** the built interface served with the configured CSP plus an additional hash: both style blocks blocked, as in
the failure; without the hash the sidebar is 260 px wide.

## D-123 Feasibility test code removed from the repository

**Context (project-wide review):** `spikes/` held seven throwaway prototypes from the planning phase (72 files, about
24,600 lines, 438 MB on disk with dependencies). No production code depends on them, and prototype code is never taken
over (D-29). In the repository they made search, reviews and the license check harder to follow.
**Decision:** the code is removed; results and measurements are in [SPIKES.md](SPIKES.md) (including the raw data of S3).
Supersedes D-29.
**Consequences:** references in DECISIONS, DATABASES, ARCHITECTURE, DEVELOPMENT, `Cargo.toml` and `.gitignore` point to
SPIKES.md or are gone. A new prototype is built outside the repository or on a branch of its own.

## D-124 Patched transitive dependencies of the canvas through `overrides`

**Context:** `npm audit` reported 12 vulnerabilities (9 high), all in transitive dependencies of Excalidraw 0.18.1:
lodash-es 4.17.21 (code injection through `_.template`, prototype pollution), nanoid 3.3.3 and 4.0.2 (predictable or
endless generation with an invalid length) and katex 0.16.47 (bypass of trust rules); chevrotain, langium and the diagram
parser were affected only through lodash-es. npm's suggested fix would have been a downgrade to Excalidraw 0.17.6. The
vulnerabilities are hardly exploitable in the app (no foreign templates, diagram feature unused), but known
vulnerabilities do not stay in shipped code.
**Decision:** `overrides` in `package.json` lift exactly these packages to patched versions of the same line: lodash-es
4.18.1, katex 0.18.10 (0.18.11 was withdrawn by its maintainers), nanoid 3.3.20 under Excalidraw and 5.1.16 under the diagram
package. Excalidraw itself stays exactly 0.18.1. `npm run check:audit` (part of `test:all` and CI) fails on every new
advisory.
**Checks:** `npm audit` reports nothing; license check, bundle check and the 66 canvas tests pass in Chromium and WebKit.
**Consequences:** on an Excalidraw update, review the overrides and remove them once Excalidraw ships patched versions
itself.

## D-125 A failed backup in the status bar

**Context (review):** if the automatic backup or its copy to the second location failed, the reason appeared only in
Settings → Backups. The status bar kept showing the date of the last successful backup – a permanently failing backup (full
disk, unplugged USB stick) could easily go unnoticed for weeks.
**Decision:** `backup_status` also returns the reason of the last failure (`problem`, the same value as in Settings). The
status bar then shows “Backup failed” in the warning colour instead of the date – a warning, not an error, because the data
itself is saved. The tooltip names the reason and the last backup; a click opens Settings directly on the “Backups” tab
(event `openSettings`; the dialog still belongs to the sidebar). `backupNow` reports after every run, failed ones included,
so the display is right at once.
**Checks:** UI test “D-125” in `e2e/web/save-status.spec.ts` (Chromium and WebKit).

## D-126 Views load on demand, each with its own error boundary

**Context (review):** every start loaded the code of all views – mail, password manager, calculator, calendar,
collections, markers, templates – although most starts open none of them. Measured on the built frontend: 1,301 kB of
JavaScript at start (394 kB gzipped). There was also no error boundary: an error while rendering a single view would have
blanked the whole window, sidebar and tabs included.
**Decision:** `PageStack` loads these views with `lazy()` when they are first opened; pages and canvases already load their
editors on demand (D-05). Every view sits inside a `ViewBoundary`: while its code loads it shows a spinner, and if it fails,
a notice with “Try again” takes its place – the rest of the window keeps working. Mantine and Floating UI ship as one chunk
`ui-kit` instead of dozens of tiny files that the webview reads one by one.
**Checks:** start JavaScript 1,087 kB (335 kB gzipped) in 16 files instead of 1,301 kB in 10; `check:bundle` passes; unit
test `ViewBoundary.test.tsx`; the UI tests of the lazily loaded views pass.

## D-127 Interface redesign: flat surfaces, header bar, command palette

**Context (M28):** the interface had grown: nine quick access entries with filled colour tiles, the same pages up to three
times in the sidebar (favourites, recent, tree) and once more on the start page, floating surfaces on a grid, a different
width and left edge per view, favourite and versions next to the page title, search and quick switcher as two dialogs with
title bars. The benchmark for the new version is the best productivity apps in handling, calm and speed – as a standard
only: nothing is taken over (no texts, icons or layouts; clean room, D-16), and those programs are not examined.
**Decision:**
- **Design system:** tokens for font sizes (`fontSize`), veils for hover and selection (`overlay`), two line widths, motion
  in two durations; the interface in 14 px, content in 16 px. `theme.ts` gives buttons, fields, menus, dialogs and tooltips
  their defaults once (one height, one transition). `src/ui/global.css` holds the few rules for the whole window (focus ring,
  scroll bars, selection, reduced motion). The grid and the floating surfaces are dropped; surfaces differ by tone and a
  hairline.
- **Window:** a fixed header bar with the sidebar toggle, back/forward, the path and the actions of the view (`ViewActions`:
  the view decides which, the frame decides where). Tabs in a row of their own. Notices about save problems sit above the
  header bar and no longer scroll away with the content. The language choice leaves the status bar (Settings → Appearance
  and the command palette).
- **Sidebar:** workspace and “New page”, search field, places and tools as plain rows, upcoming, favourites, pages. “Recent”
  appears only on the start page and in the palette. The width can be dragged (208–440 px) and the sidebar hidden (⇧⌘M /
  Ctrl+Shift+M); hidden, it stays mounted because it owns dialogs and shortcuts, and a new page shows it again (the name is
  entered in the tree).
- **Command palette** (⌘K / Ctrl+K, ⌘O still works): replaces the quick switcher – pages, commands and the handover to the
  full-text search in one field. ⌘K stays the link shortcut where text is being written (editor with selected text,
  canvas). Other parts of the window ask the sidebar for its commands through an event (`sidebarCommands.ts`, like D-125).
- **Start page:** greeting, “Get started” with shortcuts, recently used (visited | edited), upcoming, favourites – sections
  under labels instead of cards.
- **Password manager:** creating and editing in a dialog; feedback as a short line above the status bar.
- Overviews share one width (`layout.overviewWidth`), view titles one size.
- **Editor:** slash menu, formatting toolbar and block handle match the other menus, styled only through class names and the
  library's colour scheme (no change to its files, MPL-2.0). Pressed buttons get a hint of cobalt instead of a full fill,
  disabled ones no grey tile.
- **Subtle buttons** without a colour of their own use the ink colour (one rule in `theme.ts` instead of changes per view).
**Not changed:** features, data model, storage path, encryption, IPC. Accessible names of controls stay wherever the
controls still exist; UI tests were adjusted only where an element moved.
**Checks:** contrasts still through `src/ui/contrast.test.ts`.
**Consequences:** [DESIGN.md](DESIGN.md) is rewritten. The shortcut ⇧⌘M and dragging the sidebar edge are to be checked in
the built app (checklist item 65 in [TESTING.md](TESTING.md)).
- **Addendum (D-141):** the start page now shows its parts on cards, and the open row of the sidebar sits on a pill instead
  of at the head triangle; details in D-141.

## D-128 Checking the data on request: a report instead of a repair

**Context (M29):** OFF-06/DS-08 ask for checksums per attachment and a structural check of the database with a report
instead of a silent repair. The start already runs `quick_check` (D-63); it does not compare indexes with tables and reads no
attachments. Attachments are checked against their checksum only when opened – a corrupted file in a rarely opened page
would go unnoticed.
**Decision:**
- **On request** in Settings (storage location → “Check workspace”), not automatically while idle: the check reads every byte
  (measured: 20,000 pages with 195 MB of attachments in 13 s in a release build, minutes for large data sets) and should not
  strain battery or disk unasked. A run while idle remains a possible extension.
- **Scope:** a full `PRAGMA integrity_check`; every attachment in the table `attachment` and every attachment the current
  state of a page refers to, read in chunks of 256 KB (large videos do not fit into memory at once) and compared with its
  name. Unreadable files count as changed. Versions and backups are not searched: they have checks of their own (backups when
  created, versions when opened).
- **Read-only** on its own read connection outside the writer thread: saving continues during the check. A database on which
  the check cannot run yields a finding, not an abort.
- **A report instead of a repair:** findings name the file and up to five pages that show it, plus the way to fix it
  (restore a backup or insert the file again). The app changes nothing by itself – a damaged database is still handled by the
  checked start (D-63, DS-T06).
**Consequences:** `crates/notiz-core/src/inventory.rs`, command `check_inventory`, `InventoryCheck.tsx`; DS-T62; checklist
item 66. Restoring single attachments from the second backup location would be a task of its own.

## D-129 Customising the interface: accent colour, translucency, workspace symbol

**Context (M30):** in Settings the colour of selected items (cobalt until then) should be selectable, the window should be
able to let the desktop shine through, and the symbol left of the workspace name should be changeable – with a large,
professional choice.
**Decision:**
- **The tab “Appearance”** (value `appearance`, `openSettings("appearance")` unchanged) holds theme, accent colour,
  translucency, workspace symbol and language.
- **Accent colours are computed, not hand-picked** (`src/ui/accentColors.ts`): every colour is built from hue and chroma in
  the OKLCH space at fixed lightness levels (relative luminance according to WCAG: light 0.085 with white text, surface 0.8;
  dark 0.40 with dark text, surface 0.018). **Every** colour thus meets the same contrast rules as cobalt;
  `contrast.test.ts` checks all presets and 144 colours around the colour wheel. Cobalt stays exactly as before. 16 presets
  (cobalt, indigo, violet, purple, fuchsia, rose, carmine, coral, olive, green, emerald, petrol, cyan, sky blue, slate,
  graphite) – **no gold, no amber** ([DESIGN.md](DESIGN.md) §2). A **custom colour** keeps its hue; its lightness is
  adjusted so text stays readable.
- **Storage:** accent colour and translucency are view settings of **this device** (`localStorage`, like light/dark and the
  sidebar width), not user data. The component theme is rebuilt only on a change (`themeFor`); colours still come only from
  the `--bw-*` variables, and the editor reads them as variables.
- **Translucency on macOS only:** `src-tauri/tauri.macos.conf.json` creates the main window transparent with the system's
  sidebar material behind it (it follows the active window and light/dark). The slider (0–100) makes only the **sidebar**
  translucent (at 100 it keeps a quarter of its colour); the page content stays opaque, so text always sits on its paper. At
  0 the look is unchanged. Windows and Linux keep an opaque window and say so in Settings: translucent windows are a risk
  there without a test device (black or flickering windows, no material on Linux). Tauri 2.12 no longer needs private macOS
  APIs for this (`macOSPrivateApi` has no effect there). Because the platform file replaces the whole window list,
  `windowConfig.test.ts` checks that it repeats the main window from `tauri.conf.json` unchanged.
- **The workspace symbol is stored in the workspace** (meta map of the page tree, fields `icon` and `iconColor`): it belongs
  to the workspace and looks the same on every device; two devices changing one field each keep both changes. Choice: the
  initial letter (default) and 144 symbols from the Lucide set already in use (ISC) in eight groups with German and English
  names for search and screen readers; tile colour “like the accent colour” or one of the presets. Unknown values (for
  example from a later version) show the letter.
**Consequences:** `accentColors.ts`, `appearance.ts`, `themeFor` in `theme.ts`, `AppearanceEffects.tsx`, `AccentPicker.tsx`,
`TranslucencySetting.tsx`, `WorkspaceLookPicker.tsx`, `WorkspaceTile.tsx`, `workspaceIcons.ts`; E2E `customize.spec.ts`;
checklist item 67 (translucency and material are visible only in the built app).

## D-130 chrono and chrono-tz: accepting the “unmaintained” advisories for now

**Context:** `cargo deny check advisories` reports RUSTSEC-2026-0543 (`chrono`) and RUSTSEC-2026-0555 (`chrono-tz`): both
are flagged as unmaintained; no vulnerability is known. The core uses them directly (date arithmetic, time zones) and
through `rrule` (recurring events), so the rule for direct dependencies applies (D-30) and `npm run test:all` failed without
any change of the project's own.
**Decision:** both advisories are listed with a reason under `ignore` in `deny.toml`. A real security advisory for these
packages would still be noticed, because it carries a new ID. Moving to a maintained package (such as `jiff` or `time`) is a
task of its own, with tests of the calendar and recurrence logic; it depends on whether `rrule` follows or has to be
replaced.
**Consequences:** `deny.toml`; the move remains an open decision.

## D-131 Sidebar: arranging the entries between start page and pages

**Context (M30):** the buttons for creating (new page, new collection, new canvas) should also be available in the
sidebar, and everything between “Start page” and “Pages” should be movable and adjustable – while staying clear, logical
and orderly.
**Decision:**
- **Eleven entries in four groups** (`src/features/sidebar/sidebarItems.ts`): places (today's note, calendar, markers),
  create (new page, new collection, new canvas), tools (mail, password manager, calculator) and the lists upcoming and
  favourites. The start page stays fixed at the top, as does the search field above it (it leads to “Search and commands”
  and is already part of the sidebar). The order is free; the group only determines spacing: neighbouring entries of one
  group form a block, and space separates blocks. Any order stays readable without separators as entries of their own.
- **No duplicate buttons:** “New page” next to the workspace and “New collection” and “New canvas” next to “Pages” are
  dropped, because they are entries now. Next to “Pages” remain page from template and new area. Whoever hides “New page”
  still creates pages with ⌘N/Ctrl+N, the command palette or the start page.
- **Handling as with favourites:** dragging (an own drag type, so tree and favourites accept nothing), Alt+arrow up/down, and
  a context menu (move up, move down, hide, customise sidebar …). For keyboard and screen reader users, Settings →
  Appearance → Sidebar lists all entries, hidden ones included, with checkboxes and arrows; “Restore defaults” resets.
- **Stored per device** (`localStorage`, `ui.sidebar.items`), like the width and collapsed sections: a view setting, not
  user data. Stored values are completed when read: unknown entries are dropped, and an entry of a later version appears at
  its default place.
**Consequences:** `sidebarItems.ts`, `SidebarNav.tsx`, `SidebarItemsSetting.tsx`, `UpcomingSection.tsx` (moved out of
`Sidebar.tsx`); E2E `sidebar-items.spec.ts`; checklist item 68.

## D-132 Page outline (NAV-17)

**Context (M31):** NAV-17 (Should): the headings of the current page as a jump list at the edge, with the current position
marked.
**Decision:**
- **The source is the page's Yjs document** (`src/features/editor/outline.ts`), not the editor: the outline belongs to the
  part of the page loaded at once, while the editor loads on demand (OFF-14). The function walks the block groups with Yjs
  alone and collects headings of levels 1–3, also in nested blocks; page links count with the title of the linked page.
  Editor and the read view of large pages (D-88) therefore show the same list; jumping uses `data-id`, which both set on
  every block. Indentation starts from the highest level the page uses.
- **Read view of large pages:** it builds only the blocks in view. For a jump it first builds the heading's block on request
  of the outline (event `REVEAL_ROOT_EVENT` with the position of the top-level block), then the exact jump follows. Headings
  not yet built above the built blocks count as passed.
- **Place:** if the view is at least as wide as the reading width plus the outline (820 + 208 px), the outline stands right of
  the text (`layout.outlineWidth`); if both margins have that width, the text stays centred, otherwise it moves left instead
  of getting narrower (a three-column grid). The outline thus fits next to the text even on a 13-inch screen with the sidebar
  open. In narrower views the same button in the header bar opens it as a menu. In a wide window the button hides and shows
  it, remembered per device (`localStorage`, `ui.outline.hidden`). It appears from two headings on.
- **Marking with the head** ([DESIGN.md](DESIGN.md) §4): the last heading whose top edge has passed a reading line just below
  the top edge. On the last stretch of the page the line moves down to the bottom edge – the last headings never reach the
  top edge but still get their turn in order. A jump marks its target until the user scrolls on. Jumps scroll smoothly, at
  once with “reduce motion”.
- **Limit:** headings in collapsed blocks appear in the list (the document does not know that state); clicking them does
  nothing.
**Consequences:** `outline.ts`, `PageOutline.tsx`, `PageView.tsx` (grid `frame`, also for records), `ReadView.tsx`, token
`layout.outlineWidth`; tests `outline.test.ts`, E2E `outline.spec.ts` and `large-page.spec.ts`; checklist item 69.

## D-133 Duplicating a page (NAV-14)

**Context (M32):** NAV-14 (Should): duplicate a page, optionally with subpages; internal links within the copy point to the
copied pages. Copying at the level of Yjs documents already exists for templates (D-108).
**Decision:**
- **Copying at the level of Yjs documents** with `copyPage` or `copyCanvas` from `features/templates/copy.ts`: without an
  editor, every kind of block comes along unchanged, every block gets a new ID, markers come along. No new storage path for
  pages: the copy uses `createDoc` and `fillDocument` like “Page from template”; for collections the core copies the records
  (see below, DS-T63).
- **Links within the copy:** page links and app links (`alturing://open?…`, also to a paragraph) to one of the copied pages
  point to its copy, as do links on canvas shapes. The new block IDs are shared by all pages of one copy, so a link to a
  paragraph hits the copied paragraph even when the page with the link is copied before the page with the paragraph. Links to
  other pages, other workspaces and the web stay as they are; the originals stay unchanged.
- **Flow:** first every page of the copy gets a document (so links can point to the copies), then the contents are copied one
  after another, each saved before the next follows. Only then do all entries enter the tree in one transaction: never a half
  copy in the tree, and exactly one undo step – even right after another tree change that the undo manager would otherwise
  merge with it within half a second (`stopCapturing` before and after). Everything is checked before the transaction,
  because Yjs does not roll back an aborted transaction. If copying fails, a notice appears; documents already created stay
  without a tree entry, as after an undo (redo needs them).
- **Place and name:** the copy appears directly below the original – at its current place, if it was moved during copying –
  and is called “Title (copy)”; subpages keep their titles and order. Symbol and area (for a top-level area) come along;
  favourite, daily note and schedules do not – the copy is a new, independent page. Subpages in the trash are left out. The
  copy opens.
- **Handling:** “Duplicate” in the menu of a row in the page tree and, if the page has subpages, “Duplicate with subpages”;
  the same commands in the command palette for the open page.
- **Collections (M32-2):** a collection comes along with schema, views, settings, records and record templates. Its records
  live outside the tree in documents of their own, hence three steps:
  1. After the new collection document is created, the core (`copy_records_into`, one transaction through the writer thread)
     copies all records and templates not in the trash with title, symbol and values – records as records, templates as
     templates. Only from collection to collection and only into a collection without records; an error leaves nothing
     behind. The copies count as created now, one millisecond apart in the order of the originals, so every view keeps that
     order.
  2. The interface copies the collection document (`copyCollection`): properties and options keep their IDs, so the copied
     values fit. Whatever names a record – positions of manually moved records, the default template – names its copy; if
     there is none (record in the trash), the entry is dropped. A test keeps the list of the parts of a collection document
     complete.
  3. The interface copies the blocks of the records like those of a page, but only for records that have blocks (reported by
     the core; open documents are saved first). A large collection imported from a CSV file is thus not opened record by
     record.
  Records count as pages of the copy: links to a copied record or to a paragraph in it point to the copy. Schedules of record
  templates (D-112) do not come along; the copy creates nothing by itself.
- **Copied records without a collection in the tree** (after an undo or an error) stay invisible: search and calendar show
  only records of a visible collection, and since the review of M32 so does the link picker `[[` (`find_records` like the
  search: collection in the tree, not in the trash and not below it). Before, the link picker also showed records of
  collections in the trash.
- **Module boundary:** `features/workspace` uses `features/templates/copy.ts` and
  `features/collections/copyCollection.ts`; the format of the collection document thus stays in `features/collections`.
  Neither file imports anything from the page tree, so no import cycle arises.
**Consequences:** `duplicate.ts`, `useDuplicatePage.ts`, `WorkspaceProvider.tsx` (`duplicatePage`, copy storage), `tree.ts`
(`findNode`, `findPage`, `findPosition` moved here from the provider, `NewPage.sortKey`), `copy.ts` (`Retarget`),
`TreeRow.tsx`, `CommandPalette.tsx`; M32-2: `collection.rs` (`copy_records_into`, `CopiedRecord`), `workspace/records.rs`,
command `copy_records_into`, `records.ts` (`copyRecordsInto`), `copyCollection.ts`, constants in `view.ts`, `schema.ts` and
`recordTemplates.ts`, `collection/query.rs` (`find_records`), fake backend; tests `duplicate.test.ts`,
`copyCollection.test.ts`, `collection_copy.rs` (DS-T63), `record_pages.rs`, E2E `duplicate.spec.ts`; checklist item 70.

## D-134 Feature review I (M33)

**Context (M33):** a review of the whole project for logical improvements, comparing features and settings with those of
similar programs.
**Decision:**
- **Only open-source programs and only their public documentation:** at most an idea is taken over, never code, texts,
  icons or graphics ([DEVELOPMENT.md](DEVELOPMENT.md), “Third-party material”).
- **Settings in categories** on the left instead of six tabs: Appearance, Editor, Sidebar, Language and region, Keyboard
  shortcuts, Workspace, Backups, Export and import, Network and privacy, About. What concerns only this device (appearance,
  editor, sidebar, language) is kept apart from what is stored in the workspace (symbol and colour, storage location,
  checks). ⌘, opens Appearance.
- **New per-device settings** like theme and accent colour (D-129), not user data: text font (sans-serif, serif, monospace –
  system fonts only, nothing from the network, no new font files), text size, page width, spell checking, interface size,
  first day of the week.
- **New features:** an overview of the keyboard shortcuts, the notice box (ED-09), syntax highlighting (ED-12).
- **Not taken over:** automatic deletion of old versions and automatic emptying of the trash (data safety: nothing
  disappears without a confirmation), accounts and cloud (local-first), own or downloaded fonts (licenses, network),
  customising keyboard shortcuts (SET-08, later).
**Consequences:** roadmap M33; details of the subtasks as addenda in this section.

**Addendum (M33-2):** the categories are vertical tabs of the UI library; the area on the right has a fixed height
(`min(72vh, 680px)`) and scrolls on its own, so the dialog does not jump when switching. Below a window width of 48em (the
window may get as narrow as 640 px) the categories appear underlined above the content. Appearance = theme, accent colour,
translucency; Sidebar = the list of entries (heading “Sidebar entries”, so it does not repeat the category); Language and
region = language, later the first day of the week; Workspace = symbol and tile (only if the workspace could be opened) and
below it the storage location with the checks. The gear, ⌘, and the command palette open Appearance; “Customize sidebar …”
opens its own category instead of scrolling in a long tab. Editor and keyboard shortcuts follow with M33-3 and M33-6.

**Addendum (M33-3):** a category “Editor” after Appearance: font (sans-serif = system font, serif = `ui-serif` with
fallbacks for Windows and Linux, monospace = the bundled IBM Plex Mono), text size (14, 16, 18, 20 px), page width (820 px
for reading, 1040 px like the overviews, full width), spell checking on or off and “Restore defaults”. Stored like the
accent colour on the device (`src/ui/editorText.ts`); the theme turns it into `--bw-text-font`, `--bw-text-size` and
`--bw-reading-width`, so nothing flashes at start. It applies to pages, records, the read view of large pages and the
version preview (which now also shows headings and list bullets like the editor). Text on canvases keeps its look, so a
drawing stays as it was made. Headings stay in the title font (D-105) and grow with the text size. At full width the outline
has no room at the edge and opens through its button.
Finding: page text used to be set in the editor's default font (Inter; without that font usually SF Pro Display) instead of
the system font from D-105 – the theme's font did not reach the text element. Now the chosen font applies, by default the
system font.
Spell checking: “Off” sets `spellcheck="false"` on the root element; every field of the window inherits it unless it sets
its own. “On” leaves the decision to webview and system, as before. Code blocks are never checked: a node decoration sets
the attribute on every code block, including ones just converted (a test with 400 random changes against a full
recomputation). The checking languages (SET-05) are set by the system; the webview offers the page no choice. Switching off
per page (ED-36) remains open.
Fixed on the way: the editor's stylesheet brought a second copy of the Mantine styles. It loaded after the app's styles
together with the editor and overrode every single-class adjustment of a Mantine component as soon as a page had been opened
once – visible in the settings categories in a narrow window, which then stacked vertically. The editor now loads only its
own styles (`@blocknote/mantine/blocknoteStyles.css`); Mantine loads once in `main.tsx`.

**Addendum (M33-4):** interface size in eight steps (80–200 %; 200 % according to WCAG 1.4.4) under Appearance, with buttons,
⌘+ / ⌘− / ⌘0 (Ctrl on Windows and Linux) and three commands in the command palette. The webview zooms itself (`setZoom` of
the app shell, permission `core:webview:allow-set-webview-zoom`), so text, icons, menus and canvas grow alike and pointer
positions and layout stay right – a CSS zoom would have shifted the canvas pointer and the position of menus. Plus counts with
and without Shift (depending on the keyboard layout), minus and 0 only without, because Shift turns them into other characters
(on German keyboards 0 becomes =). On a canvas the same keys still zoom the drawing; the canvas handles them first. Stored per
device (`src/ui/interfaceZoom.ts`); the webview starts at normal size, and the zoom is called only for another step. In the
browser (web mode) the browser's own zoom stays in charge; the setting changes nothing there.

**Addendum (M33-5):** the first day of the week under “Language and region”: Monday (default, as before) or Sunday. It applies
to month and week of the calendars, the filter “this week” in table, board and calendar of a collection, and the order of
weekdays in template schedules. It is stored per device like the language, because it only determines how time is shown and
queried, not what the workspace contains: weekdays of schedules stay ISO numbers, calendar weeks (placeholder “week”) ISO
weeks starting on Monday. The functions of the calendar model take the start of the week as an argument, so no place can
forget it. The default does not follow the region automatically, so nothing shifts unnoticed after a language change;
Saturday as the first day and the date format (the rest of SET-12) remain open. The daily note does not depend on the start
of the week.

**Addendum (M33-6):** a category “Keyboard shortcuts”, also reachable through the palette command “Show keyboard shortcuts”:
all keys of the app by area (general, tabs and history, text, blocks, sidebar, tables, calendar and mail, canvas) with a
search field for a word of the action or the key as written (“ctrl+f”, “F3”). The source is a single list in
`src/ui/shortcutCatalog.ts`: the keys the window registers itself (command palette, search, new page, daily note, settings,
sidebar, theme, tabs, back/forward, favourite) are generated from it, as are the shortcuts next to the palette commands and in
tooltips. The overview thus promises no key that does nothing. Keys of the editor and of single views are listed as they work;
unit tests hold them against their handlers (find in page, undo, interface size) and check that no window key is assigned
twice. Notation as usual on the system: on macOS symbols in the order ⌃⌥⇧⌘, otherwise “Ctrl+Alt+Shift+Key”; arrows as arrows,
Enter on macOS as ↩. The keys cannot be changed yet (the rest of SET-08).
Added on the way: ⇧⌘X strikes through like ⇧⌘S, in pages and in text fields of records (KB-12). ⌘↩ and ⇧⌘↩ check and uncheck
a checklist item (KB-17); in other text they stay with the first checkable marker (D-99). Paragraph, heading 1–3 and quote use
the editor's keys on macOS (⌥⌘0–3, ⌥⌘Q); on Windows and Linux Alt+Shift+0–3 and Alt+Shift+Q work as well, and the overview
lists those (KB-15). Reason: Ctrl+Alt is AltGr on Windows and types a character on many layouts (German: Ctrl+Alt+2 = “²”,
Ctrl+Alt+Q = “@”); the editor deliberately does not pass such keys on there. Paste as plain text: ⇧⌘V and ⌥⇧⌘V (KB-09).
Deliberately kept as before and therefore different from the keys suggested in [REQUIREMENTS.md](REQUIREMENTS.md): the
command palette on ⌘K and ⌘O instead of ⇧⌘P (KB-06, D-127), moving a block with the editor's ⇧⌘↑/↓ instead of ⌃⌘↑/↓ (KB-19),
showing and hiding the sidebar with ⇧⌘M instead of ⌃⌘S (KB-22). Not in the overview: the remaining keys in drawings that the
canvas library brings itself, clicks with modifier keys (⌘-click opens a tab) and Shift+Enter.

**Addendum (M33-7):** the notice box (ED-09) as a block `callout` with text, symbol and child blocks. Its kind (`kind`) is note
(default), tip, important, warning or caution – the same five kinds as Markdown alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`,
`[!WARNING]`, `[!CAUTION]`), so Markdown loses nothing in either direction. The names are part of the page format in
`core/ydoc/pageFormat.ts`, because the editor, the version comparison and the Rust core read them. The box has no colour and
alignment like paragraphs; its tone comes from its kind. It is inserted through the slash menu next to the quote (“/notice”,
also “box”, “info”, “tip”, “warning” and German aliases) and through “Turn into” in the block menu (text and child blocks
stay). A click on the symbol chooses the kind (a menu with check marks, the cursor stays in the text); without a mouse it
cannot be changed yet, because Tab indents in the editor instead of reaching the button.
Keyboard: Enter in the text starts the child blocks, Enter in an empty last child block leaves the box, Backspace at the start
turns it into a paragraph with text and child blocks; Backspace and Delete at the edges join text as with the other blocks.
The box is not a boundary while editing (`isolating: false`, like the editor library's text blocks): as a boundary it allowed
a cursor before itself at the start of a page, and typing there started a new block. In the formatting toolbar the block type
picker is missing inside the box, because the library does not know the box there; converting goes through the block menu.
Display: per kind a calm tone and an icon colour, light and dark, as tokens; text reaches 4.5:1 on all tones, the icons 3:1 on
their box and in the menu (`contrast.test.ts`). The read view of large pages and the rescue file render blocks without the
app; there the symbol shows only the kind (`useOptionalI18n` instead of an error), and the rescue file writes the box as a
quote. The version comparison says “Notice box (warning)”. Copied into other programs, the box becomes a quote. The English
name is “Notice box”; the word “callout” stays in the code.
Markdown: exported as an alert (`> [!WARNING]`, the text below it, after a line `>` the child blocks), unknown kinds as
`[!NOTE]`. The import reads these alerts like other programs: case does not matter, the marker must stand alone on its line,
otherwise it stays a quote; what follows the first paragraph becomes child blocks. When pasting from the clipboard, a
Markdown alert becomes a quote, though, because the editor library parses Markdown itself there.
Fixed on the way: if a list item in the Markdown import started with a heading or a code block, a following paragraph moved
in front of it. Nesting on drop (D-47) did not find the content of blocks rendered with React (notice box, picture, file,
content button); now a block dropped indented also lands below them as a child block, as with Tab.

**Addendum (M33-8):** syntax highlighting (ED-12) in code blocks, computed in the app with Shiki (`@shikijs/core`,
`@shikijs/engine-javascript`, `@shikijs/langs`, exactly 4.5.0) through the editor library's highlighting extension. Offered
are “Plain text” (default) and 34 languages: Batch, C, C#, CSS, Diff, Dockerfile, Go, HTML, INI, Java, JavaScript, JSON, JSX,
Kotlin, Log, Lua, Makefile, Markdown, Perl, PHP, PowerShell, Python, Rust, SCSS, Shell, SQL, Swift, systemd, Terraform, TOML,
TSX, TypeScript, XML and YAML – common programming languages and the formats of system administration. Left out because
their grammar has no allowed license (D-15): C++ and Ruby (they bring the GLSL grammar without a license statement), Nginx and
Gnuplot (GPL-3.0), Apache, Sass and Elixir (no clear statement). More languages can be added when their grammar, including the
grammars it brings, has an allowed license; a test requires an entry with authors and license on the “About” page for every
shipped grammar (`GRAMMAR_NOTICES` in `scripts/licenses/notices.mjs`).
The language is stored in the block as before (`language`). It is chosen when creating the block (“```python ”) or in a
picker at the top left of the block that appears on hover; changing it is one undo step. Common alternative names highlight as
well, regardless of case (`py`, `sh`, `zsh`, `yml`, `Dockerfile` and so on, `codeLanguages.ts`). A name without a grammar is
kept as it came (typed or imported) and shows as “Plain text” in the picker; the Markdown export still writes it after the
three backticks. The own list replaces the editor library's, because the library aborts with an error for a language it does
not offer. Without a mouse the language cannot be changed after creation yet, because Tab indents inside code; in a read-only
editor the picker is disabled.
Display: code sits on a dark plate in both modes (`codePlate`: light #141820, dark #0b0d11), so one colour series (`codeInks`,
nine colours) serves both; every colour reaches 4.5:1 on both plates (`contrast.test.ts`). The colour theme (`codeTheme`) maps
the usual scope names of the grammars to these colours; colours only, no italic or bold. Copied into other programs, the code
has no colours.
Loading and speed: the highlighter (168 kB, 55 kB gzipped) loads only when a page shows a code block, a grammar only when a
block uses its language; the app's start stays unchanged. The regular expression engine is plain JavaScript without
WebAssembly (CSP `script-src 'self'`). It writes the expressions in the 2018 format (flag `u`): WebKit, the app's window on
macOS and Linux, compiles expressions with the newer flag `v` about forty times slower. Measured in WebKit: the first
JavaScript block took 734 ms, more than Shiki's time limit per line (500 ms), and its line stayed uncoloured; in the 2018
format it takes 17 ms (PHP, the largest grammar, 109 ms). All patterns of the 34 grammars translate into this format (a test
with the strict engine); in the editor the engine skips a pattern it cannot translate instead of failing. Code over 100,000
characters stays uncoloured, because a block is recoloured after every change; an error while colouring also leaves the code
uncoloured. The read view of very large pages (D-88) shows code without colours.

**Addendum (M33-9):** review of M33 (bugs, security, data loss, developer guide) over all changes since the state before M33.
No findings for: module boundaries (editor library, canvas, `invoke()`), colours only through tokens, texts through `t()`, no
new permission except `core:webview:allow-set-webview-zoom`, start of the week in calendar, filters and schedules, Markdown
export and import of the notice box. Fixed: (1) a code block language containing a backtick or line break made the exported
line no fence; on re-import the code became text, and the closing fence opened a block up to the end of the page. The export
now leaves such a language out. (2) ⌘↩ did not check tasks in text on a canvas, because the step lived with the markers, which
do not exist there; it now lives with the editor's keys. (3) If enlarging the interface failed, the size still counted as set
and was not retried. Deliberately left as is: in web mode (only for the UI tests) ⌘+ / ⌘− / ⌘0 change the setting while the
page keeps its size. Checklist item 71 in the built app is still open.

## D-135 Feature review II (M34)

**Context (M34):** after M33 the review (D-134) continues with the remaining features, ordered by everyday benefit and
effort.
**Decision:** M34 takes over, in this order: formulas (ED-16), a status property (DB-08), grouping in table and board
(DB-29), column calculations (DB-30), list and gallery views (DB-20, DB-22) and a cover image (ED-35), followed by a review.
Columns in the editor (ED-15), customising keyboard shortcuts (SET-08) and the date format (the rest of SET-12) stay for
later: columns need a layout of their own in the editor, which the editor library offers only in GPL packages (D-15), and the
two settings bring less in daily use.
- **Formulas** with KaTeX 0.18.10 (MIT), the same version already in the tree as an `overrides` entry for the canvas; now a
  dependency of its own, pinned exactly, loaded only when a page shows a formula. The syntax is the common LaTeX one. KaTeX
  runs without `trust` (no links, no HTML commands) and with limits for size and macro expansion, so a pasted formula can
  cost the app neither network nor time. The source stays the stored value; a faulty formula shows its source and the error,
  never an empty spot.
**Consequences:** roadmap M34; details of the subtasks as addenda in this section.

**Addendum (M34-1): formulas.**
- Two kinds: the block `math` (a formula on its own line, centred) and the inline content `inlineMath` (a formula within a
  sentence). Both store only the source in the attribute `source`; the rendering is created anew on every display.
- Editing: a click on the formula opens a field with its source, and the formula updates while typing; Esc or a click
  elsewhere closes it and returns the keyboard to the text. A freshly inserted formula opens its field at once. An empty
  formula shows a hint, a faulty one its source with a wavy underline and the reason.
- KaTeX loads with the first formula (including styles and fonts from the app bundle, no network). Output
  `htmlAndMathml`, so screen readers can read the formula.
- Markdown: the export writes `$$…$$` on lines of their own and `$…$` within text; a source containing `$$` becomes a code
  block ```` ```math ````, an inline source containing `$` or a line break becomes inline code, so nothing is lost. A `$` in
  normal text is exported as `\$`. The import recognises formulas like common Markdown programs: a closing `$` directly after a
  space does not close, so prices like “$5 and $10” stay text. A paragraph consisting only of a `$$` formula becomes a formula
  block.
- Search, version comparison, the read view of large pages and the rescue file show or find the source.
- In development mode KaTeX is part of the pre-bundled dependencies (`vite.config.ts`); otherwise the page reloads when the
  first formula is inserted.

**Addendum (M34-2): status property.**
- A property type “Status” (`status`). Every option belongs to one of three fixed phases: “To do”, “In progress”, “Done”
  (internally `todo`, `doing`, `done`; an option without a known phase counts as “To do”). As with a select, the option is
  stored (`{t: "status", v}`); the phase is part of the option in the schema. Moving an option into another phase takes all
  its values along without writing a single record.
- A new status property starts with one option per phase, named like the phase in the interface language (grey, blue,
  green). A property that becomes a status through a type change and would otherwise have no option gets the same three; the
  core's preview counts with them. Options newly typed in the field and options from texts (type change, CSV import) go to
  “To do”.
- Type changes: select and status keep the option; text → status by name; multi-select → first option; checkbox → first
  option in “Done” or “To do”; status → checkbox is checked when the option is in “Done”. A value still stored as a select is
  converted through the phase on a change to checkbox only if its option has a phase; only options of a status get one.
  Deleted options belong to no phase.
- Sorting by phase, within a phase by the order of the options. Filters as for a select, plus “Phase is” and “Phase is not”.
  A phase filter is translated into the options of the phase only at query time, so an option added or moved later counts at
  once. A phase without options matches no record.
- Board: it also groups by a status, with the columns in phase order. Above the columns the progress is shown (“2 of 5
  done” with a bar), computed from the column counts, so without a query of its own; records without a value count as not
  done. The share in the table follows with the column calculations (M34-4).
- Property settings: one row per phase with its options and a “+” for a new option of that phase; an option's editor also
  offers the phase and stays open while moving it.
- Older versions of the app do not know the type: they show the property as an unknown type and do not show the values; the
  values stay in the document until someone overwrites the cell there.

**Addendum (M34-3): grouping.**
- A table can be grouped by a property of type select, multi-select, status or checkbox (button “Group” next to filter and
  sort). Groups: “No selection” first, then one per option in its order (for a status by phase); for a checkbox “Unchecked”
  and “Checked”. A record with several options of a multi-select appears in each of their groups. “No selection” takes
  everything that matches no option in use (including values of deleted options and old values of another type), so no
  record falls out of the view. Text, number and date do not group (yet): the core would first have to deliver the occurring
  values or ranges; this follows when needed.
- Every group is a query of its own to the core with its count and its first 50 records in the view's order; “Load more”
  fetches 50 more each time. The board uses the same query for its columns (`useGroupRows`). A collapsed group queries only
  its count. The table still renders only the rows in view.
- Stored in the view: `groupBy`, `foldedGroups` (keys of the collapsed groups: option ID, `no-value`, `checked`, `unchecked`)
  and `hideEmptyGroups`. Grouping and “Hide empty groups” can be undone like sorting and filters; collapsing cannot, it only
  hides. Collapsed groups stay noted when the grouping changes and apply again when it returns. If the property is deleted or
  has another type, the table shows all records without groups again; the setting stays in case the property comes back.
- Every group has a “+” for a new record with its value. A new record is shown in its group and gets the title field; a
  collapsed group expands for it. A value changed in a cell moves the record into its new group.
- Ordering by hand (dragging, Alt+arrow) is not available in a grouped table; a notice says so. Within the groups the view's
  manual order applies as long as nothing is sorted. Moving between groups works on the board.
- Lists group with the same setting once the list view exists (M34-5).
- On the side: the board's column headers show a renamed or recoloured option at once, not only after the next load.

**Addendum (M34-4): column calculations.**
- Every table has a footer row; a calculation can be chosen for each column. What is offered depends on the type: every
  column counts records; values count filled and empty (also as a share); numbers add sum, average, minimum and maximum;
  dates as well as “Created” and “Modified” the earliest and the latest; checkboxes checked, unchecked and the share
  checked; status the share “Done” (by the option's phase). Columns without a calculation show “Calculate” only on hover or
  with the keyboard, so the footer stays calm.
- The core calculates over everything the view shows (filters apply, the trash does not), not over the loaded rows: the
  table loads only what is in view. One query per column (`summarize_column`) on the projections returns the number of
  records and filled values, sum, minimum and maximum of numbers, the earliest and latest date, checked checkboxes and done
  statuses. The interface derives the chosen calculation from that and formats it like the property (currency, decimals); an
  average has at most two decimals when the property sets none. A share without records shows “–”.
- The projection holds the values as the property shows them: after a type change the footer calculates with the converted
  values. Old values that cannot be converted count as filled but not as numbers. If a chosen calculation no longer fits the
  column's type, it rests until the type fits again.
- Stored in the view as `calculations` (field → kind); choosing and removing can be undone. The results follow every change
  (value, trash, filter, undo, type change); until the new ones arrive, the old ones stay, so nothing flickers. The footer
  stays visible at the bottom while scrolling.
- For screen readers the footer is a row of the table of its own (`aria-rowcount` counts it); every button names column,
  calculation and result. In a narrow column the name of the calculation gives way first, and only then is the result
  shortened; the full text is in the tooltip.
- In a grouped table the footer calculates over all groups, collapsed ones included. Results per group do not exist (yet):
  they would need another query per group and column and follow when needed.

**Addendum (M34-5): list and gallery views.**
- Two new view types (`layout: "list"` and `"gallery"`), created through “New view” like table, board and calendar.
  Filters, sorting and visible properties work as in the table; without sorting, records appear in the order they were
  created (there is no manual order here). A version of the app without these types shows such views as a table.
- **List:** one compact row per record with symbol, title and the visible values on the right (options as chips, numbers and
  dates as set in the property; a checkbox only when checked, then with its name). A new list hides “Created” and
  “Modified”, so the row stays calm; both can be shown under “In the list”. Grouping like the table (the same setting, the
  same queries per group, “+” on every group, collapsing, “Load more”). Only the rows in view are rendered.
- **Gallery:** one card per record with picture, title and up to three values. Card size small, medium or large (`cardSize`)
  and “Show picture from content” (`cardPicture`) are stored in the view. Cards come in pages of 60, “Load more” fetches the
  next ones; even a large collection stays light. “Created” and “Modified” are not offered on cards (board and gallery).
- **The picture of a card:** the first stored picture in the record's content (block `image` with `attachment:<hash>`).
  Addresses from the network do not count, because the app never loads them. The indexer stores the hash in the new column
  `record.preview` (migration 0015); `query_view` returns it without another query. The migration triggers a new indexer run
  for all records, so existing pictures appear at once. Rebuilding the projections and copying a record carry the picture
  over. The picture is shown through the attachment store like any picture of a page; if the file is missing, the calm surface
  with a symbol stays.
- The indexer reads the content about a second after the last change. When the record next to the view closes, the view
  reloads, and the gallery asks once more after 2.5 s, so a picture just inserted appears without reloading.
- A click on a row or card opens the record next to the view. A new record from list, gallery or calendar opens there with the
  title field focused (since M34-5 this also applies to the calendar).
- A page's cover image (M34-6) takes precedence over the first picture in the gallery once it exists.

**Addendum (M34-6): cover image.**
- Block pages, collections and records can have a **cover image**: a stored picture (`attachment:<hash>`) as a band across
  the whole width of the view above the title, 240 px high (token `coverHeight`), at most 30 % of the window height in low
  windows. Next to the view (a record in the side panel) the band stays within the panel. Pictures from the network cannot be
  covers, because the app loads nothing from the network. Canvases get none: their surface takes the whole view.
- **Crop** `coverY` from 0 (top edge of the picture) to 100 (bottom edge), 50 for a new cover, applied through
  `object-position`. It is moved by dragging the picture or with the slider “Move crop” (arrow up/down in steps of 5, Home,
  End). “Choose another picture” and “Remove cover” appear on hover or with the focus on the band. Without a cover, “Add
  cover” is an icon among the page actions (D-127; for a record in its header next to versions and link). A first version
  showed the button as a row of its own above the title, visible on hover; that row pushed the text down on every page without
  a cover, so the first heading at the very top was no longer marked as “reading here” in the outline (NAV-17). In the action
  bar a page without a cover stays exactly as before. Only files that identify as pictures are accepted; the original is stored
  like a picture in the editor.
- **Storage:** pages and collections in their page entry of the page tree, as two simple fields `cover` and `coverY` (like
  colour and symbol of an area): if one device changes the picture while another changes the crop, both changes survive.
  Records in their `record` map, written by the core (`set_record_cover`, like title and values, D-69) and projected into
  `record.cover` and `record.cover_y` (migration 0016, also in `record_template`). Core and interface accept only
  `attachment:` with a SHA-256 and keep `coverY` between 0 and 100; unknown or foreign values read as “no cover” or as the
  middle.
- **Gallery:** the cover is the card's picture, ahead of the first picture of the content, with the same crop.
  `record.preview` holds the hash of the cover, otherwise that of the first picture; the projection derives this when writing,
  and the indexer does not overwrite a cover.
- **Undo:** pages through the history of the page tree (like renaming in the sidebar); a new or removed picture is a step of its
  own, moves in quick succession are one. Records through their own history (like title and values). ⌘Z or Ctrl+Z works on the
  cover's controls; after removing, “Add cover” gets the focus, after restoring the slider, so the next key keeps working.
- **Copies:** duplicating a page (NAV-14), a template from a page and a page from a template, copy and template of a record and
  the duplicate of a collection carry the cover over.
- The attachment clean-up (D-67) counts covers as used; it searches all documents including the page tree and the records.
- Not yet: covers in the Markdown and HTML export (the lossless archive contains them), bundled pictures or colour fills to
  choose from, covers on canvases.

**Addendum (M34-7): review.** Checked were formulas, status, grouping, column calculations, list and gallery, the correction of
the editor menus and the cover image (bugs, security, data loss, developer guide). No data-loss or security gap; fixed were:
- **Formulas in Markdown:** a block formula with an empty line or with a line that starts a list, heading or underline fell
  apart into text between `$$` lines on re-import. The export now checks with the import's parser whether `$$` yields the same
  formula; otherwise it writes the code block ```` ```math ````. The import reads such a code block as a formula (several
  programs write it that way). Every formula thus comes back unchanged.
- **A freshly inserted inline formula:** the mark “opens its field at once” now lasts only one second; if insertion failed, a
  later empty formula (inserted or restored by undo) otherwise opened its field unexpectedly.
- **Collapsed groups:** stored as a Y.Map `folds` with one field per `<property>/<group>` instead of a list. Collapsing on two
  devices at the same time no longer loses anything, and “No value” or “Done” of one property no longer collapses the group of
  the same name of another. The list of the first version is still read.
- **Outdated requests** (column calculations, groups) no longer report an error when a newer request has overtaken them.
- **Crop of the cover:** arrow keys save once they rest for 400 ms, and before undo, another picture, removing or leaving the
  page. A sequence of key presses is thus one undo step and one write for pages and records (before, a record wrote once per
  key).
- **Picture of a record in the gallery:** only `attachment:` with a SHA-256 counts, as for covers (a shared check
  `attachment_hash` in the core, likewise in the fake backend).
- **Spacing** in the new collection styles through tokens instead of fixed pixels.

## D-136 Profiles and the workspace picture (M35)

**Context (M35):** several profiles with their own picture and details; a picture of one's own for the workspace at the top
left, uploaded or chosen from a large, fitting selection. A workspace symbol exists since D-129 (144 symbols, only in
Settings → Appearance).
**Decision:**
- **Workspace picture** (M35-1): the picker also opens directly from the menu at the top left. New are a **picture of one's
  own** (any format the webview reads as an image, such as PNG, JPEG, WebP or GIF) and **emoji** as a large selection with
  search in German and English. The picture is scaled down to 256 × 256 pixels in the app and stored in the workspace's
  attachment store like any picture of a page; the field `icon` of the meta map then holds `attachment:<hash>`. It thus
  travels with the workspace (backup, later sync), and the attachment clean-up counts it as used, because it searches all
  documents including the page tree. Emoji come from the system font (no font of its own in the bundle); names and search
  terms come from `emojibase-data` (MIT, data from CLDR under the Unicode license), loaded only when the picker opens. Only
  emoji up to version 15.0, so they also appear on older systems. Unknown values still show the initial letter.
- **Profiles** (M35-2): a profile is the person using the app on this device: name and picture (letter, symbol, emoji or a
  picture of one's own) and an own list of workspaces with the one last open. Stored in the device settings (like the list of
  workspaces); a picture of one's own is scaled to 256 × 256 and stored as a data URL (at most 200 KB, only PNG, JPEG or WebP,
  checked in the core). Existing installations get a profile with their previous workspaces at the first start; nothing
  changes in the data. A new profile starts with a new, empty workspace in the app's data folder. Switching profiles means
  switching workspaces (back up, close, open, D-59): on an error the previous profile stays active. Removing a profile only
  takes the entry out of the list, after a confirmation and never for the active one; its workspaces stay on disk and can be
  brought back through “Open”. The start page greets with the name. View settings of this device (theme, accent colour,
  language) apply to all profiles for now.
- No password protection for profiles: without encrypting the data it would only be a pretence; secrets belong in the
  password manager.
**Consequences:** roadmap M35; checklist items 77 and 78.

**Addendum (M35-1):** one value for all pictures (`picture.ts`): empty = letter, a symbol ID, `emoji:…`,
`attachment:<sha256>` or `data:image/(png|jpeg|webp);base64,…` (at most 300,000 characters); anything else shows the letter.
A picture of one's own is redrawn in the app (a square from the centre, at most 256 pixels; smaller pictures are not
enlarged) and stored as PNG when it has transparent areas, otherwise as JPEG; metadata such as the location is dropped on
the way. Files over 25 MB are rejected before reading. The emoji data (about 1,900 emoji up to version 15.0 without skin
tones, 227 KB) is written by `scripts/emoji-data.mjs` from `emojibase-data`; the package is only a development dependency.
The generated file is excluded from formatting (`biome.json`). After a change the old picture stays behind as an unused
attachment and, like any other, is offered for deletion only after 90 days and only after a confirmation (D-67).

**Addendum (M35-2):** the device settings hold `profiles` and the ID of the active profile (`profile`). The workspaces of the
active profile stay in the previous fields `workspaceDir` and `workspaces`, so everything that reads them (start, list,
move, backups, deep links) works unchanged. The other profiles keep their workspaces in their entry until they become
active (`crates/notiz-core/src/profile.rs`).
- **First start:** a device without profiles gets one without a name (the interface shows “My profile”) with its previous
  workspaces; the settings are saved once on the way, the data is not touched.
- **New profile:** its own workspace “My workspace” in `<data folder>/workspaces/<profile ID>`. Creating and switching use
  the same path as switching workspaces (`switch_to` with a step for the profile): the profile becomes active only in the same
  write that stores the new workspace. If anything fails, the previous workspace opens again and the settings stay unchanged.
- **Switching:** if the target profile's folder cannot be reached (for example an external drive), switching is refused –
  never is a new, empty workspace created.
- **Removing:** only inactive profiles, after a confirmation. Their workspaces stay on disk and appear in the list of the
  active profile, so none becomes hard to find (the data folder is hidden on the Mac); with an equal name, the name of the
  removed profile appears in parentheses behind it until the workspace is opened.
- **Checks in the core** (`ProfileLook::checked`): a name without surrounding white space, at most 100 characters; a picture
  as a symbol ID, `emoji:…` or `data:image/(png|jpeg|webp);base64,…` with matching first bytes and at most 300,000 characters,
  never an attachment (that belongs to a workspace); a colour as the ID of a preset or `#rrggbb`. The app redraws pictures
  of one's own over 200 KB smaller (this affects only noisy pictures with transparent areas), so every picture fits.
- While the settings cannot be read there are no profiles, and changes to profiles are refused: saving would overwrite the
  damaged file.
- **Interface:** the menu at the top left with the profiles (the active one checked), “Edit profile …” and “New profile …”;
  Settings → “Profiles” for editing, switching and removing; the start page greets with the name; profiles have round
  tiles, workspaces square ones.
- **Known limits:** “Use default location” after a folder missing at start leads to the app's default folder, which belongs
  to the first profile. Deep links find only workspaces of the active profile. External calendars are device settings and
  apply to all profiles. An older version of the app knows no profiles: if it changes a setting, the profile entries are
  dropped (their workspaces stay on disk), and the new version creates a first profile again at the next start.
- **Addendum (D-141):** without a picture a workspace now shows the app logo. The initial letter can still be chosen and is
  stored as `letter`, which older versions also show as the letter. For profiles the letter stays the default.

## D-137 Search, fields and dates (M36)

**Context (M36):** after M34 and M35, a second review round under the rules of D-134: only open-source programs, only their
public documentation, only ideas.
**Decision:** milestone M36 with six tasks, ordered by everyday benefit and effort:
- **Search operators** (SR-06): `-word` and `-"phrase"` exclude pages, `title:` (or the German `titel:`) searches a word or a
  phrase only in titles. Everything else stays text as before, and no input ever yields a syntax error. A search consisting
  only of exclusions finds nothing (there is nothing to exclude from).
- **Search filters** (SR-07) as choices in the search window instead of a query language: below a page (including its
  subpages and the records of their collections), kind (page, collection with records, canvas), period (today, 7 days, 30 days,
  a year) of the last change or of creation. A calm interface matters more than the brevity of an expression.
- **URL, email, phone** (DB-11) as property types of their own, in the format already planned in
  [DATABASES.md](DATABASES.md); a click opens after a confirmation like a link in the text (ED-22), email and phone through the
  system's responsible app.
- **Search in a view** (DB-35): a quick filter over the title and text properties of the shown view, not stored.
- **Inserting a date** (ED-25): a date as an element in the text through the slash menu, with “today”, “tomorrow”,
  “yesterday”, weekdays and a freely chosen date; shown in the device's date format.
- **Date format** (SET-12): a choice of a few formats per device, applied in collections, calendar, versions and inserted
  dates.
- **Not in M36:** relations between collections (DB-15) get a milestone of their own, because they touch storage, copies,
  export and the later sync. Columns in text (ED-15) stay for later: the editor's column extension is GPL-licensed (not allowed,
  D-15). Customising keyboard shortcuts (SET-08) stays for later.

**Addendum (M36-1): search operators.**
- **Reading the input:** the core (`search.rs`, `pieces`) splits the input into words and phrases; a `-` directly before one
  excludes it, `title:` or `titel:` (any case) searches only in titles, and both combine (`-title:old`). A sign with nothing
  after it (`-` or `title:` alone) and a hyphen inside a word (`e-mail`) are text. Phrases stand in straight or typographic
  quotes („…“, “…”), because keyboards and pasted text bring them. The frontend reads the input by the same rules
  (`searchInput.ts`), so only searched words are highlighted and the page opens at the first searched word; tests on both sides
  keep the rules in step.
- **Excluding whole words:** `-bean` excludes pages with the word “bean”, not those with “beans” or “beanstalk”. A short word
  therefore does not unexpectedly exclude many pages (`-old` would otherwise drop everything with “older” or “golden”); umlauts
  and case work as in the search (D-10). Excluded pages are also missing from the substring hits (D-98).
- **Query:** every piece stays quoted in FTS5 (D-50); only the core builds the operators: `(searched) NOT excluded` and
  `{title} : "word"`. An input therefore never yields a syntax error. A word to exclude does not grow into a prefix while typing,
  otherwise `-be` would drop everything starting with “be…” mid-typing.
- **Hint:** the empty search window mentions phrase, `-word`, `title:word` and `#name` in one sentence; more explanation is not
  needed, since wrong input is simply searched as text.

**Addendum (M36-2): search filters.**
- **In the core** (`search_filter.rs`): a filter names at most one place (`under`: the page itself, all pages below it and the
  records of the collections below it), one kind (`flow`, `canvas` or `database` – a collection with its records) and one start
  each for the last change and for creation. The last change of a page is the later of its entry in the page tree (title,
  place, symbol, trash) and its content; a record has its own. The command rejects unknown fields and kinds instead of silently
  ignoring them.
- **Times from the frontend:** “today” starts at local midnight, the other periods are 7, 30 and 365 days back. Only the
  frontend knows the user's local time; the core only compares points in time.
- **No hit is lost:** without a filter the search fetches the 500 best candidates as before. With a filter it reads all hits in
  ranking order until 500 have passed the filter; otherwise a narrow filter deep in a large data set would find nothing. The
  substring hits and the search by markers (`#name`) respect the same filter.
- **Interface:** three plain pickers below the search field instead of a query language: *Place* (everywhere, the open page and
  the pages above it, nearest first; for an open record its collection and above), *Kind* and *Period*. Every search starts
  without filters, so no earlier choice hides hits unnoticed; a restricting filter gets an accent-coloured border, and without
  hits “Reset filters” is right there. After a choice the focus returns to the search field.
- **Not implemented:** free date ranges and an arbitrary page as the place. Opening the page and then searching achieves the
  same without a dialog inside the dialog; daily use will show whether it is needed.

**Addendum (M36-3): URL, email and phone.**
- **Storage:** as planned in DATABASES.md §4, a single value `{ t: "url" | "email" | "phone", v }`, stored as entered (without
  surrounding spaces) – even if the text does not look like an address: it is the user's data, and rejecting it as with numbers
  would help nobody with “030 123 (office)”. Sorting and filtering work on the text as for text; search finds addresses and
  numbers like text values.
- **Recognition** (the same rules in the core, `values.rs`, and in the interface, `linkValues.ts`): a *URL* with a scheme
  (“https://…”, also “mailto:” and “tel:”) or as a domain with port and path (“example.com/page”; labels of letters, digits and
  “-”, the last one of at least two letters, so “12.5” and “e.g.” are not domains). An *email* “name@example.com”, also with
  “mailto:”; only the usual characters before the “@”, so an address never becomes a link with a subject or further recipients.
  A *phone* number: digits with spaces, “-”, “/”, “.” and parentheses, “+” only at the front, at least three digits.
- **Type changes:** text and the three types convert into each other when the text looks right; otherwise the old value stays.
  Numbers never become phone numbers (a leading zero would be lost), options and dates never become addresses. Any of these
  values converts to text as before.
- **Opening:** a recognised value has a button next to it; it shows the same confirmation with the full address as a link in the
  text (D-42, ED-22). A domain without a scheme opens with “https://”, an email address as “mailto:”, a phone number as “tel:”
  with its digits only; a “+” stays, and “(0)” after the country code is dropped because it is not dialled internationally. An
  unrecognised value gets no button.
- **`tel:` to the system:** the list of schemes the app hands on (Rust `external::openable`, frontend `isOpenableUrl`) now
  includes `tel`; `tel:` links in text and mails therefore also open after a confirmation. The risk is low: nothing is loaded or
  run, the system passes the number to its calling app.
- **CSV import:** a column counts as URL when every cell starts with “http://”, “https://” or “www.” (a bare domain could also be
  a file name), as email when it holds only addresses, as phone when every cell starts with “+” or with “0” and another digit and
  has at least six digits. Phone is checked before number, otherwise “030 1234567” would lose its zero; amounts (“1 250 000”),
  postcodes and dates stay what they were. The type can still be changed in the import dialog.
- **Escape in the confirmation** now closes only the confirmation. Before, it also closed a record's side panel underneath,
  because React passes key events through the dialog's portal; this also affected links in the text of a record.

**Addendum (M36-4): search in a view.**
- **In the core** (`query.rs`): another condition `search` on the field `@text`. Every word of the input (separated by white
  space, at most 20) must appear in the title or in one of the named properties; case and accents do not count, and “ß” counts as
  “ss” (the same folding as for sorting, `bw_fold`). Substrings suffice, as with the filter “contains”, because the view narrows
  while typing; `%` and `_` are taken literally. The projection is read, so the value as the property shows it.
- **Which fields:** the title and the visible columns or card fields of the view of the types text, URL, email and phone.
  Numbers, options and dates do not count – “12” would otherwise find prices, quantities and days at once. Whatever the view
  hides is not searched: a hit should explain itself in the view. The core leaves out properties of other types even if the
  interface names them.
- **Not stored:** the search is not a filter of the view. It lives only in the collection's window, stays when switching views or
  moving to another page (pages stay loaded), but is never written into the document: other devices, the filter count and the
  CSV export do not see it. Footer calculations and groups count only the matching records, as with filters.
- **Handling:** a search field left of the view's buttons; after a 200 ms pause in typing the view queries again. ⌘F or Ctrl+F
  puts the cursor into it like find in page (KB-04), as long as no dialog is open; Escape clears the field. The keyboard
  shortcut overview lists it.
- **New records:** a new record has no title and therefore matches no search. If it does not match the filter or the search, it
  now also opens next to the view in table and board with the cursor in the title (as in list, gallery and calendar), and a
  notice names the reason. Before, the table showed only the notice, and on the board the new record stayed invisible without
  any notice.
- **Empty view:** table, list and gallery say why nothing is visible: “No records match the search.”, “… the filters of this
  view.” or, as before, “No records yet.”

**Addendum (M36-5): inserting a date.**
- **Storage:** an inline element `date` with the day in `day` as “YYYY-MM-DD” (ISO 8601, a calendar day without time and time
  zone). A day thus stays the same day on every device; only the display decides how it looks. Times (ED-25 mentions them) are
  left out: a time needs a time zone, and between devices in different time zones (sync) it would be unclear which applies. For
  deadlines, appointments and journals the day is enough; a time stays text.
- **Inserting:** the slash menu has “Date” (inserts today and opens the field for changing it right away). Typing words for a day
  after “/” offers the recognised day as the first entry, for example “Date: Friday, 12 March 2027”. Recognised in German and
  English (`dayWords.ts`): today, tomorrow, the day after tomorrow, yesterday, the day before yesterday; weekdays (alone the next
  one from today on, with “next” the next one after today, with “last” the last one before today); “in 3 days”, “2 weeks ago”,
  “in a month” (the 31st becomes the last day of a shorter month); “24.12.”, “24.12.2027”, “1.2.27”, “2027-03-12”, “24
  December”, “Dec 24, 2027”. Anything else is not a day – better no hit than a wrong one, and the menu shows the day before it
  is taken over. So that the menu does not close while several words are typed (the editor library closes it after three
  characters without a hit), “Date” stays as long as the words can still become a day.
- **Changing:** a click on the date opens a small field accepting words as in the menu, with a preview (Enter applies), and the
  system's date picker. Escape closes without a change; the cursor then returns to its place in the text.
- **Display:** with a calendar icon in the interface's date format (until M36-6 the medium length of the language:
  “12.03.2027”, “Mar 12, 2027”), the full date with weekday as a tooltip. An invalid day (for example from an edited export)
  shows “Not a valid date” instead of disappearing. Format and day keys live in one place (`ui/dateFormat.ts`), so M36-6
  changes them everywhere at once.
- **Search and export:** the core indexes the day as “12.03.2027” (`crdt_text.rs`), the way the German interface shows it and
  the way dates are searched; hit excerpts read like the text. The Markdown export writes “2027-03-12”, which other programs
  understand without knowing the language; a value that is not a day stays unchanged as text there. The Markdown import turns a
  date into text, not a date element: not every text that looks like a date is meant as one.
- **Copy and paste:** as HTML the date becomes `<time datetime="2027-03-12">12.03.2027</time>`; a pasted `<time>` with a valid
  day becomes a date again (also from web pages), one with a time stays text. The rescue file (BH-SAVE-05) contains the date as
  text.
- **Other places:** the read view of large pages (D-88), the version comparison, the outline and the preview of text containers
  on the canvas show the date like the editor. A canvas text container holding only a date does not count as empty and does not
  disappear when left (BH-CV-03). The outline now shows formulas in text with their source, like the version comparison; before,
  they were missing there.

**Addendum (M36-6): date format.**
- **A choice per device** under Settings → Language and region, below the first day of the week: date format “Like the
  language” (default), “12.03.2027”, “12/03/2027”, “03/12/2027”, “2027-03-12” (ISO 8601) or written out (“12 March 2027”);
  time “Like the language”, 24 hours (“08:05”, always two digits) or 12 hours (“8:05 AM”). Every option shows today's date or
  the current time as an example. The choice is stored on the device (`ui.dateFormat`, `ui.timeFormat`) like language and start
  of the week, not in the workspace: two devices may write dates differently while the stored data stays the same. An unknown
  stored value counts as “Like the language”.
- **“Like the language” writes exactly as before**, every place in its previous form (calendar times with two digits,
  placeholders in templates as they were); only a choice changes something. Written-out dates follow the language (“12. März
  2027”, “March 12, 2027”), the numeric formats do not.
- **Applies to** dates in text (including copies, version comparison, outline, canvas), values of date fields on cards, in
  lists, in the gallery and in column calculations (times as entered, only written differently), created and modified,
  versions, trash, backups, the workspace check, unused attachments, the password manager, save status and start notices,
  times in the calendar (events, hours of the week, list, upcoming events, events from calendar files), mail (list, header,
  quote in replies, last fetch), the placeholders `{{datum}}` and `{{uhrzeit}}` in templates including their overview, and the
  build date. No restart needed; outline and version comparison rewrite their dates when they rebuild.
- **Stays in words:** dates with a weekday (preview and tooltip of a date in text, next run of a schedule, mail header, rescue
  file, events from calendar files) and headings in the calendar and on the start page follow the language; only their time
  follows the choice. So do short forms like “5 Dec” in the mail list.
- **Stays with the system:** the date input fields in tables and on a record page are date fields of the webview; they write
  dates the way the system is set up. A field of its own just for the format would be a rebuild with risks for input and
  accessibility; the display next to it (card, list, calculation) follows the choice.
- **Not affected:** stored values (days as “2027-12-24”), the search index (days in text as “24.12.2027”) and the export (ISO).
  Input such as “24.12.” is still read by the date in text as day and month, even with “month/day/year”: words in the slash
  menu are not a display, and the preview shows the recognised day before it is taken over.
- **Search:** a day written as “2027-03-12” or “12.03.2027” (also “12.3.2027”) in the search field finds both spellings
  (`search.rs`, `day_forms`): whoever sees dates as ISO 8601 also searches them that way. Slash forms stay text, because
  “04/12/2027” means two different days depending on the country.

**Addendum (M36-7): review.** Checked were search operators, search filters, URL, email and phone, the search in a view, the date
in text and the date format (plus the logo script and version numbers from M37) for bugs, security, data loss and deviations from
the developer guide. No data-loss or security gap: links from fields reach the system only after a confirmation and only with
allowed schemes, search terms are always escaped in the FTS5 query, and the view's filters and search use bound parameters.
Fixed:
- **CSV import:** a column of numbers in which a cell consists only of digits with a leading zero (“01067”, “00123”) becomes text
  instead of number; before, postcodes and customer numbers became 1067 and 123 (unlike what addendum M36-3 still stated). The
  type can still be changed in the import dialog.
- **Highlighting dates:** a day as a search term highlights only the date in the hit, not every number starting with “12” or
  “04”; the excerpt therefore also starts at the date.
- **Minor:** components with date format or start of the week no longer re-subscribe on every render.
Checked and left as is: the search in web mode already finds days in ISO notation, because it searches words one by one.

## D-138 Logo “leaf with tape” (M37-1)

*Superseded by D-140; the tile shape on macOS still applies.*

**Context (M37-1):** a professional, recognisable logo that represents the app well, also as PNG for the installation
files, without a visible background so the desktop shows through. The previous icon (D-105) was a tape on a blue-black
tile, and the tile read as a background.
**Decision:**
- **Image:** a cobalt note sheet with a folded corner, crossed by Turing's tape; the tape reaches beyond the sheet on the
  left and right. Empty cells are outlined, written ones filled (like the tape in the interface, D-105), and the current
  cell is white and sits inside the **head**, a teal frame with a small tip. The sheet stands for pages and notes, tape and
  head for Turing's machine and the place where one is writing. The app's colours (cobalt, teal, blue-black), own simple
  shapes, no lettering, nothing taken from elsewhere (clean room).
- Rejected: a triangle as the head above the tape (it looked like a download arrow) and a white sheet (too generic, like a
  system document icon).
- **Free-standing on a transparent background:** `assets/logo.svg` becomes `assets/logo.png` (1024 px, alpha channel); the
  icons for Windows (`icon.ico` with 16–256 px, also for the installer) and Linux (PNG) are derived from it.
- **macOS as a tile:** macOS 26 places every bundled app icon that does not have the tile shape, scaled down, on a grey
  tile, while the previous tile showed without a grey area on a test Mac (macOS 26.7). On the Mac the sheet itself is
  therefore the tile (`assets/app-icon.svg`, shape as in D-105), with the same tape and head; outside the rounded corners it
  stays transparent. A free-standing icon would get a grey background there – exactly what is to be avoided.
- `npm run icons` (`scripts/make-icons.mjs`) generates all files: it renders the SVGs with the Chromium of the UI tests and
  runs `tauri icon`; only the desktop files go into `src-tauri/icons` (D-105).
- Whoever prefers the free-standing icon on the Mac (on a grey tile under macOS 26) changes the source of `icon.icns` in
  `scripts/make-icons.mjs`.
- **Addendum (D-140):** the logo “leaf with tape” is replaced by the artwork in `assets/`; `assets/logo.svg`,
  `assets/logo.png` and `assets/app-icon.svg` are gone. The tile shape on macOS stays.

## D-139 Versioning scheme and version 0.3.0 (M37-2)

**Context (M37-2):** the version number should match the state of the app and follow a clear scheme. The app showed 0.2.0
although mail, document import, a new interface, two rounds of features from the reviews and a new logo had been added since
(M26–M37-1). The previous rule (“semantic versioning, before 1.0 as 0.MINOR.PATCH”) did not say when which part increases.
**Decision:**
- *Semantic Versioning* 2.0.0 as before. **MINOR** increases with every **feature state** (new features from one or more
  milestones, with a review and green CI), **PATCH** only for pure fixes without new features and without a database
  migration, **MAJOR** with 1.0.0 and afterwards only if workspaces would no longer be taken over automatically (not
  planned). When a feature state is complete is decided at release time.
- **Before 1.0** all versions are pre-releases. Semantic Versioning allows breaking changes before 1.0; here every version
  still takes over the workspaces of all earlier ones (immutable migrations). “Never lose data” does not depend on the
  number.
- **1.0.0** only after acceptance in daily use (M10-3), the trademark and legal review (M11) and the decision on code signing
  (M12): a 1 promises a stability that only these steps demonstrate. Rejected: numbering by milestones (such as 0.36); it
  would count work packages instead of feature states and leave no room for fixes.
- **Now 0.3.0:** new features arrived since 0.2.0, hence MINOR. M26–M35 are complete with reviews; M36-1 to M36-5 and the
  logo (M37-1) come on top, each with tests and documentation. The version was cut before the review of M36 (M36-7): whatever
  the review finds goes into 0.3.1 or the next version. M36-6 and everything after it collect under “Unreleased”.
- Builds and tags are made locally with `npm run release -- 0.3.0` (checks, build, commit; the tag stays local, D-23, D-24).
  Scheme and table of past versions: [RELEASE.md](RELEASE.md) §1.

## D-140 App icons from the project's artwork (M37-3)

**Context (M37-3):** finished artwork exists for the project, named after its purpose: a desktop icon (PNG with 1024 px and
ICO with six sizes, free-standing on a transparent background), an installer icon (PNG, 1024 px, transparent) and a brand
image (PNG, 1536 × 640 px). It replaces the logo “leaf with tape” (D-138).
**Decision:**
- **Sources unchanged in `assets/`:** `desktop-icon.png`, `desktop-icon.ico`, `installer-icon.png`, `brand-hero.png`. They
  are the project's own artwork; no entry in `THIRD_PARTY_LICENSES.md` is needed.
- **Windows:** `icon.ico` (program, shortcut, taskbar) is the ICO from `assets/`. The installer (NSIS, `…-setup.exe`) shows
  the installer icon (`installer.ico`, generated from the PNG with `tauri icon`); the uninstaller shows the logo
  (`uninstaller.ico`). Both ICOs have the same sizes (16–256 px): NSIS writes the uninstaller icon into the place of the
  installer icon, and older versions required equal sizes for that. Configured in `bundle.windows.nsis` of
  `tauri.conf.json`. The MSI has no installer icon of its own.
- **Linux and Windows tiles:** PNGs generated from `desktop-icon.png` with `tauri icon`, free-standing.
- **macOS as a tile:** as described in D-138, macOS 26 places free-standing icons, scaled down, on a grey tile. The logo
  therefore sits on a dark blue tile with soft light behind it, in the style of the installer icon's tile and matching the
  brand image; outline as before (896 px with rounded corners on 1024 px), transparent outside. A light tile was rejected:
  less contrast to the logo's gloss and foreign to the dark brand look. The DMG shows the tile as its volume icon; the macOS
  bundle has no separate installer icon.
- **Brand image:** shown at the top of the README.
- `npm run icons` (`scripts/make-icons.mjs`) regenerates all files in `src-tauri/icons`; it draws only the macOS tile itself
  (with the Chromium of the UI tests).
- The brand image shows the logo in another form (a glass triangle) than the icons (“al” made of tape and a stroke with a
  sphere); the icons apply to the app. A uniform form would be a matter of new artwork.

## D-141 Design after the brand image (M38-1)

**Context (M38-1):** the brand image (`assets/brand-hero.png`, D-140) shows the app in dark glass: the logo – a glass
triangle with a sphere – next to the name at the top of the sidebar, the open row as a light pill, a start page of cards with
date, quick access, recently used pages and events. The interface follows it while staying professional; the previous dark
colours stay, and the triangle becomes the logo at the top left (artwork “glass orbital triangle with crystal sphere”,
1254 px, transparent).
**Decision:**
- **Colours:** the dark surfaces stay blue-black glass as before (D-105), and cobalt stays the default accent; it matches the
  logo's blue glass. Light mode gets a cool counterpart in light lavender tones (`palette.light`, `coolGray`). New is the
  surface `card` for cards on overviews, in dark mode half a step above the page; every text colour meets AA on it
  (`contrast.test.ts`).
- **Shapes:** slightly rounder (`radius.md` 8 px, `radius.lg` 12 px, new `radius.xl` 16 px for cards). Cards have a hairline
  and a hint of shadow (`shadow.card`); they exist only on overviews.
- **Logo at the top left:** the glass triangle with a sphere, scaled down to 256 px (`src/ui/brand-logo.png`, transparent
  background, scaled from the original artwork with `sips`; shown at 28 px, `src/ui/BrandLogo.tsx`). It stands next to the
  workspace name as long as the workspace has no picture of its own. The app icons stay the glass “al” (D-140);
  `npm run icons` leaves the sidebar logo untouched. The glass material is translucent and works on light and dark surfaces.
- **Workspace picture:** the initial letter can still be chosen and is stored as `letter`; older versions know no symbol of
  that name and show the letter for it as well. While the logo is shown, the tile colour is greyed out (the logo has its own
  colours). Profiles keep the letter as their default.
- **Sidebar:** the open row sits on a pill in the accent surface with an accent hairline; the head triangle stays with the page
  outline. The search field shows its shortcut on a small key.
- **Start page:** on the left the greeting with a line below it (“Today is a good day to create something great.”, without
  pages the hint for creating one), on the right a card with weekday, date and the month as a dot grid (start of the week as
  set, today in the accent; a click opens the calendar). Below them the cards “Quick access” (formerly “Get started”; tiles
  with a symbol on the accent surface and a shortcut), “Recently used” (with “Edited”: time, “Yesterday”, weekday or date of
  the last change), “Upcoming” and “Favourites”. Behind the greeting a faint glow in the accent, smaller than the page, so it
  fades out before its edges.
**Reasons:** the brand image is the reference; logo, pill, cards and the structure of the start page are taken over from it.
The guiding principles stay: content at the centre, colour with a purpose, everything two keys away. All values stay tokens,
all contrasts are tested.
**Alternatives:** night-blue surfaces and indigo as the accent, as in the brand image – tried and rejected (the previous dark
colours stay). The “al” logo of the app icons at the top left – replaced by the triangle. Dark as the default instead of
“Match system” – rejected, the system's choice comes first (switchable in the status bar). The quote card of the brand image
– left out, it is decoration without a purpose (D-113). Search in the header bar as in the brand image – rejected, it stays in
the sidebar, where it has been since D-127, and is reachable with ⌘K. Glass with blur (backdrop-filter) – rejected: it costs
performance in the webview, and the sidebar translucency on macOS (D-129) already provides the glass look.
**Consequences:** [DESIGN.md](DESIGN.md) describes the new version (§1, §2, §4, §5, §7, §15). UI tests adjusted (start page,
workspace picture, times of recently edited pages); new unit tests for time labels and the dot grid (`homeParts.test.ts`).
Checklist item 91.

**Addendum (M38-2, review):** design, start page, logo, workspace picture and the fixes to the version display (D-114) and the
list of third-party software (D-87) were checked for bugs, security, data loss and deviations from the developer guide: no
bug, no storage path affected. Fixed: two spacings of the start page were fixed pixel values instead of tokens
(`--bw-space-xxs`, `--bw-space-xs`); the comment on `radius` now names D-105 and D-141 correctly.

## D-142 Public source release (M39)

**Context (M39):** the source code is to be published. Development happens in a private repository that also holds internal
working material – the original product specification, a progress log and notes from the feature reviews – and whose history
contains that material. Much of the documentation was written in German and carried dates of the development history.
**Decision:**
- **Documentation in English**, in a neutral voice, without dates and without references to internal material. Requirement
  IDs (ED-…, DB-…, BH-…), decision numbers (D-…) and milestones (M…) stay as they are, so code comments and tests keep their
  references. The interface stays German and English.
- **License:** [LICENSE](../LICENSE) reserves all rights (© maevio); the source is published for reference, not under an
  open-source license. The notices of third-party components stay complete (`THIRD_PARTY_LICENSES.md`, Settings → About).
  [SECURITY.md](../SECURITY.md) describes private vulnerability reporting, [CONTRIBUTING.md](../CONTRIBUTING.md) how issues
  are reported and why pull requests cannot be accepted for now.
- **A separate public repository that starts with a single commit:** development continues in the private repository. A
  script exports snapshots of its tracked files (`git archive HEAD`) without the internal material, checks the result for
  leftovers that do not belong in public (personal names, local paths, e-mail addresses, internal references) and creates a
  commit under the project name in the public repository's working copy. The history of the development repository is not
  carried over.
- **The changelog carries no dates:** `CHANGELOG.md` follows *Keep a Changelog* with `## [Unreleased]` and `## [x.y.z]`
  headings; `npm run release` turns “Unreleased” into the version heading (D-85). Release builds and their tags stay local
  (D-23, D-24).
- **Publishing is a manual step:** creating the public repository, pushing to it, its description and the reporting settings
  are done by hand after reviewing the export.
**Reasons:** a clean starting point without internal material; reviewing one snapshot is more reliable than cleaning a long
history; the private repository keeps the full history for maintenance.
**Alternatives:** making the development repository public (it would expose the internal material and its history);
rewriting the history to remove the material (changes every commit ID, is error-prone, and copies of the old history may
survive elsewhere); an open-source license (not chosen for now; it can be granted later without changing the code).
**Consequences:** every public update is a new export and a new commit in the public repository. Issues reported there are
fixed in the development repository and arrive with the next export. Documentation changes follow the public rules (English,
neutral, no dates); the export's check guards them.
**Addendum (M39-5):** the license part is superseded by D-143: the repository is under GPL-3.0-only, and
[CONTRIBUTING.md](../CONTRIBUTING.md) accepts pull requests under the contributor license agreement. The export carries the
new files like every other tracked file.

## D-143 License GPL-3.0-only, trademark rules and contributor agreement (M39-5)

**Context (M39-5):** the source code is public, but all rights are reserved (D-27, D-142): nobody may use, change or pass
on the code, and pull requests cannot be accepted. The goal is an app that everyone may use and develop further, whose
modified versions stay open when they are passed on, whose name and logo stay with the project, and whose future versions
can still be licensed under other terms.
**Decision:**
- **GPL-3.0-only** for the source code and the documentation. [LICENSE](../LICENSE) holds the copyright line of maevio
  followed by the unchanged license text. `package.json` and the workspace `Cargo.toml` declare `GPL-3.0-only`;
  `"private": true` and `publish = false` stay, nothing is published on npm or crates.io.
- **Version 3 only**, not “or any later version”: a future version of the license does not apply on its own; moving to
  another version stays a decision of the project, which the contributor agreement keeps possible.
- **Name and logo are not licensed** (GPL section 7(e)). [TRADEMARKS.md](../TRADEMARKS.md) names the artwork, which stays
  all rights reserved, and the rules: referring to the project and passing on unmodified releases are allowed; forks that
  are passed on need their own name, icons, app identifier and link scheme.
- **Contributor License Agreement** ([CLA.md](../CLA.md)), following the structure of the Apache Individual CLA in its own
  wording: contributors keep their copyright and grant maevio a perpetual, worldwide, non-exclusive, no-charge,
  irrevocable license, including the right to license their contributions under other terms (also proprietary and
  commercial ones), and a patent license. A checkbox in the pull request template records the agreement. The text is a
  draft until it has been legally reviewed (M11-2).
- **Notices:** Settings → About shows what the GPL asks an interactive program to show (sections 0 and 5(d)): copyright,
  license, no warranty, where the license text and the source code are, and the exception for name and logo. The notices
  of third-party components stay complete. `bundle.copyright` names the license; `bundle.licenseFile` makes the Windows
  installers (NSIS, MSI) and the DMG show the license text.
- **Dependencies stay permissive** (D-15): every allowed license is compatible with GPL-3.0, and none rules out other
  license terms later.
**Reasons:**
- The copyleft of the GPL fits the goal: everyone may use, study, change and pass on the app, and whoever passes on a
  modified version passes on its source code under the same license.
- A desktop app is not offered as a network service, so the additional clause of the AGPL would change nothing.
- With the contributor agreement, maevio can still offer the code under other terms (for example as a dual license)
  without asking every contributor again.
- The exception for name and logo keeps forks from being taken for the official app, whose core promise is data safety.
**Alternatives:**
- *Keeping all rights reserved* (D-27): no use and no contributions by others.
- *A permissive license* (MIT, Apache-2.0): allows closed modified versions.
- *MPL-2.0*: copyleft per file only; new files of a modified version could stay closed.
- *AGPL-3.0*: its network clause has no effect on a desktop app.
- *GPL-3.0-or-later*: leaves the choice of later versions to the license steward.
- *Developer Certificate of Origin instead of a CLA*: lighter, but grants no right to license under other terms.
- *Copyright assignment*: contributors would give up their rights, and German copyright law only allows granting rights
  of use anyway.
**Consequences:**
- Versions published under the GPL stay available under it. Licensing later versions under other terms needs the rights
  to all of their code, which sole authorship and the contributor agreement provide.
- Pull requests by others are merged only with the agreement ticked; until the CLA has been legally reviewed, none are
  merged.
- GPL code of others, including `@blocknote/xl-*`, stays excluded (D-04, D-15).
- Forks replace the artwork; `npm run icons` regenerates the app icons from new files in `assets/`.
- The DMG receives the license through `hdiutil udifrez`, which macOS reports as deprecated. Should a macOS version drop
  it, the DMG build fails at that step; the license would then have to reach the DMG another way.
- The public export carries `LICENSE`, `CLA.md`, `TRADEMARKS.md` and the pull request template like every other tracked
  file (D-142).

## D-144 Feature review III: tags, read-only pages, printing, archive (M40)

**Context (M40-1):** after M36 to M39, a third review round under the rules of D-134 – only open-source programs, only
their public documentation, only ideas – this time on organising, protecting and passing on pages. The inventory of the
requirements also showed that paragraph alignment (ED-21) already exists through the editor's formatting toolbar.

**Decision:** milestone M40, ordered by everyday benefit and effort:
- **Page tags (NAV-22; M40-2 storage and interface, M40-3 search and exchange):** tags on whole pages of every kind, in
  addition to the paragraph markers (NAV-20).
  - *Storage:* two maps of the workspace document: `tagDefs` (ID → name, colour, creation and deletion time) and
    `pageTags` (`<pageId>:<tagId>` → time of tagging). Names are unique regardless of case and spacing; renaming changes
    one entry.
  - *Interface:* a row of tags below the page title, a field with suggestions to add one, and an overview of all tags
    with the number of their pages, where a tag is renamed, coloured or removed. Removing asks first and leaves the
    pages untouched. The colours are those of the options of a select property, so a tag looks like such an option.
  - *Search and exchange:* `tag:name` and `-tag:name` in the search and a tag among the filters; a search for a tag
    alone lists its pages. The archive export carries both maps like the markers. The Markdown export writes the tags
    of a page as front matter (`tags:`), and the Markdown archive import reads them back. Duplicating a page copies its
    tags, the trash keeps them, and deleting a page for good removes its assignments.
- **Read-only pages (ED-40, M40-4):** a page can be protected against accidental changes from its menu. While it is
  protected, its content and title cannot be changed; a badge in the header offers “Edit temporarily”, which lasts until
  the page is left, and the menu lifts the protection for good. A field `readOnly` of the page entry; block pages and
  canvases first, collections later.
- **Print and PDF (IO-14, M40-5):** a block page is printed through the system's print dialog, which also saves PDFs,
  with a print layout of its own: title and content only, dark text on white, no controls. Subtrees, canvases and
  collections follow later.
- **Archive (NAV-27, M40-6):** archiving a page takes it and its subpages out of the page tree, the favourites, quick
  open, the link suggestions and the default search. A list “Archive” shows them, and a filter in the search includes
  them. Links, backlinks and the history still lead to an archived page, which says that it is archived and offers to
  bring it back. A field `archivedAt` of the page entry; nothing is deleted.
- **Superscript and subscript (ED-19, M40-7):** two text styles with buttons in the formatting toolbar. Pasted and
  imported `<sup>` and `<sub>` keep them, and the Markdown export writes them as these HTML elements, which Markdown
  allows.
- **Not in M40:** HTML export (IO-13), because it needs embedded attachments and printing covers passing a page on
  first; saved searches (SR-12), until daily use shows how the search filters are used; a table of contents inside the
  text (ED-34), because the outline beside the page (NAV-17) covers it.

**Reasons:**
- Tags are the usual way to order notes across the tree in comparable programs and the largest open *should*
  requirement. One map entry per assignment merges cleanly when two devices tag the same page differently (later sync,
  OFF-08); a list in a field of the page would keep only one side.
- Read-only pages and the archive protect and tidy up without deleting anything.
- Printing, with PDF from the same dialog, is the simplest way to pass a page on and needs no new dependency: the shell
  already offers printing the web view.
- Everything stays local and opens no network connection.

**Alternatives:**
- Tags as a list in a field of the page entry: simpler, but concurrent changes lose one side. Rejected.
- Reusing the paragraph markers as page tags: markers belong to paragraphs and can be ticked off; one concept for both
  would make both harder to understand. Rejected.
- A query language with wildcards for tags: suggestions while typing find a tag faster. Rejected.
- Inheritable labels with values: too much machinery for a calm interface. Rejected.
- The archive as a section at the end of the page tree: the tree would stay crowded. A list of its own keeps it calm.
- Protection with a password: that belongs to protected areas (OFF-10), a later milestone.

**Consequences:**
- Roadmap M40; the details of each task follow as addenda in this section.
- New maps of the workspace document and new fields of page entries travel through the archive export and import
  without a new format version, because the import restores every map of the workspace and every field of a page
  (format 4); EXPORT_FORMAT.md names them.
- ED-21 is fulfilled; the requirement stays as it is.

**Addendum (M40-2): page tags.**
- **Model** (`features/workspace/tags.ts`): names are trimmed, inner spaces become one, at most 60 characters; two names
  are the same tag regardless of case and Unicode form. A new tag gets an ID derived from its name (FNV-1a, 64 bits), so
  two devices that create the same tag at the same time make one entry; if that ID is taken (the tag was renamed or
  deleted since), a random one. New tags are grey: colour is a choice, not a default, which keeps the head of a page
  calm.
- **Deleting** is a note (`deletedAt`) like with the markers: the assignments stay, the overview lists deleted tags,
  and restoring brings them back with their pages. A new tag with the name of a deleted one is a new tag; the old one
  can then only come back after a rename. Deleting a page for good removes its assignments; deleted tags keep theirs.
- **Undo:** tagging and untagging a page are steps of the page tree's undo, each a step of its own; renaming, colours
  and deleting tags are not, because the overview offers their way back itself.
- **Interface:** the tag button stands in the bar above pages, collections and canvases, next to the favourite star;
  records and templates have none. The row below the title appears only when the page has tags; a click on a tag opens
  the overview at that tag, the cross takes it off the page. The picker is the component library's tag field: a name
  that exists in another case is not added twice, a comma separates names.
- **Overview** (`view:tags`): an app view like the marker overview, in the sidebar after the markers and in the command
  palette. The markers now use a highlighter symbol, so two neighbouring entries no longer share a symbol.
- **Not yet:** tags of templates passing to new pages, merging two tags, and tags in search and exchange (M40-3).

**Addendum (M40-3): tags in search, export and import.**
- **Search:** `tag:Name` and `-tag:Name` (in quotes for names with spaces) are taken out of the input in the frontend
  (`searchInput.ts`, `splitTags`, by the same reading rules as the rest, so a `tag:` inside a phrase stays text); names
  compare regardless of case. While a `tag:` is typed last, it stands for every tag whose name starts like it, like the
  last word does. A fourth filter “Tag” appears once tags exist. The frontend turns the tags into the pages carrying them
  and sends those (`onlyPages`, `exceptPages`), because the tags live in the workspace document it holds: the core needs
  no projection of tags and no migration. A record counts where its collection stands, as with the other filters. Tags
  without words list the tagged pages (not records), the last changed first; words to leave out still count. `#Name`
  stays the marker search, which the tags narrow too.
- **Markdown export:** front matter `tags:` above the title as a list, every name in double quotes, so that no name is
  read as a number, a list or a comment; sorted by name, deleted tags out. A CSV file has no place for a collection's
  tags.
- **Imports:** the Markdown archive import (core, `import/front_matter.rs`) and the file import of `.md` files
  (frontend, `frontMatter.ts`) read front matter by the same rules: a list below `tags:`, a list in brackets or names
  separated by commas; a `#` in front is dropped. Other fields have no place on a page and stay as a YAML code block at
  its start, so nothing is lost. Lines that do not look like YAML make no front matter: a paragraph between two rules
  stays text. A row of a table has no tags; its front matter stays a code block in full. The `.enex` import gives the
  page of a note its tags instead of the line “Tags: …”; only a single part taken into an open page keeps the line.
  Tags come in grey; a tag of the same name that is not deleted is used, a new one gets the ID the frontend would derive
  (`notiz-core/src/tags.rs`). The archive import writes them in its one transaction with the pages.
- **Alternatives:** a projection `page_tag` in SQLite with the filter in SQL – a second copy of the tags and a
  migration, for a filter whose page lists stay small (rejected for now). Dropping the other front matter fields – loses
  what the user wrote (rejected).

**Addendum (M40-4): read-only pages.**
- **Storage:** `readOnly: true` in the page entry of the tree; lifting the protection removes the field. Like a
  favourite, the protection is no change of the page: `updatedAt` stays, so the page keeps its place among the recently
  changed ones. The archive export carries the field like every field of the entry; duplicates and pages made from a
  template start unprotected, and a template itself cannot be protected.
- **Editor:** the editor library's read-only switch for a feature (`setReadOnly` with a key of its own) stops typing,
  pasting, dropping and the block handle without rebuilding the editor. Rebuilding it – what the library does when its
  `editable` property changes – would end the page's undo history, because the undo manager stops listening when the
  view is taken down. A filter in the editor (`pageLock.ts`) holds back every change of the blocks that does not come
  from the page's document, so a control drawn before the protection came, or an action on the page, cannot change it
  either; changes from the document (a version restored elsewhere, another device) still show. Undo and redo act on the
  document past the editor and are switched off while the page is protected. Controls inside blocks follow the switch
  through a hook (`useEditable`), the language choice of a code block through a listener.
- **Temporarily editable:** a state of the open view only. It ends when the page is left (it is no longer the active
  view) and when the protection is switched on again; the stored field does not change.
- **Blocked while protected:** text and title (renaming in the tree too), the cover, restoring a version or a single
  block, the paragraph markers and their ticks, ticking them off in the marker overview, linking a mention into the page
  from another page's backlinks, splitting the page, inserting a template and importing into it. On a canvas: the
  drawing library's view mode, without pens, text containers, background change, and dropped or pasted files.
- **Still allowed:** reading, searching, copying, opening links, tags, favourites, moving in the tree, the trash,
  naming a version, the export.
- **Alternatives:** the editor's `editable` property – loses the undo history at every switch (rejected). A protection
  that also covers the subpages – one switch would freeze a whole branch without showing it on each page (rejected for
  now).
- **Not yet:** collections and records.

**Addendum (M40-5): print and PDF.**
- **Way:** the webview prints: `window.print()` opens the system's print dialog, which also saves PDFs and offers paper
  and margins. On macOS the app shell answers `window.print()` with the webview's print operation (permission
  `core:webview:allow-print`); on Windows and Linux the webview prints by itself. No PDF library and no PDF writer of
  its own.
- **Print sheet:** a sheet beside the app's root (`features/editor/print/`), laid out from the page's document with the
  read view's renderer (`staticBlocks.tsx`, D-88): the editor library's HTML per block and the app's components for
  page links, dates, formulas, files and pictures. Pictures load at once instead of near the visible part, KaTeX loads
  before the sheet, and the dialog opens once every picture has come or failed (at most ten seconds). The document is
  read once and released again at once.
- **Print layout:** while there is a sheet (`html[data-printing]`), `@media print` leaves out everything else. The
  sheet carries the light colours of the library and of the app, so it prints dark on white in dark mode too; code
  stands framed instead of on the dark plate; the buttons of files and content buttons are left out; a heading stays
  with the next block, and pictures, code, formulas and table rows are not split. Margins of 18 × 16 mm through
  `@page`.
- **Lifetime:** the sheet stays until the next print. On macOS the print panel runs beside the page and nothing says
  when it is done; a sheet taken away too early would print the app instead.
- **Entry points:** ⌘P (Ctrl+P) on an open block page, “Print …” in a page's menu in the sidebar (also for a page that
  is not open), “Print page …” in the command palette.
- **Alternatives:** printing the editor itself with print styles – it sits in scroll areas of fixed height, a very large
  page shows only some of its blocks (the read view, D-88), and every control of the editor would have to be hidden
  (rejected). A PDF export written by the core – a layout of its own for every kind of block, while the system's
  dialog saves PDFs (rejected). A print preview inside the app – the system's dialog has one (rejected).
- **Not yet:** subtrees, canvases and collections (IO-14, BH-CV-09), headers and footers with page numbers.

**Addendum (M40-6): archive.**
- **Model:** a field `archivedAt` of the page entry, set on the page that is archived; its subpages lie in the archive
  with it without a field of their own. Archiving and bringing back are no change of the page (like a favourite):
  `updatedAt` stays, and each is a step of its own in the tree's undo. Templates have no place in the tree and cannot
  be archived. Nothing is deleted; the lossless export carries the field like every field of a page entry, and the
  Markdown export writes archived pages like all others.
- **Left out:** the page tree, the favourites (the pin stays and shows again once the page is back), quick open and the
  recently opened pages, the link suggestions of `[[` (with the records of an archived collection), the default search
  (the frontend names the pages in the archive to the core as pages to leave out, so records of an archived collection
  stay out too), the overview of marked paragraphs, the tags overview and its counts. Schedules of record templates of
  an archived collection rest like those of a collection in the trash; a scheduled page whose place is archived goes to
  the top, and a new daily note starts a new journal when the old one is archived.
- **Still there:** links, backlinks, the history of the opened pages, deep links and open tabs lead to an archived page.
  A band above it says that it is archived – for a subpage, with which page – and brings that page back with
  everything below it. The tree's positions count only the siblings the tree shows, so dropping and inserting next to
  an archived page land where the tree shows them.
- **Archive list:** “Archive (n)” at the foot of the sidebar, shown once something is archived, and “Open archive” in
  the command palette list the archived pages, the latest first, with the date and the number of subpages, to open or
  to bring back. A page archived before its parent lies in the archive with the parent and is listed on its own again
  once the parent is back.
- **Search:** a filter “Include the archive”, shown once something is archived, searches the archive too; a search in a
  page that lies in the archive includes it by itself.
- **Trash:** an archived page moved to the trash is in the trash, not in the archive; restored, it goes back to its old
  place, into the archive if that is where it was. Duplicating copies the subpages the tree shows; an archived page is
  duplicated after it is back.
- **Alternatives:** archived pages greyed out at the end of the tree – the tree would stay crowded (rejected, see
  above). An archive as a page of its own that archived pages move below – their place in the tree would be lost and
  links into the subtree would change their path (rejected). An `archived_at` column in the core's page table – a
  migration for a filter the frontend can name (rejected for now).

**Addendum (M40-7): superscript and subscript.**
- **Model:** two text styles `superscript` and `subscript` of the editor's schema, each a mark without a value like
  bold or underline. They are stored like every text style, so the lossless export carries them as they are.
- **Toolbar:** two buttons after strikethrough in the formatting toolbar, which otherwise stays the library's own. Text
  is either raised or lowered: turning one on takes the other away. No keyboard shortcut – the usual ones are taken
  (⌘, opens the settings, ⌘+ zooms).
- **Paste and import:** `<sup>` and `<sub>` and the CSS `vertical-align: super` and `sub` that word processors and web
  pages write become these styles, in pasted HTML as in the document import.
- **Markdown:** Markdown has no syntax for them; the export writes `<sup>` and `<sub>`, which Markdown allows, as it
  already writes `<u>` for underline. The Markdown import reads these three tags back as formatting instead of
  keeping only their text, so the export comes back as it went out; a tag left open ends with its block, as in HTML.
- **Line height:** raised and lowered text takes no extra height, so a line with a footnote mark keeps its spacing.
- **Alternatives:** superscript and subscript as Unicode characters (² ₂) typed in place – only digits and a few letters
  exist, and the search would no longer find “H2O” (rejected). Exclusion of the two marks in the editor's schema –
  stored text that carries both could no longer fit the schema (rejected; the toolbar keeps them apart instead).

**Addendum (M40-8): review.**
- **Archive:** events of a collection in the archive leave the calendar and the upcoming list as well, like its
  schedules; calendar files are never archived.
- **Tags in the search:** `-tag:Name` alone lists every page of the tree without that tag, untagged ones included.
- **Front matter:** a block between two `---` lines counts only if it holds at least one `key:` field, so two dividers
  with nothing or a list between them stay dividers (core and frontend alike).
- **Markdown export:** `<u>`, `<sup>` and `<sub>` stand outside the emphasis markers (`mc<sup>**2**</sup>`); inside a
  word, `**` before `<` would be no emphasis and come back as asterisks.
- **Tag styles:** spacing through the space tokens.

## D-145 Relations between records (M41)

**Context (M41-1):** relations (DB-15) are the largest open *should* requirement among the collections. D-137 and D-144
left them for a milestone of their own, because they touch storage, copies, export and the later sync. The design of
the collections (DATABASES.md §2, §4, §5) already fixed the outline: a relation is a set, stored once on the owning
side, and the reverse direction comes from a projection.

**Decision:** milestone M41:
- **Property type `relation`:** links records of a collection to records of a target collection, which may be the same
  one. Configuration: `target` (ID of the target collection). A two-way relation has a second property in the target
  collection: the owning property names it in `reverse`, the reverse property names the owning one in `reverseOf` and
  the owning collection in `target`.
- **Storage (M41-2):** only on the owning side, in a top-level map `valueLinks` of the record document: key
  `<propertyId>/<recordId>`, value the time of linking in milliseconds. Records are shown in the order they were linked
  (ties by ID). Nothing is written into the linked records.
- **Projection (M41-2):** table `record_link (from_record, property_id, to_record, linked_at)` with an index for the
  reverse direction (migration 0017), maintained with the other values of a record and rebuilt from the documents.
- **Reading (M41-2):** rows of a view and of a record page carry `links`: per relation property the linked records
  with ID, title and icon. The reverse property lists the records of the owning collection that link to the record.
  Records in the trash, and the records of a collection in the trash, are left out and come back with them; a record
  deleted for good leaves an entry in the document that shows nothing.
- **Writing (M41-2, M41-4):** `set_record_value` with `{ "t": "relation", "v": [ids] }`; only records of the target
  collection are accepted. Writing through the reverse property changes the documents of the owning records, all in one
  transaction. The previous value comes back for undo, as with every value.
- **Interface (M41-3, M41-4):** “Relation” among the property types: choosing the target collection, and whether the
  relation also shows there (two-way, with a name for the property there). Cells, cards and the record page show the
  linked records as chips; a click opens the record. Editing opens a list with a search over the target collection;
  linked records stand first and can be removed.
- **Filters (M41-3):** “is empty”, “is not empty”, “contains” and “does not contain” (the titles of the linked records).
  Sorting, grouping, boards and footer calculations do not use relations.
- **Schema:** a relation keeps its type, and no other type becomes a relation: no conversion would keep the meaning,
  and refusing it rewrites nothing (DB-33). Deleting the owning property hides the values of the reverse property too;
  restoring brings both back. Deleting the reverse property only removes the view from the other side.
- **Copies and exchange (M41-5):** duplicating a collection points links between its own records to the copies; links
  to other collections stay, and the copy has no reverse property in another collection (one-way). The archive export
  carries `valueLinks` like every map and keeps IDs, so links survive. CSV export (also inside the Markdown export)
  writes the titles of the linked records separated by commas; the CSV import keeps such a column as text.
- **Not in M41:** rollups (DB-16, *could*), relations in the CSV import, and links from ordinary pages to records as
  values (page links in the text exist).

**Reasons:**
- One entry per link merges cleanly when two devices link different records at the same time (later sync, OFF-08):
  additions win, as with multi-selects (DATABASES.md §9). A map at the top level never has to be created, so this holds
  for the first link too.
- A map of its own beside `valueItems`: those keys are option IDs, and a later reading or type change must never take a
  record ID for an option.
- Storing a link once means the two directions can never disagree; the projection answers the reverse direction as
  fast as the forward one.
- The time of linking gives a stable, understandable order without a sort key that would need coordinating between
  devices.
- Refusing type changes to and from relations is the safest choice: a list of record IDs has no sensible meaning as
  text, number or option, and the reverse is just as unclear.

**Alternatives:**
- Storing a link on both sides: two writes per link that can drift apart under sync. Rejected.
- Links in `valueItems`: mixes record IDs with option IDs. Rejected.
- A sort key per link for a manual order: not needed yet; the time of linking can be complemented by one later.
- A separate property type for the reverse direction: it behaves like a relation in every view, so one type with
  `reverseOf` keeps the interface and the code smaller.
- Rollups in the same milestone: a *could* requirement; relations first have to prove themselves in daily use.

**Consequences:**
- Roadmap M41; the details of each task follow as addenda in this section.
- DATABASES.md §3 to §5 describe `valueLinks` and `record_link`; EXPORT_FORMAT.md names the map. The archive format
  needs no new version, because it already carries every map of a record document.
- New tests in the data-safety catalogue for writing, projecting and undoing links (TESTING.md).

**Addendum (M41-2): relation values in the core.**
- **Value:** `{ "t": "relation", "v": [ids] }` (`Value::Relation`) only travels between interface and core: it sets the
  links of a property and comes back as the value before. Reading a record document never turns links into a value of
  `values`; the rows carry them as `links` with ID, title and icon (`collection/links.rs`).
- **Writing:** links that stay keep their time; new ones are linked now, one millisecond apart in the order sent, so a
  set of new links keeps its order. Undoing a removal links the record again at the end. A record ID that is empty or
  contains `/` is refused, so the key of a link stays unambiguous.
- **Checks:** a relation property takes only relation values and other properties none; a newly linked record must be
  a record (not a template) of the target collection. Links that stay are not checked again, so undo still works after
  a linked record was deleted for good. A relation property must be projected before values are written to it, so the
  interface refreshes the schema projection after adding one, as it does after a type change.
- **Hidden records:** the forward direction shows only records of the target collection, the reverse direction only
  records of the owning collection; records in the trash and every record of a collection outside the visible tree
  (in the trash or below a page there, or no longer in the tree) are left out, as in the search.
- **Rebuilding:** `record_link` is emptied and filled again with the other projections of collections; a record that
  is no record any more (deleted for good) loses its rows as owner. Migration 0017 adds the table; earlier
  workspaces have no links, so nothing is read again. The example database of schema version 17 covers DS-T08.

**Addendum (M41-3): relations in the interface.**
- **Adding:** “Relation” is the last of the types offered for a new property; a second field then picks the
  collection it links to among the collections of the page tree (archived ones included, templates not), the own one
  marked “this collection”. The property and its `target` are written in one step; the interface then saves the
  collection document and refreshes the schema projection, so links can follow at once, and shows an error below the
  fields if that fails. The type of a relation is shown but cannot be changed; its settings name the linked collection
  or say that it is in the trash or gone.
- **Cell:** the linked records as chips in the order they were linked; a click opens the record as a page. A button
  after the chips opens a list of the target collection's records by title, at most 50 at a time, with a search on the
  title (every word, without regard to case and accents, like the search of a view). Without a search the records
  linked when the list opened come first and keep their place while clicking; a click links or unlinks. In a table
  row the chips are cut off rather than the button; the record page wraps them.
- **Links the interface does not show stay:** the interface sends the linked records it shows. Writing a relation, the
  core keeps links to records it cannot show (in the trash, in a collection outside the visible tree, deleted for good)
  even when the value leaves them out; the value before still names them, so undo brings back all of it. A record
  restored from the trash comes back with its links.
- **Elsewhere:** cards and lists show the titles as chips. Filters offer the four conditions of D-145; clicking a
  column header, the sort panel and footer calculations leave relations out, and grouping and boards never took them.
  The CSV import offers no relation as the target of a column and does not map a column to one by its name.
- **Web mode:** the stand-in backend of the UI tests follows the same rules (`src/test/fakeRelations.ts`).

**Reasons:** sending every linked ID to the interface only to send it back would put records into every row that the
row never shows, and a forgotten one would delete a link; keeping hidden links in the core makes the safe behaviour
the only one. A list that keeps its order while clicking does not move the next record away from the pointer.

**Alternatives:** a second command that adds or removes single links (more surface for the same result, and undo
would need its own inverse); hiding links to records in the trash from the value before (undo would then drop them).

**Addendum (M41-4): two-way relations.**
- **Showing the other side:** adding a relation, a box “Also show in …” adds a reverse property in the target
  collection, under the name in the field beside it; without a name it takes the title of the owning collection, or
  within one collection the relation's own name marked as its reverse side. An existing one-way relation offers “Show
  there too” in its settings. The interface saves the owning property first, then adds the reverse property to the
  target's document, saves it and refreshes its schema projection, and only then writes `reverse` on the owning
  property; within one collection both are written in one step.
- **Settings:** the owning property says whether and under which name it shows in its target, read from the target's
  document: a reverse property deleted there counts as gone, and “Show there too” comes back. The reverse property
  says whose links it shows.
- **Writing from the reverse side:** the value names records of the owning collection. The core adds or removes the
  link `<owning property>/<record>` in the document of each owning record that changes, all in one transaction; every
  changed record is projected again and its search entry refreshed. New links get the current time, one millisecond
  apart in the order sent. As on the owning side, owning records the interface cannot show keep their links. The value
  before lists every owning record that linked before, so undo brings them back, at the end of their lists.
- **Refused:** a reverse value when the owning property is gone, deleted, no relation, itself a reverse property or
  points to another collection; records that are not records of the owning collection.
- **Web mode:** the stand-in backend of the UI tests follows the same rules.

**Reasons:** the reverse property has no links of its own, so the two directions cannot disagree (D-145); writing
through it is a change to the owning records and belongs in one transaction with them. The order of the steps leaves
at worst a working reverse property that the owning property does not name yet (the core goes by `reverseOf`), never
an owning property naming a reverse property that does not exist. Reading the target's document for the settings
shows what is there instead of what was once written.

**Alternatives:** writing `reverse` first (an interruption would leave a name pointing nowhere); clearing `reverse`
when the reverse property is deleted (a write into another collection's document for a step that can be undone
there); a separate command for reverse links (the value of the reverse property already says what to link).

**Addendum (M41-5): copies and exchange.**
- **Copying a record:** a copy of a record or template, and a record made from a template, takes the links along with
  their times, so it links the same records in the same order.
- **Duplicating a collection:** the core first decides which records are copied, then writes them. Links of a
  relation within the collection point to the copies; a link to a record that was not copied (it is in the trash) is
  left out; links into other collections stay as they are. The copy of the collection document points the `target`
  of such relations at the copy, removes `reverse` from relations into other collections (the copy is one-way there)
  and leaves out reverse properties of relations owned by another collection: they would show the original's links,
  never the copy's. Views go by the properties in use, so a filter or sort on one of those does nothing.
- **Property IDs stay** in a duplicate, so the reverse side of a two-way relation counts only records of its owning
  collection, when reading as before and now when writing too: writing it never touches a duplicate's links, and the
  value before does not name them.
- **Collections duplicated together** (a page with its subpages): a relation between two of them keeps pointing at
  the original target, with its links.
- **Exports:** the CSV export of a view and the CSV inside the Markdown export write the titles of the linked records
  the view can show, separated by commas, a comma within a title marked as in multi-selects; each record page of the
  Markdown export lists them the same way below its title. The CSV import keeps such a column as text.
- **Archive:** the archive carries `valueLinks` like every map of a record document and keeps IDs, so links and
  two-way relations come back unchanged.

**Reasons:** a duplicate is meant to work like the original, so links among its own records must stay among its own
records; links into another collection describe the records copied and stay true. Leaving out a reverse property that
could never show anything is clearer than copying an empty column. Titles are what a spreadsheet reader can use.

**Alternatives:** pointing relations between collections duplicated together at the copies (needs one mapping
across several copies of collections, each its own step; possible later); copying foreign reverse properties as
deleted (they would offer a property that never shows anything); IDs in the CSV export (unreadable, and the import
could not use them either).

**Addendum (M41-6): review.**
- **Templates:** no record links to a record template, so its page leaves out the reverse side of a relation and the
  core refuses to write it there; such a link would show on neither side and never be taken out again.
- **Order of links:** a new link gets a time after every link the property already has (on the reverse side, after
  every link to the record), at least one millisecond apart, so links made right after others, or with a clock
  behind, never come before them.
- **Quick clicks:** the picker keeps the records it sent until the last save on its way is done, so each click builds
  on the one before even while earlier saves are still running.
- **Reading:** a view works out the scopes of its relations once and uses them for its filters, its count and the
  links of its rows.

## D-146 The app on Windows (M42)

**Context:** the app is built and checked mostly on macOS, where it runs in the system's WebKit view. On Windows it runs
in WebView2, which is Chromium and in several ways still behaves like a browser; Windows also draws scroll bars, fonts
and windows its own way. On Windows the app looked less finished than on macOS, and some things worked less well. The
layout itself is the same in both engines (screenshots in Chromium and WebKit side by side); the differences come from
the system and the webview.

**Decision:** milestone M42:
- **Scroll bars:** Windows uses the webview's Fluent overlay scroll bars (`scrollBarStyle: "fluentOverlay"` in
  `src-tauri/tauri.windows.conf.json`): thin, over the content, hidden while nothing scrolls and in the light or dark
  design, as on macOS. The page's own thin scroll bars stay for macOS and Linux; on Windows the page leaves the scroll
  bars alone, since styled scroll bars are no overlays. An early script (`public/color-scheme.js`) marks the system on
  the root as `data-platform`; components that hide a scroll bar still do.
- **Font:** on Windows 11 the variable Segoe UI ("Segoe UI Variable Text", titles fall back to "Segoe UI Variable
  Display"), which has every weight; the older Segoe UI has no medium weight, so medium text looked regular.
- **Window:** it opens centred and never larger than the work area of the screen (`center`, `preventOverflow`); on a
  laptop with 150 % scaling a window of 1200 × 800 did not fit. On Windows it opens hidden and shows once the app has
  drawn (`app/DesktopWindow.tsx`, `showWindow`), so the webview's white start never flashes; the shell shows it after
  four seconds should the app never get that far, without bringing it to the front. A second launch brings the window
  back also when it is minimized.
- **Browser behaviour held back** (desktop app only, `app/windowInput.ts`): keys the webview answers as a browser do
  nothing unless the app has a command for them – F5 and Ctrl+R reload the window and would drop what is still on its
  way to the core, Ctrl+F, F3 and Ctrl+G open a find bar, Ctrl+P prints the whole window, Ctrl+S, U, O, J and H save the
  page, show its source, open files, downloads or history, F7 turns on caret browsing, Alt+arrows and the browser keys
  go through the window's own history. The guard listens on the window after every handler of the app and leaves
  Ctrl+Alt alone (AltGr on Windows). The webview's own menu (Back, Refresh, Save as, Print) no longer appears; text
  fields, editable text and selected text keep the system's menu with cut, copy, paste and spelling. The keys are
  not held back on macOS: the WebKit view has none of them, and Cmd+H hides the app there.
- **Mouse:** the side buttons go back and forward through the opened pages, as in a browser or the file manager.
- **Printing:** the print job carries the page's title: the PDF is named after it, and on Windows the header of each
  sheet shows it instead of the app's name.

**Reasons:** the system's own scroll bars and font make the app look like a Windows app rather than a web page; a
reload by F5 or the menu can lose typing that has not reached the core yet. Configuration and small frontend changes
only: native code for Windows alone cannot be compiled or tried on the development machine, so the shell's new code is
the same on every system.

**Alternatives:** the page's own scroll bars on Windows too (they take room and never hide); switching off the
webview's browser keys and menu through its native settings (not offered by Tauri, and Windows-only native code);
Mica as window material on Windows 11, like the translucent frame on macOS (needs a transparent window, through which
the desktop shows on Windows 10 and while starting; possible after a test on Windows); a title bar of its own (loses
the system's snap layouts).

**Consequences:** checklist 99 in the built app on Windows. The address and date the print dialog adds as header and
footer on Windows are switched off there under "Headers and footers"; the app cannot switch them off.

## D-147 HTML export (M43)

**Context:** the HTML export (IO-13, should) is the largest open export: pages readable in any browser, without the
app, offline, with navigation and with their attachments; hosted on a web server it replaces publishing as a website
(NZ-03). D-144 put it after printing and PDF. The Markdown export (D-57) already lays out a workspace as files: folders
follow the page tree, readable names, relative links, attachments in one folder, the same bytes for the same data.

**Decision:** milestone M43:
- **Archive:** a ZIP laid out like the Markdown export – `Page.html` with a folder `Page/` for its sub-pages, a
  collection as `Collection.html` with its records in its folder, the attachments in one folder – plus `index.html` at
  the top with the whole exported tree. Unpacked, the folder opens offline in any browser and can be put on a web
  server as it is. A page, a page with its sub-pages or the whole workspace, like the Markdown export.
- **Each file a complete page:** language, title, a small stylesheet inside the page (light and dark from the system,
  system fonts, nothing loaded from elsewhere) and no scripts. At the top a link to the overview and the path of
  parent pages, then title, tags, a record's values and the content; at the end the sub-pages.
- **Content:** headings, paragraphs with their alignment and colours, lists grouped as in the editor (numbering with its
  start, check lists with ticked boxes), toggles and toggle headings that open and close (`details`), quotes, callouts
  with their kind, code with its language, tables with header and merged cells, dividers, images with caption in the
  page, files as links with their name, formulas as their LaTeX source, dates as dates, markers as tags. Links between
  exported pages are relative; a link to a page outside the export is its title. A canvas comes out as its text and
  pictures, like in the Markdown export. A collection's page is a table of its records: the title links to the record,
  then its values in the order of the collection's properties.
- **Safety:** every text is escaped; links only to web and mail addresses, phone numbers and files of the export – a
  `javascript:` or `data:` link stays text; a content security policy in each page forbids scripts, plug-ins and forms,
  should anything slip through.
- **Texts of the export** (overview, sub-pages, untitled, the attachment folder) come in the language of the interface.

**Reasons:** the layout of the Markdown export is proven and keeps both exports alike; files per page stay small and
fast for 20,000 pages, which one file with everything would not; relative links and no scripts work from a disk and on
any web server.

**Alternatives:** one HTML file with everything and the pictures inside as data (huge for a large workspace, a picture
shown on many pages stored many times, no hosting as a site); converting the Markdown export to HTML (loses toggles,
colours, callouts and merged cells, and raw HTML in Markdown needs the same care); formulas drawn by a script or a TeX
renderer in the core (a script contradicts a static, safe export; a renderer is a large dependency); a search inside the
export (needs scripts).

**Consequences:** formulas show as source text; text inside a canvas loses its position. New checklist item in the built
app.

**Addendum (M43-4):** the review closed two gaps. Links and picture addresses from the root (`/…`, `//server/…`,
`\\server\…`) stay text: opened from a disk, a browser on Windows would fetch them from another computer over the
network, for a picture without a click. A page name is also taken only if the page's file name (`name.html`, `name.md`,
`name.csv`) is free among its siblings, so the file of “Plan” and the folder of a page “Plan.html” beside it never
collide; this also applies to the Markdown export. Dates within text keep the ISO form `YYYY-MM-DD`, the same in every
language and readable by programs.

## D-148 Saved searches (M44)

**Context:** saved searches (SR-12, could): a query with its filters, stored and run again. The search has filters for
place, kind, period, tag and the archive (D-137, D-144) and understands `tag:`, `-word`, `titel:` and `#marker` in the
input. D-134 put saved searches after the filters, once their use is clear. Comparable programs keep a saved search as
a page of its own in the tree, or among bookmarks next to pages.

**Decision:** milestone M44:
- **Storage:** a map `savedSearches` in the workspace document: id → name, the input as typed, the filters as chosen
  (place, kind, period, tag, archive) and the creation time. Deleting sets `deletedAt`, a trash flag. Periods stay
  relative: “changed in the last 7 days” counts from the moment the search runs.
- **Saving:** a button at the end of the search field, once something is asked, opens a small form with a name,
  suggested from the input or the tag. A name already in use (case does not count) replaces that search's input and
  filters; the button then says so.
- **Running:** a list “Saved searches” in the sidebar, a configurable entry in the group of lists (D-131), shown once
  there is one; a click opens the search with its input and filters. The empty search dialog lists them as well (arrow
  keys and Enter), and the command palette finds them by name.
- **Changing:** the context menu of a row in the sidebar renames a saved search or deletes it after a confirmation.
- **What is gone:** a place that is no page of the tree any more counts as “everywhere” when the search runs; a deleted
  tag already counts as “all tags”.

**Reasons:** tags and markers already live in the workspace document, so saved searches need no new storage path, no
migration and no new export format: they merge between devices like the tags and travel with the lossless export
(`workspaceMaps`). A list in the sidebar is one click away without a page type of its own. Relative periods keep a
search like “changed this week” useful.

**Alternatives:** a page type “saved search” in the tree (a document per query, with rules of its own for the trash,
copies, templates and every export); storage on the device (lost on another device and missing from backups); filters
written into the input (they are selects since D-137).

**Consequences:** saving, renaming and deleting are not undone with Cmd+Z, like the tag definitions; deleted searches
stay in the document with their flag. The Markdown and HTML exports leave them out, as they are no pages.

**Addendum (M44-4):** names are unique on one device only: the same name saved on two devices before they meet gives two
entries, both listed, and either can be renamed or deleted; saving under that name again replaces the first by sort
order. A saved search keeps its place even when the place is gone, so a page restored from the trash brings it back;
while it is gone the search runs everywhere, and the save button shows the filters as not saved, which is true for what
the dialog shows.

## D-149 Custom keyboard shortcuts (M45)

**Context:** SET-08 (should): every action can be bound, conflicts are detected, the bindings can be exported as a file.
Since D-134 (M33-6) the overview lists every key from one catalogue (`src/ui/shortcutCatalog.ts`); the keys the window
registers itself are generated from it, the keys of the editor library and of single views are listed as they work.
Comparable programs record a key per command, warn about a key in use and keep the bindings in a file.

**Decision:** milestone M45:
- **What can be changed:** the keys the window registers itself (command palette, search, new page, daily note, print,
  settings, sidebar, theme, tabs, back and forward, favourite) and a new group “Commands” with actions of the command
  palette that had no key (new collection, canvas, page from a template, section; opening the start page, calendar,
  markers, tags, mail, password manager, calculator, templates, archive and trash; protecting, archiving and duplicating
  the open page; switching the language; the shortcut overview). The keys of the editor, of tables, calendar, mail, the
  page tree and the canvas stay fixed: the editor library and the views handle them, and changing them would need a
  keymap of their own in each place. The interface size, undo and redo stay fixed too (keys for several layouts, several
  handlers). Saved searches get no keys; they come and go.
- **Changing:** a changeable row of the overview has a button that opens a small dialog. It records the next key
  combination, says what it would mean and offers “Default”, “No key”, “Cancel” and “Apply”. A changed shortcut has one
  key; a default may have two.
- **Rules for a new key:** it needs ⌘ or ⌃ on macOS, Ctrl or Alt elsewhere, or it is a function key, because a plain
  letter would fire while typing. Arrows, Home and End, Page up and down, Backspace, Delete, Enter, Tab, Space and
  Escape stay with moving, typing and dialogs. Refused as well: Ctrl+Alt with a character on Windows and Linux (AltGr
  there), the Windows key, and keys of the system (copy, paste, cut and quit everywhere; ⌘H, ⌘M, ⌘` and the screenshot
  keys on macOS; Alt+F4 and Ctrl+F4 elsewhere).
- **Conflicts:** the key of a fixed shortcut is refused and the dialog names it; the key of another changeable shortcut
  can be taken over, and the dialog says that the other one loses it.
- **Matching:** letters by the letter of the layout; digits by their place, since Shift+1 types “!” on one layout and
  “1” on another; letters with ⌥ on macOS by their place as well, since ⌥ changes the character. ⌘ and Ctrl are matched
  exactly: Mantine's `mod` also took ⌃ on macOS and the Windows key elsewhere, so a key on ⌃ would have fired the one on
  ⌘ too. Brackets stay matched by their place (D-134), except where that place types the zoom key: on German, Italian
  and Spanish layouts the place of “]” types “+”, and ⌘+ there went forward instead of enlarging the interface. Such a
  press is now left to the zoom, and recording it gives “+”; the key for forward can be changed there.
- **Storage:** a preference of the device (`ui.shortcuts` in its local storage, like the sidebar entries of D-131),
  because keyboard and system belong to the device. Only changed shortcuts are stored; a key that is unknown or not
  allowed on this system is dropped when reading.
- **File:** “Export …” writes the changed shortcuts as JSON (`"format": "notiz-shortcuts"`, version 1) through a save
  dialog; “Import …” reads such a file, checks every key by the rules above and replaces the changed shortcuts of this
  device; a notice says how many keys were taken and how many left out. “Reset all” restores every default after a
  confirmation.
- **Everywhere:** each place that shows or registers a key (palette, tooltips, start page, sidebar, settings) follows a
  change at once; a shortcut without a key shows none.

**Reasons:** the window's own keys and the palette's commands run through the app's code, so a changed key is one entry
in a list that every place already reads. Rules instead of free combinations keep typing, copying and the system's keys
working. The device is the right place for keys, and the file carries them to another device.

**Alternatives:** changeable editor keys (a keymap per editor and view over the library's own keys: much code for keys
rarely changed); bindings in the workspace document (they would reach devices with another system and keyboard); several
keys per changed shortcut (more interface for little gain).

**Consequences:** the overview marks changed shortcuts; tests hold the rules, the matching on both systems and the file
format. ⌃ with a letter on macOS no longer opens what ⌘ with that letter opens. Conflicts are checked against the keys
the catalogue lists; a handler that also takes a variant (⌃ with Z or F on macOS for undo and the search in the page) is
not covered: the changed shortcut takes such a key, and the search in the page may open as well. On macOS a letter with
⌥ is recorded by its place, so a layout that swaps letters (Z and Y on a German keyboard) shows the letter of the
English place. Keys run by command only where the command is offered: archiving needs an open page in the page tree, the
archive needs archived pages.

**Addendum (M45-5):** the review added: what the window takes as zoom counts as the zoom key, so ⌘= and ⇧⌘+ (an English
keyboard) are refused like ⌘+ instead of taking the zoom's key; a shortcut's own defaults can be recorded again even
where the rules refuse them (Ctrl+Tab for the next tab, Alt+← for back on Windows and Linux); Shift+F10, the context
menu key of Windows and Linux, counts as a key of the system; a digit also counts on the number pad, where it can be
recorded as well; a file of shortcuts that an editor saved with a byte order mark is read.
