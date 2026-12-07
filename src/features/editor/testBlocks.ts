// Blocks as the editor writes and reads them, for tests of other modules: only features/editor
// imports BlockNote (D-04), so they build and read page documents through these two functions.
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYDoc, yXmlFragmentToBlocks } from "@blocknote/core/yjs";
import type * as Y from "yjs";
import { CONTENT_FRAGMENT, schema } from "./schema";

type Block = typeof schema.Block;
type PartialBlock = typeof schema.PartialBlock;

let editor: typeof schema.BlockNoteEditor | null = null;
const shared = () => {
  editor ??= BlockNoteEditor.create({ schema });
  return editor;
};

/** A page document holding these blocks. */
export function docWithBlocks(blocks: PartialBlock[]): Y.Doc {
  return blocksToYDoc(shared(), blocks, CONTENT_FRAGMENT);
}

/** The blocks of a page document. */
export function blocksOf(doc: Y.Doc): Block[] {
  return yXmlFragmentToBlocks(shared(), doc.getXmlFragment(CONTENT_FRAGMENT));
}
