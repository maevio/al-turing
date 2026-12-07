// Test content for measurements (self-test "large-page", D-19): the stored state of a page with
// `count` paragraphs, built with the real editor schema.
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYDoc } from "@blocknote/core/yjs";
import * as Y from "yjs";
import { CONTENT_FRAGMENT, schema } from "./schema";

export function pageStateWithBlocks(count: number): Uint8Array {
  const editor = BlockNoteEditor.create({ schema });
  const blocks = Array.from({ length: count }, (_, index) => ({
    type: "paragraph" as const,
    content: `Absatz ${index + 1} mit etwas Text, damit die Seite realistisch groß ist.`,
  }));
  return Y.encodeStateAsUpdate(blocksToYDoc(editor, blocks, CONTENT_FRAGMENT));
}

/** Types one character into the text of block `index` and returns the resulting update. */
export function typeIntoBlock(doc: Y.Doc, index: number): Uint8Array {
  const texts = [
    ...doc.getXmlFragment(CONTENT_FRAGMENT).createTreeWalker((node) => node instanceof Y.XmlText),
  ];
  const text = texts[Math.min(index, texts.length - 1)];
  if (!(text instanceof Y.XmlText)) throw new Error("page has no text");
  let update: Uint8Array | null = null;
  const capture = (bytes: Uint8Array) => {
    update = bytes;
  };
  doc.once("update", capture);
  text.insert(0, "x");
  if (!update) throw new Error("no update produced");
  return update;
}
