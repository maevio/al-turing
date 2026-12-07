import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { favoritePages, moveFavorite, setFavorite } from "./favorites";
import { allPages, createPage, trashPage } from "./tree";

function workspace(...titles: string[]) {
  const doc = new Y.Doc();
  for (const title of titles) createPage(doc, { id: title, parentId: null, title, now: 1 });
  return doc;
}

const shown = (doc: Y.Doc) => {
  const pages = allPages(doc);
  const visible = new Set(
    [...pages.values()].filter((page) => page.trashedAt === null).map((page) => page.id),
  );
  return favoritePages(pages.values(), visible);
};
const titles = (doc: Y.Doc) => shown(doc).map((page) => page.title);
const pin = (doc: Y.Doc, id: string, on = true) => setFavorite(doc, allPages(doc).values(), id, on);

describe("favorites (NAV-06)", () => {
  it("pins at the end, unpins, and keeps its own order", () => {
    const doc = workspace("A", "B", "C");
    pin(doc, "B");
    pin(doc, "A");
    pin(doc, "C");
    expect(titles(doc)).toEqual(["B", "A", "C"]);
    pin(doc, "A");
    expect(titles(doc)).toEqual(["B", "A", "C"]);
    moveFavorite(doc, shown(doc), "C", "B");
    expect(titles(doc)).toEqual(["C", "B", "A"]);
    moveFavorite(doc, shown(doc), "C", null);
    expect(titles(doc)).toEqual(["B", "A", "C"]);
    pin(doc, "A", false);
    expect(titles(doc)).toEqual(["B", "C"]);
    expect(allPages(doc).get("A")?.favoriteKey).toBeNull();
  });

  it("a page in the trash is not shown, and comes back in its place", () => {
    const doc = workspace("A", "B");
    pin(doc, "A");
    pin(doc, "B");
    trashPage(doc, "A", 2);
    expect(titles(doc)).toEqual(["B"]);
    doc.getMap<Y.Map<unknown>>("pages").get("A")?.set("trashedAt", null);
    expect(titles(doc)).toEqual(["A", "B"]);
  });

  it("pins from two devices add up and both show the same order", () => {
    const first = workspace("A", "B");
    const second = new Y.Doc();
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    pin(first, "A");
    pin(second, "B");
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    expect(titles(first)).toEqual(titles(second));
    expect(titles(first).sort()).toEqual(["A", "B"]);
    // Equal keys leave no room between them; a move still finds a place.
    moveFavorite(first, shown(first), "A", null);
    expect(titles(first)).toEqual(["B", "A"]);
  });
});
