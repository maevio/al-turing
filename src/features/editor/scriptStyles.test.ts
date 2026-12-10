// @vitest-environment happy-dom
// Superscript and subscript (ED-19): read from pasted and imported HTML, written back as the HTML
// elements of the same meaning, and never both on the same text when set from the toolbar.
import { BlockNoteEditor } from "@blocknote/core";
import { describe, expect, it, vi } from "vitest";
import { toggleScript } from "./OwnFormattingToolbar";
import { schema } from "./schema";

const editor = () => BlockNoteEditor.create({ schema });

describe("superscript and subscript", () => {
  it("reads the HTML elements and the vertical alignment written as CSS", () => {
    const blocks = editor().tryParseHTMLToBlocks(
      '<p>x<sup>2</sup> H<sub>2</sub>O 10<span style="vertical-align: super">3</span> ' +
        'CO<span style="vertical-align: sub">2</span></p>',
    );
    const content = blocks[0]?.content;
    expect(Array.isArray(content) ? content : []).toEqual([
      { type: "text", text: "x", styles: {} },
      { type: "text", text: "2", styles: { superscript: true } },
      { type: "text", text: " H", styles: {} },
      { type: "text", text: "2", styles: { subscript: true } },
      { type: "text", text: "O 10", styles: {} },
      { type: "text", text: "3", styles: { superscript: true } },
      { type: "text", text: " CO", styles: {} },
      { type: "text", text: "2", styles: { subscript: true } },
    ]);
  });

  it("writes them as sup and sub elements", () => {
    const html = editor().blocksToFullHTML([
      {
        type: "paragraph",
        content: [
          { type: "text", text: "E = mc", styles: {} },
          { type: "text", text: "2", styles: { superscript: true } },
          { type: "text", text: " und H", styles: {} },
          { type: "text", text: "2", styles: { subscript: true, bold: true } },
        ],
      },
    ]);
    expect(html).toMatch(/E = mc<sup[^>]*>2<\/sup>/);
    expect(html).toMatch(
      /<sub[^>]*><strong>2<\/strong><\/sub>|<strong><sub[^>]*>2<\/sub><\/strong>/,
    );
  });

  it("takes the other style away when one is turned on, and only itself when turned off", () => {
    const calls: string[] = [];
    const target = {
      addStyles: vi.fn((styles: object) => calls.push(`add ${Object.keys(styles)}`)),
      removeStyles: vi.fn((styles: object) => calls.push(`remove ${Object.keys(styles)}`)),
    };
    toggleScript(target, "superscript", false);
    expect(calls).toEqual(["remove subscript", "add superscript"]);
    calls.length = 0;
    toggleScript(target, "superscript", true);
    expect(calls).toEqual(["remove superscript"]);
    calls.length = 0;
    toggleScript(target, "subscript", false);
    expect(calls).toEqual(["remove superscript", "add subscript"]);
  });
});
