# Prototypes (spikes)

Throw-away prototypes from the planning phase and before larger milestones. Only the findings were taken over, never
code; the prototype code is not part of this repository (D-123). Measured on a MacBook Air M2, 8 GB RAM, macOS 26.7.1,
Rust 1.99.1, Node 26.12.1.

| Spike | Question | Result |
|---|---|---|
| S1 `s1-tauri-empty/` | Does an empty Tauri 2 app start on this Mac? | ✅ yes |
| S2 `s2-stack/` | Can block editor, canvas, SQLite and CRDT be integrated together? | ✅ yes, with two conditions (fonts, bundle size) |
| S2 (part 2) | How does the editor behave with very large pages? | ⚠️ smooth up to ~2,000 blocks, noticeably sluggish at 10,000 |
| S3 `s3-fts-bench/` | How fast is full-text search with 10,000 pages? | ✅ 0.05–14 ms per search |
| S3 (part 2) | What does a crash-safe save cost? | ✅ ~4 ms with a full flush to the SSD |
| S3 (part 3) | Are confirmed changes lost on a hard kill (kill -9)? | ✅ 0 losses in 25 rounds |
| S4 `s4-collection-query/` (M7-1) | Is an SQL projection enough for views of the *large collection* (100,000 × 30)? Do sets in Yjs behave as required? | ✅ every query ≤ 65 ms; add wins ([DATABASES.md](DATABASES.md)) |
| S5 `s5-canvas-text/` (M8-1) | Can editor islands be placed on the Excalidraw surface as text containers? Does it carry the *large canvas*? | ✅ yes, as `embeddable` elements; ⚠️ sluggish at 10 % zoom with 50,000 strokes |
| S6 `s6-large-page/` (M13-2) | Where does a page with 10,000 blocks lose its 10–15 s in the app, and what helps? | ⚠️ almost entirely in building the editor for all blocks; ✅ a virtualised reading view shows the first screen in milliseconds (D-88) |
| S7 `s7-calendar/` (M19-1) | Can ICS files in the styles of the common calendar services be read – time zones (including Windows names), all-day events, recurrences, exceptions, moved single occurrences? How fast? | ✅ yes; ⚠️ the `icalendar` library needs 2.8 s for 5,000 events, an own small reader 10 ms with the same result (D-93) |

## S1 – Empty Tauri app

- Release build (`npm run tauri build -- --bundles app`): **1 min 51 s** the first time (cold Cargo cache).
- App bundle: **4.0 MB**.
- Start until “React has rendered” (measured in the webview from navigation): **86–101 ms**.
- Process lifetime including window creation and self-termination: 1.75 s at the very first start, afterwards
  **~420 ms**.
- Memory of the main process: ~100 MB (the macOS webview content process comes on top).

## S2 – Editor + canvas + SQLite + CRDT

Setup: BlockNote 0.56 (bound to a Yjs document through `CollaborationExtension`) and Excalidraw 0.18.1 side by side. Every
Yjs update travels **binary** (without a JSON detour) over Tauri IPC to Rust and is appended to SQLite there (WAL,
`synchronous=FULL`, `fullfsync=ON`). Rust rebuilds the document with `yrs`, extracts the plain text and writes it into
an FTS5 index. Strict content security policy: only the app itself and Tauri IPC.

| Measurement (self-test, 2 runs) | Result |
|---|---|
| Editor + canvas ready after navigation | 207–230 ms |
| 301 single changes, each saved durably on its own | 1.2 s in total = **~4 ms per update** |
| Rust replays 301 updates with `yrs` and indexes the text | 6.6–9.7 ms |
| Search `kuhlschrank` finds “Kühlschrank” (umlauts ignored), with a snippet | 0.3–0.7 ms |
| Loading: Rust merges updates → JS rebuilds the document | 12–18 ms, 83 KB |
| **Round trip JS (Yjs) → Rust (yrs) → JS identical** | ✅ `true` |
| Excalidraw: creating elements through the API, saving the scene, loading fonts offline | ✅ |
| Bundle | 21 MB `.app` (16 MB of it fonts, 12 MB a single CJK font); JS ≈ 10 MB uncompressed |
| Memory of the main process | ~113 MB |

**Condition 1 – canvas fonts:** Excalidraw loads its fonts first from the configured local path
(`window.EXCALIDRAW_ASSET_PATH`), but appends a fallback address on a public CDN to **every** font. The strict CSP blocked
230 such requests per start; offline everything works. Consequence: the CSP must always stay strict in the app, and the
fallback address should be removed at build time (Excalidraw is MIT-licensed, modification is allowed). The fonts are
under SIL OFL 1.1 → license question to be settled.

**Condition 2 – bundle size:** Excalidraw pulls in diagram and formula libraries. The canvas must be loaded on demand
through `import()` so the start stays fast.

**Side finding:** the BlockNote API changes between minor versions (the former option `collaboration` is now
`CollaborationExtension`). → Address the editor only through an own encapsulation layer, pin versions.

### S2 part 2 – very large pages (`SPIKE_LARGE`)

| Blocks on a page | Insert + paint | Editing one block (p50 / max) | Rust reindex | Load | State |
|---:|---:|---:|---:|---:|---:|
| 2,000 | 0.43 s | 7 ms / 17 ms | 10 ms | 18 ms | 631 KB |
| 10,000 | 3.5 s | **35 ms / 66 ms** | 36 ms | 72 ms | 2.9 MB |

Up to about 2,000 blocks (≈ 100 screen pages) the editor stays smooth. At 10,000 blocks a single edit exceeds the 16 ms
budget of a frame → noticeable lag while typing. Measured through the BlockNote API (`updateBlock`); real typing is
somewhat cheaper. Consequence: a notice from ~3,000 blocks and a “split page” function; this editor does not provide
virtualisation (see [RISKS.md](RISKS.md)).

## S3 – Full-text search, cost of saving, crash safety

Test data: 10,000 synthetic German-language pages, 5.9 million words, 42 MB of plain text (Zipf-distributed; clearly more
text per page than typical notes). SQLite 3.54.1 through `rusqlite` (bundled, FTS5 enabled).

| Query | `unicode61` (recommended) | `trigram` |
|---|---:|---:|
| Building the index | 2.2 s | 5.3 s |
| Database size | 74 MB | 159 MB |
| Cold open + first search | 6.5 ms | 27.7 ms |
| Frequent word | 7.7 ms | 15.7 ms |
| Rare word | 0.05 ms | 0.24 ms |
| Prefix `projekt*` | 14.0 ms | – |
| Phrase | 3.5 ms | 25.1 ms |
| Two terms AND | 7.9 ms | 28.9 ms |
| Umlaut-tolerant (`kuhlschrank`) | 6.0 ms | 22.7 ms |
| Part of a compound word (`notiz` in “Besprechungsnotizen”) | ❌ not found | ✅ found |

Reindexing a page + saving durably: p50 3.8 ms, p95 6.0 ms.

**Cost of a durable save** (4 KB CRDT update, WAL mode):

| `synchronous` | `fullfsync` | p50 | p95 | Meaning |
|---|---|---:|---:|---|
| NORMAL | off | 0.03 ms | 0.07 ms | The last changes may be missing after a power loss |
| FULL | off | 0.11 ms | 0.14 ms | `fsync` on macOS does not guarantee the data is on the SSD |
| FULL | **on** | **3.9 ms** | **4.2 ms** | A real flush down to the storage medium |

**Crash test:** a child process writes updates and reports every confirmed transaction; the parent process kills it with
SIGKILL at random moments (25 rounds). Result: **0 lost confirmed changes, 0 integrity errors, tables always
consistent**. (The database sometimes holds one change more than confirmed – the transaction was complete, only the
confirmation did not arrive any more. That is correct.) A real power loss cannot be simulated this way; `fullfsync` takes
care of that.

## S4 – Queries for collections (M7-1)

- `build.sql` creates 100,000 records with 30 values each (10 numbers, 10 texts, 10 selects) as a projection (209 MB),
  `queries.sql` measures the queries of a table view (results in [DATABASES.md](DATABASES.md) §5): all ≤ 65 ms.
- `yjs-sets.mjs` checks merging of sets and single values between two devices: add wins, single values end up equal on
  both devices.

## S5 – Text containers on the canvas (M8-1, R-18)

Setup: Excalidraw 0.18.1 with elements of the kind `embeddable` (a link to an own address, `validateEmbeddable`,
`renderEmbeddable`), with BlockNote inside. `probe.mjs` drives this in Chromium and WebKit; measured on the Mac (M2,
8 GB), UI in development mode.

| Question | Result |
|---|---|
| The container appears, follows zoom and scrolling | ✅ (Excalidraw positions it with a CSS transform) |
| Typing, bold, the `/` menu inside the container | ✅ **but only** if the container stops `keydown`, `keyup` and `wheel` itself. Otherwise Excalidraw takes keys away (spaces went missing, “fett” became “tt”) and Cmd+Z had no effect |
| Activation | Pointer over it (hover), then a click in the middle: `activeEmbeddable.state = "active"`; from then on pointer events go into the container |
| Moving | ✅ when not active, drag from the middle; the element moves (240, 140) |
| Height following the content | ✅ through `updateScene` with a higher `version` |
| An element from `convertToExcalidrawElements({type:"embeddable"})` | ❌ incomplete, not shown; rewriting a rectangle works |
| Building 100 editors at once | Chromium 0.3 s, **WebKit 2.6 s**: too much for 500 containers → the editor only on activation, otherwise the text as a simple view |
| 50,000 strokes, 100 % zoom | A step takes 33–37 ms (two frames), smooth; Excalidraw draws only what is visible |
| 50,000 strokes, 10 % zoom (all visible) | **0.55 s (Chromium), 1 s (WebKit) per step**; single steps up to 4 s. Target BH-BIG-08 (50 frames/s) missed; Excalidraw has no simplified rendering |

## S6 – Very large pages (M13-2, D-88)

Question: why does a page with 10,000 blocks take 10–15 s in the app until the first screen (M13-1,
[TESTING.md](TESTING.md) §3), and which way reaches BH-BIG-01…03? Tools (against the development server, `npm run dev`):

- `profile.mjs [blocks] [URL] [chromium|webkit]`: creates a page, opens it with a running CPU profile (Chromium only) and
  sums up the time per function and package.
- `probe.mjs [webkit|chromium]` and in the app the self-test `large-page-probe`: the same phases and the blocked time of
  the main thread, comparable between the app and the test browsers.
- `bench.mjs` and in the app the self-test `webview-bench`: the same small tasks in all webviews.
- `make-and-compare.mjs` and `roundtrip/` (Rust, `yrs` 0.28): a page state passed once through yrs, as the core re-encodes
  it when loading, compared with the original.

| Measurement (10,000 paragraphs) | Result |
|---|---|
| Chromium (test browser) | 1.8 s until visible; profile: building in ProseMirror/BlockNote ~1 s, layout and painting ~0.5 s |
| WebKit (Playwright), also with the app's window size and Retina | 2.5–3.4 s |
| App (WKWebView), development and production build alike | 9.6–9.9 s; the main thread is blocked twice for a long time (≈ 3.5 s building, ≈ 5.8 s afterwards) |
| Loading from the core and building the Yjs document | 0.1 s – not the cause |
| A full pass of styles and layout over the whole page | 0.23 s; without any `:has()` rules 0.19 s – not the cause |
| Spell checking off | No change |
| Core responses delayed, each in its own task (test browser) | No change |
| The page state through yrs (encoding when loading) | Same size, the same 80,001 entries, conversion 8–10 ms – not the cause |
| Base performance of the app's webview (computing, building and inserting 10,000 paragraphs, also editable, load afterwards) | As fast as the test browsers, no load afterwards |
| Is the editor built twice? | No, one editor |
| Functions that force layout; event, timer and observer callbacks while opening | Together < 0.5 s |
| **Reading view:** whole page state → ProseMirror JSON (`yXmlFragmentToProsemirrorJSON`) | **9 ms** |
| **Reading view:** 40 visible blocks → HTML with the editor's structure (`blocksToFullHTML`) | **4 ms** |

Result: the time goes into building the editor for all blocks. In the app the system WebKit adds overhead (a factor of
3–4 compared with the test browsers) that could not be narrowed down further without a profiler in the app window – that
would need Safari's Web Inspector, a manual measurement at the computer. Even Chromium stays far above 300 ms at 1.8 s.
The only remedy is an editor that does not build all blocks: a virtualised reading view with the same HTML structure
shows the first screen in milliseconds.

Editing by section (one editor for a part only) does not work directly with y-prosemirror: the binding always covers a
whole `XmlFragment`. A section would need an own mirroring between two documents (a risk of data loss) or a different
page format with one fragment per section (export, search, import, versions and splitting would be affected) – hence not
now (D-88).

## S7 – Reading calendar files (M19-1, D-93)

`src/main.rs` reads three sample files (`samples/`) in the styles of the common calendar services: a time zone with a name
and VTIMEZONE; UTC times with a weekly recurrence, an exception and a moved single occurrence; Windows time zone names and
all-day events – once with the library `icalendar` and once with an own reader (`src/reader.rs`, ~150 lines: joining
continuation lines, separating name, parameters and value, tracking nesting). `rrule` expands recurrences, time zones come
from `chrono-tz`, Windows names through a table (CLDR, Unicode license).

| Measurement | Result |
|---|---|
| Named time zone: an event with a time zone, a multi-day all-day event | ✅ 09:30 local time, 12–14 Nov |
| UTC: weekly, exception on 16 Nov, 23 Nov moved to 10:00 | ✅ every Monday 09:00, 16 Nov missing, 23 Nov 10:00 |
| Windows names: “W. Europe Standard Time”, an all-day holiday | ✅ 14:00 local time, 31 Dec |
| Both readers return the same | ✅ for all samples and for 5,000 generated events |
| 5,000 events (811 KB), two years expanded (6,837 occurrences) | `icalendar`: **2,811 ms** (almost all of it reading); own reader: **10 ms** |

For the app: an own reader (with property tests), plus `rrule` and `chrono-tz` (MIT/Apache-2.0). Still to consider:
converting EXDATE and RDATE with their own time zone to UTC before expanding, DURATION instead of DTEND, cancelled events
(STATUS:CANCELLED), the complete Windows time zone table. EventKit (macOS) was not tried: access needs consent in a system
dialog, which only the built app shows (M19-6).

## Appendix: raw data of S3

### Search (FTS5)

```text
# FTS5 benchmark: 10000 pages, 5942613 words, 42.1 MB plain text
# sqlite 3.54.1

## tokenizer = unicode61 remove_diacritics 2
index build: 2.20 s, db size after optimize: 73.9 MB
cold open + first query: 6.5 ms (7305 hits)
| query | hits | p50 ms | p95 ms |
|---|---:|---:|---:|
| frequent word `und` | 7972 | 7.65 | 8.02 |
| rare word (3 pages) `quittenmarmelade` | 3 | 0.05 | 0.06 |
| prefix `projekt*` | 9269 | 14.04 | 14.48 |
| phrase `"verteilte datenbank"` | 298 | 3.45 | 3.79 |
| two terms AND `rechnung AND urlaub` | 5848 | 7.87 | 8.56 |
| substring in compound `notiz` | 6714 | 5.48 | 5.66 |
| umlaut-insensitive `kuhlschrank` | 6880 | 6.03 | 6.23 |
single-page reindex + durable commit (synchronous=FULL, fullfsync=ON): p50 3.81 ms, p95 6.01 ms

## tokenizer = trigram remove_diacritics 1
index build: 5.34 s, db size after optimize: 158.6 MB
cold open + first query: 27.7 ms (7305 hits)
| query | hits | p50 ms | p95 ms |
|---|---:|---:|---:|
| frequent word `"und"` | 8616 | 15.69 | 16.28 |
| rare word (3 pages) `"quittenmarmelade"` | 3 | 0.24 | 0.27 |
| phrase `"verteilte datenbank"` | 288 | 25.12 | 26.80 |
| two terms AND `"rechnung" AND "urlaub"` | 5848 | 28.91 | 32.84 |
| substring in compound `"notiz"` | 6726 | 12.75 | 14.16 |
| umlaut-insensitive `"kuhlschrank"` | 6880 | 22.70 | 27.40 |
single-page reindex + durable commit (synchronous=FULL, fullfsync=ON): p50 3.98 ms, p95 6.67 ms
```

### Duration of a durable save

| synchronous | fullfsync | p50 ms | p95 ms |
|---|---|---:|---:|
| NORMAL | false | 0.03 | 0.07 |
| FULL | false | 0.11 | 0.14 |
| FULL | true | 3.91 | 4.17 |

### Crash test (SIGKILL)

```text
round  0: acked     19, in db     19, integrity ok, tables consistent true
round  1: acked    123, in db    124, integrity ok, tables consistent true
round  2: acked    218, in db    219, integrity ok, tables consistent true
round  3: acked    336, in db    337, integrity ok, tables consistent true
round  4: acked    444, in db    445, integrity ok, tables consistent true
round  5: acked    548, in db    549, integrity ok, tables consistent true
round  6: acked    615, in db    616, integrity ok, tables consistent true
round  7: acked    706, in db    707, integrity ok, tables consistent true
round  8: acked    831, in db    832, integrity ok, tables consistent true
round  9: acked    936, in db    937, integrity ok, tables consistent true
round 10: acked   1052, in db   1052, integrity ok, tables consistent true
round 11: acked   1080, in db   1080, integrity ok, tables consistent true
round 12: acked   1118, in db   1118, integrity ok, tables consistent true
round 13: acked   1251, in db   1252, integrity ok, tables consistent true
round 14: acked   1281, in db   1282, integrity ok, tables consistent true
round 15: acked   1362, in db   1363, integrity ok, tables consistent true
round 16: acked   1478, in db   1479, integrity ok, tables consistent true
round 17: acked   1504, in db   1505, integrity ok, tables consistent true
round 18: acked   1572, in db   1573, integrity ok, tables consistent true
round 19: acked   1626, in db   1627, integrity ok, tables consistent true
round 20: acked   1692, in db   1693, integrity ok, tables consistent true
round 21: acked   1809, in db   1809, integrity ok, tables consistent true
round 22: acked   1871, in db   1872, integrity ok, tables consistent true
round 23: acked   1985, in db   1986, integrity ok, tables consistent true
round 24: acked   2044, in db   2045, integrity ok, tables consistent true

result: 25 ok, 0 lost acknowledged commits, 0 corrupt/inconsistent
```
