import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc";
import { type BlockSpec, pageDoc, pageState } from "../../test/pageDocs";
import { timeLimit } from "../../test/timing";
import {
  compareBlocks,
  containers,
  contentOf,
  diffWords,
  foldUnchanged,
  pageBlocks,
  type Row,
  summarize,
} from "./compare";

const titles: Record<string, string> = { "p-garten": "Garten", "p-projekte": "Projekte" };
const pageTitle = (id: string) => titles[id] ?? "?";

const statuses = (rows: Row[]) =>
  rows.map((row) => `${row.status}:${row.after?.id ?? row.before?.id}`);

const compare = (before: BlockSpec[], after: BlockSpec[]) =>
  compareBlocks(pageBlocks(pageState(before), pageTitle), pageBlocks(pageState(after), pageTitle));

describe("reading the blocks of a page state", () => {
  it("reads what the editor stores (contract with the real editor format)", () => {
    // Written by the real editor in src/features/editor/pageFixture.test.ts.
    const state = readFileSync(join(process.cwd(), "crates/notiz-core/tests/fixtures/page-v1.bin"));
    const blocks = pageBlocks(new Uint8Array(state), pageTitle);
    expect(blocks.map((block) => [block.id, block.depth, block.type])).toEqual([
      ["b-1", 0, "heading"],
      ["b-2", 0, "paragraph"],
      ["b-3", 0, "bulletListItem"],
      ["b-4", 1, "checkListItem"],
      ["b-5", 0, "quote"],
      ["b-6", 0, "codeBlock"],
      ["b-7", 0, "table"],
      ["b-8", 0, "paragraph"],
      ["b-9", 0, "image"],
    ]);
    const text = Object.fromEntries(blocks.map((block) => [block.id, block.text]));
    expect(text["b-2"]).toBe("Der Techniker kommt Dienstag, siehe Garten und Anleitung.");
    expect(text["b-7"]).toBe("Teil | Preis\nDichtung | 12 €");
    expect(text["b-9"]).toBe("Foto.png");
    expect(blocks[0]?.props.level).toBe("1");
    expect(blocks[3]?.props.checked).toBe("true");
    // Formatting is part of what counts as a change, not of the readable text.
    expect(blocks[1]?.signature).toContain("<bold>Dienstag</bold>");
  });
});

describe("comparing two states block by block", () => {
  it("tells edited, removed, added and moved blocks apart", () => {
    const rows = compare(
      [
        { id: "a", text: "Anfang" },
        { id: "b", text: "Mitte" },
        { id: "c", text: "Ende" },
        { id: "d", text: "Anhang" },
        { id: "e", text: "Weg damit" },
      ],
      [
        { id: "a", text: "Anfang" },
        { id: "b", text: "Mitte, überarbeitet" },
        { id: "d", text: "Anhang" },
        { id: "c", text: "Ende" },
        { id: "f", text: "Neu" },
      ],
    );
    expect(statuses(rows)).toEqual([
      "same:a",
      "changed:b",
      "moved:d",
      "same:c",
      "removed:e",
      "added:f",
    ]);
    expect(summarize(rows)).toEqual({ changed: 1, removed: 1, added: 1, moved: 1 });
  });

  it("counts a change of type or formatting even when the text stays", () => {
    const rows = compare(
      [{ id: "a", text: "Titel" }],
      [{ id: "a", text: "Titel", type: "heading", attrs: { level: "1" } }],
    );
    expect(statuses(rows)).toEqual(["changed:a"]);
  });

  it("sees indenting a block as a move", () => {
    const rows = compare(
      [
        { id: "a", text: "Liste" },
        { id: "b", text: "Punkt" },
      ],
      [{ id: "a", text: "Liste", children: [{ id: "b", text: "Punkt" }] }],
    );
    expect(statuses(rows)).toEqual(["same:a", "moved:b"]);
    expect(rows[1]?.after?.depth).toBe(1);
  });

  it("puts removed children right where they were", () => {
    const rows = compare(
      [
        {
          id: "a",
          text: "Eltern",
          children: [
            { id: "b", text: "Kind" },
            { id: "c", text: "Zweites Kind" },
          ],
        },
        { id: "d", text: "Danach" },
      ],
      [
        { id: "a", text: "Eltern", children: [{ id: "c", text: "Zweites Kind" }] },
        { id: "d", text: "Danach" },
      ],
    );
    expect(statuses(rows)).toEqual(["same:a", "removed:b", "same:c", "same:d"]);
  });

  it("stays fast on very large pages", { timeout: timeLimit(5_000) }, () => {
    const many = Array.from({ length: 20_000 }, (_, index) => ({
      id: `b${index}`,
      text: `Zeile ${index}`,
    }));
    const before = pageBlocks(pageState(many), pageTitle);
    const after = pageBlocks(pageState([...many].reverse()), pageTitle);
    const started = performance.now();
    const rows = compareBlocks(before, after);
    expect(performance.now() - started).toBeLessThan(timeLimit(500));
    expect(summarize(rows).moved).toBe(19_999);
  });
});

describe("word differences", () => {
  const joined = (pieces: { text: string; kind: string }[], skip: string) =>
    pieces
      .filter((piece) => piece.kind !== skip)
      .map((piece) => piece.text)
      .join("");

  it("marks replaced words and keeps the rest", () => {
    const { before, after } = diffWords(
      "Der Techniker kommt Dienstag.",
      "Der Monteur kommt Mittwoch.",
    );
    expect(before).toEqual([
      { text: "Der ", kind: "same" },
      { text: "Techniker", kind: "removed" },
      { text: " kommt ", kind: "same" },
      { text: "Dienstag", kind: "removed" },
      { text: ".", kind: "same" },
    ]);
    expect(after.filter((piece) => piece.kind === "added").map((piece) => piece.text)).toEqual([
      "Monteur",
      "Mittwoch",
    ]);
  });

  it("treats words with umlauts as whole words", () => {
    const { before, after } = diffWords("Größe messen", "Größe prüfen");
    expect(before).toEqual([
      { text: "Größe ", kind: "same" },
      { text: "messen", kind: "removed" },
    ]);
    expect(after.at(-1)).toEqual({ text: "prüfen", kind: "added" });
  });

  it("always gives back both texts exactly", () => {
    const pairs: [string, string][] = [
      ["", "Neu"],
      ["Alt", ""],
      ["a b c d", "a c b d"],
      ["Zeile 1\nZeile 2", "Zeile 1\nZeile 2\nZeile 3"],
      ["😀 Emoji bleibt", "😀 Emoji geht"],
      [
        Array.from({ length: 600 }, (_, index) => `alt${index}`).join(" "),
        Array.from({ length: 600 }, (_, index) => `neu${index}`).join(" "),
      ],
    ];
    for (const [oldText, newText] of pairs) {
      const { before, after } = diffWords(oldText, newText);
      expect(joined(before, "added")).toBe(oldText);
      expect(joined(after, "removed")).toBe(newText);
    }
  });
});

describe("folding unchanged blocks", () => {
  const rows = (changedAt: number[]) =>
    Array.from(
      { length: 10 },
      (_, index): Row => ({
        status: changedAt.includes(index) ? "changed" : "same",
      }),
    );

  it("keeps a little context around changes", () => {
    const shown = foldUnchanged(rows([5]), 1, new Set());
    expect(
      shown.map((item) => (item.kind === "row" ? item.index : `${item.from}+${item.count}`)),
    ).toEqual(["0+4", 4, 5, 6, "7+3"]);
  });

  it("shows what was unfolded", () => {
    const shown = foldUnchanged(rows([5]), 1, new Set([7, 8, 9]));
    expect(shown.at(-1)).toMatchObject({ kind: "row", index: 9 });
  });

  it("folds everything when nothing changed", () => {
    expect(foldUnchanged(rows([]), 1, new Set())).toEqual([{ kind: "folded", from: 0, count: 10 }]);
  });
});

it("reads a date within text as the interface writes it and sees a changed day (ED-25)", () => {
  const withDay = (day: string) => {
    const doc = pageDoc([{ id: "b-1", text: "Abgabe am " }]);
    const [first] = containers(doc.getXmlFragment(CONTENT_FRAGMENT));
    const content = first && contentOf(first.container);
    if (!content) throw new Error("block missing");
    const date = new Y.XmlElement("date");
    date.setAttribute("day", day);
    content.insert(1, [date]);
    return Y.encodeStateAsUpdate(doc);
  };
  vi.stubGlobal("document", { documentElement: { lang: "de" } });
  try {
    const before = pageBlocks(withDay("2026-12-04"), pageTitle);
    const after = pageBlocks(withDay("2026-12-11"), pageTitle);
    expect(before[0]?.text).toBe("Abgabe am 04.12.2026");
    expect(statuses(compareBlocks(before, after))).toEqual(["changed:b-1"]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("reads an empty page as no blocks", () => {
  expect(pageBlocks(Y.encodeStateAsUpdate(new Y.Doc()), pageTitle)).toEqual([]);
});
