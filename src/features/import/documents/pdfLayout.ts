// From positioned PDF text to the structure a person would have typed (docs/IMPORT.md §3, D-118): a
// PDF only knows where each piece of text is drawn and in which font. Lines come from shared
// baselines; headings from font sizes above the body text; paragraphs from line spacing, indents and
// short last lines; lists from their bullets and numbers; tables from columns that line up. Repeated
// headers, footers and page numbers are left out, images keep their place between the paragraphs.
// The result is plain HTML that the editor's own import turns into blocks, like a paste.
//
// Coordinates are those of the shown page at scale 1: x to the right, y downwards, in points.

export interface PdfFont {
  bold: boolean;
  italic: boolean;
  mono: boolean;
}

export interface PdfTextItem {
  text: string;
  /** Start of the baseline. */
  x: number;
  y: number;
  width: number;
  /** Font size in points. */
  size: number;
  font: PdfFont;
  /** The web or mail address of a link drawn over this text. */
  href?: string;
}

export interface PdfImage {
  /** Placeholder index, replaced by the stored image's address. */
  index: number;
  /** Content key (the attachment's hash): the same picture on several pages has the same key. */
  key: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PdfPage {
  width: number;
  height: number;
  items: PdfTextItem[];
  images: PdfImage[];
}

interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  href?: string;
}

interface Segment {
  x0: number;
  x1: number;
  runs: Run[];
}

interface Line {
  page: number;
  x0: number;
  x1: number;
  /** Baseline. */
  y: number;
  size: number;
  runs: Run[];
  text: string;
  /** Pieces separated by wide gaps: the cells of a table row. */
  segments: Segment[];
  /** Where the text after a list bullet starts. */
  textX: number | null;
}

type ListKind = "bullet" | "number" | "check";

type Block =
  | {
      kind: "heading";
      level: number;
      runs: Run[];
      align: Align;
      page: number;
      top: number;
      last: Line;
    }
  | {
      kind: "paragraph";
      runs: Run[];
      align: Align;
      page: number;
      top: number;
      left: number;
      right: number;
      lines: number;
      last: Line;
    }
  | {
      kind: "item";
      list: ListKind;
      checked: boolean;
      start: number;
      marker: number;
      textX: number;
      runs: Run[];
      page: number;
      top: number;
      last: Line;
    }
  | {
      kind: "code";
      lines: { x: number; text: string }[];
      size: number;
      page: number;
      top: number;
      last: Line;
    }
  | { kind: "table"; rows: Run[][][]; page: number; top: number }
  | { kind: "image"; index: number; width: number; page: number; top: number };

type Align = "left" | "center" | "right";

export interface PdfLayout {
  html: string;
  /** Placeholder indices of the images that are part of the result. */
  images: number[];
  /** Pages (1-based) without any text: scans, kept as pictures. */
  pagesWithoutText: number[];
}

/** Placeholder address of a not yet stored image; {@link PdfLayout.html} uses it. */
export function imagePlaceholder(index: number): string {
  return `pdf-image:${index}`;
}

const BULLET = /^([•●○◦▪▫■□‣⁃∙·\-–—*➢➤►▶✓✔]|[-])(\s+|$)/u;
const CHECKBOX = /^([☐☑☒])(\s+|$)/u;
const NUMBERED = /^(\d{1,3})[.)](\s+|$)/;
const SENTENCE_END = /[.!?:;"“”»«)\]]$/;
const PAGE_NUMBER = /^(seite|page|s\.|p\.)?\s*#(\s*(\/|von|of|-)\s*#)?$/i;
/** A line's first piece that is only a list marker, set apart from the text by a wide gap. */
const MARKER_ONLY = /^([•●○◦▪▫■□‣⁃∙·\-–—*➢➤►▶✓✔☐☑☒]|[\uF000-\uF0FF]|\d{1,3}[.)])$/u;
/** Markers that also occur at the start of an ordinary wrapped line ("15. November", "– sagte"). */
const WEAK_MARKER = /^(\d{1,3}[.)]|[-–—*])/;
/** Words after which a line-end hyphen stays: "Haus- und Gartenarbeit". */
const KEEPS_HYPHEN = /^(und|oder|bzw\.|sowie|bis|and|or)\b/;

/** Analyses the pages and returns the HTML of the whole document. */
export function layoutPdf(pages: PdfPage[]): PdfLayout {
  const lines = pages.map((page, index) => linesOf(page, index));
  const pagesWithoutText = lines.flatMap((pageLines, index) =>
    pageLines.length === 0 ? [index + 1] : [],
  );
  const kept = dropRepeated(lines, pages);
  const body = bodySize(kept.flat());
  const spacing = lineSpacing(kept.flat(), body);
  const headingLevels = headingSizes(kept.flat(), body);
  const blocks: Block[] = [];
  kept.forEach((pageLines, index) => {
    const page = pages[index];
    if (!page) return;
    const frame = textFrame(pageLines, page);
    for (const line of tables(pageLines, spacing)) {
      if ("rows" in line) blocks.push(line);
      else addLine(blocks, line, { body, spacing, headingLevels, frame });
    }
  });
  const images = placeImages(blocks, pages, lines);
  return { html: toHtml(images.blocks), images: images.used, pagesWithoutText };
}

// ---------------------------------------------------------------------------------------------
// Lines

function sameStyle(a: Run, b: Run): boolean {
  return a.bold === b.bold && a.italic === b.italic && a.mono === b.mono && a.href === b.href;
}

function pushRun(runs: Run[], run: Run): void {
  if (!run.text) return;
  const last = runs.at(-1);
  if (last && sameStyle(last, run)) last.text += run.text;
  else runs.push({ ...run });
}

function runOf(item: PdfTextItem): Run {
  return { text: item.text, ...item.font, ...(item.href ? { href: item.href } : {}) };
}

function plain(runs: Run[]): string {
  return runs.map((run) => run.text).join("");
}

/** Groups the items of a page into lines: same baseline, read from left to right. */
export function linesOf(page: PdfPage, pageIndex: number): Line[] {
  const lines: Line[] = [];
  const sizes = new Map<Line, Map<number, number>>();
  let current: Line | null = null;
  for (const item of page.items) {
    if (!item.text.trim() && !current) continue;
    const size = Math.max(current?.size ?? 0, item.size);
    const continues =
      current !== null &&
      Math.abs(item.y - current.y) <= size * 0.45 &&
      item.x >= current.x1 - size * 0.6;
    if (!continues || !current) {
      if (!item.text.trim()) continue;
      current = {
        page: pageIndex,
        x0: item.x,
        x1: item.x + item.width,
        y: item.y,
        size: item.size,
        runs: [],
        text: "",
        segments: [{ x0: item.x, x1: item.x + item.width, runs: [] }],
        textX: null,
      };
      lines.push(current);
      sizes.set(current, new Map());
    } else {
      const gap = item.x - current.x1;
      const text = plain(current.runs);
      const segment = current.segments.at(-1);
      if (gap > size * 1.2 && item.text.trim()) {
        current.segments.push({ x0: item.x, x1: item.x + item.width, runs: [] });
        if (
          current.textX === null &&
          current.segments.length === 2 &&
          MARKER_ONLY.test(text.trim())
        )
          current.textX = item.x;
      } else if (segment) {
        segment.x1 = Math.max(segment.x1, item.x + item.width);
      }
      if (gap > size * 0.2 && !/\s$/.test(text) && !/^\s/.test(item.text)) {
        const space = { ...(current.runs.at(-1) ?? runOf(item)), text: " " };
        pushRun(current.runs, space);
        const last = current.segments.at(-1);
        if (last && last.runs.length > 0) pushRun(last.runs, space);
      }
    }
    pushRun(current.runs, runOf(item));
    const segment = current.segments.at(-1);
    if (segment) pushRun(segment.runs, runOf(item));
    if (item.text.trim()) current.x1 = Math.max(current.x1, item.x + item.width);
    const weights = sizes.get(current);
    if (weights) {
      const rounded = Math.round(item.size * 2) / 2;
      weights.set(rounded, (weights.get(rounded) ?? 0) + item.text.trim().length);
    }
  }
  for (const line of lines) {
    line.runs = trimRuns(line.runs);
    line.text = plain(line.runs);
    for (const segment of line.segments) segment.runs = trimRuns(segment.runs);
    line.segments = line.segments.filter((segment) => plain(segment.runs).length > 0);
    const weights = [...(sizes.get(line)?.entries() ?? [])].sort((a, b) => b[1] - a[1]);
    line.size = weights[0]?.[0] ?? line.size;
  }
  return lines.filter((line) => line.text.length > 0);
}

function trimRuns(runs: Run[]): Run[] {
  const copy = runs.map((run) => ({ ...run, text: run.text.replace(/\s+/g, " ") }));
  const first = copy[0];
  if (first) first.text = first.text.replace(/^\s+/, "");
  const last = copy.at(-1);
  if (last) last.text = last.text.replace(/\s+$/, "");
  return copy.filter((run) => run.text.length > 0);
}

// ---------------------------------------------------------------------------------------------
// Document measures

function lineKey(line: Line): string {
  return line.text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Leaves out headers, footers and page numbers: lines in the margins that repeat on many pages. */
function dropRepeated(lines: Line[][], pages: PdfPage[]): Line[][] {
  if (pages.length < 2) return lines;
  const inMargin = (line: Line) => {
    const height = pages[line.page]?.height ?? 0;
    return line.y < height * 0.09 || line.y > height * 0.91;
  };
  const counts = new Map<string, number>();
  for (const pageLines of lines) {
    const keys = new Set(pageLines.filter(inMargin).map(lineKey));
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const needed = Math.max(2, Math.ceil(pages.length * 0.4));
  return lines.map((pageLines) =>
    pageLines.filter((line) => {
      if (!inMargin(line)) return true;
      const key = lineKey(line);
      return !PAGE_NUMBER.test(key) && (counts.get(key) ?? 0) < needed;
    }),
  );
}

/** The size most of the text has. */
function bodySize(lines: Line[]): number {
  const weights = new Map<number, number>();
  for (const line of lines) {
    const rounded = Math.round(line.size * 2) / 2;
    weights.set(rounded, (weights.get(rounded) ?? 0) + line.text.length);
  }
  return [...weights.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
}

/** Usual distance of two lines of body text, as a multiple of the font size. */
function lineSpacing(lines: Line[], body: number): number {
  const ratios: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const [a, b] = [lines[i - 1], lines[i]];
    if (!a || !b || a.page !== b.page || Math.abs(a.size - body) > 0.6) continue;
    const gap = (b.y - a.y) / body;
    if (gap > 0.8 && gap < 2.5) ratios.push(gap);
  }
  ratios.sort((x, y) => x - y);
  return ratios[Math.floor(ratios.length / 2)] ?? 1.2;
}

/** Font sizes clearly above the body text, largest first: they become heading levels 1 to 3. */
function headingSizes(lines: Line[], body: number): Map<number, number> {
  const sizes = new Set<number>();
  for (const line of lines) {
    if (line.size >= body * 1.15 && line.text.length <= 200)
      sizes.add(Math.round(line.size * 2) / 2);
  }
  const sorted = [...sizes].sort((a, b) => b - a);
  return new Map(sorted.map((size, index) => [size, Math.min(index + 1, 3)]));
}

interface Frame {
  left: number;
  right: number;
}

/** Left and right edge of the text on a page. */
function textFrame(lines: Line[], page: PdfPage): Frame {
  if (lines.length === 0) return { left: 0, right: page.width };
  const lefts = lines.map((line) => line.x0).sort((a, b) => a - b);
  const rights = lines.map((line) => line.x1).sort((a, b) => a - b);
  return {
    left: lefts[Math.floor(lefts.length * 0.1)] ?? 0,
    right: rights[Math.floor(rights.length * 0.9)] ?? page.width,
  };
}

// ---------------------------------------------------------------------------------------------
// Tables

/** Replaces runs of lines whose pieces line up in columns by a table. */
function tables(lines: Line[], spacing: number): (Line | Extract<Block, { kind: "table" }>)[] {
  const result: (Line | Extract<Block, { kind: "table" }>)[] = [];
  let i = 0;
  while (i < lines.length) {
    const first = lines[i];
    if (!first || first.segments.length < 2 || first.textX !== null) {
      if (first) result.push(first);
      i++;
      continue;
    }
    const columns = first.segments.map((segment) => segment.x0);
    const rows: Line[] = [first];
    let j = i + 1;
    while (j < lines.length) {
      const line = lines[j];
      const previous = rows.at(-1);
      if (!line || !previous || line.segments.length < 2 || line.textX !== null) break;
      if (line.y - previous.y > line.size * Math.max(3, spacing * 2.2)) break;
      const matching = line.segments.filter((segment) =>
        columns.some((x) => Math.abs(x - segment.x0) <= line.size * 1.5),
      ).length;
      if (matching < Math.max(2, Math.ceil(line.segments.length * 0.7))) break;
      for (const segment of line.segments) {
        if (!columns.some((x) => Math.abs(x - segment.x0) <= line.size * 1.5))
          columns.push(segment.x0);
      }
      rows.push(line);
      j++;
    }
    const cellText = rows.flatMap((row) => row.segments.map((segment) => plain(segment.runs)));
    const average = cellText.reduce((sum, text) => sum + text.length, 0) / cellText.length;
    if (rows.length < 2 || average > 60) {
      result.push(first);
      i++;
      continue;
    }
    columns.sort((a, b) => a - b);
    const tableRows = rows.map((row) => {
      const cells: Run[][] = columns.map(() => []);
      for (const segment of row.segments) {
        const nearest = columns.reduce(
          (best, x, index) =>
            Math.abs(x - segment.x0) < Math.abs((columns[best] ?? 0) - segment.x0) ? index : best,
          0,
        );
        const cell = cells[nearest];
        if (!cell) continue;
        if (cell.length > 0) pushRun(cell, { ...segment.runs[0], text: " " } as Run);
        for (const run of segment.runs) pushRun(cell, run);
      }
      return cells;
    });
    result.push({ kind: "table", rows: tableRows, page: first.page, top: first.y - first.size });
    i = j;
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Blocks

interface Measures {
  body: number;
  spacing: number;
  headingLevels: Map<number, number>;
  frame: Frame;
}

function stripMarker(runs: Run[], marker: RegExp): Run[] {
  const copy = runs.map((run) => ({ ...run }));
  while (copy.length > 0) {
    const first = copy[0];
    if (!first) break;
    const match = marker.exec(first.text);
    if (match) {
      first.text = first.text.slice(match[0].length);
      if (!first.text) copy.shift();
      break;
    }
    if (first.text.trim() === "") copy.shift();
    else break;
  }
  return trimRuns(copy);
}

function alignOf(line: Line, frame: Frame): Align {
  const width = frame.right - frame.left;
  if (width <= 0 || line.x1 - line.x0 > width * 0.85) return "left";
  const center = (frame.left + frame.right) / 2;
  if (
    line.x0 > frame.left + line.size * 2 &&
    Math.abs((line.x0 + line.x1) / 2 - center) < width * 0.03
  )
    return "center";
  if (Math.abs(line.x1 - frame.right) < line.size && line.x0 > frame.left + width * 0.3)
    return "right";
  return "left";
}

/** Joins a following line to text: hyphenated words become whole again. */
function joinRuns(runs: Run[], next: Run[]): void {
  const last = runs.at(-1);
  const first = next[0];
  if (!last || !first) {
    for (const run of next) pushRun(runs, run);
    return;
  }
  if (/­$/.test(last.text)) {
    last.text = last.text.slice(0, -1);
  } else if (
    /\p{L}-$/u.test(last.text) &&
    /^\p{Ll}/u.test(first.text) &&
    !KEEPS_HYPHEN.test(first.text)
  ) {
    last.text = last.text.slice(0, -1);
  } else if (!/\p{L}-$/u.test(last.text) || KEEPS_HYPHEN.test(first.text)) {
    pushRun(runs, { ...last, text: " " });
  }
  for (const run of next) pushRun(runs, run);
}

function listMarker(
  line: Line,
): { list: ListKind; checked: boolean; start: number; marker: RegExp } | null {
  const text = line.text;
  const check = CHECKBOX.exec(text);
  if (check && text.length > check[0].length)
    return { list: "check", checked: check[1] !== "☐", start: 1, marker: CHECKBOX };
  const number = NUMBERED.exec(text);
  if (number && text.length > number[0].length)
    return { list: "number", checked: false, start: Number(number[1]), marker: NUMBERED };
  const bullet = BULLET.exec(text);
  if (bullet && (text.length > bullet[0].length || line.segments.length > 1))
    return { list: "bullet", checked: false, start: 1, marker: BULLET };
  return null;
}

function isCode(line: Line): boolean {
  return line.runs.length > 0 && line.runs.every((run) => run.mono);
}

/** Whether a line carries on the paragraph before it. */
function continues(
  paragraph: Extract<Block, { kind: "paragraph" }>,
  line: Line,
  near: boolean,
  measures: Measures,
): boolean {
  const last = paragraph.last;
  if (Math.abs(last.size - line.size) > 0.6) return false;
  // A paragraph that goes on at the top of the next page.
  if (line.page === last.page + 1)
    return !SENTENCE_END.test(last.text) && /^\p{Ll}/u.test(line.text);
  if (!near) return false;
  const right = paragraph.lines > 1 ? paragraph.right : measures.frame.right;
  const lastWasShort = last.x1 < right - line.size * 4 && SENTENCE_END.test(last.text);
  if (lastWasShort) return false;
  const indented =
    line.x0 - paragraph.left >= line.size && line.x0 - paragraph.left <= line.size * 4;
  const sameColumn =
    line.x0 >= paragraph.left - line.size * 4 && line.x0 <= paragraph.left + line.size * 4;
  return sameColumn && !indented;
}

function addLine(blocks: Block[], line: Line, measures: Measures): void {
  const previous = blocks.at(-1);
  const level = measures.headingLevels.get(Math.round(line.size * 2) / 2);
  const gapTo = (last: Line) =>
    last.page === line.page ? (line.y - last.y) / Math.max(line.size, last.size) : Number.NaN;
  const top = line.y - line.size;

  if (level !== undefined) {
    if (
      previous?.kind === "heading" &&
      previous.level === level &&
      gapTo(previous.last) > 0 &&
      gapTo(previous.last) < measures.spacing * 1.6
    ) {
      joinRuns(previous.runs, line.runs);
      previous.last = line;
      return;
    }
    blocks.push({
      kind: "heading",
      level,
      runs: line.runs,
      align: alignOf(line, measures.frame),
      page: line.page,
      top,
      last: line,
    });
    return;
  }

  if (isCode(line)) {
    if (
      previous?.kind === "code" &&
      gapTo(previous.last) > 0 &&
      gapTo(previous.last) < measures.spacing * 2.2
    ) {
      previous.lines.push({ x: line.x0, text: line.text });
      previous.last = line;
      return;
    }
    blocks.push({
      kind: "code",
      lines: [{ x: line.x0, text: line.text }],
      size: line.size,
      page: line.page,
      top,
      last: line,
    });
    return;
  }

  const gap = previous && "last" in previous ? gapTo(previous.last) : Number.NaN;
  const near = gap > 0 && gap < measures.spacing * 1.45;
  const continuation =
    previous?.kind === "paragraph" ? continues(previous, line, near, measures) : false;

  const marker = listMarker(line);
  // A number or dash at the start of a line that carries on a sentence is no list.
  if (marker && !(continuation && WEAK_MARKER.test(line.text))) {
    blocks.push({
      kind: "item",
      list: marker.list,
      checked: marker.checked,
      start: marker.start,
      marker: line.x0,
      textX: line.textX ?? line.x0 + line.size * 1.2,
      runs: stripMarker(line.runs, marker.marker),
      page: line.page,
      top,
      last: line,
    });
    return;
  }

  // The next line of a list item: indented to where the item's text starts.
  if (
    previous?.kind === "item" &&
    near &&
    line.x0 >= previous.textX - line.size * 0.6 &&
    line.x0 <= previous.textX + line.size * 2
  ) {
    joinRuns(previous.runs, line.runs);
    previous.last = line;
    return;
  }

  if (previous?.kind === "paragraph" && continuation) {
    joinRuns(previous.runs, line.runs);
    previous.last = line;
    previous.lines++;
    previous.left = Math.min(previous.left, line.x0);
    previous.right = Math.max(previous.right, line.x1);
    if (previous.align !== alignOf(line, measures.frame)) previous.align = "left";
    return;
  }

  blocks.push({
    kind: "paragraph",
    runs: line.runs,
    align: alignOf(line, measures.frame),
    page: line.page,
    top,
    left: line.x0,
    right: line.x1,
    lines: 1,
    last: line,
  });
}

// ---------------------------------------------------------------------------------------------
// Images

/**
 * Puts the images of each page before the first block below their top edge. Left out: tiny ones
 * (lines, icons), backgrounds behind a page of text, and pictures that repeat on many pages
 * (logos in headers, watermarks).
 */
function placeImages(
  blocks: Block[],
  pages: PdfPage[],
  lines: Line[][],
): { blocks: Block[]; used: number[] } {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const key of new Set(page.images.map((image) => image.key))) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const repeatLimit = pages.length >= 3 ? Math.ceil(pages.length * 0.5) : Number.POSITIVE_INFINITY;
  const result: Block[] = [];
  const used: number[] = [];
  let next = 0;
  pages.forEach((page, pageIndex) => {
    const hasText = (lines[pageIndex]?.length ?? 0) > 0;
    const frame = textFrame(lines[pageIndex] ?? [], page);
    const pageArea = page.width * page.height;
    const images = page.images
      .filter((image) => {
        const width = image.x1 - image.x0;
        const height = image.y1 - image.y0;
        if (width < page.width * 0.03 || height < page.height * 0.02) return false;
        if (hasText && width * height > pageArea * 0.85) return false;
        return (counts.get(image.key) ?? 0) < repeatLimit;
      })
      .sort((a, b) => a.y0 - b.y0);
    const seen = new Set<string>();
    for (const image of images) {
      // The same picture twice in one place (drawn in two layers) counts once.
      const place = `${image.key}:${Math.round(image.y0)}`;
      if (seen.has(place)) continue;
      seen.add(place);
      while (next < blocks.length) {
        const block = blocks[next];
        if (
          !block ||
          block.page > pageIndex ||
          (block.page === pageIndex && block.top >= image.y0 - 2)
        )
          break;
        result.push(block);
        next++;
      }
      const textWidth = Math.max(frame.right - frame.left, page.width * 0.5);
      result.push({
        kind: "image",
        index: image.index,
        width: Math.min(1, (image.x1 - image.x0) / textWidth),
        page: pageIndex,
        top: image.y0,
      });
      used.push(image.index);
    }
  });
  while (next < blocks.length) {
    const block = blocks[next++];
    if (block) result.push(block);
  }
  return { blocks: result, used };
}

// ---------------------------------------------------------------------------------------------
// HTML

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function runsHtml(runs: Run[]): string {
  let html = "";
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    if (!run) continue;
    let text = escapeHtml(run.text);
    if (run.mono) text = `<code>${text}</code>`;
    if (run.italic) text = `<em>${text}</em>`;
    if (run.bold) text = `<strong>${text}</strong>`;
    if (run.href) {
      // Neighbouring runs of the same link stay one link.
      while (runs[i + 1]?.href === run.href) {
        const following = runs[++i];
        if (!following) break;
        text += runsHtml([{ ...following, href: undefined }]);
      }
      text = `<a href="${escapeHtml(run.href)}">${text}</a>`;
    }
    html += text;
  }
  return html;
}

function alignAttribute(align: Align): string {
  return align === "left" ? "" : ` style="text-align: ${align}"`;
}

const LIST_TAG: Record<ListKind, string> = { bullet: "ul", number: "ol", check: "ul" };

function listHtml(items: Extract<Block, { kind: "item" }>[]): string {
  // Indent levels from the bullets' positions: each clearly different position is one level.
  const levels: number[] = [];
  for (const marker of items.map((item) => item.marker).sort((a, b) => a - b)) {
    const tolerance = (items[0]?.last.size ?? 10) * 0.8;
    if (!levels.some((x) => Math.abs(x - marker) <= tolerance)) levels.push(marker);
  }
  const levelOf = (item: (typeof items)[number]) =>
    levels.reduce(
      (best, x, index) =>
        Math.abs(x - item.marker) < Math.abs((levels[best] ?? 0) - item.marker) ? index : best,
      0,
    );
  const withLevels = items.map((item) => ({ item, level: levelOf(item) }));
  let html = "";
  const open: { kind: ListKind; level: number }[] = [];
  for (const { item, level } of withLevels) {
    while (
      open.length > 0 &&
      ((open.at(-1)?.level ?? 0) > level ||
        (open.at(-1)?.level === level && open.at(-1)?.kind !== item.list))
    ) {
      html += `</li></${LIST_TAG[open.pop()?.kind ?? "bullet"]}>`;
    }
    const top = open.at(-1);
    if (!top || top.level < level) {
      const start = item.list === "number" && item.start !== 1 ? ` start="${item.start}"` : "";
      html += `<${LIST_TAG[item.list]}${start}>`;
      open.push({ kind: item.list, level });
    } else {
      html += "</li>";
    }
    const box =
      item.list === "check" ? `<input type="checkbox"${item.checked ? " checked" : ""}>` : "";
    html += `<li>${box}${runsHtml(item.runs)}`;
  }
  while (open.length > 0) html += `</li></${LIST_TAG[open.pop()?.kind ?? "bullet"]}>`;
  return html;
}

function codeHtml(block: Extract<Block, { kind: "code" }>): string {
  const left = Math.min(...block.lines.map((line) => line.x));
  const charWidth = block.size * 0.6;
  const text = block.lines
    .map((line) => " ".repeat(Math.max(0, Math.round((line.x - left) / charWidth))) + line.text)
    .join("\n");
  return `<pre><code>${escapeHtml(text)}</code></pre>`;
}

function tableHtml(block: Extract<Block, { kind: "table" }>): string {
  const header = block.rows[0]?.every((cell) => cell.length > 0 && cell.every((run) => run.bold));
  const rows = block.rows.map((row, index) => {
    const tag = header && index === 0 ? "th" : "td";
    return `<tr>${row.map((cell) => `<${tag}>${runsHtml(cell)}</${tag}>`).join("")}</tr>`;
  });
  return `<table><tbody>${rows.join("")}</tbody></table>`;
}

/** Width of an image in the editor, which is about this wide for a page's full text width. */
const EDITOR_WIDTH = 720;

function toHtml(blocks: Block[]): string {
  const parts: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block) continue;
    switch (block.kind) {
      case "heading":
        parts.push(
          `<h${block.level}${alignAttribute(block.align)}>${runsHtml(block.runs)}</h${block.level}>`,
        );
        break;
      case "paragraph":
        parts.push(`<p${alignAttribute(block.align)}>${runsHtml(block.runs)}</p>`);
        break;
      case "code":
        parts.push(codeHtml(block));
        break;
      case "table":
        parts.push(tableHtml(block));
        break;
      case "image":
        parts.push(
          `<img src="${imagePlaceholder(block.index)}" alt="" width="${Math.round(block.width * EDITOR_WIDTH)}">`,
        );
        break;
      case "item": {
        const items: Extract<Block, { kind: "item" }>[] = [block];
        while (blocks[i + 1]?.kind === "item")
          items.push(blocks[++i] as Extract<Block, { kind: "item" }>);
        parts.push(listHtml(items));
        break;
      }
    }
  }
  return parts.join("\n");
}
