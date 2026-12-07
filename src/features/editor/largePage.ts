// Large pages (D-19, D-88): the editor always builds the whole page, so beyond a few thousand blocks
// opening and starting to edit get slow. Such pages first show a read view, and a hint offers to
// split them.
import type { EditorState } from "prosemirror-state";
import { useEffect, useState } from "react";
import * as Y from "yjs";
import type { schema } from "./schema";

/**
 * From here on the page shows the hint to split it (D-19, D-88). Opening is fast at any size since the
 * read view; what stays slow is getting the editor ready, here more than about 6 seconds. (The spec
 * suggests 20,000 for an editor that never builds the whole page.)
 */
export const LARGE_PAGE_BLOCKS = 5000;
/** Above this a page opens in the read view (D-88): building the editor takes about a second here. */
export const READ_VIEW_BLOCKS = 2000;
const RECOUNT_DELAY_MS = 1000;
const BLOCK = "blockContainer";

export function countBlocks(doc: EditorState["doc"]): number {
  let count = 0;
  doc.descendants((node) => {
    if (node.type.name === BLOCK) count++;
    // Text inside a block never contains further blocks.
    return !node.isTextblock;
  });
  return count;
}

/** Number of blocks in a stored page, nested ones included, without building an editor for it. */
export function countFragmentBlocks(fragment: Y.XmlFragment): number {
  let count = 0;
  for (const node of fragment.createTreeWalker(
    (one) => one instanceof Y.XmlElement && one.nodeName === BLOCK,
  )) {
    if (node) count++;
  }
  return count;
}

/** Number of blocks of the page, recounted shortly after changes. */
export function useBlockCount(editor: typeof schema.BlockNoteEditor): number {
  const [count, setCount] = useState(() => countBlocks(editor.prosemirrorState.doc));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const recount = () => setCount(countBlocks(editor.prosemirrorState.doc));
    recount();
    const stop = editor.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(recount, RECOUNT_DELAY_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [editor]);
  return count;
}
