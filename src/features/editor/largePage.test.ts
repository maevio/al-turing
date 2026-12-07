// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYDoc } from "@blocknote/core/yjs";
import { describe, expect, it } from "vitest";
import { countBlocks, countFragmentBlocks } from "./largePage";
import { CONTENT_FRAGMENT, schema } from "./schema";

describe("large pages", () => {
  it("counts every block, nested ones included", () => {
    const editor = BlockNoteEditor.create({ schema });
    editor.replaceBlocks(editor.document, [
      { type: "paragraph", content: "Eins" },
      {
        type: "bulletListItem",
        content: "Zwei",
        children: [{ type: "bulletListItem", content: "Kind" }],
      },
      { type: "table", content: { type: "tableContent", rows: [{ cells: ["A", "B"] }] } },
    ]);
    expect(countBlocks(editor.prosemirrorState.doc)).toBe(4);
    // The stored page gives the same count without an editor (D-88).
    const doc = blocksToYDoc(editor, editor.document, CONTENT_FRAGMENT);
    expect(countFragmentBlocks(doc.getXmlFragment(CONTENT_FRAGMENT))).toBe(4);
  });
});
