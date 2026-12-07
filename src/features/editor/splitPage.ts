// "Split page from here" (D-19, BH-BIG-06): moves a top-level block and everything after it to a
// new page right after the current one. The blocks leave the old page only once the new page is
// stored, so a failure never loses anything. Undo puts the blocks back and moves the new page to
// the trash in one step; redo does both again.
import { blocksToYXmlFragment } from "@blocknote/core/yjs";
import { useEffect } from "react";
import { yUndoPluginKey } from "y-prosemirror";
import type * as Y from "yjs";
import { documents } from "../../core/ydoc";
import { copyMarkers } from "../markers/markers";
import { CONTENT_FRAGMENT, type schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;
type Block = typeof schema.Block;

/** The page changed while the new page was being stored; nothing was removed from it. */
export class SplitChangedError extends Error {
  constructor(readonly pageId: string) {
    super("the page changed while it was being split");
  }
}

/** Stack item meta key: the page a split created. */
const SPLIT_PAGE = "splitPage";

function undoManagerOf(editor: Editor): Y.UndoManager | undefined {
  return yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager;
}

/** The ids of blocks and everything nested in them. */
export function blockIdsOf(blocks: readonly Block[]): string[] {
  return blocks.flatMap((one) => [one.id, ...blockIdsOf(one.children as Block[])]);
}

/** Only a top-level block after the first one can start the new page. */
export function canSplitAt(editor: Editor, block: Block): boolean {
  // Cheap checks: converting the whole document would be slow on exactly the pages that need this.
  return editor.getParentBlock(block) === undefined && editor.getPrevBlock(block) !== undefined;
}

/** Splits the page; `createPage` makes the (unopened) target page and returns its id. */
export async function splitPageAt(
  editor: Editor,
  block: Block,
  createPage: () => Promise<string>,
  /** The page's own document: its paragraph markers go along (M14-6). */
  sourceDoc?: Y.Doc,
): Promise<string> {
  const index = editor.document.findIndex((candidate) => candidate.id === block.id);
  if (index <= 0) throw new Error("only a top-level block after the first one can start a page");
  const moving = editor.document.slice(index);
  const pageId = await createPage();
  const doc = await documents.acquire(pageId);
  try {
    // Same ids and children as before: links to these blocks keep working.
    blocksToYXmlFragment(editor, moving, doc.getXmlFragment(CONTENT_FRAGMENT));
    if (sourceDoc) copyMarkers(sourceDoc, doc, blockIdsOf(moving));
  } finally {
    // Resolves only once the new page is stored (or kept in the emergency journal).
    await documents.release(pageId);
  }
  // Storing may have taken a while (e.g. while the disk was full). If a moving block was edited in
  // the meantime, the new page has the older state: keep both instead of losing the edit.
  const unchanged = moving.every(
    (block) => JSON.stringify(editor.getBlock(block.id)) === JSON.stringify(block),
  );
  if (!unchanged) throw new SplitChangedError(pageId);
  undoManagerOf(editor)?.once("stack-item-added", ({ stackItem }) => {
    stackItem.meta.set(SPLIT_PAGE, pageId);
  });
  editor.removeBlocks(moving.map((moved) => moved.id));
  return pageId;
}

/** Couples undo/redo of a split with moving the new page to the trash and back. */
export function useSplitUndo(
  editor: Editor,
  trash: (pageId: string) => void,
  restore: (pageId: string) => void,
): void {
  useEffect(() => {
    const undo = undoManagerOf(editor);
    if (!undo) return;
    const onPopped = ({
      stackItem,
      type,
    }: {
      stackItem: Y.UndoManager["undoStack"][number];
      type: "undo" | "redo";
    }) => {
      const pageId = stackItem.meta.get(SPLIT_PAGE);
      if (typeof pageId !== "string") return;
      // The step that reverses this one was just pushed onto the other stack.
      const counterpart = type === "undo" ? undo.redoStack.at(-1) : undo.undoStack.at(-1);
      counterpart?.meta.set(SPLIT_PAGE, pageId);
      if (type === "undo") trash(pageId);
      else restore(pageId);
    };
    undo.on("stack-item-popped", onPopped);
    return () => undo.off("stack-item-popped", onPopped);
  }, [editor, trash, restore]);
}
