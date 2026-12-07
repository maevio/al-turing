# Design “Tape and head” (D-105, second version D-127, after the brand image D-141)

How the app looks, how it is operated and why – so that changes fit together. All values live **only** in
`src/ui/tokens.ts`; `src/ui/theme.ts` turns them into CSS variables (`--bw-…`) that switch with light and dark mode, and
gives every control of the component library its defaults once. Components use only these variables, never fixed
colours or spacing ([DEVELOPMENT.md](DEVELOPMENT.md)).

## 1. Image and principles

A computing machine after Turing's idea: a tape of cells that is written on, and a head that shows where you are. Own,
simple shapes – no photos, replicas of historical devices or third-party graphics.

Three principles (D-127):

1. **Content comes first.** The interface is set smaller than the text you read and write; surfaces differ by one tone
   step and a hairline, not by grids or frames; only cards on overviews carry a hint of shadow (D-141).
2. **Colour has a job.** Whatever is under the pointer or selected gets a veil of the text colour. The accent colour is
   reserved for the selection, the head, links and the one primary button; signal for what is “now”.
3. **Everything is two keys away.** The command palette (§8) opens pages, runs commands and hands over to full-text
   search; every shortcut stands beside its command.

| Layer | Token | Effect |
|---|---|---|
| Window behind everything | `backdrop` | Darkest step; visible only where nothing lies on top |
| Control panel (sidebar) | `sidebar` | One step below the page, hairline `border` towards the page |
| Tape (the page, every view) | `paper` | Where reading and writing happen |
| Above it: menus, dialogs, palette | `surface` | One step lighter, hairline and shadow `shadow.pop` |
| Cards on overviews (start page) | `card` | Hairline, `radius.xl` and a hint of shadow `shadow.card` (D-141) |

## 2. Colours

- **Accent** (`accent`, by default **cobalt**, matching the blue glass of the logo) is the ink: links, text selection,
  the primary button, the open row of the sidebar and the head in the outline. `accentSoft` is its light surface for
  selected items in the content (own events, checkable markers).
- **Own accent colour (D-129):** under *Settings → Appearance* one of 16 presets or a custom colour replaces cobalt. It
  is mapped onto the same lightness steps (`src/ui/accentColors.ts`), so every contrast rule still holds; signal,
  warning and error colours stay fixed.
- **Veil** (`--bw-hover`, `--bw-active`): rows, tabs and icon buttons show pointer and selection with a veil of the text
  colour (5–10 %). It works the same on every surface and stays calm.
- **Signal** (`signal`, `signalSoft`), a clear blue-green, shows what is special right now: today, favourites, markers,
  “now”. Only for icons and surfaces, never for running text. Used sparingly.
- **Lines:** `border` separates surfaces, `borderStrong` surrounds what can be touched or written into (fields,
  buttons).
- **No gold, no amber** in the interface.
- Greys are cool, slightly bluish (`coolGray`). Dark means “valve room”: blue-black glass (`nightInk`) in even steps
  instead of neutral grey.
- Every text colour meets WCAG AA (4.5:1) on every surface it stands on; `src/ui/contrast.test.ts` checks this.

## 3. Type

| For | Face | Token |
|---|---|---|
| Interface, running text | System font (San Francisco, Segoe UI, Cantarell …) | `fontFamily` |
| Page titles, headings, titles of views, greeting | **Space Grotesk** (SIL OFL 1.1, built in) | `titleFontFamily` |
| Small labels in capitals, digits, code | **IBM Plex Mono** (SIL OFL 1.1, built in; 400 and 500) | `monoFontFamily` |

Sizes (`fontSize`): `micro` 11 px (labels, shortcuts), `small` 12 px (secondary information), `control` 13 px (buttons,
fields, menus), `ui` 14 px (rows and text of the interface), `body` 16 px (page content), `h3`/`h2`/`h1` 18/22/28 px
(headings and titles of views), `display` 40 px (page titles, greeting). Weights: 400 for text, 500 for selected items
and buttons, 600 for titles.

**Labels in the typewriter face** – small, in capitals, letter-spaced – are the machine's own voice: sections of the
sidebar and of the command palette carry them, nothing else; the cards of the start page have titles in the system font
(D-141). Keyboard shortcuts stay in the system font, because the Mac symbols (⇧⌘) are missing from the typewriter face.

Headings in the text follow the page title at 1.875 / 1.5 / 1.2 em (levels 1–3), identical in editor and reading view.

**Page text by choice (D-134):** *Settings → Editor* offers, per device, the system font (default), a serif face
(`ui-serif`, otherwise Iowan Old Style, Charter, Georgia …) or IBM Plex Mono (`textFonts`) and four sizes
(14/16/18/20 px, `textSizes`). Every face is shown in itself in the picker. Headings stay in Space Grotesk and grow along;
text on canvases stays as it is.

**Interface size (D-134):** *Appearance → Interface size* zooms the whole window in steps from 80 to 200 % (⌘+, ⌘−, ⌘0);
all dimensions grow together, the tokens stay unchanged.

## 4. Window, shapes, motion

- **Window:** on the left the sidebar (§5), beside it from top to bottom the header bar (§6), the tabs (§7), the view and
  the status bar (§14). Only the view scrolls; the bars stay in place. Notices about save problems stand above the header
  bar and do not scroll away.
- **Widths:** pages stay narrow so lines read well (`layout.readingWidth`, 820 px). Overviews – start page, markers,
  calculator, templates, password manager – share one width (`layout.overviewWidth`, 1040 px) and therefore the same left
  edge. Calendar, collections and mail use the full width. The margin left and right is `layout.contentInset`, in narrow
  windows `contentInsetNarrow`. The width of pages can be set per device to “wide” (the width of overviews) or “full
  width” (`pageWidths`, D-134). Beside a page, on the right, stands its **outline** when there is room for it
  (`layout.outlineWidth`, 208 px); the text stays centred as long as both margins are that wide and moves left otherwise.
  In narrower views the button in the header bar opens it as a menu (D-132).
- Corners soft but precise (D-141): `radius.sm` (4 px, small elements), `radius.md` (8 px, inputs, rows, buttons),
  `radius.lg` (12 px, dialogs, palette, tiles), `radius.xl` (16 px, cards).
- Spacing in steps of 4 px (`space.xs` … `space.xxxl`). Rows that are traversed with the pointer or arrow keys are 28 px
  high (`layout.rowHeight`), buttons and fields 32 px (`layout.controlHeight`).
- **Head:** a small triangle in the accent colour at the left edge marks, in a page's outline, the heading you are
  reading – the machine's head stands where you are. In the sidebar the open row stands on a pill since D-141 (§5).
- **List bullets** are cells of the tape: filled squares in the accent colour, one level deeper empty ones, then filled
  again. Numbers of numbered lists also in the accent colour.
- **Empty views** (component `src/ui/EmptyState.tsx`): only the message in muted text, without decoration (D-113).
- Titles and everything below the blocks (for example backlinks) align with the text: they keep the same margin the
  editor keeps for its block handle (`layout.editorGutter`, 54 px).
- **Controls** (`theme.ts`): one height for buttons and fields, icon buttons with a veil instead of colour, menus, dialogs
  and tooltips with the same short fade-in, dialog titles in the title face. One focus ring everywhere: two pixels in the
  accent colour (`src/ui/global.css`); narrow scrollbars in the colour of a hairline. Subtle buttons without a colour of
  their own stand in ink; the accent colour stays for the selection and for whatever leads on.
- **Editor menus** (commands after “/”, formatting toolbar, block handle): the same surface, hairline and shading as the
  palette and menus; group names like the sections of the sidebar, icons on a small tile of the surface, shortcuts in
  small monospace, one line per entry. Set through the library's class names in `BlockEditor.module.css` and its colour
  scheme in `editor/theme.ts`; the library's files stay unchanged (MPL-2.0).
- **Motion:** `motion.fast` (120 ms) answers the pointer, `motion.base` (180 ms) brings something into place (menu,
  dialog, sidebar). With the system's “reduce motion” both are zero.
- **Logo and app icon** (D-140, generated with `npm run icons`): the artwork in `assets/` – “al” in dark glass, a band as
  the “a”, a stroke as the “l” and a sphere, free-standing with a transparent background (`desktop-icon.png`,
  `desktop-icon.ico`) for Windows and Linux. On macOS it stands on a dark blue tile, because macOS 26 puts other shapes
  on a grey tile. The Windows installer shows the installer icon (`installer-icon.png`), the README the brand image
  (`brand-hero.png`). At the top of the sidebar, as in the brand image, the glass triangle with a sphere stands beside the
  workspace name (§5, D-141; `src/ui/brand-logo.png`, 256 px with a transparent background, shown at 28 px).

## 5. Sidebar

From top to bottom (D-127). It can be hidden (button in the header bar, ⇧⌘M or Ctrl+Shift+M) and dragged wider or
narrower at its edge (208–440 px, a double click resets it; remembered per device).

1. **Workspace:** the app logo (the glass triangle, D-141) or the chosen picture of the workspace – initial, symbol,
   emoji or own image on a small tile –, beside it the name and an arrow for switching.
2. **Search field:** looks like the field it leads to and opens the command palette (⌘K or Ctrl+K, shown on a small
   key). It stays in place while the rest of the sidebar scrolls.
3. **Start page**, fixed in first place. Below it the **entries you arrange yourself** (D-131), in four groups: places
   (today's note, calendar – a tape cell with today's day as its symbol –, markers), creating (new page, new collection,
   new canvas), tools (mail, password manager, calculator) and the lists upcoming (once the calendar is used) and
   favourites. Plain rows with a line icon; shortcuts appear under the pointer. The open row stands on a pill in the
   accent surface with a hairline in the accent, its icon in the accent (D-141). Entries of one group that stand together
   form a block; between blocks there is some space, around the lists as much as between sections. So every custom order
   still reads as ordered.
   - **Moving:** drag an entry (for lists the label) to another place, Alt+arrow up/down, or right-click → Move up/Move
     down. **Hiding:** right-click → Hide; a notice says where it can be shown again. *Settings → Sidebar* lists all
     entries with checkboxes and arrows and restores the default. Remembered per device.
4. **Pages** with a collapsible label (state remembered per device, as for upcoming and favourites); the tree takes the
   remaining space. Beside “Pages”, under the pointer, appear “page from template” and “new section”. **Sections** stand
   in the tree as top-level rows with a small tile and a bold name.
5. At the bottom: trash and settings.

Recently used pages are no longer listed here but on the start page and in the command palette – every list appears in
only one place of the sidebar.

## 6. Header bar

- Stays above every view: sidebar on/off, back, forward, then the **path** – for a page the pages above it (each one step
  up), for a view its name.
- On the right stand the actions of the open view (for pages: favourite, outline from two headings, versions; for
  collections and canvases: favourite, versions). The view decides them itself and places them in the bar through
  `src/ui/ViewActions.tsx`.

## 7. Tabs and start page

- **Tabs** appear from two tabs on, in a row of their own below the header bar: flat fields with the (shortened) title and
  an × that shows under the pointer; the active one a step lighter. At the end a + for a new tab.
- **Start page** (D-141): on the left the greeting in the title face, below it a line in muted text (“Today is a good day
  to create something great.”; without pages, the hint to create one). On the right a card with weekday, date and the
  month as a grid of dots – past days paler, today in the accent, week start as configured; a click opens the calendar.
  Below that, cards: “Quick access” with tiles (icon on the accent surface, name, shortcut) for new page, today's note,
  new collection, new canvas and search and commands; then two columns with “Recently used” on the left (switch Visited |
  Edited, with the path beside the title; for “Edited” the time, “Yesterday”, the weekday or the date on the right) and
  “Upcoming” and “Favourites” on the right. In narrow windows one column. Behind the greeting a faint glow in the accent –
  the only gradient of the interface.

## 8. Command palette and search

- **Command palette** (⌘K or Ctrl+K, also ⌘O): a field without a frame, groups below it. Without input the recently
  opened pages and the most important commands; while typing, pages by title (also fuzzy), matching commands with their
  shortcuts and as the last row “Search all pages for …”. Arrow keys select, Enter opens, Esc closes. In the editor with
  selected text and on the canvas, ⌘K still sets a link.
- **Full-text search** (⇧⌘F) in the same frame: results with title, path and excerpt; `#name` finds paragraphs with a
  marker.

## 9. Calendar

- A header with the period in the title face, beside it “Today”, paging, month/week/list and “New event”.
- The month as a table with fine lines on the page; days outside the month slightly tinted. **Today in signal:** the
  number in the signal circle, in the week the column header and the now line.
- Colours: own events in the light accent surface (`accentSoft`), other collections in the calm option tones (`option*`,
  text stays readable). Dots in legend and list get a ring of tone and text colour so they are visible in both modes;
  time blocks in the week an edge stroke of the same mix.
- While dragging, the target day turns light in the accent colour.
- Inside a collection the page carries the large title; the period is shown smaller there (a second-level heading) and
  the calendar uses the full width.

## 10. Paragraph markers

- Small tiles (18 px, small radius) before the first letter of a paragraph; several stand side by side.
- Ordinary markers in signal (`--bw-signal-soft`, the icon in a darker mix), checkable ones in the accent surface
  (`--bw-accent-soft`) as a box with a tick; done ones somewhat paler.
- The menu shows icon, name, a tick for “set” and the digit on the right; below it “Manage markers …”.

## 11. Password manager (internally ENIGMA)

- The sidebar lists the **password manager** like any other area (D-113); its tile shows a key. In code and
  documentation the area is still called ENIGMA.
- **Locked:** a card in the middle of the page with title, notice and master password.
- **Strength of a password:** five tape cells written from the left – red (very weak, weak), ochre (fair), signal
  (strong, very strong) – with the word beside them.
- **Unlocked:** on the left search, filters as small fields (all, favourites, check, tags, trash) and the list; on the
  right the entry as a card. Passwords and one-time codes in the typewriter face; hidden ones as dots.
- **Creating and editing** in a dialog (D-127): list and entry stay in place. What was just done (“Saved”, “Copied”) is
  reported by a short line above the status bar, without moving the page.
- At the top right “Locks in m:ss” runs along in the typewriter face.
- Warnings (no recovery, CSV in plain text, weak password) as a box with an ochre edge stroke.

## 12. Calculator (M24)

- One view with tabs: calculator, number systems, IPv4, subnetting, IPv6, units (the last chosen tab remembered per
  device). Everything is computed while typing, without a “calculate” button.
- Inputs, results, addresses and bit patterns in the typewriter face; results as rows of label, value and copy icon that
  wrap in narrow windows. In the bit pattern of an IPv4 address the network part stands in the accent colour, the host
  part muted.
- The keypad has six columns, at most 420 px wide; keys on the light surface (accent surface on hover), “=” as a full key
  in the accent colour.
- While a calculation is incomplete, the reason stands muted in place of the result (for example “division by zero”);
  invalid input in the other tabs is reported in red below the field.

## 13. Mail (M26, D-116)

- Three columns: folders (with the account on top), list, reading pane; below 1,100 px two columns with the reading pane
  below, below 720 px one. Folders and list stay in place while scrolling.
- **Folders** with an icon per kind (inbox, drafts, sent, archive, spam, trash) in this order, own folders indented below;
  unread ones as a small number on the right. “Not sent” for local drafts.
- **List:** unread ones bold with a dot in the accent, the date on the right with tabular digits; small icons for
  attachment, replied and flagged (the flag in red). Arrow keys switch the mail.
- **Reading pane:** toolbar (reply, reply all, forward, then icons), the subject in the title face, headers as a list
  with the name in bold and the real address in the typewriter face. Warnings as a box with an ochre edge stroke. The
  mail itself on white paper in its frame, also in dark mode (as it was written); below it the links with their
  addresses.
- **Empty:** a card with a short explanation, four points on security (shield icon) and “Add account”.
- The compose window as a dialog: To with “Cc/Bcc”, subject, text; attachments as fields with their size; send at the
  bottom right.

## 14. Status bar, theme switch and version (D-114, D-127)

- Below the view, with a hairline: on the left save state, last backup and a running import; on the right the version and
  the theme switch. In a narrow window the left side is shortened instead of wrapped.
- **Version:** “al:turing” in the title face, the number in the typewriter face with tabular digits; development builds
  carry a small “Dev” in ochre behind it. A click opens a card with version, edition (development or release), build
  day, system and core version and the button “Copy details”.
- **Theme switch:** a plain icon – the moon in light mode, the sun in dark mode, always the target of the click; a
  tooltip with the shortcut ⇧⌘L (Ctrl+Shift+L). *Settings → Appearance* offers light, dark and “like the system”
  (default), accent colour and transparency (macOS); the **language** is under “Language and region”, the picture under
  “Workspace”. The command palette switches theme and language as well (D-129, D-134).
- **Settings (D-134):** categories along the left edge, first what concerns only this device (appearance, editor,
  sidebar, language and region), then the workspace (picture, location and checks, backups, export and import), network
  and privacy, about. The area on the right has the same height in every category and scrolls by itself; in a narrow
  window the categories stand above the content. ⌘, opens the appearance.
- The choice applies immediately everywhere, also to editor and canvas; the title bar and system elements of the window
  follow. The chosen theme is set even before the app loads, so a dark window never flashes white.

## 15. What we deliberately do not do

No design that resembles other products (D-16): no third-party icons, fonts, texts or screen layouts. The best
productivity apps are the yardstick for operation and calm – nothing is taken over from them. Our own are the head, the
tape cells, the labels in the typewriter face, accent and signal on blue-black glass. No gradients except the one glow of
the start page, no glass effect with blur, cards only on overviews instead of around every piece of information. New
elements follow the sections above.
