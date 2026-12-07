// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYDoc, yDocToBlocks } from "@blocknote/core/yjs";
import { describe, expect, it } from "vitest";
import { linkFirstMention } from "./linkMention";
import { CONTENT_FRAGMENT, schema } from "./schema";

const editor = BlockNoteEditor.create({ schema });

function page(blocks: Parameters<typeof editor.replaceBlocks>[1]) {
  editor.replaceBlocks(editor.document, blocks);
  return blocksToYDoc(editor, editor.document, CONTENT_FRAGMENT);
}

const content = (doc: ReturnType<typeof page>) =>
  yDocToBlocks(editor, doc, CONTENT_FRAGMENT).map((block) => block.content);

describe("linking a mention (NAV-16)", () => {
  it("replaces the first mention with a page link the editor reads back", () => {
    const doc = page([
      { type: "paragraph", content: "Vorher" },
      { type: "paragraph", content: "Das gartenhaus braucht ein Dach, das Gartenhaus auch." },
    ]);
    expect(linkFirstMention(doc, "Gartenhaus", "p-garten")).toBe(true);
    expect(content(doc)[1]).toEqual([
      { type: "text", text: "Das ", styles: {} },
      { type: "pageRef", props: { pageId: "p-garten" } },
      { type: "text", text: " braucht ein Dach, das Gartenhaus auch.", styles: {} },
    ]);
    expect(content(doc)[0]).toEqual([{ type: "text", text: "Vorher", styles: {} }]);
  });

  it("keeps the formatting of what follows, and works at the start and in nested blocks", () => {
    const doc = page([
      {
        type: "bulletListItem",
        content: "Liste",
        children: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Gartenhaus ", styles: {} },
              { type: "text", text: "fett", styles: { bold: true } },
            ],
          },
        ],
      },
    ]);
    expect(linkFirstMention(doc, "Gartenhaus", "p-garten")).toBe(true);
    const [list] = yDocToBlocks(editor, doc, CONTENT_FRAGMENT);
    expect(list?.children[0]?.content).toEqual([
      { type: "pageRef", props: { pageId: "p-garten" } },
      { type: "text", text: " ", styles: {} },
      { type: "text", text: "fett", styles: { bold: true } },
    ]);
  });

  it("takes whole words only and says when there is nothing to link", () => {
    const doc = page([{ type: "paragraph", content: "Gartenhausschlüssel und Gartenhäuser" }]);
    expect(linkFirstMention(doc, "Gartenhaus", "p-garten")).toBe(false);
    expect(linkFirstMention(doc, "  ", "p-garten")).toBe(false);
    expect(content(doc)[0]).toEqual([
      { type: "text", text: "Gartenhausschlüssel und Gartenhäuser", styles: {} },
    ]);
  });
});
