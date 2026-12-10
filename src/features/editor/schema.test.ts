// @vitest-environment happy-dom
// Export snapshot (ROADMAP M3-2): every MVP block type with nesting and inline styles must survive
// the way a page is stored – BlockNote → Yjs update bytes → fresh Y.Doc → BlockNote. The snapshot
// pins the stored structure, so a BlockNote update that changes it shows up as a failing test.
import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";
import { blocksToYDoc, yDocToBlocks } from "@blocknote/core/yjs";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CONTENT_FRAGMENT, schema } from "./schema";

type Blocks = PartialBlock<
  typeof schema.blockSchema,
  typeof schema.inlineContentSchema,
  typeof schema.styleSchema
>[];

const sample: Blocks = [
  { type: "heading", props: { level: 1 }, content: "Kapitel" },
  { type: "heading", props: { level: 2 }, content: "Abschnitt" },
  { type: "heading", props: { level: 3 }, content: "Teil" },
  {
    type: "paragraph",
    content: [
      { type: "text", text: "fett", styles: { bold: true } },
      { type: "text", text: " kursiv", styles: { italic: true } },
      { type: "text", text: " unterstrichen", styles: { underline: true } },
      { type: "text", text: " durchgestrichen", styles: { strike: true } },
      { type: "text", text: " code", styles: { code: true } },
      { type: "text", text: " x", styles: {} },
      { type: "text", text: "2", styles: { superscript: true } },
      { type: "text", text: " H", styles: {} },
      { type: "text", text: "2", styles: { subscript: true } },
      { type: "text", text: "O", styles: {} },
    ],
  },
  {
    type: "bulletListItem",
    content: "Punkt",
    children: [{ type: "bulletListItem", content: "Unterpunkt" }],
  },
  { type: "numberedListItem", content: "Erstens" },
  {
    type: "paragraph",
    content: ["Siehe ", { type: "pageRef", props: { pageId: "0199-ziel" } }, " dort"],
  },
  { type: "checkListItem", props: { checked: true }, content: "Erledigt" },
  { type: "checkListItem", content: "Offen" },
  {
    type: "toggleListItem",
    content: "Aufklappen",
    children: [{ type: "paragraph", content: "Innen" }],
  },
  { type: "quote", content: "Zitat" },
  {
    type: "callout",
    props: { kind: "warning" },
    content: "Achtung",
    children: [{ type: "bulletListItem", content: "Darin" }],
  },
  { type: "callout", content: "Hinweis ohne Art" },
  { type: "codeBlock", content: "let x = 1;" },
  { type: "divider" },
  {
    type: "table",
    content: {
      type: "tableContent",
      rows: [{ cells: ["A", "B"] }, { cells: ["1", "2"] }],
    },
  },
  {
    type: "image",
    props: { url: `attachment:${"ab".repeat(32)}`, name: "Foto.png", caption: "Unterschrift" },
  },
  { type: "contentButton", props: { label: "Neuer Tag", templateId: "0199-vorlage" } },
  { type: "math", props: { source: "\\int_0^1 x^2\\,dx" } },
  {
    type: "paragraph",
    content: ["Fläche ", { type: "inlineMath", props: { source: "\\pi r^2" } }, " eines Kreises"],
  },
  {
    type: "paragraph",
    content: ["Abgabe am ", { type: "date", props: { day: "2026-12-04" } }, " oder später"],
  },
];

/** Block ids are random; everything else must match exactly. */
function withoutIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutIds);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "id")
        .map(([key, inner]) => [key, withoutIds(inner)]),
    );
  }
  return value;
}

describe("editor schema", () => {
  it("stores all MVP block types losslessly through Yjs", () => {
    const editor = BlockNoteEditor.create({ schema });
    const stored = Y.encodeStateAsUpdate(blocksToYDoc(editor, sample, CONTENT_FRAGMENT));

    const reloaded = new Y.Doc();
    Y.applyUpdate(reloaded, stored);
    const blocks = yDocToBlocks(editor, reloaded, CONTENT_FRAGMENT);

    expect(blocks.map((block) => block.type)).toEqual([
      "heading",
      "heading",
      "heading",
      "paragraph",
      "bulletListItem",
      "numberedListItem",
      "paragraph",
      "checkListItem",
      "checkListItem",
      "toggleListItem",
      "quote",
      "callout",
      "callout",
      "codeBlock",
      "divider",
      "table",
      "image",
      "contentButton",
      "math",
      "paragraph",
      "paragraph",
    ]);
    expect(withoutIds(blocks)).toMatchSnapshot();
  });

  it("stores formulas under the names the core reads for search and Markdown (ED-16)", () => {
    const editor = BlockNoteEditor.create({ schema });
    const doc = blocksToYDoc(editor, sample, CONTENT_FRAGMENT);
    // crates/notiz-core: crdt_text.rs FORMULA_BLOCK / FORMULA_INLINE / FORMULA_SOURCE.
    const formulas = Array.from(
      doc.getXmlFragment(CONTENT_FRAGMENT).createTreeWalker((node) => node instanceof Y.XmlElement),
    )
      .filter((node): node is Y.XmlElement => node instanceof Y.XmlElement)
      .filter((node) => node.nodeName === "math" || node.nodeName === "inlineMath")
      .map((node) => [node.nodeName, node.getAttribute("source")]);
    expect(formulas).toEqual([
      ["math", "\\int_0^1 x^2\\,dx"],
      ["inlineMath", "\\pi r^2"],
    ]);
  });

  it("stores a date under the names the core reads for search and Markdown (ED-25)", () => {
    const editor = BlockNoteEditor.create({ schema });
    const doc = blocksToYDoc(editor, sample, CONTENT_FRAGMENT);
    // crates/notiz-core: crdt_text.rs DATE_INLINE / DATE_DAY.
    expect(doc.getXmlFragment(CONTENT_FRAGMENT).toString()).toContain(
      '<date day="2026-12-04"></date>',
    );
  });

  it("has images and files, but no video or audio blocks yet (M6)", () => {
    const types = Object.keys(schema.blockSchema);
    expect(types).toContain("image");
    expect(types).toContain("file");
    for (const media of ["video", "audio"]) expect(types).not.toContain(media);
  });

  it("keeps the file block in the library's format (MED-02)", () => {
    expect(Object.keys(schema.blockSchema.file.propSchema).sort()).toEqual([
      "backgroundColor",
      "caption",
      "name",
      "url",
    ]);
    // A dropped image stays an image; any other file becomes a file block (BH-DND-09).
    const types = Object.keys(schema.blockSchema);
    expect(types.indexOf("file")).toBeLessThan(types.indexOf("image"));
  });
});
