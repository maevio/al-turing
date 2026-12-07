import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { type BlockSpec, outline, pageDoc, pageState } from "../../test/pageDocs";
import { restoreBlock } from "./blockRestore";
import { compareBlocks, pageBlocks } from "./compare";

const version: BlockSpec[] = [
  { id: "a", text: "Einleitung" },
  {
    id: "b",
    text: "Einkauf",
    children: [
      { id: "b1", text: "Milch" },
      { id: "b2", text: "Brot" },
    ],
  },
  { id: "c", text: "Schluss" },
];

function restored(now: BlockSpec[], blockId: string, from: BlockSpec[] = version): Y.Doc {
  const doc = pageDoc(now);
  restoreBlock(doc, pageState(from), blockId);
  return doc;
}

const title = () => "";

describe("restoring a single block", () => {
  it("gives a changed block its old content back and keeps its children", () => {
    const doc = pageDoc([
      { id: "a", text: "Einleitung, neu" },
      {
        id: "b",
        text: "Einkaufsliste",
        type: "heading",
        attrs: { level: "2" },
        children: [{ id: "b1", text: "Milch" }],
      },
    ]);
    const changes: Uint8Array[] = [];
    doc.on("update", (update: Uint8Array) => changes.push(update));
    restoreBlock(doc, pageState(version), "b");
    expect(outline(doc)).toBe("[a(Einleitung, neu)b(Einkauf[b1(Milch)])]");
    expect(changes).toHaveLength(1);
  });

  it("puts a removed block back after the nearest earlier block that still exists", () => {
    expect(outline(restored([{ id: "a", text: "Einleitung" }], "c"))).toBe(
      "[a(Einleitung)c(Schluss)]",
    );
    expect(outline(restored([{ id: "c", text: "Schluss" }], "a"))).toBe(
      "[a(Einleitung)c(Schluss)]",
    );
  });

  it("brings a removed block back with its removed children", () => {
    expect(
      outline(
        restored(
          [
            { id: "a", text: "Einleitung" },
            { id: "c", text: "Schluss" },
          ],
          "b",
        ),
      ),
    ).toBe("[a(Einleitung)b(Einkauf[b1(Milch)b2(Brot)])c(Schluss)]");
  });

  it("never copies a block the page still has somewhere else", () => {
    const doc = restored(
      [
        { id: "a", text: "Einleitung", children: [{ id: "b2", text: "Brot, verschoben" }] },
        { id: "c", text: "Schluss" },
      ],
      "b",
    );
    expect(outline(doc)).toBe(
      "[a(Einleitung[b2(Brot, verschoben)])b(Einkauf[b1(Milch)])c(Schluss)]",
    );
  });

  it("puts a removed child back into its parent, even if the parent has no children left", () => {
    expect(
      outline(
        restored(
          [
            { id: "b", text: "Einkauf" },
            { id: "c", text: "Schluss" },
          ],
          "b2",
        ),
      ),
    ).toBe("[b(Einkauf[b2(Brot)])c(Schluss)]");
  });

  it("puts a child whose parent is gone too at the parent's place", () => {
    expect(
      outline(
        restored(
          [
            { id: "a", text: "Einleitung" },
            { id: "c", text: "Schluss" },
          ],
          "b1",
        ),
      ),
    ).toBe("[a(Einleitung)b1(Milch)c(Schluss)]");
  });

  it("works on a page that is empty now", () => {
    const doc = new Y.Doc();
    restoreBlock(doc, pageState(version), "a");
    expect(outline(doc)).toBe("[a(Einleitung)]");
  });

  it("leaves the page alone if the block is not in the version", () => {
    const doc = pageDoc([{ id: "a", text: "Einleitung" }]);
    expect(() => restoreBlock(doc, pageState(version), "x")).toThrow();
    expect(outline(doc)).toBe("[a(Einleitung)]");
  });

  it("restoring every removed and changed block leaves no difference in content", () => {
    const doc = pageDoc([
      { id: "c", text: "Schluss, gekürzt" },
      { id: "n", text: "Ganz neu" },
    ]);
    const versionState = pageState(version);
    const before = pageBlocks(versionState, title);
    for (const row of compareBlocks(before, pageBlocks(Y.encodeStateAsUpdate(doc), title))) {
      if ((row.status === "removed" || row.status === "changed") && row.before) {
        restoreBlock(doc, versionState, row.before.id);
      }
    }
    const rows = compareBlocks(before, pageBlocks(Y.encodeStateAsUpdate(doc), title));
    expect(rows.map((row) => row.status)).toEqual([
      "same",
      "same",
      "same",
      "same",
      "same",
      "added",
    ]);
    expect(outline(doc)).toBe("[a(Einleitung)b(Einkauf[b1(Milch)b2(Brot)])c(Schluss)n(Ganz neu)]");
  });
});
