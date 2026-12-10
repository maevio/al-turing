# Third-party dependencies and licenses

The complete, generated list of all packages is [THIRD_PARTY_REPORT.md](THIRD_PARTY_REPORT.md)
(`npm run licenses:report`). Every `npm run test:all` checks them: npm through `scripts/check-licenses.mjs`, Rust through
`cargo deny check` (`deny.toml`). The tables below are the deliberate selection of **direct** dependencies.

The app itself is licensed under GPL-3.0-only (D-143, [LICENSE](LICENSE)); its name and logo are excluded
([TRADEMARKS.md](TRADEMARKS.md)). The app shows the license texts of all
shipped packages under *Settings → About* (D-87); standard texts for packages without a license file of their own come
from the SPDX license list (`scripts/licenses/texts/`).

## License policy (D-15)

- **Allowed:** MIT, MIT-0, Apache-2.0 (also `WITH LLVM-exception`), BSD-2-Clause, BSD-3-Clause, ISC, MPL-2.0, Zlib, 0BSD,
  CC0-1.0, Unlicense, Unicode-3.0, Unicode-DFS-2016, BSL-1.0.
- **For fonts only:** SIL OFL 1.1.
- **Further** permissive OSI-approved or public-domain-equivalent licenses are approved after review; every approval is
  recorded in D-15 and in the log below.
- **Not allowed:** copyleft (GPL, LGPL as the only option, AGPL, SSPL, EUPL and similar), commercial licenses, licenses
  requiring a license key, unclear or missing license information.
- **Why permissive only, although the app is under the GPL (D-143):** every allowed license is compatible with
  GPL-3.0 – MPL-2.0 through its section 3.3, since no shipped MPL-2.0 file carries the notice “Incompatible With
  Secondary Licenses”; OFL-1.1 fonts are separate files, which the OFL allows to be bundled with any software. None of
  them stands in the way of licensing the app under other terms later, which the contributor license agreement keeps
  possible ([CLA.md](CLA.md)); copyleft code of others would.

### Approval log

| License | Reason |
|---|---|
| Zlib, CC0-1.0, 0BSD, Unicode-3.0, OFL-1.1 (fonts) | Transitive dependencies of Tauri and React, Excalidraw fonts |
| Unlicense, Apache-2.0 WITH LLVM-exception | `robust-predicates`, `target-lexicon` and others |
| License of the TextMate bundles (permission without conditions, equivalent to public domain) | Grammars for TOML and YAML of the syntax highlighting (D-134) |

## Runtime – frontend (npm)

| Package | Version | License | Purpose | Milestone |
|---|---|---|---|---|
| react, react-dom | 19.3.x | MIT | UI framework | M0 |
| @tauri-apps/api | 2.12.x | Apache-2.0 OR MIT | IPC to Rust | M0 |
| @blocknote/core, @blocknote/react, @blocknote/mantine | 0.56.0 (exact) | **MPL-2.0** | Block editor (never patched) | M3 |
| @tiptap/*, prosemirror-* (indirectly through BlockNote) | 3.32 / 1.25 | MIT | Editor foundation | M3 |
| @mantine/core, @mantine/hooks | 9.x | MIT | UI components | M0 |
| yjs | 13.6.x (exact) | MIT | CRDT | M1/M2 |
| y-prosemirror, y-protocols | 1.3.7 / 1.0.7 (exact) | MIT | Editor ↔ Yjs (peer dependencies of BlockNote) | M3 |
| prosemirror-state, prosemirror-transform | 1.4.4 / 1.12.4 (exact, the same copies as in BlockNote) | MIT | Undo steps, selection, pasting (M3-6) | M3 |
| prosemirror-view, prosemirror-model | 1.42.8 / 1.25.12 (exact, the same copies as in BlockNote) | MIT | Match highlighting of find in page (M4-5) | M4 |
| lucide-react | 1.62 | ISC | Icons | M0/M2 |
| @tanstack/react-virtual | 3.14 | MIT | Virtualised list in the page tree (BH-BIG-12) | M2 |
| fractional-indexing | 4.x | CC0-1.0 | Sort keys in the page tree | M2 |
| @tauri-apps/plugin-updater | 2.14.x | MIT OR Apache-2.0 | Automatic updates (planned, D-24) | M12 |
| @excalidraw/excalidraw | 0.18.1 (exact) | MIT | Canvas, pen | M8 |
| Excalidraw fonts (Excalifont, Virgil, Nunito, Lilita, Assistant, Cascadia, Liberation) | – | OFL-1.1 (fonts only, approved); Comic Shanns: MIT | Text on the canvas | M8 |
| Space Grotesk (`@fontsource-variable/space-grotesk`) | 5.3.0 (exact) | OFL-1.1 (fonts only, approved) | Title face of the design (D-105), built into the app | M22 |
| IBM Plex Mono (`@fontsource/ibm-plex-mono`, weights 400 and 500) | 5.3.0 (exact) | OFL-1.1 (fonts only, approved) | Monospaced face for code and labels (D-105) | M22 |
| pdfjs-dist (pdf.js) | 6.5.438 (exact) | Apache-2.0 | Reading PDFs and rendering pages as images, loaded only for the import (D-117) | M27 |
| Files of pdf.js: character maps (Adobe), standard fonts (Foxit/PDFium), decoders OpenJPEG, JBIG2 (PDFium), qcms | – | BSD-3-Clause; Foxit BSD-3-Clause; OpenJPEG BSD-2-Clause; JBIG2 BSD-3-Clause and Apache-2.0; qcms MIT | Shipped by the app itself (`pdfjs-assets/`); the Liberation fonts (GPL-2.0 with exceptions) and QuickJS stay out | M27 |
| @shikijs/core, @shikijs/engine-javascript, @shikijs/langs | 4.5.0 (exact) | MIT | Syntax highlighting in code blocks, loaded on demand (D-134); includes `oniguruma-to-es`, `regex`, `hast-util-to-html` (MIT) and others | M33 |
| Grammars in `@shikijs/langs` (34 languages, `src/features/editor/codeHighlighter.ts`) | – | MIT: microsoft/vscode (Batch, C, C#, CSS, Diff, Dockerfile, Go, HTML, INI, Java, JavaScript, JSON, JSX, Lua, Makefile, Markdown, Perl, PHP, PowerShell, Python, Rust, SCSS, Shell, SQL, TSX, TypeScript, XML), fwcd/vscode-kotlin (Kotlin), emilast/vscode-logfile-highlighter (Log), jtbandes/swift-tmlanguage (Swift), hangxingliu/vscode-systemd (systemd); MPL-2.0: hashicorp/syntax (Terraform); license of the TextMate bundles (approved): textmate/toml.tmbundle, textmate/yaml.tmbundle | Colours per language; the About page names every source with its authors and license text (`GRAMMAR_NOTICES` in `scripts/licenses/notices.mjs`) | M33 |
| katex | 0.18.10 (exact) | MIT (including the bundled KaTeX fonts) | Formulas in pages (ED-16), loaded on demand (D-135); the same version `mermaid` already brought, so only one copy | M34 |
| mammoth | 1.13.0 (exact) | BSD-2-Clause | Reading Word documents (.docx) as HTML (D-117); includes `jszip` (MIT or GPL-3.0, MIT chosen), `@xmldom/xmldom` (MIT), `duck` (BSD-2-Clause, metadata corrected) and others | M27 |

## Runtime – Rust (crates.io)

| Crate | Version | License | Purpose |
|---|---|---|---|
| tauri, tauri-build | 2.12.x / 2.7.x | Apache-2.0 OR MIT | App shell |
| tauri-plugin-single-instance, -updater | 2.x | Apache-2.0 OR MIT | Plugins |
| tauri-plugin-dialog (with tauri-plugin-fs as a dependency) | 2.7.3 / 2.5.2 | Apache-2.0 OR MIT | Save dialog for the rescue file – from Rust only, no frontend permissions (M3-8) |
| tauri-plugin-deep-link (with the `deep-link` feature of tauri-plugin-single-instance) | 2.4.10 | Apache-2.0 OR MIT | Deep links `alturing://` (NAV-23, D-107): registering the scheme at installation, passing links to the running app – from Rust only, no frontend permissions |
| tauri-plugin-opener | 2.5.5 | Apache-2.0 OR MIT | Opening links in the system browser – only through the own command `open_external`; the frontend gets no opener permissions (M3-5) |
| rusqlite (features `bundled`, `backup`) | 0.41 | MIT | SQLite access |
| SQLite (through libsqlite3-sys 0.39) | 3.54.1 | Public domain | Database, FTS5 |
| yrs | 0.28 | MIT | CRDT in Rust |
| pulldown-cmark | 0.13 | MIT | Reading Markdown during import |
| chrono, chrono-tz (with phf, phf_shared) | 0.4.45 / 0.10.4 | MIT OR Apache-2.0 (phf: MIT) | Points in time and time zones (IANA database, public domain) for calendar files (M19-5, D-93) |
| rrule (with regex, log) | 0.14.0 | MIT OR Apache-2.0 | Expanding recurrences in calendar files (M19-5) |
| Mapping of Windows time zones → IANA (`crates/notiz-core/src/ics/zones.rs`) | CLDR | Unicode-3.0 | After the “windowsZones” data of the Unicode CLDR, so calendar files from Windows programs are read correctly (M19-5) |
| zip (only the `deflate` feature; with flate2, miniz_oxide, zlib-rs, zopfli, crc32fast, typed-path, nix and others) | 9.1 | MIT (zlib-rs: Zlib, zopfli: Apache-2.0) | Archive for the lossless export (M5-2) |
| image (PNG, JPEG, GIF, WebP only; with zune-jpeg, png, gif, image-webp, moxcms, pxfm, weezl and others) | 0.25 | MIT OR Apache-2.0 (zune-*: also Zlib, moxcms/pxfm: BSD-3-Clause OR Apache-2.0) | Previews of large photos (M6-2, D-66); limits against oversized images are built in |
| arboard (without image support; with objc2 crates on macOS, clipboard-win and error-code on Windows, x11rb on Linux) | 3.7.0 | MIT OR Apache-2.0 (objc2-*: Zlib OR Apache-2.0 OR MIT, clipboard-win/error-code: BSL-1.0) | ENIGMA: putting a password on the clipboard and removing it again without passing through the UI (D-106) |
| serde, serde_json | 1.x | MIT OR Apache-2.0 | Serialisation |
| uuid (feature `v7`) | 1.29 | Apache-2.0 OR MIT | IDs |
| sha2 | 0.11 | MIT OR Apache-2.0 | Hashes for attachments and backups |
| argon2 (with blake2, password-hash, base64ct) | 0.6.0 | MIT OR Apache-2.0 | ENIGMA: key from the master password (Argon2id; M23, D-106) |
| chacha20poly1305 (with chacha20, poly1305, aead, cipher, universal-hash, inout, hybrid-array) | 0.11.0 | Apache-2.0 OR MIT | ENIGMA: authenticated encryption (XChaCha20-Poly1305) |
| getrandom | 0.4.3 | MIT OR Apache-2.0 | ENIGMA: randomness from the operating system for keys, salt, nonces and the generator |
| hmac, sha1 | 0.13.0 / 0.11.0 | MIT OR Apache-2.0 | ENIGMA: one-time codes according to RFC 6238 |
| zeroize (with zeroize_derive) | 1.9.1 | Apache-2.0 OR MIT | ENIGMA: overwriting keys and entries in memory |
| unicode-normalization (with tinyvec) | 0.1.26 | (MIT OR Apache-2.0) AND Unicode-3.0 (tinyvec: Zlib OR Apache-2.0 OR MIT) | ENIGMA: the master password in normal form NFC, so it is the same on every system |
| async-imap (with imap-proto, nom, async-channel, async-compression, stop-token) | 0.12.0 (exact) | MIT OR Apache-2.0 (nom: MIT) | Mail: fetching over IMAP, TLS only (M26, D-115) |
| lettre (SMTP and message building only; with email-encoding, email_address, quoted_printable, httpdate) | 0.11.26 (exact) | MIT (quoted_printable: 0BSD) | Mail: sending over SMTP with TLS, composing mail (M26) |
| rustls, tokio-rustls (ring only; with ring, rustls-webpki, rustls-pki-types, untrusted, subtle) | 0.23 / 0.26 | Apache-2.0 OR ISC OR MIT (ring: Apache-2.0 AND ISC, webpki/untrusted: ISC, subtle: BSD-3-Clause) | Mail: TLS without OpenSSL (M26) |
| rustls-platform-verifier (with security-framework on macOS, schannel on Windows, rustls-native-certs and openssl-probe on Linux) | 0.7.1 | MIT OR Apache-2.0 (schannel: MIT) | Mail: verifying certificates against the system's trust store, read only (M26) |
| mail-parser (with encodify, hashify, simdutf8) | 1.0.1 (exact) | Apache-2.0 OR MIT | Mail: reading mail, character sets, attachments (M26) |
| ammonia (with html5ever, markup5ever, cssparser, string_cache, phf, self_cell and others) | 4.2.5 | MIT OR Apache-2.0 (cssparser: MPL-2.0, self_cell: Apache-2.0 chosen instead of GPL-2.0) | Mail: cleaning the HTML of mail with an allow list (M26) |
| tokio (rt, net, time, io-util only), futures-util, base64 | 1.54 / 0.3 / 0.22 | MIT (base64, futures-util: MIT OR Apache-2.0) | Mail: networking without blocking the UI, images of a mail as data addresses (M26) |
| thiserror | 2.x | MIT OR Apache-2.0 | Error types |
| tracing, tracing-subscriber | 0.1 / 0.3 | MIT | Logging |

## Development (not shipped)

| Package | License | Purpose |
|---|---|---|
| typescript 6, vite 8, @vitejs/plugin-react | Apache-2.0 / MIT | Build |
| @tauri-apps/cli 2.12 | Apache-2.0 OR MIT | Tauri commands |
| @biomejs/biome 2.6 | MIT OR Apache-2.0 | Lint and format |
| vitest 5, happy-dom 21, fast-check 4.10 | MIT | Tests |
| @playwright/test 1.64 | Apache-2.0 | UI tests |
| proptest 1.12, tempfile 3.27 | MIT OR Apache-2.0 | Rust tests |
| rcgen 0.14 (with x509-parser, yasna, pem) | MIT OR Apache-2.0 (pem: MIT) | Test certificates for the local mail test servers (M26) |
| cargo-deny 0.20 | MIT OR Apache-2.0 | License and advisory checks |
| ajv 8.20, ajv-formats 3.0, yaml 2.9 | MIT / MIT / ISC | Validating the CI workflows (D-31) |
| SchemaStore `github-workflow.json` (a file in the repository) | Apache-2.0 | Schema for the workflow validation |
| emojibase-data 18.0.0 (exact) | MIT; names and search words come from the Unicode CLDR (Unicode-3.0) | Source of `src/features/settings/emojiData.json` (`scripts/emoji-data.mjs`, D-136). The package itself is not shipped, but the names written from it are; the About page names both sources with their license texts (`EMOJI_NOTICES` in `scripts/licenses/notices.mjs`). The emoji themselves are drawn by the system font. |

## Excluded

| Package | Reason |
|---|---|
| @blocknote/xl-* (multi-column, PDF, DOCX and ODT export and more) | GPL-3.0 OR PROPRIETARY (commercial): GPL code of others would rule out other license terms for the app (D-143) |
| tldraw | Own license, production use only with a license key |
| Inter font from BlockNote (`@blocknote/core/fonts/inter.css`) | Not needed (system font); avoids an additional font license |
| Excalidraw font “Xiaolai” (CJK, 12 MB) | Size; only if needed |
| Grammars for C++ and Ruby (they bring GLSL without license information), Nginx and Gnuplot (GPL-3.0), Apache, Sass and Elixir (no clear license information) | License (D-15); these languages stay “plain text” (D-134) |

## Automatic checks of all dependencies

`npm run check:licenses` checks every npm package shipped with the app (allow list in `scripts/licenses/policy.mjs`) and
every Rust crate (`cargo deny`, `deny.toml`), before every commit and in CI. `npm run licenses:report` writes the full
list with version and license of every package to THIRD_PARTY_REPORT.md. Packages with a choice of licenses are used
under the permissive one, for example jszip (`MIT OR GPL-3.0-or-later`), self_cell (`Apache-2.0 OR GPL-2.0-only`) and
r-efi (`MIT OR Apache-2.0 OR LGPL-2.1-or-later`). **No package is available only under GPL, LGPL or AGPL.**
