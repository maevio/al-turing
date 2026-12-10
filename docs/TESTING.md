# Test strategy

Goal: every change is covered by automated tests, **especially everything that writes data**. Tests run locally with
one command and in GitHub Actions on macOS, Windows and Linux.

## 1. Test levels

| Level | Tool | What | Where | Runs |
|---|---|---|---|---|
| Rust unit | `cargo test` | Single functions of the core (update log, snapshot, search, atomic write) | `crates/notiz-core/src/**` (`#[cfg(test)]`) | On every commit |
| Rust integration | `cargo test` + `tempfile` | Whole flows on a real SQLite file: crash, backup, migration, corruption | `crates/notiz-core/tests/` | On every commit |
| Property tests | `proptest` | Random sequences of operations → invariants stay true | `crates/notiz-core/tests/prop_*.rs` | On every commit (short), long runs on demand |
| TypeScript unit | Vitest + happy-dom | Persistence queue, page tree logic, sort keys, i18n | `src/**/*.test.ts` | On every commit |
| Components | Vitest + Testing Library | Single UI components (sidebar entry, search list, save status) | `src/**/*.test.tsx` | On every commit |
| UI/end-to-end “web” | Playwright (Chromium + WebKit) | The complete UI in the browser, Rust replaced by an IPC mock | `e2e/web/` | On every commit (Linux) |
| End-to-end “real app” | Playwright over CDP (Windows/WebView2) | The real app with the real Rust core: type, quit, restart, check | `e2e/app/` | On demand (Windows) |
| Self-test mode | Built in (as in prototype S2) | The app plays a scenario and reports JSON | `src/test/selftest.ts` | macOS and before releases |
| Performance | Own benchmarks | Search over 10,000 pages, a page with 2,000 blocks, start time | Tests marked `--ignored`, self-test | Before releases |

### Why two kinds of Playwright tests?
Playwright cannot remote-control the macOS webview (WKWebView). Therefore:
1. **Web mode:** the UI runs with `vite` in the browser; `@tauri-apps/api/mocks` (`mockIPC`) replaces Rust with a small
   in-memory backend in TypeScript (`src/test/fake-backend.ts`). Fast, runs everywhere, tests the interaction.
   `npm run dev` in a normal browser uses the same fake backend automatically (only in development mode, never in the
   production build). Every new Rust command needs a matching counterpart in the fake backend.
   In CI the same tests run against the **built** UI (`E2E_BUILT=1`: a production build with the fake backend as for the
   measurements, `scripts/vite-measure.config.mts`), because small CI runners cannot transform the modules for every test
   in time; there also two browsers in parallel and longer time limits. CI tests only **Chromium**
   (`E2E_BROWSERS=chromium`): WebKit on Linux is a different build (WPE), the slowest there, and the real WebKit runs on
   the Mac before every commit (`npm run e2e:web` tests both locally). To check locally: `E2E_BUILT=1 npm run e2e:web`
   (port 1420 must be free). The built code is faster: tests that keep typing right after an action must wait for a
   visible sign (for example until the formatting toolbar disappears after the selection collapses), otherwise the key
   still hits the old editor state. Playwright's WebKit engine comes close to the macOS webview.
2. **Real app on Windows:** WebView2 is based on Chromium and can be driven with
   `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` through `chromium.connectOverCDP()`. This tests
   the complete path down into the SQLite file – including killing and restarting the process.
3. For macOS (and Linux) there is also the **self-test mode**: the debug build starts with `NOTIZ_SELFTEST=<scenario>`,
   runs a fixed scenario and prints a line `SELFTEST_REPORT {json}` (proven in prototype S2). Scenarios live in
   `src/test/selftest.ts` (`canvas-ui`, `import-ui` (with `NOTIZ_SELFTEST_IMPORT=fixtures/import-synthetic.zip`),
   `ipc-roundtrip`, `attachment-roundtrip`, `large-page`, `search`, `versions`, `backups`, `startup`, `outside-change`,
   `integrity`, `attachment-open`, `attachment-cleanup`, `large-upload`, `collections`, `collection-ui` (UI in the real
   WebKit view); the UI scenarios `crash-write`, `image-previews` and `crash-verify` in `src/test/uiScenarios.ts`) and,
   as far as possible without a UI, also run as Vitest tests against the fake backend. Scenarios start only once the UI
   stands; `SELFTEST_MARK {json}` reports an intermediate state without quitting the app.
   **BH-SAVE-09 in the real app:** `npm run e2e:app:outside` (`scripts/real-app-outside.mjs`) starts the app with the
   self-test `outside-change` and writes into its database with `sqlite3` (another program); the app must notice.
   Replacing the file is checked by `tests/outside_change.rs` with a second process.
   **DS-T06 in the real app:** `npm run e2e:app:integrity` (`scripts/real-app-integrity.mjs`) creates a page and a backup
   with the self-test `backups`, overwrites a page of the database with garbage and restarts: the app must open, find
   the damage in the background, restore the backup, reload and show the notice (self-test `integrity`).
   **ENIGMA in the real app:** `npm run e2e:app:enigma` (`scripts/real-app-enigma.mjs`) has the self-test
   `enigma-roundtrip` create, lock and unlock a vault and change the master password through the real commands, and
   then searches the whole data folder (vault, database, journal, settings) for plain text. The clipboard is not touched.
   Own data folder under `target/enigma/`, port 1420 must be free.
   **DS-T15 in the real app:** `npm run e2e:app` (`scripts/real-app-crash.mjs`) types through the real UI, kills the app
   with `SIGKILL` right after the last character, restarts and compares. Own data folder under `target/ds-t15/`, port
   1420 must be free. Takes about a minute.
   For web tests the fake backend knows the switches `fake.saveFailure`, `fake.lastBackupAt` and `fake.logWrites` in
   `localStorage`.
   Invocation: `NOTIZ_SELFTEST=ipc-roundtrip NOTIZ_DATA_DIR=target/dev-data npm run tauri dev`.

## 2. Data-safety tests (mandatory catalogue)

These tests must **always be green**; a red data-safety test blocks every merge and every release.

| ID | Scenario | Expectation |
|---|---|---|
| DS-T01 | A child process writes updates and is killed at random with `SIGKILL` (50 rounds, `tests/crash.rs`) | Every confirmed change is present; `integrity_check` = ok |
| DS-T02 | Crash during snapshot/compaction (30 hard kills, `tests/crash.rs`) | Either the old or the new state, never mixed; all confirmed updates in the document |
| DS-T03 | Crash during a backup (20 hard kills, `tests/crash.rs`) | An unfinished backup is never listed; all listed backups pass the check |
| DS-T04 | Crash during an atomic file write (25 hard kills with 2 MB files, `tests/crash.rs`) | The file is old or new, never half; temp leftovers are cleaned up |
| DS-T05 | Database full (`PRAGMA max_page_count`, `tests/recovery.rs`) | Error reported as “full”, the failed batch stores nothing, after freeing space it continues (queue in the frontend: DS-T13) |
| DS-T06 | A page of the table `doc_update` overwritten with garbage (`tests/recovery.rs`, `tests/startup_check.rs`, `tests/salvage.rs`, `npm run e2e:app:integrity`, end-to-end `startup-notice.spec.ts`) | Damage detected (at start or shortly after by the background check, D-63), nothing written to the file before, the newest valid backup restored, readable parts of the damaged file taken over and unreadable ones named (D-64), saves in between taken over from the journal and visible, the broken file stays unchanged in `recovered/`, a notice in the UI |
| DS-T07 | Create a backup → restore it (`tests/backup.rs`, `tests/settings_storage.rs`) | Content identical (all documents, all attachments) |
| DS-T08 | Migration from every sample database in `fixtures/` (every earlier schema version; `tests/fixtures_migration.rs`). **Before every new migration** add the database of the version current until then with `UPDATE_FIXTURES=1 cargo test -p notiz-core --test fixtures_migration` | Migration succeeds, content identical, a `pre-migration` backup exists beforehand |
| DS-T09 | A migration fails halfway (artificial error; `migrations.rs`) | Transaction rolled back, old database unchanged |
| DS-T10 | Delete and rebuild the projections (`tests/projection.rs`, search index: `tests/indexer.rs`) | Page list, search results, backlinks identical to before |
| DS-T11 | Property test: three devices, random insertions and deletions, updates shuffled and partly stored twice (`tests/convergence.rs`, long: `PROPTEST_CASES=2000`) | Same final state (CRDT convergence) |
| DS-T12 | Property test: random tree operations on two “devices”, partly offline, then merged (fast-check, 200 cases; `tree.property.test.ts`) | Both devices equal, no cycle, every page visible or in the trash |
| DS-T13 | Frontend: IPC fails 5×, then succeeds (`DocumentQueue.test.ts`) | No update lost, order correct, status shows the error and then “saved” |
| DS-T14 | Frontend: closing the window with waiting updates (`closeGuard.test.ts`) | Closing waits for the confirmation; on a timeout or error a dialog instead of data loss |
| DS-T15 | End-to-end (real app): type text, kill the process hard, restart (`npm run e2e:app`) | The typed text is there (except at most the last unconfirmed input < 50 ms) |
| DS-T16 | Delete a page → trash → restore (`e2e/web/trash.spec.ts`) | Content and position in the tree identical |
| DS-T17 | Restore a version, whole or block by block (`tests/versions.rs`, `restore.test.ts`, `blockRestore.test.ts`, end-to-end `version-history.spec.ts`, self-test `versions`) | The old content is visible, the previous state exists as the version “before restore”; restored blocks at their old place, no duplicate block IDs |
| DS-T18 | Lossless export → re-import (IO-15; `tests/export.rs`, `pageFixture.test.ts`, end-to-end `data-export.spec.ts`) | Text, structure and attachments identical (a byte-identical round trip) |
| DS-T19 | SQLite not writable → emergency journal → restart (`tests/journal.rs`) | All updates taken over, message shown, journal empty afterwards, state without duplicates |
| DS-T20 | Compaction deletes all updates of a document, new updates afterwards (`tests/snapshot.rs`) | New updates get higher numbers than the snapshot and are loaded (migration 0002) |
| DS-T21 | Insert an image (`put_attachment`) → restart the app → load (`tests/workspace.rs`, self-test `attachment-roundtrip`, end-to-end `editor-media.spec.ts`) | Byte-identical (never re-encoded), the same content stored only once, the file durable before the database row, MIME type kept |
| DS-T22 | Saving fails or lands only in the emergency journal (fake backend error mode, `e2e/web/save-status.spec.ts`; `rescue.test.ts`) | Status bar and notice with cause and remedy stay visible until saving works again; afterwards everything is saved; the rescue file contains text and the full state of every open page |
| DS-T23 | Another program writes into the database or replaces the file while the app runs (BH-SAVE-09; `tests/outside_change.rs` with a second process, `npm run e2e:app:outside`, end-to-end `outside-change.spec.ts`) | Outside changes detected and taken over; after a replacement both states merged, own state in `recovered/`, saves in between in the journal – nothing lost |
| DS-T24 | Remove an attachment from a page while a version, backup or the trash holds it, insert it again at the same time (`tests/cleanup.rs`, end-to-end `settings.spec.ts`, self-test `attachment-cleanup`) | Deleted only after 90 days without any use and after a confirmation; anything in use never; an unreadable backup prevents deletion; whatever was inserted again stays or is written anew |
| DS-T25 | Create, rename and trash records; delete and rebuild the projections; a second device changes the title at the same time (`tests/collections.rs`, self-test `collections`) | Document and projection agree after every change; the rebuild yields the same state; concurrent title changes are both kept |
| DS-T26 | Set values of every type, reopen the app; change a property's type back and forth; two devices change text and sets at the same time; delete and rebuild the projections (`tests/record_values.rs`, `typeChange.test.ts`, end-to-end `collection-values.spec.ts`, self-test `collections`) | Every value is kept; a type change does not rewrite the records (byte-identical), a version is written first, and without a version nothing changes; whatever cannot be converted stays as an old value; both entries of two devices stay, also the first ones of a set |
| DS-T27 | Text typed into a cell, row scrolled far away; undo with the focus in the field, then leaving the field (`e2e/web/collection-table.spec.ts`) | The row persists, the typed text is saved when leaving; a value taken back is not written again |
| DS-T28 | Trash a record, restore it, delete it permanently; rebuild afterwards; deleting a record outside the trash (`tests/record_pages.rs`, end-to-end `collection-record.spec.ts`) | Deletion only after a confirmation and only from the trash, otherwise refused; deleted stays deleted also after a rebuild, everything else stays untouched |
| DS-T29 | Save text with formatting and multi-part characters, reopen the app, edit simply, change the type back and forth, another device types at the same time (`tests/record_values.rs`) | Text and formatting stay, a simple change leaves the formatting in place, nothing is lost when merging |
| DS-T30 | Export a workspace with a collection, views, a formatted and a trashed record, import it into an empty workspace, export again (`tests/collection_export.rs`) | All values, titles and flags as before; the second archive is byte-identical; times stay numbers in the frontend |
| DS-T31 | CSV import with unsuitable cells and with a wrong mapping (`tests/collection_export.rs`, `collection/csv.rs`, end-to-end `collection-csv.spec.ts`) | Nothing from the file is lost, unsuitable values stay as text; a wrong mapping creates nothing; undo moves all of them to the trash |
| DS-T32 | Save a canvas, reopen the app, export and import into an empty workspace, search, export as Markdown (`tests/canvas.rs`) | Everything comes back, the archive is byte-identical, deleted elements are neither found nor written out |
| DS-T33 | Binding scene ↔ document (`CanvasBinding.test.ts`): opening, a gesture, closing in the middle of a gesture, a deleted element, random sequences of changes on two devices | Opening writes nothing, a gesture is one change, nothing is lost when closing, both devices show the same |
| DS-T34 | Text containers and images in the canvas document (`tests/canvas.rs`, `containerContent.test.ts`, end-to-end `canvas-containers.spec.ts`): reopening, archive, search, Markdown, restoring a version, copy, clean-up | Text and images come back, the archive is byte-identical, a copy has its own text, an image on the canvas counts as a used attachment |
| DS-T35 | Import with cancellation, error, two runs and existing pages (`tests/import.rs`, end-to-end `import.spec.ts`) | Cancellation and error leave no page behind, existing content stays byte-identical, everything stands below one page with the report, undo only after a confirmation and through the trash |
| DS-T36 | A synthetic Markdown archive with tables, attachments, links, HTML, partial archives, a wrong encoding, deep lists and paths leading out of the archive (`tests/import_markdown.rs`, self-test `import-ui` with the real editor) | Nothing is lost silently: everything arrives or is named in the report; the editor shows every block type, and the text stays in the document after opening |
| DS-T37 | Open a very large page in the reading view, scroll, then edit by clicking (end-to-end `large-page.spec.ts`, D-88) | Reading writes nothing; only typing is saved, and it lands in the clicked block |
| DS-T38 | Link a mention (`linkMention.test.ts`, end-to-end `backlinks.spec.ts`) | Text before and after stays the same, formatting after it stays, only whole words in exactly this spelling; saved and present after reopening |
| DS-T39 | Add a calendar file, delete the original, read it again, remove it (`tests/calendar_sources.rs`, end-to-end `calendar-files.spec.ts`) | The original stays identical in bytes and time; the copy is written atomically (no leftovers); without the original the copy stays; a broken copy does not disturb the other calendars; an ID with “../” is refused, nothing outside the folder is touched |
| DS-T40 | Recently edited across compaction and migration (`tests/recent_edits.rs`, `fixtures_migration.rs`) | The time of the last content change stays the same after compaction; the trash is missing; all old schemas migrate to 0011 |
| DS-T41 | Substring search (`tests/search.rs` `parts_of_words_are_found_after_whole_words`, migration of all old schemas) | Whole words before parts of words, the trash is missing, umlauts and case as before, phrases stay phrases; the index follows changes and deletions |
| DS-T42 | Paragraph markers are not lost (`features/markers/markers.test.ts`, `e2e/web/markers.spec.ts`) | Undo and redo take back setting and ticking off one by one; splitting a page takes the markers along, the old page keeps them for undo; deleting a marker leaves the assignments in place, restoring shows them again; two devices create the default set without duplicates |
| DS-T43 | Markers in the archive (`tests/export.rs` `ds_t43_…`) | Assignments of a page and definitions of the workspace survive export → import, a second export is byte-identical; format 4 |
| DS-T44 | The marker overview as a projection (`tests/markers.rs`) | Only blocks that exist; checklists open and done; open ones first; the trash is missing; follows changes immediately; rebuilding the index brings everything back; the limit reports “more” |
| DS-T45 | Export with unknown content (`tests/export.rs` `a_page_with_content_the_export_does_not_know_…`) | A root that is not a map aborts the export; no (half) file is created |
| DS-T46 | Move to the new app identifier (`tests/app_folder.rs`, M22-2) | The old app folder is copied once, never moved (the old folder stays unchanged bit for bit); the workspace opens in the new one with all pages; stored paths follow; an interrupted move is completed at the next start, even if entries were already copied; a new folder with its own data is never mixed |
| DS-T47 | The indexer never overwrites a newer state (`indexer.rs`, unit test `a_page_changed_after_it_was_read_…`) | If a page was changed after reading, the indexer writes nothing and does not mark it as indexed; the next round reads both changes |
| DS-T48 | ENIGMA: reading the vault and nothing readable on disk (`tests/enigma.rs`) | After locking and unlocking everything is there (password, note, tags, one-time code); no file – vault, earlier states, backup – contains a title, user name, password, address, note or tag; the file size is padded to blocks |
| DS-T49 | ENIGMA: wrong password and damaged file (`tests/enigma.rs`) | A wrong password is reported as such; a flipped bit in content or header, a truncated, empty or foreign file counts as damaged – never as an empty vault; creating never replaces an existing file; a newer format and a too cheap key derivation are refused |
| DS-T50 | ENIGMA: writing fails (`tests/enigma.rs`, Unix only: a read-only folder) | The file stays identical bit for bit, the session does not take the change as saved; leftovers of an interrupted write do no harm; afterwards writing continues normally |
| DS-T51 | ENIGMA: the vault file changed from outside (`tests/enigma.rs`, `enigma/store.rs`) | If another program replaces or removes the file, it is never written over (not even settings); the own state can be saved as a file of its own and opened there |
| DS-T52 | ENIGMA: changing the master password (`tests/enigma.rs`) | A wrong current or too weak new password changes nothing; afterwards only the new one opens; salt, data key, nonces and content are new; the earlier states beside the vault are removed |
| DS-T53 | ENIGMA: entries between vaults and from CSV (`tests/enigma.rs`) | The export is an encrypted copy and opens only with its master password; when merging, the most recently changed entry wins and its old password lands in the history; merging again writes nothing; reading a CSV file twice creates no duplicates |
| DS-T54 | ENIGMA: backup and moving (`tests/enigma.rs`) | Without a vault no folder is created; every state is copied once into the backups (also to the second location) and opens there; after a password change the older copies can be removed, the current one stays; search finds nothing from the vault; when the folder changes, the vault moves along |
| DS-T55 | Templates (`tests/templates.rs`, `templates/copy.test.ts`, `workspace/tree.test.ts`, end-to-end `templates.spec.ts`) | A template is missing from tree, search, backlinks, “recently edited” and the Markdown export, but travels with the lossless archive and comes back as a template; a new page from it has new block IDs, the same formatting and the same markers, the template stays unchanged; permanently deleting a template takes no page with it |
| DS-T56 | Record templates (`tests/record_templates.rs`, `collections/recordTemplates.test.ts`, end-to-end `record-templates.spec.ts`) | A template opens with its values but is missing from view, record list, record links, search, backlinks, calendar and the view's trash, also after rebuilding the projection; a record from it has its values, blocks (new IDs, markers) and replaced placeholders, the template stays unchanged; a copy that wants to change more than blocks is refused and creates nothing; trash and back leaves it a template |
| DS-T57 | Canvas background (`canvas/canvasBackground.test.ts`, `templates/copy.test.ts`, end-to-end `canvas.spec.ts` “CV-07”, `templates.spec.ts` “TPL-08”, `tests/canvas.rs`) | Pattern and spacing live in the canvas document, come back after switching pages and travel with the lossless archive there and back; unknown values count as empty, the spacing stays within limits; changes of two devices to pattern and spacing are both kept; the template copy and restoring a version take it along; it is not an element of the scene |
| DS-T58 | Schedules of templates (`tests/templates.rs`, `workspace/schedules.test.ts`, `templates/scheduleRunner.test.ts`, end-to-end `templates.spec.ts` and `record-templates.spec.ts` “TPL-04”) | A schedule comes back unchanged with export and import; the last completed day never goes back, not even when merging two devices; a day counts as completed only after creating, an already flagged day is not created twice; permanently deleting a template removes its schedule |
| DS-T59 | Mail accounts in the vault (`tests/enigma.rs`, `enigma/model.rs`) | Account and password come back after locking, saving without a password keeps the stored one; a checked draft stores nothing yet; the mail key is created with the first account and stays the same; no file shows password, address or server; a vault without mail stays version 1 |
| DS-T60 | Mail cache (`mail/cache.rs`, `mail/sync.rs`, `tests/mail.rs`) | Nothing readable in `mail.sqlite` and its WAL (subject, sender, content, folder names, drafts); a foreign key sets the file aside instead of deleting it; swapped entries do not open; a new UIDVALIDITY discards only the cached state; drafts stay until sent or deleted |
| DS-T61 | Mail over the network (`tests/mail.rs` with a local IMAP and SMTP test server and an own test root) | Folders (also with UTF-7 names and roles) and mail arrive, a second synchronisation fetches only what changed; flags, moving and permanent deletion reach the server; a wrong password is reported as “login”, a server without STARTTLS and a foreign certificate get no user name; an oversized mail is not fetched; a dropped connection changes nothing in the cache; sending only over TLS, Bcc not in the sent mail but in the copy for “Sent” |
| DS-T62 | Checking the data (`tests/inventory.rs`, end-to-end `settings.spec.ts` “OFF-06 …”): healthy data; an attachment altered; an attachment deleted and a page with an attachment that was never stored; a database page overwritten | Healthy without findings, with number and size of the attachments read; altered and missing attachments with names and the pages that show them; database errors as findings instead of an abort; nothing is changed, not even the altered file |
| DS-T63 | Duplicating a collection (`tests/collection_copy.rs`, units `duplicate.test.ts`, `copyCollection.test.ts`, end-to-end `duplicate.spec.ts` “NAV-14 a collection …”): records with values and icon, one in the trash, a template; copying into a collection in use, into itself, into a page, from a page, into an unknown ID; a record with an unreadable change | Records and template in the order of the originals, with values and icon, the trashed one not; the core reports which copies need their blocks copied; unchanged after rebuilding the projections; everything forbidden refused without creating a document; for the unreadable record nothing created, not even in the projection; the original unchanged |
| DS-T64 | Profiles (`profile.rs`, `profiles.test.ts`, end-to-end `profiles.spec.ts`) | A device without profiles gets one with its existing workspaces, the data stays untouched; after switching back and forth every profile has its workspaces and the one last open; an unknown profile changes nothing; only an inactive profile can be removed, its workspaces appear with the active one, nothing is deleted; unsafe images and colours are refused; the paths of all profiles follow a new app folder |
| DS-T65 | Status property (`tests/record_status.rs`, unit test in `collection/values.rs`, `status.test.ts`, end-to-end `collection-status.spec.ts`) | Status values stay after closing and opening; sorting by phase, empty values last; filters by options and phases, a phase without options matches nothing; select → status → checkbox → status changes no stored value; CSV writes the option's name and reads it back |
| DS-T66 | Page tags (`tests/export.rs`, units `tags.test.ts`, `duplicate.test.ts`, end-to-end `tags.spec.ts`) | Definitions (a deleted one too) and assignments survive export and import byte-identically; names are unique regardless of case; two devices tagging the same page differently keep both tags, the same new name on two devices becomes one tag; renaming applies on every page; deleting only leaves a note and restoring brings the assignments back; duplicates carry the tags, deleting a page for good removes its assignments |
| DS-T67 | Tags in Markdown and the search (`tests/import_markdown.rs`, `tests/search.rs`, units `tags.rs`, `import/front_matter.rs`, `frontMatter.test.ts`, `tagQuery.test.ts`, end-to-end `tags.spec.ts`, `document-import.spec.ts`) | The Markdown export writes the live tags as front matter and its import gives them back; an import uses a tag of the same name in any case and makes the others grey, in the import's one transaction; other fields and the front matter of a table row stay as text, a paragraph between two rules is no front matter; `tag:`, `-tag:` and the tag filter narrow the search (a record by its collection), tags alone list their pages without the trash |
| DS-T68 | Read-only pages (units `tree.test.ts`, `pageLock.test.ts`, `duplicate.test.ts`, end-to-end `read-only.spec.ts`) | Protecting and lifting change no `updatedAt`; while protected, typing, block changes through the editor's API and renaming change nothing, restoring a version and ticking in the marker overview are not offered, and changes from another copy of the document still show; after lifting or opening temporarily the blocks change again, and leaving the page protects it again; a duplicate starts unprotected; a protected canvas shows no pens and no text containers |
| DS-T69 | Archive (units `tree.test.ts`, `searchFilter.test.ts`, `tests/export.rs`, end-to-end `archive.spec.ts`) | Archiving and bringing back delete nothing and change no `updatedAt`; subpages go and come back with the page, a subpage archived before stays archived; positions count only the shown siblings; a page restored from the trash goes back into the archive it came from; the archive's mark survives export and import; tree, favourites, quick open, link menu and search leave archived pages out until the archive is included, and links still open them |
| DS-T70 | Superscript and subscript (units `scriptStyles.test.ts`, `schema.test.ts`, `cleanHtml.test.ts`, `export/markdown.rs`, `import/markdown.rs`, `tests/markdown.rs`, `tests/import_markdown.rs`, end-to-end `editor-text.spec.ts`) | Both styles survive the stored form; pasted and imported `<sup>`, `<sub>` and `vertical-align` keep them; the toolbar never sets both; the Markdown export writes `<sup>` and `<sub>` and its import reads them and `<u>` back as formatting without the HTML notice, a tag left open ending with its block |
| DS-T71 | Relations between records (`tests/record_relations.rs`, `db.rs`, `tests/fixtures_migration.rs`) | Links live only in the owning record's document and survive a restart in the order they were linked; the value before comes back for undo; only records of the target collection are linked, a relation takes only links and other properties none; records in the trash, and a collection in the trash, are left out and come back; a record deleted for good shows nowhere while its link stays in the document; a deleted relation property shows nothing until it is restored; links of two devices made at the same time are both kept; the projection `record_link` is rebuilt from the documents; filters ask whether and whom a record links and leave out what is hidden; writing from the interface keeps links to records it cannot show (in the trash, in a collection in the trash), and the value before names them for undo; writing the reverse property of a two-way relation changes the links in the owning records' documents (also within one collection), keeps owning records the interface cannot show, takes only records of the owning collection, shows and takes nothing while the owning property is deleted, and undo links the owning records again; new links come after those just made, on both sides; the reverse side is not written on a template; a copied record (also as a template) links the same records in the same order; a duplicated collection points links between its records to the copies, drops links to records left in the trash, keeps links into other collections and stays out of their reverse side; CSV and Markdown exports write the titles of linked records; an archive brings links and two-way relations back |
| DS-T72 | Saved searches (`tests/export.rs`, units `savedSearches.test.ts`, `searchFilter.test.ts`, end-to-end `global-search.spec.ts`) | Name, input and filters (a deleted search too) survive export and import byte-identically; names are unique regardless of case, and saving under a name in use replaces that search; renaming and deleting (a flag) merge between two devices; broken or unknown entries count as no filter; a place that is gone, in the trash or below a page there counts as everywhere |

## 3. Performance limits

| Test | Limit | From spike |
|---|---|---|
| Full-text search, 10,000 pages (synthetic) – `cargo test --release -p notiz-core --test search -- --ignored --nocapture` | p95 < 100 ms | S3: ≤ 14 ms; M4-2: 16–21 ms including ranking, path and excerpt; M14-4 with parts of words: whole words 15–19 ms, only parts of words 27–37 ms; database 86 → 125 MB |
| Open a page with 2,000 blocks | < 300 ms | S2: 18 ms loading + rendering; M13-1 real app, first opening: 0.95–1.03 s ✗ (the end-to-end measurement in `large-page.spec.ts` runs in the faster test browsers and only reports in CI) |
| Edit a block with 2,000 blocks | p50 < 16 ms | S2: 7 ms; M13-1 real app: 7–8 ms ✓ |
| Durable commit of an update | p95 < 20 ms | S3: 4.2 ms |
| Cold start until the page tree is visible (10,000 pages) | < 1 s | S1: 0.4 s process |
| Bytes written per keystroke (BH-BIG-05), 2,000 blocks | < 200 bytes and at most 64 bytes more than on a small page (**hard limit**, `large-page.spec.ts`) | M3-9: 20 bytes |
| Save / load a page with 10,000 blocks (real app, self-test `large-page`) | measured and logged | M3-9: 68 ms / 330 ms |

**Measurement of v0.1.0 on a Mac (M5-7, data set *large*: 20,000 pages, 1,002,815 blocks, 20,000 attachments,
database 202 MB; core in release mode, `generate_testdata --measure`):**

| Operation | Measured | Target |
|---|---|---|
| Open the workspace | M5-9: **5.7 ms** (check and clean-up in the background, check done after ~0.6 s); before 0.40 s warm / 1.15 s cold | PF-01 ≤ 1 s until editable ✓ |
| Load the page tree | 0.12–0.14 s | – |
| Full-text search p50 / p95 | 20 / 30 ms (M14-4 with parts of words: 20.7 / 30.5 ms; database 427 → 604 MB; rebuild 35.5 s; first opening after the migration once 8.9 s) | PF-03: first results ≤ 100 ms ✓ |
| Load a page p50 / p95 | 0.2 / 0.2 ms | – |
| Backup (verified) | 1.35 s | – |
| Rebuild the whole search index | 8.2 s (before 89.5 s, one transaction per page) | – |
| Salvage from a damaged file after a restore (worst case: compare all pages) | 5.8 s | – (only after damage) |
| Search for unused attachments (states, versions, 2 backups; in the background, backups afterwards from the cache) | 10.8 s, ≈ 3.5 s per database state | – (daily in the background) |
| UI usable with the page tree (real app, debug build) | M5-9: 0.67–0.73 s, the same as *small* (of which ~0.35 s until the window loads, ~0.33 s JavaScript until the workspace); before 1.11 s first / 0.66 s second start | PF-01 ✓ (warm; a cold start can only be measured after `sudo purge`, so it is part of the acceptance test) |

*Small* (200 pages, 4,968 blocks): opening 4 ms, search p95 8 ms, backup 20 ms.

**Measurement M7-4 on a Mac (BH-BIG-07, data set *large collection*: 100,000 records, 30 properties, database 536 MB;
one range = 100 rows):**

| Operation | Measured | Target |
|---|---|---|
| Core (`generate_testdata sammlung --measure`, release, right after a build, so with little in the system cache) | opening the range 173 ms; sorting by text 80 ms, number 66 ms, date 65 ms, select 68 ms, title 37 ms, multi-select 303 ms; sorting and reading on at 50,000 202 ms; filters 27–77 ms | ≤ 500 ms ✓ |
| Window, optimised Rust core, production build of the UI (`large-collection`) | usable after 0.51–0.63 s; first sort 0.36–0.44 s, further ones 0.08 s; jump far down 0.30 s | ≤ 1 s and ≤ 500 ms ✓ |
| Window, optimised Rust core, UI in development mode | usable after 0.79 s; first sort 0.57 s, further ones 0.17 s | (React checks more in this mode; that is why the scenario reports `ok: false` here) |
| Type change of a property with 90,000 values (sort columns rebuilt in the writer thread, the dialog waits) | 1.3–2.9 s | – (rare) |
| Migration 0007 on this data set (backup before, index rebuilt) | 23 s, once | – |

**Measurement M13-1 on a Mac (BH-BIG-01…03, real app, production build of the UI, optimised Rust core; self-test
`large-page-ui`, three runs; paragraphs with one line of text each, everything expanded):**

| Operation | 2,000 blocks | 10,000 blocks | Target |
|---|---|---|---|
| First screen (click in the page tree until visible) | 0.95–1.03 s | **14.6–15.2 s** | BH-BIG-01: ≤ 300 ms ✗ |
| of which loading from the core / building the Yjs document | 26 ms / 15 ms | 66 ms / 48 ms | – |
| Typing p50 / p95 / maximum (until the next frame) | 7–8 / 10 / 17–34 ms | 19 / 22–24 / 42–49 ms | BH-BIG-02: p95 ≤ 50 ms ✓ |
| Scrolling (2 s, a third of a screen per frame) | 60 frames/s, longest frame 19–38 ms | 59–60 frames/s, longest frame 28–42 ms | BH-BIG-03: ≥ 50 frames/s ✓ |

Result: more than 99 % of the time until the first screen is spent by the editor building all blocks at once (D-19),
and it grows faster than the page (5 times as many blocks, 15 times as long). Typing and scrolling meet the targets, but
typing gets slower with the page size (p50 7 → 19 ms). Blank areas while scrolling (BH-BIG-03) do not occur, because
everything is already built. Consequence for M13-2: building the editor at opening is the problem, not loading and not
saving.

**Measurement M13-3 with the reading view (D-88; same conditions, self-test `large-page-ui`, two runs):**

| Operation | 2,000 blocks (editor as before) | 10,000 blocks (reading view) | Target |
|---|---|---|---|
| First screen | 1.04–1.05 s | **171–191 ms** (before 15 s) | BH-BIG-01: ≤ 300 ms ✓ |
| Scrolling in the reading view | – | 54–56 frames/s, longest frame 33–36 ms, no frame with a gap | BH-BIG-03 ✓ |
| Click into the text until editable | – | 11.5–15.2 s | – (as long as opening took before) |
| Typing p50 / p95 / maximum | 8 / 10–11 / 18–32 ms | 19 / 22 / 45–46 ms | BH-BIG-02 ✓ |
| Scrolling in the editor | 60 frames/s | 60 frames/s | ✓ |

The production build with the self-test exists only for measuring and uses `scripts/vite-measure.config.mts`
(`NODE_ENV=production`, but `import.meta.env.DEV` on, otherwise the self-test does not start). It is served on port
1421, so the development server can keep running on 1420:
`npx vite build -c scripts/vite-measure.config.mts && npx vite preview -c scripts/vite-measure.config.mts --port 1421 --strictPort`,
together with `CARGO_PROFILE_DEV_OPT_LEVEL=3 NOTIZ_DATA_DIR=… NOTIZ_SELFTEST=<scenario> npx tauri dev --config '{"build":{"devUrl":"http://localhost:1421","beforeDevCommand":""}}'`.

The UI tests with very large pages run as Playwright projects of their own (`chromium-large`, `webkit-large`) after all
others, because they keep the machine busy; locally at most three browsers run in parallel (sized for 8 GB of memory).
If a test fails before them, Playwright skips both projects; run them afterwards with
`npm run e2e:web -- --project=chromium-large --project=webkit-large --no-deps`.

The performance requirements PF-01…PF-08 ([REQUIREMENTS.md](REQUIREMENTS.md)) are measured with the *large* data set
(20,000 pages, one million blocks); the test data generator creates both data sets (*small* and *large*). The S3 values
for 10,000 pages scale roughly linearly, and the limits above also apply to *large*.
PF-08 requires that regressions break the build. In CI this applies to measurements that do not depend on the hardware
(bytes written per keystroke BH-BIG-05, number of database accesses at start, bundle size). Time measurements fluctuate
on shared CI runners: there they only warn or check a generous limit (in unit tests ten times the value,
`src/test/timing.ts`; the macOS runner on Intel took more than four times as long as the Mac). Before every release they
run on a Mac as a **hard** limit, and their results are recorded with the release.

## 4. Test data

**Contract frontend ↔ Rust:** `src/features/workspace/fixture.test.ts` creates
`crates/notiz-core/tests/fixtures/workspace-v1.bin` with the real tree code; `tests/projection.rs` reads exactly this
file. Likewise `src/features/editor/pageFixture.test.ts` creates `page-v1.bin` with the real editor schema, and
`tests/indexer.rs` reads it (text extraction for the search). If the format changes, one of the two tests fails.
Recreate with `UPDATE_FIXTURES=1 npx vitest run src/features/workspace/fixture.test.ts`.

- **Data sets** are created by `crates/notiz-core/examples/generate_testdata.rs`, reproducible through a seed, as a data
  folder for `NOTIZ_DATA_DIR` (mixed block types, German words with umlauts, page links, pictures):
  `cargo run -p notiz-core --release --example generate_testdata -- klein target/testdata/klein` for *small*, `gross …`
  for *large*; `--measure` measures opening, index build, search, loading and backup (release); `--measure --existing`
  measures an existing data set. *Large*: 20,000 pages, ~1 million blocks, 20,000 attachments of 10 KB each (the full
  10 GB with `--attachment-bytes 524288`).
  `sammlung target/testdata/sammlung --measure` creates the *large collection* (100,000 records, 30 properties; formulas
  and relations are not generated yet) and measures `query_view`. In the real app,
  `NOTIZ_DATA_DIR=$PWD/target/testdata/sammlung NOTIZ_SELFTEST=large-collection npm run tauri dev` measures opening,
  sorting and scrolling in the window; add `CARGO_PROFILE_DEV_OPT_LEVEL=3` for values close to a release build.
- **Documents for the import** (M27) are created in the test itself, never taken from real exports (D-28):
  `e2e/support/documents.ts` builds a PDF by hand (standard fonts, a picture, two pages with footers), a `.docx` with
  JSZip and an `.enex` file; the unit tests of the readers in `src/features/import/documents/` use synthetic pages and
  archives.
- `fixtures/workspace-schema-vN.sqlite`: one sample database per schema version (DS-T08), created **before** a new
  migration is written. These files are never changed.

## 5. Coverage

`cargo llvm-cov` (Rust) and Vitest coverage: the target is ≥ 80 % of the lines of `notiz-core` and `src/core/`; UI
components have no fixed target (end-to-end tests cover them). The number is a hint, not an end in itself.

## 6. Definition of done (per task)

- [ ] The acceptance criteria of the task in `docs/ROADMAP.md` are met
- [ ] New or adapted tests exist and pass (`npm run test:all`)
- [ ] Lint and formatting are clean (`npm run lint`)
- [ ] No new dependency without a license check (`npm run check:licenses`, `cargo deny check`)
- [ ] Changes to stored data come with a matching DS test
- [ ] The task is ticked in the roadmap, changes users notice are in `CHANGELOG.md`, the commit is created

## 7. Manual checklist before a release (macOS)

The checklist names the English labels of the interface; with German as the interface language the labels differ, the
steps stay the same.

1. New workspace: create 20 pages on 3 levels, move and rename them.
2. Write text with all block types; undo and redo; copy and paste from a browser and from a word processor.
3. Kill the app with “Force Quit” (Activity Monitor) → restart → everything is there.
4. Search (Shift+Cmd+F) for a word with an umlaut, without the umlaut and by prefix; open a result far down in a long
   page → the word is highlighted and visible.
   Inside the page: Cmd+F, Cmd+G / Shift+Cmd+G, a match in a collapsed block → the block expands; Escape → the word is
   selected (the webview must not show a search field of its own).
5. Settings (Cmd+,) → Backups: “Back up now”, “Check”, restore an older state → the previous state is at the top of the
   list → back again. Put the second location on a USB stick → the folder `alturing-Backups` contains the backup and the
   attachments. Change the storage location → the app keeps running at the new place, the old folder is unchanged; pull
   the stick and start with a storage location on it → a message instead of an empty workspace.
6. “Export everything …” → open the ZIP and read `manifest.json` and a page as a sample; start with an empty data folder
   (`NOTIZ_DATA_DIR`), “Import an export …” → all pages, pictures and page links are there.
   “Export everything as Markdown …” → unpack the ZIP and open it in a Markdown program: folders = page tree, page links
   and pictures work.
7. All of the above offline (Wi-Fi off) – no error message, no network request (optionally checked with a network
   monitor).
8. In the editor Cmd+Z / Cmd+Shift+Z (they act on the text, not on something else through the macOS “Edit” menu) and
   Cmd+Option+Shift+V (pastes plain text) – not testable automatically, because real key presses go through the macOS
   menu (D-40, D-43).
9. Close the window and press Cmd+Q with unsaved changes: the app waits or asks (BH-SAVE-06).
10. Cause a save error (for example a read-only data folder) → the notice appears; “Save unsaved changes to a file”
    opens the system dialog and writes the file.
11. Open a link with Cmd+click → confirmation → the default browser opens the page; the app window keeps showing the app.
12. Versions: edit a page, wait 5 minutes → “Saved automatically” in the version history; quit and restart the app → the
    last changes exist as a version; restore an older version → the state before it exists as “Before a restore”.
    “Compare”: changed words highlighted, a deleted block “Removed” → “Bring back” puts it at its old place (readable in
    dark mode too).
13. First start with an empty data folder (`NOTIZ_DATA_DIR`): welcome view; “New workspace …” in the switcher at the top
    left → name, location → an empty workspace with this name; switch back → everything is there; “Open workspace …” on
    a folder without a workspace → message, nothing created.
14. File block (MED-02): drag a PDF from the Finder onto a page → block with name, “PDF” and size; “Open” → Preview shows
    the file (read-only); “Show in folder” → the Finder shows the copy; a `.command` file is not opened, only shown.
15. Pictures (BH-BIG-09): a page with many large photos from a camera or phone – scrolling stays smooth, portrait photos
    stand upright, colours as in the original. Checked automatically with
    `NOTIZ_DATA_DIR=$PWD/target/image-previews NOTIZ_SELFTEST=image-previews npm run tauri dev`.
16. Dragging in the real app (D-68): drag a block by its handle to another place; drag a file and a photo from the Finder
    onto a page (they become a file block and a picture block); drag a file onto the sidebar (nothing happens); drop a
    large file (for example a video over 1 GB) – the app stays usable.
17. Collections (M7-2): “New collection” in the sidebar, create and rename records, put one into the collection's trash
    and bring it back; create, move, delete and restore properties; restart the app → everything is there.
18. Values in collections (M7-3): create one property each of the kinds text, number, select, multi-select, date and
    checkbox and fill them in the table; for “Date” check that the date and time fields of the real app work (the
    automatic tests run in a browser); create an option by typing; show a number as euros; change text → number (read
    the preview) and back → all values as before; restart the app → everything is there.
19. Table (M7-4): `cargo run -p notiz-core --release --example generate_testdata -- sammlung target/testdata/sammlung`,
    then `NOTIZ_DATA_DIR=$PWD/target/testdata/sammlung npm run tauri dev`: the table opens quickly and scrolls smoothly;
    a click on a column header sorts; drag a column's width at its edge; change a value, Cmd+Z and Cmd+Shift+Z; when
    scrolling sideways the title stays in place.
20. Board (M7-5) in the real app: create a property of the kind “Select”, switch to “Board”, create columns and cards;
    drag cards with the mouse into another column and within a column (the automatic tests run in a browser; D-68);
    Cmd+Z takes back value and position together; Option+arrow keys on a card; restart the app → everything is there.
21. Views (M7-6): create and rename a second view; set a filter of each kind (also “today” for a date); sort by two
    columns (Shift-click); hide and show columns; move a row by its handle; delete a property that has a filter → the
    filter has no effect, restore the property → it works again.
22. Record as a page (M7-7): “open” in the table → side panel with values and blocks; select text in a text value,
    Cmd+B; “Open as full page”; restart the app → the page is open again; type `[[` in a page and link the record;
    search for a word from its blocks; move it to the trash and restore it from the main trash.
23. CSV and export (M7-8): save a table from a spreadsheet program as CSV and import it (read the preview, map the
    columns); export the view as CSV and open it in the spreadsheet program (umlauts correct?); Settings → export and
    Markdown export with a collection; import the archive into an empty workspace → collection, views and records are
    there.
24. Canvas (M8-4): “New canvas”; draw with the pen tool, drag a rectangle, move it; Cmd+Z and redo; open another page and
    come back; trackpad zoom and two-finger panning; “Show everything” and “100%”; save a version, keep drawing, restore
    the version; restart the app → everything is there; type text on the canvas and find it in the search.
25. Text containers and media (M8-5): click on an empty area and type; a list and a heading in the container; Escape;
    double-click to continue writing; move the container and drag it narrower; leave an empty container → it is gone;
    slash menu at 50 % zoom (menu at the right place?); drag pictures and a PDF from the Finder onto the canvas (D-68);
    insert a picture through the tool; insert a photo, restart the app → still there; search for a word from a container.
26. Pen (M8-6): draw with a real pen or tablet if available (does the stroke get wider with pressure?), otherwise with
    mouse and trackpad; judge the delay while drawing (BH-INK-01); switch pens and adjust one, restart the app → still
    the same; drag the eraser over strokes and over the edge of a container; lasso around some strokes, move, scale,
    delete, Cmd+Z once each.
27. Canvas in the built program and in dark mode (M8): `npm run tauri build -- --bundles app`, open the app; text on the
    canvas in the right font? Picture visible? Dark mode: text in containers and strokes readable?
28. Import (M9): choose a sample export of your own (D-28) in the settings under “Export and import”; keep writing
    meanwhile; try cancelling; afterwards “Open”: read the report, compare samples of pages, pictures and tables; drag a
    page out; “Undo this import”, restore from the trash.
29. About (M11-2): Settings → “About”: the version is right, the list loads in the built app, a search for “BlockNote”
    shows MPL-2.0 with the source address.
30. Very large page (M13-3, D-88): paste a long text with more than 2,000 lines into a page, restart the app, open the
    page → readable at once, with the notice at the top? Does it look as usual (lists, links, page links, pictures)?
    Scroll fast; then click into a line → “Getting the page ready for editing …”, after a few seconds the cursor stands
    at that place; Cmd+F in a freshly opened large page.
31. Backlinks (M14-1): link from one page to another with `[[`; open the other page → at the bottom “Links to this page”
    with the line; click → cursor there. Write the title of a page somewhere without a link → “Mentioned without a
    link”, “Link” → it becomes a link.
32. Favorites (M14-2): pin a page with the star, a second one with Cmd+Shift+D, a third one through the menu in the tree;
    change the order by dragging and with Option+arrow; restart the app → still the same; move a pinned page to the
    trash and back.
33. Appearance (D-105): look at light and dark (switch the system setting) – grid, header at the selected row, band on
    the start page, title font, readability of all texts, menus and dialogs, the app icon in the Dock; does the overall
    direction work?
34. Sidebar (M18-2): workspace chip, “Search” and “New page” in the quick access (shortcuts right?), collapse “Favorites”
    and “Pages”, restart the app → still collapsed.
35. Calendar (M19-2): “Calendar” in the sidebar (the tile shows today's day); create a “New event” with a time and an
    all-day one across several days; look at month, week and list in light and dark; drag an event to another day, move
    one with Option+arrow, Cmd+Z; click an event → page with time and place, write notes there; a date property with a
    value in a collection of your own → appears in the calendar, hide it in the legend; restart the app → everything
    still there.
36. Calendar in collections (M19-3): in a collection with a date “New view” → “New calendar”; entries appear on the right
    day, drag one to another day, Cmd+Z; a double-click on a day creates an entry; week; set a filter → only matching
    entries. On the page of an event switch “all day” on and off. Link to an event with `[[` on a page → the event's page
    shows the backlink.
37. Upcoming (M19-4): create an all-day event today and one tomorrow → in the sidebar under “Upcoming” at “Today” and
    “Tomorrow”; hide it in the calendar's legend → it disappears there too; click the event, move it to the trash → gone
    at once; leave the app open overnight → the next morning “Today” is right.
38. Start page (M18-3): without an open page the start page appears with a greeting for the time of day and the date;
    “Start page” in the sidebar; the cards “Upcoming”, “Recently used” and “Favorites” are right; a click opens the page,
    “Back” leads to the start page; look at light and dark; restart the app with the start page open → the start page is
    there again.
39. Calendar files (M19-5): export one ICS file each from Apple Calendar (File → Export), Outlook or Google Calendar and
    read it with “Add calendar file”; are events, times (also with a repetition across the change to daylight saving
    time) and all-day events right? A click shows details; “Read again” after a change to the original; “Remove …” –
    the original stays.
40. Areas (M20): “New area” next to “Pages” – name, colour, icon; drag pages into it; “Make it an area …” on an existing
    top-level page; hide an area and find it again through “… hidden – show”; “Dissolve area”; move an area with
    subpages to the trash and back; look at light and dark.
41. Tabs (M21): Cmd+click and middle-click on a page in the tree open a new tab; back and forward per tab; Ctrl+Tab
    switches; **Cmd+W closes only the tab, not the window**; Cmd+T opens a tab with the quick switcher; drag tabs;
    restart the app → the tabs are back.
42. Recently used (M14-3): open some pages and write something in one; under “Recently used” switch between “Visited”
    and “Edited”; Cmd+O without input shows the recently visited pages; restart the app → the lists are still there.
43. Link toolbar after the dialog: set a link in a page, call up “Open link?” with Cmd+click and cancel, then hover the
    link with the mouse → does the small toolbar with “Open in browser” appear every time? (In the automatic WebKit tests
    it occasionally stayed away under load.)
44. Search for parts of words (M14-4): create a page “Notebook”, search for “book” with Shift+Cmd+F → it appears after
    the pages with the whole word, “book” highlighted (German compound words such as “Besprechungsnotizen” and “notiz”
    work the same way); first start after the update with a large workspace: how long does it take?
45. Paragraph markers (M14-6): press Cmd+J in a paragraph and a digit right after → the marker appears before the text,
    the digit does not land in the text; several markers on one paragraph; tick off “To do” by clicking and with
    Cmd+Enter; Cmd+Z takes it back; “Manage markers …”: rename, create markers of your own, delete and restore; restart
    the app → everything still there; look at light and dark; with VoiceOver: are the symbols read out?
46. Marker overview (M14-7): open “Markers” in the sidebar → to-dos from checklists and marked paragraphs of all pages;
    group by page and by date; tick off a to-do (it disappears and comes back with “Show done”) and look at it in the
    page; a click on the text jumps to the paragraph; Shift+Cmd+F, type “#important”; look at the Markdown export
    (` #important` at the end of the line); first start after the update with a large workspace: how long does the index
    work in the background?
47. ENIGMA setup (M23): “Password manager” in the sidebar → create a vault with a master password (a weak one is
    refused), save an entry with “Generate password”, lock, unlock with a wrong and with the right password. In the
    Finder, `enigma/vault.enigma` lies in the workspace folder; in a text editor nothing in it is readable except the
    header.
48. ENIGMA clipboard: “Copy password” → pasting in another program works; after the configured time (default 30 s) the
    clipboard is empty; if something else was copied meanwhile, it stays. Quit the app with a copied password → the
    clipboard is empty. The password does not show up in the history of a clipboard manager (if one is installed).
49. ENIGMA locking: leave the vault unlocked and wait (lock time in the vault's settings set to 1 minute) → it locks by
    itself; switch to another area → locked; close the lid and open it after more than a minute → locked.
50. ENIGMA one-time codes: store a secret with an entry (for example from the two-factor setup of an account) → the code
    matches the one of an authenticator app and changes every 30 seconds.
51. ENIGMA import and export: export passwords from a browser as CSV and import them (a warning appears first; delete
    the CSV file afterwards); “Export an encrypted copy …” and read the copy into a second workspace with “Import another
    vault …”.
52. ENIGMA backup: “Back up now” in the settings → `backups/enigma/` contains a copy of the vault (and so does the second
    location, if set); change the master password with “Delete older backups of the vault” → only the current state is
    left there.
53. Deep links (M19-8): “Copy link” in the page tree → paste the link into a note of another app (for example Reminders
    or Calendar) and click it → al:turing opens exactly this page (also if the app was closed before). “Copy link to
    paragraph” in the block menu → the link jumps to the paragraph. Delete the paragraph → the same link opens the page
    with a notice. With two workspaces: a link from the other one → the question “Switch there?”.
54. Templates (M16-2): “Save as template” in the page tree for a page with a heading, checklist, picture and marker;
    “Page from template …” in the sidebar → a new page with everything; change the new page → the template stays (open it
    through “All templates”, band at the top); the same with a canvas with a stroke and a text container; move the
    template to the trash and back; the search does not find the template's text; restart the app → templates still
    there. Placeholders (M16-3): template “Meeting {{date}}” with “Week {{week}}, {{time}}” in the text → the new page
    carries date, calendar week and time; the same with the other interface language.
55. Daily note (M16-4): ⇧⌘J in the middle of writing → area “Journal” at the top of the tree with today's note (weekday
    and date as the title); ⇧⌘J again and “Today's note” → the same note; choose a template for daily notes in the
    template overview, move today's note to the trash, ⇧⌘J → a new note from the template; rename and move the journal →
    new notes keep landing there; open the app the next day → a new note at the top of the journal.
56. Record templates (M16-5): in a collection with a text, a date and a select property create a template
    “Bug {{date}}” with values, checklist and marker through “Templates” → band at the top, the table does not show it;
    choose it as the default → “New record” in table and board and a double-click in the calendar create records with
    values, content and today's date; change the template → existing records stay; “Save as template” on a record; move
    the template to the trash (the trash dialog shows “Template”) → “New record” is empty; bring it back → records come
    from the template again; the search does not find the template's text; restart the app → templates still there.
57. Starter templates (M16-6): “Add starter template” in the template overview → “Meeting” → template
    “Meeting {{date}}” with headings, a numbered list and a checklist; “Create page from it” → title with today's date,
    a line with weekday, date and time; add the other three starter templates and create a page from each; switch the
    interface language → new starter templates come in the new language, the ones already added keep theirs.
58. Canvas background (M16-7): on a canvas “Canvas background” → try squared, ruled, dotted and the three spacings, in
    the light and the dark theme; pan and zoom with trackpad and pen → the pattern moves with the strokes, fully zoomed
    out it gets thinner instead of grey; lasso and eraser over the pattern → nothing is caught; save as template → a new
    canvas from it has the same background; restart the app → still there.
59. Content button (M16-8): a template with `{{date}}` and a marked paragraph; on a page “/” → “Content button” →
    choose label and template → a click inserts the content below, with today's date and the marker; ⌘Z takes back
    exactly one click; move the template to the trash → a click shows the notice; restart the app → button and inserted
    content still there; look at the dark theme.
60. Scheduled creation (M16-9): page template “Schedule …” → daily below a page → a page with today's date appears at
    once, together with a notice; quit the app and start it again the next day (or leave it open overnight) → the new
    day's page appears at the top; a record template weekly → a record in the table; move the template to the trash and
    back → no catching up for the time in the trash; remove the schedule → nothing is created any more.
61. Calculator (M24): “Calculator” in the quick access → `(12.5 + 7) × 3` shows 58.5, Enter puts it into the history;
    keypad with mouse and keyboard; enter something in each tab, “Copy” → pasting in another app works; drag the window
    narrow → results wrap cleanly; look at the dark theme; restart the app → the tab chosen last.
62. Theme and version (M25): button at the bottom right → dark theme, the window's title bar too; quit and start the app
    → no white flash, the theme stays; ⇧⌘L in the editor switches back; Settings → Appearance → “Match system” and
    switch the system → the app follows. At the bottom centre “al:turing <version>” without “Dev”; click → card with
    release, build day and system; “Copy details” → paste in another app.
63. Mail (M26): unlock the password manager → Mail → “Add account” with an account of your own (app password) → the
    check runs, folders and inbox appear; open an HTML mail → its links are listed below the mail, a click in the text
    of the mail loads nothing, a click in the list asks with the full address and opens the browser; “New mail” to
    yourself with an attachment → it arrives and lies in “Sent”; reply → “Re:” and a quote; open an attachment (PDF); an
    attached program can only be saved; delete a mail → trash; wait for the idle lock → the mails disappear; an
    Outlook.com address → a notice about OAuth.
64. Bringing documents in (M27, [IMPORT.md](IMPORT.md)): new page → “Import PDF or document” → a real multi-page PDF
    with headings, lists, a table and pictures → the content appears as editable text, headers and footers are left out,
    the original is attached as a file at the end, Cmd+Z takes everything out; the same PDF with “Pages as pictures (true
    to the original)”; a scanned PDF → pages as pictures with a notice; a PDF with a password → prompt, a wrong password
    is reported; a `.docx` with pictures; a web page saved from the browser (`.mht` or `.html`); Settings → Export and
    import → “Bring over from other programs …” → an `.enex` file → one page per note below the import page, “Undo this
    import” moves everything to the trash; network monitor: no connection during the import.
65. New interface (M28, D-127): ⌘K or Ctrl+K opens the command palette, also from within the editor; with selected text
    ⌘K still sets a link, likewise on a canvas; ⇧⌘M or Ctrl+Shift+M hides and shows the sidebar; its edge can be dragged,
    a double-click resets the width, width and state stay after a restart; with the sidebar hidden, ⌘N creates a page
    and shows the sidebar again; favorite and versions are on the right in the header; the path leads to the pages
    above; scrollbars and focus ring in light and dark, on Windows the scrollbars of the lists too.
66. Data check (OFF-06, D-128): Settings → Workspace → “Start check” reports healthy data with the number and size of the
    attachments; after altering a file under `attachments/` (in a copy of the workspace) it names the file and the page;
    the window stays usable during the check, saving goes on.
67. Customising (D-129, macOS): Settings → Appearance → accent colour “Teal” → selection, header in the sidebar, links,
    main buttons, focus frames and pressed buttons in the editor in teal, in light and dark; a colour of your own (for
    example a garish yellow) stays readable; restart → the colour stays. Transparency at 100 → the desktop shows through
    behind the sidebar (also after switching light and dark and with an inactive window), the page content stays opaque;
    at 0 → as before, no border and no flash at start. Workspace → icon “Rocket” in “Emerald” → tile at the top left;
    open another workspace and come back → the icon stays.
68. Arranging the sidebar (D-131): drag “Calculator” with the mouse above “Today's note” → a line shows the place, the
    entry stays there afterwards; drag “Favorites” up by its label; right-click “Mail” → hide → notice, the entry is
    gone; right-click → “Customize sidebar …” opens the settings at the list; checkbox “Mail” → back again; restart → the
    order stays; “Restore defaults”. “New page” in the sidebar → the new page is named in the tree.
69. Outline (D-132): a page with four headings (levels 1–3) and a lot of text → in a wide window the list stands to the
    right of the text, indented by level; scroll with the trackpad → the highlight follows, at the end of the page it is
    on the last heading; click an entry → smooth jump, the entry is highlighted; the button “Outline” in the header
    hides the list, restart → it stays hidden; drag the window narrow → the button opens the list as a menu. A large page
    (over 2,000 blocks, reading view) → list and jump likewise.
70. Duplicating a page (D-133): a page with a picture, a table, a marker and two subpages (one of them a canvas) that link
    to each other, plus a link to a paragraph of a subpage → row menu → “Duplicate with subpages” → a copy “… (copy)”
    right below, it opens, the content is complete; links and the paragraph link lead into the copy, the originals are
    unchanged; restart → everything there; ⌘Z in the page tree → copy gone, ⇧⌘Z → back again. Duplicate a page with a
    few hundred subpages → the app stays usable. Duplicate a collection with a board, cards moved by hand, a default
    template and records with content → values, order, content and template in the copy; after ⌘Z, `[[` does not find
    the copied records. Duplicate a collection from a large CSV file (a few thousand rows) → note the duration, the app
    stays usable.
71. Editor (D-134): Settings → Editor → “Serif”, “Larger”, “Wide” → open page, record, large page (reading view) and the
    preview in the version history show the text like that; canvas text stays unchanged; restart → it stays. “Full
    width” → outline only through the button. A word with a typo → red underline (if the system checks spelling); never
    in a code block; “Check spelling” off → no underline any more, not in the search either; on again → back. On Windows
    and Linux the serif font looks like serifs (Georgia or DejaVu Serif). Narrow window with an open page → the
    categories of the settings stand as a row above the content.
72. Interface size (D-134): ⌘+ twice → everything in the window gets larger (125 %), Settings → Appearance shows 125 %;
    editor menus, tooltips, calendar and canvas pointer at the right place; restart → the size stays; ⌘0 → 100 %. On a
    canvas with the focus in the drawing, ⌘+ zooms the drawing, not the window. German keyboard: ⌘+ (without Shift) and
    ⌘− work; Windows and Linux with Ctrl. At 200 % in the smallest window (640 px) everything stays usable (narrow view).
73. Keyboard shortcuts (D-134): Settings → Keyboard shortcuts → all sections there, a search for “bold” → one row;
    command palette → “Show keyboard shortcuts” opens the category. In a page: ⌥⌘1 → heading, ⌥⌘Q → quote (the app stays
    open), ⇧⌘X → strikethrough, ⌘↩ in a checklist → ticked, ⇧⌘↩ → open again, ⌥⇧⌘V pastes plain text. Samples from the
    list (⇧⌘M, ⇧⌘L, ⌘T, ⌘[ and ⌘]) work as stated. Windows with a German keyboard: Alt+Shift+2 → heading 2, Ctrl+Alt+2
    still types “²” and Ctrl+Alt+Q “@”; the overview shows “Ctrl+…”.
74. Notice box (D-134): “/notice” → a box with an icon; type text, Enter → a block in the box, Enter in an empty block →
    outside again. Click the icon → five kinds, “Warning” → another colour and icon, readable in light and dark; restart
    → it stays. A box as the first block of a page: arrow left at the start of the text → the cursor stays in the text,
    typing writes into the box; Backspace → a paragraph with text and child blocks. Drag a block into the box by its
    handle → child block. Markdown export of the page → `> [!WARNING]`; import this file → a warning again. A page with
    over 2,000 blocks and a box → the reading view shows the box; the version comparison names “Notice box (Warning)”.
75. Syntax highlighting (D-134): after the start, “```javascript ” and a line of code → coloured completely at once
    (keyword, string, comment), no noticeable stutter; likewise the first block in Python and PHP. List at the top left
    of the block → choose “Python” → other colours, ⌘Z → JavaScript again. Light and dark: dark area, all colours
    readable. Typing in a block with a few hundred lines stays smooth. A language the list does not know (for example
    “```befunge ”) → the list shows “Plain text”, after a restart still the same, the Markdown export writes
    “```befunge”. Import Markdown with a “```py” block → coloured. Copy code into another program → the text is
    complete, without colours and without the names of the list. Settings → About → search “grammar” → sources of the
    grammars with license text. On Windows and Linux too.
76. Formulas (D-135): “/formula” → “Formula” → the field opens, type `\frac{a}{b}` → the formula appears at once,
    without a network (network off); Esc → cursor back in the text. “Formula in text” in the middle of a sentence → the
    formula stands in the line, typing goes on after it. Restart → both formulas there. A search for “frac” finds the
    page. Markdown export → `$$…$$` and `$…$`, importing the same file → formulas again; “$5 and $10” stays text.
    Readable in light and dark; a large page in the reading view shows the formulas. On Windows and Linux too.
77. Workspace picture (D-136): menu at the top left → “Workspace picture …” → “Own picture …” opens the system's file
    dialog; a large photo (for example 12 MP from a phone, also HEIC on the Mac) → after a short time it appears square
    in the tile, sharp on a Retina screen. Restart → the picture is still there; restore a backup → the picture is there.
    Emoji → search “heart” and “herz” → results; choose an emoji → it appears in colour (macOS, Windows, Linux with Noto
    Color Emoji). Settings → Workspace shows the same choice. Settings → About → search “emoji” → both sources with
    license text.
78. Profiles (D-136): start an existing installation → the menu at the top left shows “My profile” with all previous
    workspaces. “New profile …” with a name and a photo of your own → the app reloads into “My workspace” of the new
    profile; the start page greets with the name; create a page. Back to the first profile → its pages and workspaces as
    before. Restart → the profile active last is open. A profile with a workspace on a USB stick: pull the stick, switch
    → an understandable message, the current profile stays. Settings → Profiles → remove another profile → its
    workspaces appear in the list of the active profile and open.
79. Status property (D-135): collection → property of the kind “Status” → three options in the phases Open, In progress
    and Done. Set values; create an option in “In progress” with “+”; move an option to another phase (the editor stays
    open). Board → grouped by status, columns in the order of the phases, “x of y done” is right; drag a card to “Done”
    → the number rises. Filter “phase is not” Done. Change a checkbox to “Status” and back → nothing is lost. Restart →
    everything there; CSV export → names of the options.
80. Grouping (D-135): data set *large collection* → table → “Group” by a select → the groups appear without stutter,
    “Load more” below a large group; smooth scrolling. Collapse a group, “Hide empty groups”, restart → both still the
    same. “+” on a group → a new record with its value and the title field. Change a value in a cell → the record
    changes its group. Scroll a wide table sideways → the group's name stays on the left. Dark theme → group rows
    readable.
81. Column calculations (D-135): data set *large collection* → table → footer: “Calculate” appears under the mouse → sum
    of a number, count at the title → results without stutter; when scrolling fast the footer stays at the bottom. Set a
    filter → the results follow. Change a value, undo → the result follows. Number as currency → sum as currency.
    Restart → calculations still there. Scroll a wide table sideways, dark theme → the footer is readable.
82. List and gallery (D-135): an existing workspace with pictures in records → after the update “New gallery” → the
    pictures appear without further action. Insert a picture into a record, close the record → the card shows it after
    three seconds at most. Switch the card size and “Show the picture from the content”, restart → still the same. Data
    set *large collection* → gallery: “Load more” without stutter; list: smooth scrolling, group by a select. “New
    record” in list, gallery and calendar → the title can be typed at once. Dark theme → cards and rows readable;
    keyboard: Tab reaches every card, the frame shows the focus.
83. Cover picture (D-135): page → “Add a cover picture” (icon in the bar above the page) → choose a large photo (for
    example 20 MB) → a band across the whole width, without stutter. Drag the picture and move it with the slider,
    restart → the same section. “Choose another picture”, “Remove cover picture”, ⌘Z → back. Drag the window narrow and
    low → the band gets lower, the controls stay reachable. Collection and record (side panel and full page) likewise;
    the gallery shows the cover picture with the chosen section. Duplicate the page and save it as a template → the cover
    picture comes along. Dark theme → controls recognisable on light and dark pictures.
84. Search operators (D-137): data set *large* (20,000 pages) → ⇧⌘F, a frequent word with `-word` → fewer results, no
    stutter while typing. `title:word` (or `titel:word`) → only pages with the word in the title. A phrase in „…“ typed
    with a German keyboard (⌥^ and ⌥2) → the same as with straight quotes. Choose a result → the page opens at the
    searched word, never at the excluded one.
85. Search filters (D-137): data set *large* → open a deeply nested page, ⇧⌘F, a frequent word → “Place” on the page and
    on a page above it → only results below it, without stutter. “Kind”: canvases, and collections (with records).
    “Date range”: changed today, after a change to an old page → it appears; leave the app open past midnight → “today”
    counts from the new day. Record as a full page → “Place” offers its collection. `#name` together with a filter.
    Keyboard: Tab reaches the filters, Escape first closes the choice, then the window.
86. URL, email, phone (D-137): a collection with the three kinds → enter values → button next to the value → the
    confirmation shows `https://…`, `mailto:…` or `tel:+49…` → “Open” opens the browser, the mail program or the app for
    calls (Windows and Linux: the app registered there; if none is, the error appears in the confirmation). Record in the
    side panel → button → Escape closes only the confirmation. Change a text property with mixed values to URL → the
    preview counts the unsuitable values, they stay as old values. Import a CSV with “030 …” numbers → kind phone, the
    leading zero stays. A search for an email address finds the record.
87. Search in the view (D-137): data set *large* → a collection with many records → ⌘F (Windows and Linux: Ctrl+F) →
    cursor in the search field; type two words → only records with both words, no stutter while typing; the footer only
    counts the records found. Hide a column → its text finds nothing any more. Switch between board, list, gallery and
    calendar → the search stays. A new record during the search → opens beside it. Escape clears the field; on another
    device or after a restart → no search is saved.
88. Date in the text (D-137): page → “/tomorrow” and Enter → tomorrow's date in the text, cursor behind it. Click the
    date → “next Friday” and Enter → the day changes; the date picker of the real webview (macOS, Windows, Linux) → day
    taken over, Escape → cursor back in the text. Restart → the date stays. A search for the date (for example
    “24.12.2027”) finds the page. Export to Markdown → “2027-12-24”. Copy into TextEdit or a mail → the date as text;
    paste a date from a web page (`<time>`) → it becomes a date. English interface → “Dec 24, 2027”. Dark theme →
    readable. Reading view of a large page, version comparison and outline show the date.
89. App icons (D-138, D-140): built `.app` → Finder, Dock and Launchpad show the glass logo on the dark blue tile without
    a grey area behind it (macOS 26), with the light and the dark icon appearance; open the DMG → icon of the app and of
    the volume. Windows: the installer (`…-setup.exe`) shows the installer icon (tile with an arrow on a base), the
    desktop shortcut shows the free-standing logo with the desktop showing through around it; taskbar and start menu
    sharp; `uninstall.exe` in the program folder shows the logo. Linux: launcher and window list with the free-standing
    logo.
90. Date format (D-137): Settings → Language and region → date format “ISO 8601”, time “12 hours” → without a restart:
    date in the text, a collection's date field on a card and in a list (with time), modified column, versions, trash,
    backups, calendar (week, list, events from files), mail list and the header of a mail. Apply a template with
    `{{date}}` and `{{time}}` → as chosen. A search for the date in ISO form finds the page with the date. Restart → the
    choice stays. Back to “Like the language” → everything as before. Date input fields in tables write like the system
    (macOS, Windows, Linux).
91. Look after the brand image (D-141): built app in light and dark → at the top left the glass triangle next to “My
    workspace”, sharp on Retina and on a screen at 100 %; the open row as a pill. Start page: date card with the right
    day in the dot grid (week starting on Monday and on Sunday), a click opens the calendar; quick access in a wide and a
    narrow window; “Recently used” → “Edited” shows times, the next day “Yesterday”. Settings → Workspace: logo
    preselected, tile colour greyed out; choose a letter → letter, restart → it stays. Sidebar transparency on macOS with
    the new colours. Windows and Linux.
92. Read-only pages (D-144): a page with text, a checklist, a code block and an image → sidebar menu “Make read-only”
    → typing, pasting text, dragging a file from the file manager onto the page, ⌘Z (Windows and Linux: Ctrl+Z), the
    block handle and the code block's language change nothing; the title cannot be renamed, F2 in the tree does
    nothing. Badge “Read-only” → “Editable for now” → type, ⌘Z undoes it; open another page and come back → protected
    again. Restart → still protected. A canvas: no pens, no text containers, a dropped picture is not added. Command
    palette “Remove read-only” → editable for good. Windows and Linux.
93. Print and PDF (D-144): a page with headings, a checklist, a code block, a formula, a picture and a link to
    another page, the app in dark mode → ⌘P (Windows and Linux: Ctrl+P) → the system's print dialog shows only the
    title and the content, dark on white, with the picture and the formula; “Save as PDF” → the PDF looks the same, a
    long page runs over several pages. A page that is not open: sidebar menu “Print …”. A very large page (data set
    *large*) prints all of its blocks. Cancel the dialog → the app works on as before. Windows and Linux.
94. Archive (D-144): a page with subpages, pinned, with a tag and an open task → sidebar menu “Archive” → it leaves the
    tree, the favourites and the tags overview, “Archive (1)” appears at the foot of the sidebar, ⌘O and `[[` no longer
    offer it, the search finds its text only with “Include the archive”, the marker overview no longer shows its task.
    A link to it opens it with the band “This page is archived”; “Unarchive” → back at its old place with its
    subpages, pinned again. Restart in between → still archived. Archive a collection → its records leave the search
    as well. Windows and Linux.
95. Superscript and subscript (D-144): select text → formatting toolbar → “Superscript” raises it, “Subscript” lowers it
    instead, a second click takes it away; the line keeps its height. Paste a formula with H₂O from a word processor →
    the 2 stays lowered. Export the page as Markdown and import it again → both styles and underline come back. Print
    the page → both show. Windows and Linux.
96. Relations (D-145): collection “Persons” with three records, collection “Projects” → new property “People” of type
    “Relation” to “Persons” → the type cannot be changed, the settings name “Persons”. In a project link two persons
    with the button in the cell, search for the third and link it → chips in that order; a chip opens the person.
    Gallery of the projects → the chips show on the card. Filter “People contains” with part of a name → only that
    project. Move a linked person to the trash → its chip disappears; unlink another person in the same cell; restore
    the person from the trash → its chip is back. Restart in between → links unchanged. Windows and Linux.
97. Two-way relations (D-145): in “Projects” → settings of “People” → “Show there too” → the name offered is
    “Projects” → add → “Persons” has a property “Projects” listing the projects that link each person. Link a project
    to a person there → the project's “People” shows the person; unlink it → gone on both sides; undo → back. A new
    relation “Lead” within “Persons” with the box “Also show in …” and the name “Team” → linking Ben as Anna's lead
    shows Anna in Ben's “Team”. Delete “People” in “Projects” → the column in “Persons” stays empty; restore → filled
    again. Restart in between → links unchanged. Windows and Linux.
98. Copies with relations (D-145): in “Projects” a relation “Before” within the collection; link a project before
    another → duplicate “Projects” → in the copy the chip names the copy (rename it there → the chip follows, the
    original keeps its name); “People” in the copy shows the same persons, and “Persons” lists only the original
    projects. Export the view as CSV → the column names the persons, separated by commas; Markdown export → each
    project page lists them. Archive export and import into an empty workspace → links on both sides. Windows and
    Linux.
99. Windows (D-146), in the installed app: start → no white flash, the window is centred and fits on the screen also
    with 150 % scaling; scroll a long page → thin scroll bar over the text that hides again, light and dark; medium
    text (buttons, labels) a little bolder than regular on Windows 11. F5, Ctrl+R, Ctrl+Shift+R → nothing reloads;
    Ctrl+F on the start page, Ctrl+P without an open page, Ctrl+S, Ctrl+J → no find bar, no print dialog, no save
    dialog, no downloads; right click on an empty area or a button → no menu with Back/Refresh; right click in a text
    field, in page text and on selected text → cut, copy, paste and spelling. Mouse side buttons → back and forward.
    Print a page as PDF → the file is named after the page. Minimize the window, start the app again → the window
    comes back. German keyboard: AltGr+Q types “@”, AltGr+E “€”, AltGr+8 “[” in pages and fields.
100. HTML export (D-147): Settings → Export and import → “Export everything as HTML” → unpack the ZIP and open
     `index.html` in a browser, with the network switched off → the page tree as in the sidebar; a page shows the path
     to the overview at the top and its sub-pages at the end; lists, toggles (open and close), callouts, tables, code,
     images and file links look like in the app, light and dark following the system; page links and the file link work;
     a collection is a table whose titles open the records. In a page's menu “Export as HTML” → only that page with its
     sub-pages. A link with `javascript:` written in a page is plain text in the export. Windows and Linux.
101. Saved searches (D-148): search `kuehlschrank -keller` with filters (kind, place, period, tag, archive) → the
     bookmark button at the end of the field → the name is suggested from the input; Escape closes only the form; save →
     the button says “Saved as …”, the list “Saved searches” appears in the sidebar. Click it → the search opens with
     the input and every filter; the empty dialog lists it (arrow keys, Enter); Cmd/Ctrl+K and its name runs it. Save
     under the same name in other case → “Replace”. Rename (a taken name gives a message) and delete (after a
     confirmation) from the context menu, also with the context-menu key. Move the chosen place to the trash → the
     search runs everywhere. Settings → Sidebar → the entry can be moved and hidden. Export everything and import into
     an empty workspace → the searches are there. Windows and Linux.
102. Custom keyboard shortcuts (D-149): Settings → Keyboard shortcuts → the pencil beside “New page” → the field records
     the next key: Cmd/Ctrl+B is refused and names “Bold”, a plain letter and Cmd/Ctrl+C are refused, Ctrl+Alt with a
     letter on Windows and Linux is refused as AltGr; Cmd/Ctrl+Shift+F names the search, “Apply” → a notice says that
     the search gave up its key; the row says “changed”, the start page, the sidebar and the tooltips show the new key,
     the old one does nothing, the new one makes a page also while typing in the editor. While the dialog records,
     Cmd/Ctrl+W and Cmd/Ctrl+N do nothing; Escape closes the dialog and leaves the settings open. Give “Open the trash”
     a key → it opens the trash from anywhere, also with the command palette open. “Export …” → save dialog with
     `alturing-shortcuts.json`; “Reset all …” → confirmation → defaults; “Import …” the file → a notice with the keys
     taken and left out. Quit and restart → the keys stay. macOS with a German keyboard: Cmd+“+” enlarges the interface
     and does not go forward. Windows and Linux.
