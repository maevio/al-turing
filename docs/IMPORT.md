# Importing documents (M27)

Files from other programs become ordinary page content: headings, paragraphs, lists, tasks, tables, quotes, code, links
and images look afterwards as if they had been typed in the app. Decisions: D-117 to D-120. Importing whole Markdown
archives still runs in the core (D-83, D-84) and is only linked here.

## 1. Ways into the app

| Way | Where the content lands |
|---|---|
| The button “Import PDF or document” on an empty page | In place of the empty paragraph |
| The insert menu “/Import document” | At the cursor |
| Settings → Export and import → “Transfer from other programs …” | On a new page at the top of the tree (§6) |

Embedded editors (records, template content, canvas texts) do not offer the import: they have no subpages, and long
documents belong on a page of their own.

## 2. Flow and formats

A dialog (`src/features/import/DocumentImportDialog.tsx`) takes a file, for PDFs the kind of import (§3) and, if needed,
a password. Reading shows progress and can be cancelled; then nothing is inserted. Afterwards everything goes into the
page in **one** step, and a single undo takes the whole import out again.

Every format becomes clean HTML (or Markdown), which the editor reads exactly as when pasting from the clipboard
(`tryParseHTMLToBlocks`, `tryParseMarkdownToBlocks`). The readers live in `src/features/import/documents/` and do not
know the editor; only `src/features/editor/documentImport.ts` turns their output into blocks.

| File | Reader | Notes |
|---|---|---|
| `.pdf` | pdf.js and an own layout analysis (`pdfReader.ts`, `pdfLayout.ts`) | §3 |
| `.docx` | mammoth (`docx.ts`) | Headings from paragraph styles, lists, tables, links, footnotes, images |
| `.html`, `.htm`, `.xhtml` | `cleanHtml.ts` | §4; images as `data:` addresses are stored, web addresses stay as they are |
| `.mht`, `.mhtml` | `mht.ts` (MIME, RFC 2557) | Images from the archive by `Content-Location` or `Content-ID` |
| `.md`, `.markdown` | The editor's Markdown reader | Images beside the file are missing (no folder): their path stays as text; whole folders go through the Markdown archive import. YAML front matter (`frontMatter.ts`): its tags become tags, its other fields a code block at the start (§5) |
| `.txt`, `.text` | `textToHtml` | Paragraphs at blank lines, single line breaks stay; UTF-8, otherwise Windows-1252 |
| `.enex` | `enex.ts` | One page per note; tasks, images by MD5, other files as attachments, tags as page tags (§5) |

Images and attachments go into the attachment store while reading (content-addressed, as when pasting). If the import is
cancelled, they remain as unused attachments and, like all others, are offered for clean-up after 90 days (D-67). If a
file cannot be stored (disk full), the import stops with a visible message instead of leaving the image out. Limit:
512 MB per file, because it is held in memory while reading.

Findings are listed at the end of the dialog: pages without text (imported as images), encrypted parts in notes, images
missing from the file.

## 3. PDF

**Two kinds of import:**
- **Text and images (editable)**, the default: the layout analysis builds blocks from the text. Pages without text
  (scans) are imported as an image of the whole page and named in the findings.
- **Pages as images (faithful):** every page becomes an image (1,600 pixels wide, PNG, JPEG for large photos); the text
  is then not editable.
- “Also attach the original PDF as a file” is on by default: whatever the analysis misses survives in the original.

**pdf.js** runs in a worker, loads character maps, standard fonts and image decoders from the app itself
(`pdfjs-assets/`, `scripts/vite-pdfjs.ts`), and runs no scripts and no XFA forms. There are no outside connections; the
CSP stays unchanged.

**Layout analysis** (`pdfLayout.ts`, coordinates in points, y downwards):
- **Lines:** text pieces on a shared baseline, left to right.
- **Headers and footers:** lines in the top or bottom margin that repeat on several pages (numbers count as equal), and
  bare page numbers, are dropped.
- **Headings:** font sizes clearly (from 15 %) above the body text; the largest becomes level 1, the next level 2, all
  smaller ones level 3. Bold lines in body size stay bold text.
- **Paragraphs:** a line continues the paragraph when spacing, font and indentation fit and the line before does not end
  short with a full stop. Hyphenated words are joined again (“co-/operation”), except before conjunctions such as “and”
  or “or”. A sentence continues across a page break.
- **Formatting:** bold and italic from the font name or style, code from monospaced fonts, links from the page's link
  areas (only `http`, `https`, `mailto`).
- **Lists:** bullets, numbers (`1.`, `2)`; the start is kept) and boxes (☐ ☑). Indentation determines the level. A date
  at the start of a wrapped line (“15 November”) does not count as a list.
- **Tables:** at least two lines whose pieces start in the same columns; a bold first line becomes the header.
- **Alignment:** centred and right-aligned lines keep their alignment.
- **Code:** lines in a monospaced font become a code block with indentation.
- **Images** stand before the first block below their top edge. Left out: tiny images (lines, symbols), backgrounds
  behind a whole page of text, and images that repeat on many pages (logos, watermarks).

**Limits:** multi-column layouts are read line by line across both columns; no OCR (scans stay images); text colours
and underlines from PDFs are not imported; tables without clear columns become paragraphs.

## 4. Cleaning HTML

`cleanHtml.ts` reads foreign HTML with `DOMParser` into a document without a window – nothing runs or loads while doing
so – and writes back only a fixed selection:
- **Kept:** headings (h4–h6 become h3), paragraphs, lists with their start, task boxes, tables with merged cells, quotes,
  code, horizontal rules, line breaks, bold, italic, underline, strikethrough, superscript, subscript, alignment
  (centre, right) – even when it is given only as CSS.
- **Dropped with their content:** `script`, `style`, `head`, forms and their fields, frames, embedded objects, SVG, media,
  office-specific tags (their text stays).
- **Dropped without their content:** every attribute except those named, including event handlers and classes;
  containers (`div`, `section` …) become paragraphs or disappear around their blocks.
- **Links** only with `http`, `https` or `mailto`; others (`javascript:`, `file:`, `data:`) keep only their text.
- **Images** get their address in the attachment store; web addresses stay but are never loaded (BH-CP-18).

HTML from word processors is normalised first, exactly as when pasting (`editor/paste.ts`).

## 5. Where the content lands

- **One part** (one file): at the chosen place; an empty paragraph there is replaced. Attached files (the original PDF,
  files of a note) follow as file blocks.
- **Several parts** (the notes of an `.enex` file) inside a page: a subpage per part, and at the chosen place a list of
  links to them.
- **Through the import selection** (§6): one part becomes a new page; several parts go below a page marked `importRoot`
  with the report as its content. That page offers “Undo this import” (trash after a confirmation, D-83).
- **Tags** (D-144): a part that becomes a page of its own (a new page or a subpage) gets its tags as page tags, in the
  same step that creates the page; a tag of the same name is used, otherwise a grey one is made. A single part taken into
  an open page keeps its tags as a first line (“Tags: …”), since that page has tags of its own.
- **Front matter** of a Markdown file (`---` … `---` at its start): `tags:` as a list below it, a list in brackets or
  names separated by commas. Fields other than the tags have no place on a page and stay visible as a YAML code block
  at its start. A block that does not look like YAML (a paragraph between two rules) is no front matter. The Markdown
  archive import reads it by the same rules (`notiz-core/src/import/front_matter.rs`); a row of a table has no tags, so
  its front matter stays a code block in full.

## 6. Import selection for other programs

`src/features/import/AppImportDialog.tsx` describes programs by their kind and names the file they should produce for
the import (D-120); product names do not appear in the interface.

| Kind | File from the program | Way in the app |
|---|---|---|
| Notebook programs with sections and pages | PDF, `.docx` or `.mht` per page or section | Import a file |
| Wiki and workspace programs with databases | “Markdown & CSV” as a ZIP | Import a Markdown archive (D-84) |
| Note programs with an `.enex` export | `.enex` | Import a file, one page per note |
| Task and project programs | CSV | New collection → “Import CSV …” (IO-06) |
| Markdown programs, folders of `.md` files | ZIP or single `.md` files | Import a Markdown archive or a file |
| Word processors, web pages, PDF | `.docx`, `.html`, `.mht`, `.pdf`, `.md`, `.txt` | Import a file |

Native notebook files are not read (D-25): that would need a parser of its own for a format without open documentation.
The way through PDF, `.docx` or `.mht` covers text, tables and images; freehand strokes arrive as images.

## 7. Tests

- Unit: `pdfLayout.test.ts` (heuristics with synthetic pages), `cleanHtml.test.ts`, `mht.test.ts`, `enex.test.ts`,
  `kinds.test.ts` (file kinds, MD5 according to RFC 1321, text).
- End-to-end: `e2e/web/document-import.spec.ts` with synthetic files from `e2e/support/documents.ts` (D-28): a
  hand-built PDF with headings, lists, a table, an image and footers; a `.docx`; a web page with scripts; an `.enex` with
  tasks and an image; an unknown file type.
