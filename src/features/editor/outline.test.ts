import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import { dayText } from "../../ui/dateFormat";
import { currentEntry, outlineOfFragment, readingLine, sameOutline } from "./outline";
import { docWithBlocks } from "./testBlocks";

const titles: Record<string, string> = { "p-garten": "Garten" };
const titleOf = (pageId: string) => titles[pageId] ?? "Ohne Titel";
const outline = (doc: Y.Doc) => outlineOfFragment(doc.getXmlFragment(CONTENT_FRAGMENT), titleOf);

describe("outlineOfFragment", () => {
  it("lists the headings in reading order with their level and indent", () => {
    const doc = docWithBlocks([
      { id: "h1", type: "heading", props: { level: 1 }, content: "Einleitung" },
      { type: "paragraph", content: "Text" },
      { id: "h2", type: "heading", props: { level: 2 }, content: "Grundlagen" },
      { id: "h3", type: "heading", props: { level: 3 }, content: "Einzelheiten" },
      { id: "h4", type: "heading", props: { level: 1 }, content: "Anhang" },
    ]);
    expect(outline(doc)).toEqual([
      { id: "h1", level: 1, text: "Einleitung", depth: 0, root: 0 },
      { id: "h2", level: 2, text: "Grundlagen", depth: 1, root: 2 },
      { id: "h3", level: 3, text: "Einzelheiten", depth: 2, root: 3 },
      { id: "h4", level: 1, text: "Anhang", depth: 0, root: 4 },
    ]);
  });

  it("indents from the highest level the page uses", () => {
    const doc = docWithBlocks([
      { id: "a", type: "heading", props: { level: 2 }, content: "Teil" },
      { id: "b", type: "heading", props: { level: 3 }, content: "Abschnitt" },
    ]);
    expect(outline(doc).map((entry) => entry.depth)).toEqual([0, 1]);
  });

  it("finds headings nested below other blocks, placed with their top-level block", () => {
    const doc = docWithBlocks([
      { type: "paragraph", content: "Vorab" },
      {
        id: "list",
        type: "bulletListItem",
        content: "Punkt",
        children: [{ id: "inner", type: "heading", props: { level: 2 }, content: "Darunter" }],
      },
    ]);
    expect(outline(doc)).toEqual([{ id: "inner", level: 2, text: "Darunter", depth: 0, root: 1 }]);
  });

  it("reads page links as the linked title and collapses spaces", () => {
    const doc = docWithBlocks([
      {
        id: "h",
        type: "heading",
        props: { level: 1 },
        content: [
          { type: "text", text: "Pflege im  ", styles: { bold: true } },
          { type: "pageRef", props: { pageId: "p-garten" } },
          { type: "text", text: " ", styles: {} },
        ],
      },
    ]);
    expect(outline(doc)[0]?.text).toBe("Pflege im Garten");
  });

  it("reads a date as the interface writes it and a formula with its source (ED-25, ED-16)", () => {
    const doc = docWithBlocks([
      {
        id: "h",
        type: "heading",
        props: { level: 1 },
        content: [
          "Abgabe ",
          { type: "date", props: { day: "2026-12-04" } },
          ": ",
          { type: "inlineMath", props: { source: "\\pi r^2" } },
        ],
      },
    ]);
    expect(outline(doc)[0]?.text).toBe(`Abgabe ${dayText("2026-12-04")}: $\\pi r^2$`);
  });

  it("keeps an empty heading with an empty text", () => {
    const doc = docWithBlocks([{ id: "e", type: "heading", props: { level: 2 } }]);
    expect(outline(doc)).toEqual([{ id: "e", level: 2, text: "", depth: 0, root: 0 }]);
  });

  it("is empty for a page without headings and for an empty document", () => {
    expect(outline(docWithBlocks([{ type: "paragraph", content: "Nur Text" }]))).toEqual([]);
    expect(outline(new Y.Doc())).toEqual([]);
  });
});

describe("sameOutline", () => {
  const entry = { id: "a", level: 1, text: "Eins", depth: 0, root: 0 };
  it("compares entry by entry", () => {
    expect(sameOutline([entry], [{ ...entry }])).toBe(true);
    expect(sameOutline([entry], [{ ...entry, text: "Zwei" }])).toBe(false);
    expect(sameOutline([entry], [{ ...entry, root: 1 }])).toBe(false);
    expect(sameOutline([entry], [])).toBe(false);
  });
});

describe("currentEntry", () => {
  it("marks the last heading above the line and skips hidden ones", () => {
    expect(currentEntry([150, 400], 96)).toBe(-1);
    expect(currentEntry([-300, 40, 400], 96)).toBe(1);
    expect(currentEntry([-300, null, 400], 96)).toBe(0);
  });
});

describe("readingLine", () => {
  it("stays put until the last stretch of a long page", () => {
    expect(readingLine(0, 5000, 900, 96)).toBe(96);
    expect(readingLine(4000, 5000, 900, 96)).toBe(96);
  });

  it("reaches the bottom of the view at the end", () => {
    expect(readingLine(5000, 5000, 900, 96)).toBe(900);
    expect(readingLine(4598, 5000, 900, 96)).toBe(498);
  });

  it("moves over the whole way on a short page and not at all without scrolling", () => {
    expect(readingLine(0, 400, 900, 96)).toBe(96);
    expect(readingLine(200, 400, 900, 96)).toBe(498);
    expect(readingLine(0, 0, 900, 96)).toBe(96);
  });
});
