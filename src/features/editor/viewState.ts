// Cursor and scroll position per page, so a page opens where it was left – also after a restart
// (BH-FOC-07). Device-local view state in localStorage, like the expanded tree rows.
import { TextSelection } from "prosemirror-state";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;

export interface PageViewState {
  blockId: string;
  /** Character offset inside the block's text. */
  offset: number;
  scrollTop: number;
}

const KEY = "ui.pageViews";
const MAX_PAGES = 200;

function readAll(): Record<string, PageViewState> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, PageViewState>) : {};
  } catch {
    return {};
  }
}

export function loadViewState(pageId: string): PageViewState | null {
  return readAll()[pageId] ?? null;
}

/** Saves the state; the pages used least recently fall out first. */
export function saveViewState(pageId: string, state: PageViewState): void {
  const all = readAll();
  delete all[pageId];
  all[pageId] = state;
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - MAX_PAGES))) delete all[old];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Not critical: the page then opens at the top.
  }
}

// BlockNote keeps every block in a "blockContainer" node that carries the block id; its first
// child holds the block's text.
const CONTAINER = "blockContainer";

export function cursorOf(editor: Editor): { blockId: string; offset: number } | null {
  const { $head } = editor.prosemirrorState.selection;
  for (let depth = $head.depth; depth > 0; depth--) {
    const node = $head.node(depth);
    if (node.type.name === CONTAINER) {
      const offset = $head.parent.isTextblock ? $head.parentOffset : 0;
      return { blockId: String(node.attrs.id), offset };
    }
  }
  return null;
}

/** Puts the cursor back; does nothing if the block no longer exists or holds no text. */
export function restoreCursor(editor: Editor, cursor: { blockId: string; offset: number }): void {
  const doc = editor.prosemirrorState.doc;
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.type.name === CONTAINER && node.attrs.id === cursor.blockId) found = pos;
    return found < 0;
  });
  const text = found >= 0 ? doc.nodeAt(found)?.firstChild : null;
  if (!text?.isTextblock) return;
  const position = found + 2 + Math.min(cursor.offset, text.content.size);
  editor.transact((tr) => tr.setSelection(TextSelection.create(tr.doc, position)));
}

/** Puts the cursor at the start of a block and brings it into the middle of the view (NAV-16). */
export function goToBlock(editor: Editor, blockId: string, area: HTMLElement | null): void {
  restoreCursor(editor, { blockId, offset: 0 });
  area
    ?.querySelector(`.bn-block-outer[data-id="${CSS.escape(blockId)}"]`)
    ?.scrollIntoView({ block: "center" });
}
