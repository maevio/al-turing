# Build and distribution

CI, local release builds and the Windows installer are set up (M0-3, M10-1/-2, D-121); signing and automatic updates
are not yet (D-23, D-24). Sections 3 and 4 describe the options for milestone M12.

## 1. Versions

### Scheme (D-139)

Versions follow *Semantic Versioning* 2.0.0 as `MAJOR.MINOR.PATCH`. Which part increases follows from what has been
added since the last version:

| Part | Increases with | Afterwards | Example |
|---|---|---|---|
| MAJOR | The first stable version (1.0.0); later only if a workspace could no longer be taken over automatically – which is not planned | MINOR and PATCH 0 | 1.0.0 |
| MINOR | A **feature set**: new features from one or more milestones, reviewed, with green CI on three platforms | PATCH 0 | 0.3.0 |
| PATCH | Pure fixes: no new feature, no database migration | – | 0.3.1 |

- **Before 1.0 (now)** all versions are pre-releases. Semantic Versioning allows any change before 1.0; still, every
  version takes over the workspaces of all earlier ones automatically (migrations are numbered and immutable,
  [DEVELOPMENT.md](DEVELOPMENT.md)).
- **1.0.0** follows acceptance in daily use (M10-3), the trademark and legal review (M11) and the decision on signing
  (M12). From then on the storage and export formats are a stable promise.
- A feature set is usually complete at the end of a milestone or a group of milestones. Between two versions the
  changes collect in `CHANGELOG.md` under “Unreleased”; the app shows the number of the last version, and development
  builds carry “DEV” beside it.
- The number lives in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json` and `Cargo.toml` (for all crates
  of the workspace, and from there `Cargo.lock`); `scripts/release.mjs` sets it everywhere at once.
- Commit messages follow *Conventional Commits* (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`): a `feat`
  since the last version means MINOR, only `fix` means PATCH.
- A release is a Git tag `vX.Y.Z` on `main`; pushing the tag starts `release.yml`.

### Versions so far (pre-releases, not published)

| Version | Feature set |
|---|---|
| 0.1.0 | First everyday version: pages with blocks, search, versions, backups, export (M0–M9) |
| 0.2.0 | The name al:turing, password manager, calendar, templates, collections, markers, calculator, new look (M10–M25) |
| 0.3.0 | Mail, document import, new interface and customisation, page outline, duplicating, profiles, callouts, syntax highlighting, formulas, status, groups, column totals, list and gallery views, cover images, search operators and filters, search in views, inline dates, new logo (M26–M36-5, M37) |

### Building locally (M10-1)

```
npm run release -- 0.3.0 --dry-run   # only says what would happen
npm run release -- 0.3.0             # new version: commit and tag at the end, local only
npm run release -- --build-only      # build this version again, without a commit
```

The script (`scripts/release.mjs`) sets the version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`
and `Cargo.toml` (and from there `Cargo.lock`), turns “Unreleased” in `CHANGELOG.md` into the section of the version,
runs lint, all tests and the bundle check, and builds the app. On the Mac it then checks the ad-hoc signature and the
version number of the `.app`. It neither starts the app nor pushes anything anywhere. If a step fails, the changed files
stay uncommitted: `git restore .` resets them. Installing: drag `target/release/bundle/macos/alturing.app` into
`/Applications`; at the first start right-click → “Open”.

## 2. GitHub Actions

### `ci.yml` – on every push to `main` and every pull request

| Job | Runner | Steps |
|---|---|---|
| Check | `macos-26-intel` (Intel: the Apple Silicon runners were often unavailable, D-23), `windows-latest`, `ubuntu-22.04` (older glibc → runs on more distributions) | `npm ci`; Biome, `tsc --noEmit` and the workflow schema check; frontend build and the canvas bundle check; `cargo fmt --check` and `cargo clippy -- -D warnings`; Vitest and `cargo test --workspace`; on Linux also the npm license check and `npm audit` |
| UI tests | `ubuntu-22.04` | Playwright with Chromium against the built interface (WebKit runs locally on macOS before every commit) |
| Rust licenses and advisories | `ubuntu-22.04` | `cargo deny check` |

### `windows-build.yml` – the Windows installer on demand (D-121)

Actions → “Windows installer” → “Run workflow” (branch `main`). Builds only the NSIS installer
(`alturing_<version>_x64-setup.exe`) on `windows-latest` and keeps it for seven days as an artifact of the run: download
it from the run's page under “Artifacts” (a ZIP with the `.exe`). Unsigned, no release, no tag. From the command line:
`gh workflow run windows-build.yml`, then `gh run download <run-id>`.

### `release.yml` – on a tag `v*`

Uses the official action `tauri-apps/tauri-action` (MIT/Apache-2.0):

| Platform | Runner | Output |
|---|---|---|
| macOS | `macos-latest` | Universal binary (`--target universal-apple-darwin`): `.dmg` and `.app.tar.gz` (for updates) |
| Windows | `windows-latest` | NSIS installer `.exe` (optionally `.msi`) |
| Linux | `ubuntu-22.04` | `.AppImage`, `.deb`, `.rpm` |

Result: a **draft** GitHub release with all files, unsigned (D-24); macOS gets the ad-hoc signature from
`tauri.conf.json`. No `latest.json`, since there is no updater yet. A release is published by hand after the manual
checklist in [TESTING.md](TESTING.md). Implemented in `.github/workflows/release.yml` (M10-2) and validated against the
workflow schema; it has not run yet.

## 3. Code signing

| Platform | Without a signature | With a signature | Cost |
|---|---|---|---|
| macOS | Gatekeeper warns; the app starts after right-click → “Open”. Ad-hoc signing is enough for testing. | “Developer ID Application” certificate and notarisation → starts without a warning | Apple Developer Program, USD 99 per year |
| Windows | SmartScreen warning “Unknown publisher” | Azure Artifact Signing (formerly “Trusted Signing”) or an OV certificate | About USD 10 per month or EUR 200–400 per year |
| Linux | Common and unproblematic | Optionally a GPG signature of the AppImage | – |

**Recommendation:** without a paid signature at first (ad-hoc on macOS); before wider distribution the Apple Developer
Program → decision in M12-1 (D-24).

GitHub secrets needed (only once signing starts):
- macOS: `APPLE_CERTIFICATE` (Base64 of the .p12), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, for
  notarisation `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH` (an App Store Connect API key).
- Windows: depending on the provider (for Azure: tenant, client ID and secret, and `signCommand` in `tauri.conf.json`).

## 4. Automatic updates

- Plugin: `tauri-plugin-updater` (MIT/Apache-2.0). Update packages are signed with an **own key pair** (free,
  independent of Apple or Windows signing). The app installs only updates with a valid signature.
- Once: `npx tauri signer generate -w <path>/notiz-updater.key` – keep the private key **safe** (password manager and an
  offline copy). Without it no more updates can be shipped.
- The public key goes into `tauri.conf.json` under `plugins.updater.pubkey`; `bundle.createUpdaterArtifacts: true`.
- Secrets: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- Endpoint: a static `latest.json`, for example attached to a GitHub release of this repository. Until M12 updates are
  manual (D-24).
- Flow in the app: checks only if allowed in the settings (default: off, local-first without network); download in the
  background; **before** installing, the write queue is drained and a `pre-update` backup is written; installation at
  the next restart, never in the middle of work.
- Way back: schema migrations only go forward; a downgrade goes through the automatic `pre-migration` backup.

## 5. Local build

```bash
npm ci
npm run tauri build -- --bundles app     # only the .app (faster)
open target/release/bundle/macos/alturing.app
```

## 6. Release checklist

1. `main` is green (all three platforms).
2. Data-safety tests DS-T01 … DS-T19 green; performance values measured on the Mac and noted.
3. A new fixture `fixtures/schema-vN/` created if the schema changed.
4. `CHANGELOG.md` and the version updated, tag set.
5. Download the draft release and go through the manual checklist ([TESTING.md](TESTING.md), section 7).
6. Publish the release; check `latest.json`.
