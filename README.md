<p align="center">
  <img src="assets/brand-hero.png" alt="al:turing – think, organize, create. The glass logo next to a view of the app's start page." width="100%">
</p>

<p align="center">
  <a href="https://github.com/maevio/al-turing/actions/workflows/ci.yml"><img src="https://github.com/maevio/al-turing/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/version-0.3.0-2145c4" alt="Version 0.3.0">
  <img src="https://img.shields.io/badge/platforms-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-555" alt="macOS, Windows and Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-555" alt="License: GPL-3.0-only"></a>
</p>

# al:turing

**A local-first desktop workspace for notes, pages, databases and freehand canvases.** Everything lives in one folder
on your own machine, the app is fast without a network, and it is built around one promise: **it never loses data.**
Every change is durably on disk before the interface says “saved”.

al:turing runs on macOS, Windows and Linux. It is named in honour of Alan Turing ([docs/TURING.md](docs/TURING.md)).

## Features

- **Pages** – a page tree with sections and tabs; a block editor with tables, to-dos, callouts, code with syntax
  highlighting, math, inline dates and media; links and backlinks between pages; templates and a daily note; an
  outline of every page. Very large pages open in a virtualised reader.
- **Canvas** – an infinite surface for pen input, shapes and text containers.
- **Collections** – databases with table, board, list, gallery and calendar views; filters, sorting, grouping, status
  properties, column totals, formulas and cover images; CSV import and export.
- **Find** – full-text search with operators (`title:`, `"…"`, `-word`) and filters, paragraph markers, recently
  edited pages, a calendar of your own and imported events, and a command palette.
- **Data safety** – version history, a trash, automatic backups, an integrity check at start-up and on demand,
  export and import.
- **Password manager** – an encrypted vault (Argon2id, XChaCha20-Poly1305) with a generator and strength check.
- **Mail** – IMAP and SMTP over TLS, with credentials in the vault and an encrypted local cache.
- **Calculator** – expressions, number bases, units, IPv4/IPv6 and subnets.
- **Import** – PDF, Word (`.docx`), web archives (`.mht`), Markdown and `.enex` exports become regular, editable
  pages.
- Light and dark themes, accent colours, profiles, deep links (`alturing://`), English and German.

## Built to keep your data

- **Append-only storage.** Every edit is a CRDT update (Yjs in the UI, yrs in Rust) appended to SQLite in WAL mode with
  `synchronous=FULL` and `fullfsync=ON`. Snapshots compact the log; nothing else ever deletes from it.
- **One writer.** All writes go through a single writer thread with group commits; reads use separate connections.
- **Confirmed saves.** The interface reports “saved” only after the core has confirmed the commit. Storage errors are
  always visible.
- **Crash-tested.** The test suite kills writer processes with `SIGKILL` during writes, snapshots, backups and atomic
  file replacement, and checks that every confirmed change survives and the database passes `integrity_check`.
- **Nothing silently removed.** Deleting moves pages to the trash; permanent deletion always asks first.
- **Offline by default.** A strict content security policy; the app opens no network connections unless a feature that
  needs one (mail) is switched on.

## Architecture

```mermaid
flowchart LR
  UI["<b>UI</b><br/>React 19 · TypeScript · Vite<br/>Mantine · BlockNote · Excalidraw · Yjs"]
  Shell["<b>src-tauri</b><br/>thin command layer"]
  Core["<b>notiz-core</b> (Rust, no Tauri)<br/>storage · CRDT · search · backup<br/>export · import · vault · mail"]
  DB[("SQLite<br/>WAL · FTS5")]
  UI -- "typed IPC commands" --> Shell --> Core --> DB
```

The Rust core is independent of Tauri and fully testable on its own; the shell only maps commands to core calls.
The UI talks to the core through one module (`src/core/ipc`), and an in-memory implementation of the same commands
lets the whole interface run in a browser for development and UI tests. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

| Layer | Technology |
|---|---|
| Shell | Tauri 2 |
| UI | React 19, TypeScript (strict), Vite, Mantine 9, Lucide icons |
| Editor and canvas | BlockNote 0.56, Excalidraw 0.18 (loaded on demand) |
| Collaboration-ready data | Yjs (UI), yrs (Rust) |
| Storage and search | SQLite via rusqlite, FTS5 |
| Quality | Vitest, Playwright, cargo test, proptest, Biome, rustfmt, clippy, cargo-deny |

## Getting started

Requirements: Node.js 24 or newer, the stable Rust toolchain and the
[system dependencies of Tauri 2](https://v2.tauri.app/start/prerequisites/). Windows: [docs/WINDOWS.md](docs/WINDOWS.md).

```bash
npm ci
NOTIZ_DATA_DIR="$PWD/target/dev-data" npm run tauri dev
```

`NOTIZ_DATA_DIR` keeps development data inside the project. To work on the interface only, `npm run dev` starts it in
the browser with the in-memory backend.

| Task | Command |
|---|---|
| Lint (Biome, tsc, rustfmt, clippy) | `npm run lint` |
| Unit tests (TypeScript / Rust) | `npm test` / `npm run test:rust` |
| Everything incl. license and advisory checks | `npm run test:all` |
| UI tests (Chromium and WebKit) | `npm run e2e:install` once, then `npm run e2e:web` |
| Build the app | `npm run tauri build` |

More in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Quality

- 1,200+ TypeScript unit tests and 440+ Rust tests, including property-based tests and the crash tests above.
- Playwright UI tests in Chromium and WebKit; scenarios that only the real webview can prove run against the built app.
- Fixtures of every database schema version; every migration is tested on them and migrations never change once
  released.
- CI on macOS, Windows and Linux for every change; licenses of all dependencies are checked against an allow-list.

Strategy and the catalogue of data-safety tests: [docs/TESTING.md](docs/TESTING.md).

## Repository layout

| Path | Contents |
|---|---|
| `src/` | UI: `app/`, `core/` (IPC, persistence, documents), `features/`, `ui/` (design tokens, theme), `i18n/` |
| `crates/notiz-core/` | Rust core: storage, CRDT, search, backup, export, import, vault, mail – with integration tests |
| `src-tauri/` | Tauri shell; commands only call into the core |
| `e2e/` | Playwright UI tests |
| `fixtures/` | Sample databases per schema version, import samples |
| `scripts/` | License and workflow checks, release build, icon generation, test runners for the real app |
| `docs/` | Architecture, decisions, testing, design and feature documentation |

## Documentation

| Document | Contents |
|---|---|
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Modules, data model, storage, search, sync design |
| [DECISIONS](docs/DECISIONS.md) | Architecture decision records (referenced in code as `D-…`) |
| [ROADMAP](docs/ROADMAP.md) | Milestones and tasks (referenced as `M…`) |
| [REQUIREMENTS](docs/REQUIREMENTS.md) | Functional requirements (referenced as `NAV-…`, `ED-…`, `DB-…`, …) |
| [TESTING](docs/TESTING.md) | Test strategy, data-safety test catalogue, manual checks |
| [DEVELOPMENT](docs/DEVELOPMENT.md) | Developer guide: commands, conventions, data-safety rules |
| [DESIGN](docs/DESIGN.md) | Visual design and design tokens |
| [RELEASE](docs/RELEASE.md), [WINDOWS](docs/WINDOWS.md) | Builds, CI, versioning; Windows setup |
| [ENIGMA](docs/ENIGMA.md), [MAIL](docs/MAIL.md) | Password manager (threat model, cryptography), mail |
| [DATABASES](docs/DATABASES.md), [TEMPLATES](docs/TEMPLATES.md), [MARKERS](docs/MARKERS.md) | Collections, templates, paragraph markers |
| [IMPORT](docs/IMPORT.md), [EXPORT_FORMAT](docs/EXPORT_FORMAT.md) | Importing documents, the export format |
| [SPIKES](docs/SPIKES.md), [RISKS](docs/RISKS.md) | Feasibility measurements, risk register |
| [CHANGELOG](CHANGELOG.md) | Changes per version |
| [CONTRIBUTING](CONTRIBUTING.md), [CLA](CLA.md), [TRADEMARKS](TRADEMARKS.md) | Contributing, contributor license agreement, name and logo |

## Status

al:turing is pre-1.0 and under active development; every version opens the workspaces of all earlier ones. Sync
between your own devices is prepared in the data model (CRDT updates with device and sequence numbers) but not built
yet. See the [roadmap](docs/ROADMAP.md).

## Contributing

Bug reports, ideas and pull requests are welcome. Pull requests require agreeing to the
[Contributor License Agreement](CLA.md); the details are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Copyright (C) 2026 maevio

al:turing is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License,
version 3 only (GPL-3.0-only), as published by the Free Software Foundation. It is distributed in the hope that it will
be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR
PURPOSE. The full text is in [LICENSE](LICENSE).

Third-party components keep their own licenses; they are listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
and in the app under *Settings → About*.

## Trademark

The name al:turing and the logo are not covered by the GPL. Forks and modified versions that are passed on must use a
different name and a different logo; the rules are in [TRADEMARKS.md](TRADEMARKS.md).
