// @vitest-environment happy-dom
// Contract between the editor and the Rust indexer (M4-1): this test writes a page document with the
// real editor schema as a binary fixture that crates/notiz-core/tests/indexer.rs reads.
// If the format changes, regenerate with UPDATE_FIXTURES=1 npx vitest run src/features/editor/pageFixture.test.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYXmlFragment, yDocToBlocks } from "@blocknote/core/yjs";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CONTENT_FRAGMENT, schema } from "./schema";

// Tests run from the project folder (happy-dom gives import.meta.url no file: scheme).
const FIXTURE = join(process.cwd(), "crates/notiz-core/tests/fixtures/page-v1.bin");
// The same page after the core exported and imported it (crates/notiz-core/tests/export.rs).
const IMPORTED = join(process.cwd(), "crates/notiz-core/tests/fixtures/page-v1-imported.bin");

function buildFixture(): Uint8Array {
  const editor = BlockNoteEditor.create({ schema });
  const doc = new Y.Doc();
  doc.clientID = 1; // deterministic bytes
  editor.replaceBlocks(editor.document, [
    {
      id: "b-1",
      type: "heading",
      props: { level: 1 },
      content: "Kühlschrank reparieren",
    },
    {
      id: "b-2",
      type: "paragraph",
      content: [
        { type: "text", text: "Der Techniker kommt ", styles: {} },
        { type: "text", text: "Dienstag", styles: { bold: true } },
        { type: "text", text: ", siehe ", styles: {} },
        { type: "pageRef", props: { pageId: "p-garten" } },
        { type: "text", text: " und ", styles: {} },
        { type: "link", href: "https://example.org/", content: "Anleitung" },
        { type: "text", text: ".", styles: {} },
      ],
    },
    {
      id: "b-3",
      type: "bulletListItem",
      content: "Ersatzteil bestellen",
      children: [
        {
          id: "b-4",
          type: "checkListItem",
          props: { checked: true },
          content: "Größe messen",
        },
      ],
    },
    { id: "b-5", type: "quote", content: "Nicht vergessen: Strom abschalten" },
    { id: "b-6", type: "codeBlock", content: "let maß = 1;" },
    {
      id: "b-7",
      type: "table",
      content: {
        type: "tableContent",
        rows: [{ cells: ["Teil", "Preis"] }, { cells: ["Dichtung", "12 €"] }],
      },
    },
    {
      id: "b-8",
      type: "paragraph",
      content: [
        { type: "text", text: "Mehr unter ", styles: {} },
        { type: "pageRef", props: { pageId: "p-projekte" } },
      ],
    },
    {
      id: "b-9",
      type: "image",
      props: { url: `attachment:${"ab".repeat(32)}`, name: "Foto.png" },
    },
  ]);
  // The editor fills in every default, as when a person writes the page.
  blocksToYXmlFragment(editor, editor.document, doc.getXmlFragment(CONTENT_FRAGMENT));
  return Y.encodeStateAsUpdate(doc);
}

describe("page fixture for the Rust indexer", () => {
  it("matches the committed fixture", () => {
    const bytes = buildFixture();
    if (process.env.UPDATE_FIXTURES === "1" || !existsSync(FIXTURE)) {
      writeFileSync(FIXTURE, bytes);
    }
    expect(new Uint8Array(readFileSync(FIXTURE))).toEqual(bytes);
  });

  it("opens with the same blocks after export and import by the core (IO-15)", () => {
    const blocksOf = (path: string) => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, new Uint8Array(readFileSync(path)));
      return yDocToBlocks(BlockNoteEditor.create({ schema }), doc, CONTENT_FRAGMENT);
    };
    const imported = blocksOf(IMPORTED);
    expect(imported).toEqual(blocksOf(FIXTURE));
    expect(JSON.stringify(imported)).toContain("Dienstag");
  });
});

// The core's Markdown export reads a notice box (ED-09) as the element `callout` with the attribute
// `kind` (export/markdown.rs); the history view reads the same attribute.
it("stores a notice box as the element and attribute the core reads", () => {
  const editor = BlockNoteEditor.create({ schema });
  editor.replaceBlocks(editor.document, [
    {
      type: "callout",
      props: { kind: "warning" },
      content: "Achtung",
      children: [{ type: "paragraph", content: "Darin" }],
    },
    { type: "callout", content: "Ohne Art" },
  ]);
  const doc = new Y.Doc();
  blocksToYXmlFragment(editor, editor.document, doc.getXmlFragment(CONTENT_FRAGMENT));
  const boxes = doc
    .getXmlFragment(CONTENT_FRAGMENT)
    .createTreeWalker((node) => node instanceof Y.XmlElement && node.nodeName === "callout");
  expect(
    [...boxes].map((box) => [
      (box as Y.XmlElement).getAttribute("kind"),
      (box as Y.XmlElement).toString().replace(/<[^>]+>/g, ""),
    ]),
  ).toEqual([
    ["warning", "Achtung"],
    ["note", "Ohne Art"],
  ]);
});
