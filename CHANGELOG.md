# Changelog

All notable changes to al:turing (working title before 0.2.0: “Blattwerk”). The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow Semantic Versioning, as described in
[docs/RELEASE.md](docs/RELEASE.md) §1 (D-139).

## [Unreleased]

### Added
- **Custom keyboard shortcuts** (D-149): in the shortcut overview of the settings, the pencil beside a shortcut of the
  window (command palette, search, new page, daily note, print, settings, sidebar, theme, tabs, back and forward,
  favourite) records a new key; commands of the command palette without a key, in the new group “Commands”, can get one.
  Keys that would fire while typing or belong to the system are refused, a fixed shortcut that has the key is named,
  and a key of another changeable shortcut can be taken over. The changes belong to this device: “Export …” and
  “Import …” carry them to another one as a file, and “Reset all” brings back the defaults. Tooltips, the start page,
  the sidebar and the command palette show the keys as they are set.
- **Saved searches** (D-148): the bookmark button at the end of the search field saves the input with its filters under
  a name. The new list “Saved searches” in the sidebar runs a search with one click and renames or deletes it from the
  context menu; the empty search dialog lists them too, and the command palette finds them by name. A place that no
  longer exists counts as everywhere. Saved searches belong to the workspace and travel with its export.
- **HTML export** (D-147): the whole workspace, or a page with its sub-pages, as HTML pages to read in any browser
  without the app – offline or on a web server. A ZIP with one page per file in the folders of the page tree, an
  overview `index.html`, the way back up on every page and the sub-pages at its end; collections as tables of their
  records; images and files in their own folder; light and dark like the system; no scripts. In the settings under
  “Export and import” and in each page's menu.
- **Page tags** (D-144): every page, collection and canvas can carry tags. The tag button above a page adds them, with
  the most used tags suggested first; a row below the title shows them. The new overview “Tags” in the sidebar lists
  every tag with its pages and renames, colours and deletes tags; a deleted tag can be brought back with its
  assignments. Duplicating a page copies its tags. The marker overview has a new symbol so the two are not confused.
- **Tags in search and exchange** (D-144): `tag:Name` narrows the search to pages with that tag and, typed alone, lists
  them; `-tag:Name` leaves them out (typed alone, it lists all other pages), and a new filter “Tag” does the same with a
  click. The Markdown export writes a page's tags as front matter, and the Markdown archive import and the import of
  single `.md` files read them back as tags; other front matter fields stay visible as text. Notes from an `.enex` file
  get their tags as page tags.
- **Read-only pages** (D-144): a page or canvas can be protected against accidental changes from its menu in the
  sidebar or from the command palette. A badge above it shows the protection and opens the page for editing until
  it is left; versions, the cover and the ticks in the marker overview keep to the protection as well.
- **Archive** (D-144): “Archive” in a page's menu in the sidebar or “Archive page” in the command palette takes a page
  and its subpages out of the page tree, the favourites, quick open, the link suggestions and the search without
  deleting anything. Links still lead to an archived page, which says so and brings it back with one click. “Archive
  (n)” at the foot of the sidebar lists the archived pages, and the search filter “Include the archive” finds them.
  Events of an archived collection leave the calendar and the upcoming list.
- **Superscript and subscript** (D-144): two new buttons in the formatting toolbar raise or lower the selected text,
  for formulas, footnote marks and units. Pasted and imported text keeps both, and the Markdown export writes them as
  `<sup>` and `<sub>`, which its import reads back – as it now does with `<u>` for underline.
- **Print and PDF** (D-144): ⌘P (Ctrl+P), “Print …” in a page's menu in the sidebar and “Print page …” in the
  command palette print a page through the system's print dialog, which also saves it as a PDF. The printout shows
  the title and the content, dark on white also in dark mode, without the app's controls.
- **Date format** (D-137): Settings → Language and region offers a date format (`04.12.2027`, `04/12/2027`,
  `12/04/2027`, `2027-12-04` or written out) and a 12- or 24-hour clock for this device. The default, “Like the
  language”, keeps everything as before. The choice applies at once to dates in text, collections, versions, trash,
  backups, calendar, mail and templates, and the search finds a date in ISO form as well as in the local form.
- Settings → About shows the copyright notice; on Windows the file properties of the app show it as well.
- **Relations between records** (D-145): a new property type “Relation” links records of a collection to records of
  another collection, or of the same one. The collection is chosen when the property is added. A cell shows the linked
  records as chips that open them; the button next to them lists the records of the other collection with a search,
  and a click links or unlinks one. Cards, lists and the record page show them too, and filters ask whether a record
  links any and whether their titles contain a text. Links to a record in the trash stay and show again once it is
  restored. A relation can show in the other collection too (two-way): a property there lists the records that link
  each record, and links can be changed from either side. Copies of records keep their links, a duplicated collection
  links the copies of its own records, and CSV and Markdown exports write the titles of the linked records.

### Changed
- **Windows** (D-146): the app uses the system's thin overlay scroll bars, which hide while nothing scrolls, and on
  Windows 11 the variable Segoe UI with all its weights. The window opens centred, fits on the screen also with large
  display scaling and no longer flashes white at start. The side buttons of a mouse go back and forward through the
  opened pages. A printed page or PDF is named after the page.
- **License** (D-143): al:turing is free software under the GNU General Public License, version 3 only (GPL-3.0-only),
  instead of all rights reserved. The name and the logo are not covered by the license (`TRADEMARKS.md`). Pull requests
  are welcome under the contributor license agreement (`CLA.md`). Settings → About, the Windows installers and the DMG
  show the license.
- **Brand look** (D-141): the sidebar shows the glass triangle logo next to the workspace name as long as the workspace
  has no picture of its own (a letter can still be chosen); the open row is a light pill. Slightly rounder shapes and
  cool tones in light mode; the dark colours and the cobalt accent stay. The start page shows a date card, the quick
  access as tiles and cards for recently used pages (with times for edited ones), upcoming events and favorites.
- **App icons** (D-140): the glass “al” logo replaces the previous icon. It stands free on a transparent background on
  Windows and Linux and on a dark blue tile on macOS; the Windows installer has an icon of its own. The artwork lives in
  `assets/`.
- The project documentation is in English; the repository contains a license, a security policy and notes on
  contributing.

### Fixed
- On German, Italian and Spanish keyboards of a Mac, ⌘+ enlarges the interface again; it went forward instead, since “+”
  sits where “]” is on an English keyboard (D-149). ⌃ with a letter no longer runs what ⌘ with that letter runs.
- Escape in a dialog opened from the settings (a profile, a backup, a shortcut) closes only that dialog; the settings
  closed with it.
- Markdown export: a page named like a sibling's file (“Plan.md” beside “Plan”) no longer gives a folder and a file of
  the same name, which could not be unpacked.
- Windows: F5, Ctrl+R and the webview's own right-click menu no longer reload the window, and Ctrl+F, Ctrl+P and other
  browser keys no longer open the webview's find bar, print the whole window or save it as a web page. A second launch
  brings back a minimized window.
- CSV import: postal codes and other numbers with a leading zero (`01067`) stay text and keep their zero.
- Settings → About shows the app's own version immediately; the browser-based development mode showed a placeholder.
- The list of third-party software in About names each package once; six packages were listed twice.
- Search: when the search term is a date, only the date is highlighted in a result.

### Security
- `serde_json` updated to 1.0.157 for RUSTSEC-2026-0649 and RUSTSEC-2026-0650 (skipped validation of embedded raw
  values, possible stack overflow with deeply nested input).
- The SMTP library updated to 0.11.26 for RUSTSEC-2026-0665 to RUSTSEC-2026-0669. Of these, only one concerned the
  app: converting the line endings of a very long mail text took a time that grew with the square of its lines. `serde`
  1.0.230 and `pin-project-lite` 0.2.19 replace versions that were withdrawn from the registry.

## [0.3.0]

### Added
- **Date in text** (D-137): the insert menu adds today's date; typing a day in words after “/” (“tomorrow”,
  “next Friday”, “in 3 days”, “24.12.”, in German or English) offers exactly that day. A click on a date changes it.
  Dates are found by the search, exported to Markdown as `2027-12-24`, stay readable when copied to other programs, and a
  date copied from a web page becomes a date again.
- **Search in a collection view** (D-137): a search field above every view shows only records containing every word in
  the title or a visible text, address or phone column, ignoring case and accents; ⌘F / Ctrl+F focuses it. It applies to
  table, list, gallery, board and calendar and is not saved with the view.
- **URL, email and phone properties** (D-137): a button next to a recognised value opens the browser, the mail program
  or the phone app – always after a confirmation showing the full address. CSV import detects such columns and keeps
  leading zeros; `tel:` links in text and mail open after a confirmation too.
- **Search filters** (D-137): *Place* (the open page and everything below it, or a page above; the collection of a
  record), *Kind* (pages, collections with their records, canvases) and *Date range* (changed or created today, in the
  last 7 or 30 days, in the last year); they also apply to marker searches (`#name`).
- **Search operators** (D-137): `-word` and `-"two words"` exclude pages, `title:word` (also `titel:`) searches titles
  only; phrases may use typographic quotes.
- **Cover pictures** (D-135) for pages, collections and records, with a draggable section; the gallery shows them, and
  duplicates, templates and record copies keep them.
- **List and gallery views** (D-135): a compact row or a card per record; cards show the first picture of the content,
  lists can be grouped.
- **Column calculations** (D-135) below every table: count, filled and empty (also in percent), sum, average, minimum
  and maximum, earliest and latest date, checked, and the share done for a status – over all records of the view.
- **Grouping** (D-135) of tables by select, multi-select, status or checkbox, with counts, collapsing, a “+” per group
  and hidden empty groups; large groups load 50 records at a time.
- **Status property** (D-135) with options in the phases Open, In progress and Done; sorting by phase, phase filters,
  boards grouped by status with progress; a checkbox converts to a status and back without losing anything.
- **Profiles** (D-136): several profiles per device, each with name, picture, colour and its own workspaces. Existing
  installations get one profile with all workspaces; removing a profile deletes nothing.
- **Workspace picture** (D-136): an own picture (cropped square and scaled to 256 × 256) or one of about 1,900 emoji with
  search in German and English, chosen directly from the menu at the top left.
- **Formulas** (D-135): block and inline formulas in LaTeX notation, typeset while typing, offline. Markdown export and
  import use `$$…$$` and `$…$`; the search finds formulas by their source.
- **Syntax highlighting** (D-134) for 34 languages, computed in the app without a network; the language is chosen in the
  block or with “```python ”, unknown languages are kept as “Plain text”.
- **Notice boxes** (D-134) in five kinds (note, tip, important, warning, caution), exported to and imported from Markdown
  alerts (`> [!WARNING]`).
- **Keyboard shortcuts overview** (D-134) in the settings and the command palette, with search; strikethrough with
  ⇧⌘X; ⌘↩ / ⇧⌘↩ tick and untick checklist items; Alt+Shift+0–3 and Alt+Shift+Q on Windows and Linux.
- **Device settings** (D-134): editor font (sans serif, serif, monospace), text size, page width, spell checking,
  interface size from 80 to 200 % (⌘+, ⌘−, ⌘0), and the first day of the week.
- **Duplicating pages** (D-133), also with subpages and for whole collections; links between copied pages lead into the
  copy, and ⌘Z in the page tree removes the whole copy in one step.
- **Page outline** (D-132) next to the text in a wide window, otherwise from a button in the header.
- **Customisable sidebar** (D-131): entries can be moved and hidden; Settings → Sidebar restores the default.
- **Customising** (D-129): 16 accent colours or an own one (adjusted for contrast in light and dark), sidebar
  transparency on macOS, and 144 workspace icons in eight groups.
- **Data check** (D-128): checks the whole database and re-reads every attachment; the report names missing or altered
  files with the pages that show them and repairs nothing by itself.
- **Bringing documents in**: PDFs as editable text and pictures (headers, footers and page numbers left out) or as page
  pictures true to the original; password prompts, scans as pictures, the original optionally attached. Also `.docx`,
  `.html`, `.mht`, Markdown, text and `.enex` note exports. “Bring over from other programs …” explains which export file
  each kind of program needs. Reading opens no connection and never runs scripts.
- **Mail**: own IMAP/SMTP accounts (common providers detected by address), fetching every 5 minutes, reading, searching,
  flags, moving, trash, writing, replying and forwarding with Cc, Bcc, attachments, signature and automatic drafts.
  Connections only encrypted with verified certificates, passwords in the password manager's vault, mails encrypted on
  disk, HTML sanitised and isolated without remote images, links only after a confirmation showing the real address,
  warnings for misleading senders, attached programs can only be saved. Outlook.com and Hotmail need OAuth and are not
  supported yet.

### Changed
- **New interface** (D-127): calmer flat surfaces with fine lines; a sidebar with workspace, search, places, tools,
  upcoming events, favorites and pages that can be hidden (⇧⌘M) and resized; a command palette (⌘K, also ⌘O) for pages,
  commands and full-text search; a header with the page path, favorite and versions; a start page with the most
  important commands, recently used pages, upcoming events and favorites; editor menus in the same style.
- The settings are ordered in categories on the left (D-134); the page text uses the system font.
- **Logo** (D-138): a note sheet with Turing's tape running through it, free-standing on Windows and Linux.
- Calendar, collections, password manager, mail, markers, templates and calculator load their code on first use; the
  JavaScript at start is about 16 % smaller (D-126).
- A view that fails to render shows a notice with “Try again” instead of taking the window down (D-126).
- A failed backup shows as a warning in the status bar with the reason (D-125).
- The new-record panel opens beside table and board when the record does not match the filters or the search.

### Removed
- The spike code from the planning phase; its results remain in [docs/SPIKES.md](docs/SPIKES.md) (D-123).

### Fixed
- The installed app lost widths, spacing and button shapes because the content security policy blocked the interface
  styles (D-122).
- Long page titles wrap instead of being cut off; pasted line breaks become spaces.
- Tabs use the whole width of their bar; the save status stays visible in narrow windows.
- Typing right after opening the command palette or the global search always goes into the search field.
- Formulas with blank lines survive the Markdown round trip; ```` ```math ```` blocks from other programs import as
  formulas.
- Collapsed groups are stored per property; several arrow-key moves of a cover picture are one undo step.
- An open block menu or link toolbar stays open when the editor redraws (for example when switching the theme).
- Code blocks show their colours in the built app; a backtick in a code block's language name no longer breaks the
  Markdown export of the rest of the page.
- ⌘↩ / Ctrl+↩ ticks to-dos in canvas text too.
- A block dropped indented below a picture, file or content button becomes its child block; the Markdown import keeps
  the order when a list item starts with a heading or code block.
- Escape in a link confirmation no longer also closes a record's side panel.

### Security
- Updated after advisories: `cross-spawn` 7.1.2, `dompurify` 3.5.1, `ws` 8.23.1, `url` 2.5.9, `cookie` 0.18.3, the SMTP
  library 0.11.24 (six advisories, among them forged server responses after STARTTLS and SMTP command injection), and
  `lodash-es`, `nanoid` and `katex` below the canvas. `npm audit` runs with the other checks (D-124).

## [0.2.0]

### Added
- **Calculator** in the quick access: evaluates while typing (operator precedence, parentheses, powers, roots,
  trigonometry in degrees or radians, factorial), with keypad, history and `ans`; hexadecimal, binary and octal numbers
  and bit operations. Tabs for number systems (with two's complement bit patterns), IPv4 (network, broadcast, hosts,
  mask, wildcard, class, address kind, reverse DNS), subnetting (equal subnets, VLSM, supernetting, prefix table), IPv6
  (compress and expand, ranges, EUI-64, splitting) and units (data sizes and transfer times).
- **Light and dark theme** switch at the bottom right (⇧⌘L); the window follows the theme without a white flash.
- The app **version** at the bottom centre; a click shows release, build day, system and core version and copies them.
- **Templates** for pages and canvases: save any page as a template, create pages from templates, manage them in a
  template overview. Templates stay out of the page tree, search and Markdown export but are part of backups and the
  lossless export. **Placeholders** `{{date}}`, `{{weekday}}`, `{{time}}`, `{{week}}` and `{{year}}` (also in German).
- **Today's note** (⇧⌘J) in the area “Journal”, empty or from a chosen daily-note template.
- **Record templates** with preset title, values and content; one can be the default for new records.
- **Starter templates** (task list, daily note, meeting, reading list) in the interface language.
- **Canvas backgrounds**: blank, squared, ruled or dotted in three spacings; they pan and zoom with the drawing.
- **Scheduled creation**: templates create pages or records daily, weekly or monthly and catch up missed dates at the
  next start (at most 31 per schedule).
- **Content buttons** that insert the content of a page template with one click.
- **Deep links** `alturing://…` to pages, events and paragraphs; links from another workspace ask before switching.
- **ENIGMA, the password manager**: a vault encrypted with a master password (Argon2id, XChaCha20-Poly1305) in a file of
  its own in the workspace folder, invisible to search, versions and exports; entries with user name, password,
  address, note, tags, favorite, one-time codes (TOTP) and password history; generator, strength meter and checks for
  weak, reused and old passwords; the clipboard is cleared after 30 seconds; automatic locking with growing delays after
  wrong passwords; CSV import, vault import and encrypted export; the vault is part of every backup. A forgotten master
  password cannot be recovered.
- **Markers** for paragraphs (⌘J, digits 1–9) with a default set and own markers; to-dos are ticked by click or ⌘Enter.
  An overview of all markers and open to-dos, `#name` in the search, markers as tags in the Markdown export, and the
  lossless archive (format 4) keeps them.
- **Search for parts of words** (“notiz” finds “Besprechungsnotizen”, after whole-word matches).
- **Recently used** pages (visited or edited), kept across restarts.
- **Tabs** with their own back and forward history (⌘-click, middle-click, ⌘T, ⌘W, Ctrl+Tab), restored after a restart.
- **Areas** that structure the sidebar: top-level pages with colour and icon, which can be hidden on a device.
- **Start page** with today's date, upcoming events, recently used pages and favorites.
- **Calendar**: month, week and a 30-day list; events in an “Events” collection with a page for notes; every collection
  with a date appears as a calendar of its own; dragging and Option+arrow keep time and duration; a calendar view for
  collections; “Upcoming” in the sidebar; read-only ICS calendar files with time zones and repetitions (the original
  file is never changed).
- **Backlinks** with their lines, unlinked mentions with “Link”, and **favorites** in the sidebar.
- **Very large pages** (over 2,000 blocks) open at once in a reading view (10,000 blocks in under 0.2 s instead of 15 s)
  and switch to the editor where the user clicks.
- **Collections**: records with own properties and their own trash; text, number (percent, currency, bar), select and
  multi-select, date (with time and as a range) and checkbox values; type changes with a preview that never lose a
  value; a virtualised table for 100,000 records; boards; several views with filters, multi-level sorting and own
  columns; records as pages with block content, found by the search and linkable with `[[`; CSV import and export;
  collections in both exports; undo and redo across the collection page.
- **Canvases**: free drawing and arranging on an unbounded surface with versions, search and export; text containers with
  blocks, pictures and files; five pressure-sensitive pens, an eraser and a lasso.
- **Import** of Markdown archives with CSV tables, in the background, cancellable, with a report and a single undo.
- Settings → About with the version and the licenses of all bundled third-party software.
- **File attachments** as blocks with “Open” and “Show in folder”; files that could start programs are only shown.
  Large files (also videos over 1 GB) are streamed to storage in chunks. Unused attachments older than 90 days can be
  removed after a confirmation.
- Lazy-loaded pictures and previews for large photos (the original stays unchanged).
- A notice after start when a backup was restored or changes were taken over from the emergency journal; readable parts
  of a damaged file are salvaged after a restore.
- Version history: compare two states side by side and bring back single blocks.

### Changed
- The app is called **al:turing**. The first start copies workspaces, settings, emergency journal and calendar files from
  the previous folder, which stays untouched; new folders are named `alturing` and `alturing-Backups`.
- New look “tape and head” with cobalt and blue-green, a fine grid in the background and a small head marking the
  selected row; titles in Space Grotesk, code in IBM Plex Mono; new app icon.
- Large workspaces open as fast as small ones: the database check runs in the background, and nothing is written until it
  is done.
- The notice “Split page” appears from 5,000 blocks (before 3,000).

### Fixed
- A filtered or sorted collection could briefly show an older state when the search index read the same record; the
  index never writes an older state over a newer one.
- Windows: backups, the safety copy before a restore and saving the own state after an outside change failed with
  “Access denied”; files are now opened for writing before they are flushed.
- Cmd/Ctrl+Z right after opening a page could shorten text on a canvas in the background.

## [0.1.0]

The first version for daily use on a Mac: pages with blocks, search, versions, backups and export – fully local, without
an account and without a network.

### Added
- Page tree of any depth with drag and drop, renaming, and a trash with restore and confirmed permanent deletion.
- Block editor: paragraphs, headings 1–3 (also collapsible), lists, checklists, toggle lists, quotes, code, tables,
  dividers, pictures (stored unchanged), links with a confirmation before opening, and page links (`[[`).
- Insert menu (`/`), block handle with actions, moving and nesting blocks by dragging, pasting from other programs with
  clear rules, undo in sensible steps – also after switching pages.
- Large pages: a notice from 3,000 blocks and “Split page from here”.
- Back and forward, remembered cursor and scroll position per page, the last open page at start.
- Quick switcher (Cmd/Ctrl+O) and global full-text search (Shift+Cmd/Ctrl+F) with excerpt and path; umlauts and their
  transcriptions (ä/ae, ß/ss) count as equal. Search inside a page (Cmd/Ctrl+F).
- Every change is saved immediately and durably (SQLite with full flush); save status, notices, emergency journal,
  rescue file and safe quitting.
- Version history per page: automatic versions, named versions, preview, restore with a backup of the state before.
- Automatic verified backups (hourly by default) with a second location; checking and restoring in the settings; a
  backup before every format migration.
- Detection of outside changes to the database (for example by sync services) with a merge of both states.
- Lossless export as a documented ZIP and import into an empty workspace; Markdown export of everything or of a page with
  its subpages.
- Settings: storage location (with a warning for cloud and network drives), backups, export and import, network and
  privacy.
- Several workspaces, a welcome view at first start, interface in German and English.

### Known limitations
- Tested on macOS only; Windows and Linux builds followed with the CI.
- The app is ad-hoc signed: open it the first time with right-click → Open.
