// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { describe, expect, it } from "vitest";
import { timeLimit } from "../../test/timing";
import { fold } from "../search/fold";
import { findMatches, firstOccurrence } from "./findInPage";
import { schema } from "./schema";

function editorWith(...lines: string[]) {
  const editor = BlockNoteEditor.create({ schema });
  editor.replaceBlocks(
    editor.document,
    lines.map((content) => ({ type: "paragraph" as const, content })),
  );
  return editor;
}

function found(editor: ReturnType<typeof editorWith>, ...words: string[]) {
  const range = firstOccurrence(editor, words.map(fold));
  return range && editor.prosemirrorState.doc.textBetween(range.from, range.to);
}

describe("first occurrence of search words in a page", () => {
  it("finds the whole word in the original spelling", () => {
    const editor = editorWith("Milch und Brot", "Neuer Kühlschrank für die Küche");
    expect(found(editor, "kuehlschrank")).toBe("Kühlschrank");
    expect(found(editor, "KUEC")).toBe("Küche");
    expect(found(editor, "strasse")).toBeNull();
  });

  it("only matches at the start of words, first place in the page wins", () => {
    const editor = editorWith("Großbaustelle", "🍀 Große Straße", "Straßenbahn");
    expect(found(editor, "strasse")).toBe("Straße");
    expect(found(editor, "baustelle")).toBeNull();
    expect(found(editor, "bahn", "gross")).toBe("Großbaustelle");
  });
});

describe("all hits of a query in a page (SR-02)", () => {
  const hits = (editor: ReturnType<typeof editorWith>, query: string) => {
    const doc = editor.prosemirrorState.doc;
    return findMatches(doc, fold(query)).map((range) => doc.textBetween(range.from, range.to));
  };

  it("finds every place, also inside words, in the original spelling", () => {
    const editor = editorWith("Kühlschrank und Kuehlschrank", "Großer Kühlschrank");
    expect(hits(editor, "kühl")).toEqual(["Kühl", "Kuehl", "Kühl"]);
    expect(hits(editor, "schrank")).toEqual(["schrank", "schrank", "schrank"]);
    expect(hits(editor, "SS")).toEqual(["ß"]);
    expect(hits(editor, "s")).toHaveLength(4);
    expect(hits(editor, "   ")).toEqual([]);
  });

  it("finds words across formatting, but not across page links", () => {
    const editor = BlockNoteEditor.create({ schema });
    editor.replaceBlocks(editor.document, [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Kühl", styles: { bold: true } },
          { type: "text", text: "schrank vor ", styles: {} },
          { type: "pageRef", props: { pageId: "p-1" } },
          { type: "text", text: "Ort", styles: {} },
        ],
      },
      { type: "paragraph", content: "🍀 Garten" },
    ]);
    expect(hits(editor, "kühlschrank")).toEqual(["Kühlschrank"]);
    expect(hits(editor, "vor ort")).toEqual([]);
    expect(hits(editor, "garten")).toEqual(["Garten"]);
  });

  it("answers quickly for a large page", () => {
    const lines = Array.from(
      { length: 3000 },
      (_, index) => `Zeile ${index} mit etwas Text über Größe`,
    );
    const editor = editorWith(...lines);
    const started = performance.now();
    expect(findMatches(editor.prosemirrorState.doc, fold("grosse"))).toHaveLength(3000);
    expect(performance.now() - started).toBeLessThan(timeLimit(200));
  });
});
