// The outline of a page (NAV-17): its headings in order, read straight from the page's document, so
// the editor and the read view of a large page (D-88) show the same list. It walks the document with
// Yjs alone – no editor library – because the page view loads before the editor does (OFF-14).
import * as Y from "yjs";
import { dayText } from "../../ui/dateFormat";

export interface OutlineEntry {
  /** The block's id, as the editor and the read view put it on the block (`data-id`). */
  id: string;
  /** 1–3, as the heading's level. */
  level: number;
  /**
   * The heading's text; page links count with the title of the page they point to, dates as the
   * interface writes them and formulas with their source, as the version comparison shows them.
   */
  text: string;
  /** How far the entry is indented: 0 for the highest level the page uses. */
  depth: number;
  /**
   * The place of the top-level block the heading belongs to (the heading itself, or the block it is
   * nested in): the read view of a very large page (D-88) builds only the top-level blocks on screen.
   */
  root: number;
}

/**
 * Asks the read view of a very large page (on its `[data-read-view]` element) to build and show the
 * top-level block at the place in `detail`: the outline jumps to headings that are not built yet.
 */
export const REVEAL_ROOT_EVENT = "outline-reveal-root";

const elements = (parent: Y.XmlFragment | Y.XmlElement) =>
  parent.toArray().filter((child): child is Y.XmlElement => child instanceof Y.XmlElement);

function inlineText(parent: Y.XmlElement, titleOf: (pageId: string) => string): string {
  return parent
    .toArray()
    .map((child) => {
      if (child instanceof Y.XmlText) {
        return (child.toDelta() as { insert?: unknown }[])
          .map((part) => (typeof part.insert === "string" ? part.insert : ""))
          .join("");
      }
      if (!(child instanceof Y.XmlElement)) return "";
      if (child.nodeName === "pageRef") return titleOf(String(child.getAttribute("pageId") ?? ""));
      if (child.nodeName === "date") return dayText(String(child.getAttribute("day") ?? ""));
      if (child.nodeName === "inlineMath") return `$${String(child.getAttribute("source") ?? "")}$`;
      if (child.nodeName === "hardBreak") return " ";
      return inlineText(child, titleOf);
    })
    .join("");
}

/** The headings of a page's document (the editor's block groups and containers), in reading order. */
export function outlineOfFragment(
  fragment: Y.XmlFragment,
  titleOf: (pageId: string) => string,
): OutlineEntry[] {
  const found: Omit<OutlineEntry, "depth">[] = [];
  const walk = (container: Y.XmlElement, root: number) => {
    if (container.nodeName !== "blockContainer") return;
    for (const child of elements(container)) {
      if (child.nodeName === "blockGroup") {
        for (const nested of elements(child)) walk(nested, root);
      } else if (child.nodeName === "heading") {
        const level = Math.min(3, Math.max(1, Number(child.getAttribute("level")) || 1));
        const text = inlineText(child, titleOf).replace(/\s+/g, " ").trim();
        const id = String(container.getAttribute("id") ?? "");
        if (id) found.push({ id, level, text, root });
      }
    }
  };
  // Counted like the read view counts its rows: every child of the document's block group.
  let place = 0;
  for (const group of elements(fragment)) {
    if (group.nodeName !== "blockGroup") continue;
    for (const container of elements(group)) walk(container, place++);
  }
  const top = Math.min(...found.map((entry) => entry.level));
  return found.map((entry) => ({ ...entry, depth: entry.level - top }));
}

/** Whether two outlines list the same headings, so an unchanged one causes no new drawing. */
export function sameOutline(a: OutlineEntry[], b: OutlineEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every((entry, at) => {
      const other = b[at];
      return (
        other !== undefined &&
        entry.id === other.id &&
        entry.level === other.level &&
        entry.text === other.text &&
        entry.depth === other.depth &&
        entry.root === other.root
      );
    })
  );
}

/**
 * Where a heading counts as passed, measured from the top of the view: `line`, moving down to the
 * bottom of the view over the last stretch of scrolling. The last headings of a page never reach the
 * top; this way they still get their turn, in order, and at the very end the last visible one is
 * marked. `range` is how far the view scrolls in all.
 */
export function readingLine(
  scrollTop: number,
  range: number,
  viewHeight: number,
  line: number,
): number {
  const reach = Math.max(0, viewHeight - line);
  const stretch = Math.min(reach, range);
  if (stretch <= 0) return line;
  const rest = Math.max(0, range - scrollTop);
  return line + reach * Math.min(1, Math.max(0, 1 - rest / stretch));
}

/**
 * The heading the reader is in: the last one whose top has passed `line` (a distance from the top of
 * the view), or none while the first heading is still below it. `tops` are the headings' tops in the
 * same measure, `null` for one that is not on the page (e.g. inside a closed toggle).
 */
export function currentEntry(tops: (number | null)[], line: number): number {
  let current = -1;
  tops.forEach((top, at) => {
    if (top !== null && top <= line) current = at;
  });
  return current;
}
