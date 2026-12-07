# Windows

CI checks the project on Windows (lint, frontend build, Rust and TypeScript tests) and builds the installer there
(D-121).

## 0. Just use it: the installer from GitHub Actions (D-121)

In this repository: Actions → “Windows installer” → “Run workflow” (needs write access). After about 20 minutes the
run's page lists a ZIP file under “Artifacts” with `alturing_<version>_x64-setup.exe` (kept for seven days). Unpack and
start it; the installation needs no administrator rights. The installer is not signed yet: at “Windows protected your
PC” choose “More info” → “Run anyway”. A newer installer installs over the old one; the data stays under
`%APPDATA%\de.alturing.desktop`.

Moving notes from another computer: there *Settings → Export and import → Export everything …*, then in the empty app
on the PC *Import export …*. Sync between computers does not exist yet (M15).

## 1. Install the tools (once, PowerShell)

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Rustlang.Rustup -e
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
git config --global core.longpaths true
```

- Node.js must be version 24 or newer (`package.json`, `engines`).
- Tauri needs the C++ build tools on Windows; WebView2 is already installed on Windows 10 and 11.
- Open a new PowerShell afterwards so the new programs are found.
- For `npm run check:licenses` also: `cargo install cargo-deny --locked`.

## 2. Get the project

```powershell
git clone https://github.com/maevio/al-turing.git
cd al-turing
```

Line endings: `.gitattributes` enforces LF; Git for Windows converts nothing, so the format check stays clean.

## 3. Run

```powershell
npm ci
$env:NOTIZ_DATA_DIR = "$PWD\target\dev-data"; npm run tauri dev
```

The first start compiles all Rust crates and takes a few minutes. Only the UI in the browser: `npm run dev`. Building
the installer yourself: `npm run tauri build -- --bundles nsis`, the result lands in `target\release\bundle\nsis\`.
Tests: `npm run test:all`, `npm run lint`, UI tests `npm run e2e:install` (once) and `npm run e2e:web`.

## 4. Machine-specific settings

Paths do not belong in the repository. For the real app during development set `NOTIZ_DATA_DIR`, for example
permanently for your own user:

```powershell
[Environment]::SetEnvironmentVariable("NOTIZ_DATA_DIR", "$HOME\al-turing\target\dev-data", "User")
```

Test data (`target/testdata`) and development data (`target/dev-data`) are not part of the repository; they are created
locally (the test data generator in [TESTING.md](TESTING.md), or by starting the app).
