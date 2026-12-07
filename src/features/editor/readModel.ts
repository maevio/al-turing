// What the read view of a very large page needs (D-88), without the editor: the page's blocks as
// plain data, the numbers of numbered lists, stand-ins for what only the app can show (page links,
// images, files, content buttons, formulas) and where a click landed in a block's text.
import { yXmlFragmentToProsemirrorJSON } from "y-prosemirror";
import type * as Y from "yjs";

/** A node of the editor's document as plain data (ProseMirror's JSON form). */
export interface PmJson {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PmJson[];
  text?: string;
}

export interface ReadModel {
  /** The top-level blocks (with their nested blocks). */
  blocks: PmJson[];
  /** The number a top-level numbered list item shows, `null` for every other block. */
  numbers: (number | null)[];
}

/** The page as the read view shows it: all of it in a few milliseconds even for 10,000 blocks. */
export function readModel(fragment: Y.XmlFragment): ReadModel {
  const root = yXmlFragmentToProsemirrorJSON(fragment) as PmJson;
  const blocks = root.content?.[0]?.content ?? [];
  return { blocks, numbers: numbersOf(blocks) };
}

/**
 * Numbers of numbered list items. Each block is shown on its own, so the editor's counting (which
 * looks at the neighbours) is done here: an item continues the one before it, a list starts at its
 * first item's `start` or at 1.
 */
export function numbersOf(blocks: PmJson[]): (number | null)[] {
  let previous: number | null = null;
  return blocks.map((block) => {
    const content = block.content?.[0];
    if (content?.type !== "numberedListItem") {
      previous = null;
      return null;
    }
    const start = Number(content.attrs?.start);
    previous =
      previous === null ? (Number.isInteger(start) && start > 0 ? start : 1) : previous + 1;
    return previous;
  });
}

/** What the read view shows with the app's own components instead of plain HTML. */
export type Placeholder =
  | { kind: "pageRef"; pageId: string }
  | { kind: "inlineMath"; source: string }
  | { kind: "date"; day: string }
  | { kind: "image" | "file" | "contentButton" | "math"; props: Record<string, unknown> };

// Marks are made of two characters from Unicode's private use area around a tag drawn at start, so
// no text of a page is ever taken for one.
const START = String.fromCharCode(0xe000);
const END = String.fromCharCode(0xe001);
const TAG = Math.random().toString(36).slice(2, 10);
const MARKER = new RegExp(`${START}${TAG}:(\\d+)${END}`);
const ATTRIBUTE = "data-read-slot";

type Item = Record<string, unknown>;
const isItem = (value: unknown): value is Item =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The block with page links, formulas, dates, images, files and content buttons replaced by marks in its text, and what each mark
 * stands for. The editor library would render those through the app's components, which need the
 * app around them; the read view puts them in where the marks are ({@link placeholderHosts}).
 */
export function withPlaceholders<B>(block: B): { block: B; placeholders: Placeholder[] } {
  const placeholders: Placeholder[] = [];
  const mark = (placeholder: Placeholder) => {
    placeholders.push(placeholder);
    return { type: "text", text: `${START}${TAG}:${placeholders.length - 1}${END}`, styles: {} };
  };
  const inline = (items: unknown[]) =>
    items.map((item) => {
      if (!isItem(item)) return item;
      const props = item.props as Item | undefined;
      if (item.type === "pageRef")
        return mark({ kind: "pageRef", pageId: String(props?.pageId ?? "") });
      if (item.type === "inlineMath")
        return mark({ kind: "inlineMath", source: String(props?.source ?? "") });
      if (item.type === "date") return mark({ kind: "date", day: String(props?.day ?? "") });
      return item;
    });
  const content = (value: unknown): unknown => {
    if (Array.isArray(value)) return inline(value);
    if (!isItem(value) || value.type !== "tableContent" || !Array.isArray(value.rows)) return value;
    const cell = (one: unknown) =>
      Array.isArray(one)
        ? inline(one)
        : isItem(one) && Array.isArray(one.content)
          ? { ...one, content: inline(one.content) }
          : one;
    const row = (one: unknown) =>
      isItem(one) && Array.isArray(one.cells) ? { ...one, cells: one.cells.map(cell) } : one;
    return { ...value, rows: value.rows.map(row) };
  };
  const visit = (one: unknown): unknown => {
    if (!isItem(one)) return one;
    const children = Array.isArray(one.children) ? one.children.map(visit) : one.children;
    if (
      one.type === "image" ||
      one.type === "file" ||
      one.type === "contentButton" ||
      one.type === "math"
    ) {
      const props = isItem(one.props) ? one.props : {};
      return {
        id: one.id,
        type: "paragraph",
        content: [mark({ kind: one.type, props })],
        children,
      };
    }
    return { ...one, content: content(one.content), children };
  };
  return { block: visit(block) as B, placeholders };
}

/**
 * Puts an empty element where each mark stands and returns it with what it stands for. A page link
 * takes the place of its mark in the text; an image, file or content button takes over the whole block
 * content, which then says what kind it is (for the editor's styles).
 */
export function placeholderHosts(
  root: HTMLElement,
  placeholders: Placeholder[],
): { host: HTMLElement; placeholder: Placeholder }[] {
  const document = root.ownerDocument;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  const found: { host: HTMLElement; placeholder: Placeholder }[] = [];
  for (const text of texts) {
    let rest: Text | null = text;
    while (rest) {
      const match = MARKER.exec(rest.data);
      if (!match) break;
      const marked = rest.splitText(match.index);
      const after = marked.splitText(match[0].length);
      const placeholder = placeholders[Number(match[1])];
      if (!placeholder) {
        marked.remove();
      } else if (
        placeholder.kind === "pageRef" ||
        placeholder.kind === "inlineMath" ||
        placeholder.kind === "date"
      ) {
        const host = document.createElement("span");
        host.setAttribute(ATTRIBUTE, "");
        marked.replaceWith(host);
        found.push({ host, placeholder });
      } else {
        const host = document.createElement("div");
        host.setAttribute(ATTRIBUTE, "");
        const blockContent = marked.parentElement?.closest(".bn-block-content");
        if (blockContent) {
          blockContent.setAttribute("data-content-type", placeholder.kind);
          if (placeholder.kind === "image" || placeholder.kind === "file")
            blockContent.setAttribute("data-file-block", "");
          blockContent.replaceChildren(host);
        } else {
          marked.replaceWith(host);
        }
        found.push({ host, placeholder });
      }
      rest = after.isConnected ? after : null;
    }
  }
  return found;
}

/**
 * How many characters lie between the start of a block's text and a point in it, counted as the
 * editor counts: an app component in the text (a page link) is one position.
 */
export function offsetIn(inline: Node, target: Node, targetOffset: number): number {
  let count = 0;
  let done = false;
  const visit = (node: Node) => {
    if (done) return;
    if (node instanceof Element && node.hasAttribute(ATTRIBUTE)) {
      count += 1;
      if (node.contains(target)) done = true;
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      if (node === target) {
        count += targetOffset;
        done = true;
      } else {
        count += (node as Text).data.length;
      }
      return;
    }
    const children = [...node.childNodes];
    const until = node === target ? Math.min(targetOffset, children.length) : children.length;
    for (const child of children.slice(0, until)) {
      visit(child);
      if (done) return;
    }
    if (node === target) done = true;
  };
  visit(inline);
  return count;
}
