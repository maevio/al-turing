// Comparing two states of a page (OFF-03, D-62): blocks are matched by their id, so a block that
// was edited stays one row with its words marked, and a block that only moved is not mistaken for
// one removed and one added.
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc";
import { dayText } from "../../ui/dateFormat";

// BlockNote's storage layout: groups of containers; a container holds the block's own content
// element and, if it has children, one nested group.
export const GROUP = "blockGroup";
export const CONTAINER = "blockContainer";

export interface Block {
  id: string;
  depth: number;
  /** The block type, e.g. "paragraph" or "heading". */
  type: string;
  /** Heading level, checked state and similar, as stored. */
  props: Record<string, string>;
  /** Plain text for reading; page links appear as their title. */
  text: string;
  /** Everything stored about the block itself (not its children): equal means unchanged. */
  signature: string;
}

export type Status = "same" | "changed" | "removed" | "added" | "moved";

/** One row of the side-by-side view: the block in the older state, the newer one, or both. */
export interface Row {
  status: Status;
  before?: Block;
  after?: Block;
}

export type PageTitle = (pageId: string) => string;

/** The block containers of a page in reading order, with how deep each one is nested. */
export function containers(fragment: Y.XmlFragment): { container: Y.XmlElement; depth: number }[] {
  const found: { container: Y.XmlElement; depth: number }[] = [];
  const visit = (group: Y.XmlElement | Y.XmlFragment, depth: number) => {
    for (const node of group.toArray()) {
      if (!(node instanceof Y.XmlElement)) continue;
      if (node.nodeName === GROUP) {
        visit(node, depth);
      } else if (node.nodeName === CONTAINER) {
        found.push({ container: node, depth });
        const children = childGroup(node);
        if (children) visit(children, depth + 1);
      }
    }
  };
  visit(fragment, 0);
  return found;
}

export function contentOf(container: Y.XmlElement): Y.XmlElement | undefined {
  return container
    .toArray()
    .find((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName !== GROUP);
}

export function childGroup(container: Y.XmlElement): Y.XmlElement | undefined {
  return container
    .toArray()
    .find((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName === GROUP);
}

function textOf(node: Y.XmlElement | Y.XmlText, pageTitle: PageTitle): string {
  if (node instanceof Y.XmlText) {
    return (node.toDelta() as { insert: unknown }[])
      .map((part) => (typeof part.insert === "string" ? part.insert : ""))
      .join("");
  }
  if (node.nodeName === "pageRef") return pageTitle(String(node.getAttribute("pageId") ?? ""));
  if (node.nodeName === "inlineMath") return `$${String(node.getAttribute("source") ?? "")}$`;
  if (node.nodeName === "date") return dayText(String(node.getAttribute("day") ?? ""));
  const children = node.toArray().filter((child) => !(child instanceof Y.XmlHook));
  // Tables: one line per row, cells side by side.
  if (node.nodeName === "table") {
    return children.map((row) => textOf(row as Y.XmlElement, pageTitle)).join("\n");
  }
  if (node.nodeName === "tableRow") {
    return children.map((cell) => textOf(cell as Y.XmlElement, pageTitle)).join(" | ");
  }
  return children.map((child) => textOf(child as Y.XmlElement | Y.XmlText, pageTitle)).join("");
}

/** The blocks of a stored page state, in reading order. */
export function pageBlocks(state: Uint8Array, pageTitle: PageTitle): Block[] {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  const blocks = containers(doc.getXmlFragment(CONTENT_FRAGMENT)).flatMap(
    ({ container, depth }) => {
      const id = container.getAttribute("id");
      const content = contentOf(container);
      if (typeof id !== "string" || !content) return [];
      const props = Object.fromEntries(
        Object.entries(content.getAttributes()).map(([key, value]) => [key, String(value)]),
      );
      // Media blocks have no text of their own; their file name stands in for it, and a formula's
      // source for the formula.
      const text = textOf(content, pageTitle) || props.caption || props.name || props.source || "";
      return [{ id, depth, type: content.nodeName, props, text, signature: content.toString() }];
    },
  );
  doc.destroy();
  return blocks;
}

/**
 * Longest increasing subsequence (as positions into `values`): the largest set of common blocks
 * that kept their order. O(n log n), so even very large pages compare instantly.
 */
function increasingRun(values: number[]): Set<number> {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  values.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const tail = values[tails[middle] ?? 0] ?? 0;
      if (tail < value) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[index] = tails[low - 1] as number;
    tails[low] = index;
  });
  const kept = new Set<number>();
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index] as number) {
    kept.add(index);
  }
  return kept;
}

/** Lines up two states block by block. */
export function compareBlocks(before: Block[], after: Block[]): Row[] {
  const beforeIndex = new Map(before.map((block, index) => [block.id, index]));
  const afterIds = new Set(after.map((block) => block.id));
  const common = after.filter((block) => beforeIndex.has(block.id));
  const kept = increasingRun(common.map((block) => beforeIndex.get(block.id) as number));
  const anchors = new Set(common.filter((_, index) => kept.has(index)).map((block) => block.id));

  // Where the next block that kept its place stood before: blocks removed up to there are listed
  // ahead of the new ones in between, like any side-by-side comparison does.
  const nextAnchor = new Array<number>(after.length + 1).fill(before.length);
  for (let index = after.length - 1; index >= 0; index--) {
    const id = (after[index] as Block).id;
    nextAnchor[index] = anchors.has(id)
      ? (beforeIndex.get(id) as number)
      : (nextAnchor[index + 1] as number);
  }

  const rows: Row[] = [];
  let b = 0;
  // A block that moved is listed once, where it is now; only removed ones are left at the old place.
  const flushBefore = (until: number) => {
    for (; b < until; b++) {
      const block = before[b] as Block;
      if (!afterIds.has(block.id)) rows.push({ status: "removed", before: block });
    }
  };
  after.forEach((block, position) => {
    const index = beforeIndex.get(block.id);
    flushBefore(nextAnchor[position] as number);
    if (index === undefined) {
      rows.push({ status: "added", after: block });
      return;
    }
    const old = before[index] as Block;
    let status: Status = "moved";
    if (anchors.has(block.id)) {
      // Same place in reading order but indented or outdented: moved as well.
      status =
        old.signature !== block.signature
          ? "changed"
          : old.depth !== block.depth
            ? "moved"
            : "same";
      b = index + 1;
    }
    rows.push({ status, before: old, after: block });
  });
  flushBefore(before.length);
  return rows;
}

export interface Piece {
  text: string;
  kind: "same" | "removed" | "added";
}

// Words, runs of spaces and single punctuation marks: edits read like a person would describe them.
const TOKENS = /\p{L}[\p{L}\p{M}\p{N}'’-]*|\p{N}+|\s+|./gsu;

/** Above this many token pairs the middle part is marked as replaced as a whole. */
const MAX_CELLS = 250_000;

/** Word differences between two texts: the pieces of the old text and of the new one. */
export function diffWords(oldText: string, newText: string): { before: Piece[]; after: Piece[] } {
  const a = oldText.match(TOKENS) ?? [];
  const c = newText.match(TOKENS) ?? [];
  let start = 0;
  while (start < a.length && start < c.length && a[start] === c[start]) start++;
  let endA = a.length;
  let endC = c.length;
  while (endA > start && endC > start && a[endA - 1] === c[endC - 1]) {
    endA--;
    endC--;
  }
  const before: Piece[] = [];
  const after: Piece[] = [];
  const push = (list: Piece[], text: string, kind: Piece["kind"]) => {
    if (!text) return;
    const last = list.at(-1);
    if (last?.kind === kind) last.text += text;
    else list.push({ text, kind });
  };
  const head = a.slice(0, start).join("");
  push(before, head, "same");
  push(after, head, "same");

  const middleA = a.slice(start, endA);
  const middleC = c.slice(start, endC);
  const rows = middleA.length;
  const cols = middleC.length;
  if (rows * cols > MAX_CELLS) {
    push(before, middleA.join(""), "removed");
    push(after, middleC.join(""), "added");
  } else {
    // Classic longest common subsequence table, read back from the start.
    const width = cols + 1;
    const table = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        table[i * width + j] =
          middleA[i] === middleC[j]
            ? (table[(i + 1) * width + j + 1] as number) + 1
            : Math.max(table[(i + 1) * width + j] as number, table[i * width + j + 1] as number);
      }
    }
    let i = 0;
    let j = 0;
    while (i < rows || j < cols) {
      if (i < rows && j < cols && middleA[i] === middleC[j]) {
        push(before, middleA[i] as string, "same");
        push(after, middleC[j] as string, "same");
        i++;
        j++;
      } else if (
        j < cols &&
        (i >= rows ||
          (table[i * width + j + 1] as number) >= (table[(i + 1) * width + j] as number))
      ) {
        push(after, middleC[j] as string, "added");
        j++;
      } else {
        push(before, middleA[i] as string, "removed");
        i++;
      }
    }
  }
  const tail = a.slice(endA).join("");
  push(before, tail, "same");
  push(after, tail, "same");
  return { before, after };
}

export interface Summary {
  changed: number;
  removed: number;
  added: number;
  moved: number;
}

export function summarize(rows: Row[]): Summary {
  const summary: Summary = { changed: 0, removed: 0, added: 0, moved: 0 };
  for (const row of rows) {
    if (row.status !== "same") summary[row.status]++;
  }
  return summary;
}

/** What the view shows: changed rows with a little unchanged context, the rest folded away. */
export type Shown =
  | { kind: "row"; row: Row; index: number }
  | { kind: "folded"; from: number; count: number };

export function foldUnchanged(
  rows: Row[],
  context: number,
  unfolded: ReadonlySet<number>,
): Shown[] {
  const near = new Array<boolean>(rows.length).fill(false);
  rows.forEach((row, index) => {
    if (row.status === "same") return;
    for (
      let k = Math.max(0, index - context);
      k <= Math.min(rows.length - 1, index + context);
      k++
    ) {
      near[k] = true;
    }
  });
  const shown: Shown[] = [];
  let index = 0;
  while (index < rows.length) {
    if (near[index] || unfolded.has(index)) {
      shown.push({ kind: "row", row: rows[index] as Row, index });
      index++;
      continue;
    }
    const from = index;
    while (index < rows.length && !near[index] && !unfolded.has(index)) index++;
    shown.push({ kind: "folded", from, count: index - from });
  }
  return shown;
}
