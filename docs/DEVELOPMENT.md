# Developer guide – al:turing

## Goal
A local-first desktop note app for macOS, Windows and Linux. It combines block pages with a page tree and databases
(like a wiki) with free-form canvases and pen input (like a notebook), is very fast offline and **never loses data**.
Sync between your own devices comes later; the architecture is prepared for it.

The architecture stays simple and is documented well enough for a small team to maintain. Name and design honour Alan
Turing ([TURING.md](TURING.md)).

## Where to start
1. [ARCHITECTURE.md](ARCHITECTURE.md) – how the app is built
2. [REQUIREMENTS.md](REQUIREMENTS.md) – what it does, with the IDs used in code and tests (ED-…, DB-…, BH-…)
3. [DECISIONS.md](DECISIONS.md) – why (references such as “D-08”)
4. [ROADMAP.md](ROADMAP.md) – milestones and tasks (references such as “M7-3”)
5. [TESTING.md](TESTING.md) – which tests belong to a change, and the data-safety catalogue DS-T…

## Stack (reasons in DECISIONS.md)
- App shell: **Tauri 2** (Rust) · UI: **React 19 + TypeScript + Vite** · UI components: **Mantine 9**, icons **Lucide**
- Block editor: **BlockNote 0.56** (MPL-2.0, core packages only) · Canvas and pen: **Excalidraw 0.18**, lazily loaded
- CRDT: **Yjs** (frontend) + **yrs** (Rust) · Storage: **SQLite** through **rusqlite** in the Rust core, search **FTS5**
- Tests: Vitest, Playwright, cargo test, proptest · Lint and format: Biome, rustfmt, clippy · Licenses: cargo-deny and
  an own script

## Repository layout (details: ARCHITECTURE.md §10)
- `src/` frontend: `app/`, `core/{ipc,persistence,ydoc}/`, `features/…`, `ui/`, `i18n/`, `test/`
- `crates/notiz-core/` the Rust core **without** Tauri (storage, CRDT, search, backup, export) and its `tests/`
- `src-tauri/` the thin Tauri shell (commands only call the core)
- `e2e/` Playwright · `fixtures/` sample databases per schema version · `scripts/` helper scripts
- `docs/` architecture, decisions, requirements, roadmap, testing and the feature documents

## Commands
Also available: `licenses:report`, `check:workflows`, `e2e:install` (download the Playwright browsers) and `icons` (app
icons from the artwork in `assets/`, D-140).

| Purpose | Command |
|---|---|
| Install dependencies | `npm ci` |
| Start the app (development) | `npm run tauri dev` |
| Only the UI in the browser (fake backend) | `npm run dev` |
| Build the app (only the .app, faster) | `npm run tauri build -- --bundles app` |
| Lint (Biome, tsc, rustfmt, clippy) | `npm run lint` |
| Format | `npm run format` |
| TypeScript tests | `npm test` |
| Rust tests | `npm run test:rust` (= `cargo test --workspace`) |
| All tests, licenses and advisories | `npm run test:all` |
| UI tests (Playwright, web mode) | `npm run e2e:web` (once before: `npm run e2e:install`) |
| License check | `npm run check:licenses` |
| Advisories of the npm packages | `npm run check:audit` |
| Local release build | `npm run release -- <x.y.z>` (`--dry-run`, `--build-only`), [RELEASE.md](RELEASE.md) |

Environment: during development, start the real app with `NOTIZ_DATA_DIR` pointing into the project (for example
`target/dev-data`), so development data never mixes with real data. Self-test: `NOTIZ_SELFTEST=ipc-roundtrip npm run
tauri dev`. Release builds take about two minutes and need a lot of memory → during development use `cargo check` and
debug builds. Windows: [WINDOWS.md](WINDOWS.md).

## Workflow for a change
1. **Plan:** the task from the roadmap, its acceptance criteria and the affected files.
2. **Implement:** the smallest sensible change; respect the module boundaries.
3. **Test:** write or adapt the tests named in the task; `npm run test:all` must be green, UI changes additionally need
   `npm run e2e:web` (Chromium and WebKit).
4. **Lint:** `npm run lint` must be clean.
5. **Document:** tick the task in [ROADMAP.md](ROADMAP.md); new decisions go into [DECISIONS.md](DECISIONS.md), changes
   users notice into `CHANGELOG.md` under “Unreleased”.
6. **Commit:** Conventional Commits in English, for example `feat(core): append-only update log with durable commits`.

If something is unclear, take the safest sensible decision and record the reasons in DECISIONS.md. Every milestone ends
with a thorough review (bugs, security, data-loss risks, deviations from this guide); CI must be green on all three
platforms.

## Coding rules
**General**
- Code, identifiers, comments, commits and documentation: English. The interface is German and English
  (`src/i18n/`).
- Comments explain the *why*, not the *what*. No commented-out code.
- Small files and functions; clear rather than clever.

**TypeScript/React**
- `strict` on, no `any` (use `unknown` and a check instead). Function components and hooks.
- Only `src/core/ipc/` calls `invoke()`. Only `src/features/editor/` imports BlockNote. Only `src/features/canvas/`
  imports Excalidraw (through `import()`).
- No `StrictMode` around the editor (a double mount on one Yjs document).
- No texts in code – everything through `t("key")`. Colours and spacing only through tokens from `src/ui/tokens.ts`.

**Rust**
- No `unwrap()`/`expect()` in the core outside tests (integration tests in `tests/` allow them with
  `#![allow(clippy::unwrap_used, clippy::expect_used)]`); errors with `thiserror`, understandable messages to the UI.
- **Every write to the database goes through the writer thread** (`db::Writer`). Reading uses read connections.
- Migrations are numbered and **immutable** once committed; changes only through a new migration.
- `cargo fmt` and `cargo clippy -- -D warnings` clean; platform-specific code (`#[cfg(unix)]`) takes its imports along.

**Dependencies and licenses**
- The app itself is licensed under GPL-3.0-only; its name and logo are excluded ([TRADEMARKS.md](../TRADEMARKS.md),
  D-143). Dependencies stay under permissive licenses: they are compatible with the GPL and keep other license terms
  possible later, as the contributor license agreement intends ([CLA.md](../CLA.md)).
- Before every new dependency: check the license (allow list D-15) and the maintenance state, and add it to
  `THIRD_PARTY_LICENSES.md`.
- Allowed is any permissive, OSI-approved or equivalent public-domain license (for example MIT, Apache-2.0 with or
  without exceptions, BSD, ISC, Zlib, 0BSD, CC0, Unlicense, Unicode-3.0, MPL-2.0, BSL-1.0; OFL for fonts only); new ones
  are recorded in D-15 and `THIRD_PARTY_LICENSES.md`. Not allowed: copyleft (GPL, LGPL, AGPL, SSPL), commercial or
  unclear licenses → look for an alternative.
- Pin BlockNote, Yjs and Excalidraw to an **exact** version; updates only as a task of their own, with tests.
- Never `@blocknote/xl-*` (GPL) or tldraw (license key). Never patch BlockNote files (MPL-2.0).

## Data safety – not negotiable
- No user data is deleted without an explicit confirmation in the UI; deleting means a trash flag.
- `doc_update` is append-only; rows are removed only by the compaction in the `snapshot` module.
- Files are always written atomically (`atomic::write`), never overwritten in place.
- PRAGMAs are never weakened (`synchronous=FULL`, `fullfsync=ON`, WAL).
- The UI reports “saved” only after Rust confirms; save errors are always visible.
- Every change to the storage path needs a test from the catalogue DS-T… ([TESTING.md](TESTING.md)) or a new one.
- The app opens no network connections (strict CSP), except for features the user switches on explicitly.
- **ENIGMA (passwords, [ENIGMA.md](ENIGMA.md)):** encryption and decryption only in `crates/notiz-core/src/enigma/`, only
  with the reviewed libraries used there – no own schemes. Secrets are never logged and never written to search,
  versions, the database or exports; types holding secrets overwrite themselves when released (`zeroize`) and have no
  `Debug` output that shows them. The UI receives passwords only one at a time, on request.

## Third-party material
- Foreign code, decompiled content, icons, graphics, fonts, UI texts, product names and trademarks never enter this
  project; dependencies come in only as packages under the license policy above.
- Open-source projects serve as inspiration through their public documentation only; no code is copied.
- No analysis of other vendors' sign-in, license checks, copy protection, server APIs or network traffic.
- Own app name and own design, not confusable with other products. Code, UI and documentation name no other note-taking
  products (exception: import functions may name a foreign file format factually).
