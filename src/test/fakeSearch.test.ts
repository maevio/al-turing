import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { fakeSearch } from "./fakeSearch";

function pageDoc(text: string): Uint8Array {
  const doc = new Y.Doc();
  const paragraph = new Y.XmlElement("paragraph");
  paragraph.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment("document-store").insert(0, [paragraph]);
  return Y.encodeStateAsUpdate(doc);
}

function tree(pages: Record<string, { title: string; parentId?: string; trashedAt?: number }>) {
  const doc = new Y.Doc();
  const map = doc.getMap<Y.Map<unknown>>("pages");
  for (const [id, page] of Object.entries(pages)) {
    const entry = new Y.Map<unknown>();
    entry.set("title", page.title);
    entry.set("parentId", page.parentId ?? null);
    entry.set("trashedAt", page.trashedAt ?? null);
    map.set(id, entry);
  }
  return Y.encodeStateAsUpdate(doc);
}

describe("fake search", () => {
  const documents = new Map<string, Uint8Array[]>([
    [
      "tree",
      [
        tree({
          a: { title: "Notizen" },
          b: { title: "Kühlschrank kaufen", parentId: "a" },
          c: { title: "Alt", trashedAt: 1 },
          d: { title: "Unter Alt", parentId: "c" },
        }),
      ],
    ],
    ["a", [pageDoc("Der Kühlschrank ist kaputt")]],
    ["b", [pageDoc("Angebote vergleichen")]],
    ["c", [pageDoc("Kühlschrank 2020")]],
    ["d", [pageDoc("Kühlschrank im Keller")]],
  ]);

  it("finds umlaut spellings and prefixes, title hits first, never the trash", () => {
    const hits = fakeSearch(documents, "tree", "kuehlschr", 50);
    expect(hits.map((hit) => hit.pageId)).toEqual(["b", "a"]);
    expect(hits[0]?.path).toEqual(["Notizen"]);
    const [start, end] = hits[1]?.excerptHighlights[0] ?? [0, 0];
    expect(hits[1]?.excerpt.slice(start, end)).toBe("Kühlschrank");
    expect(fakeSearch(documents, "tree", "  ", 50)).toEqual([]);
  });
});
