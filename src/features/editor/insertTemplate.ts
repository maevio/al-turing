// What a click on a content button does (TPL-06, D-111): the blocks of the template copy go in
// right below the button through the editor, so they are one step of the page's undo – together
// with the markers of those blocks (M14-6), which are written with the editor's origin for that.
import { yXmlFragmentToBlocks } from "@blocknote/core/yjs";
import { ySyncPluginKey, yUndoPluginKey } from "y-prosemirror";
import type * as Y from "yjs";
import { copyMarkers } from "../markers/markers";
import type { InsertResult } from "./contentButton";
import { CONTENT_FRAGMENT, type schema } from "./schema";
import { blockIdsOf } from "./splitPage";

type Editor = typeof schema.BlockNoteEditor;

/**
 * Inserts the blocks of `content` (a fresh copy of a template) after the block `at`. `pageDoc` is
 * the page's document when its blocks carry markers; a text container on a canvas has none.
 */
export function insertTemplateCopy(
  editor: Editor,
  at: string,
  content: Y.Doc,
  pageDoc: Y.Doc | null,
): InsertResult {
  const button = editor.getBlock(at);
  // Removed while the template was being read (another device, a quick undo): nothing to do.
  if (!button) return "missing";
  const blocks = yXmlFragmentToBlocks(editor, content.getXmlFragment(CONTENT_FRAGMENT));
  if (blocks.length === 0) return "empty";
  const undo = yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager;
  undo?.stopCapturing();
  // The copy has new ids already; the editor keeps them, so the copied markers find their blocks.
  editor.insertBlocks(blocks, button, "after");
  if (pageDoc) {
    pageDoc.transact(() => copyMarkers(content, pageDoc, blockIdsOf(blocks)), ySyncPluginKey);
  }
  undo?.stopCapturing();
  return "inserted";
}
