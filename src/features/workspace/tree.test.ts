import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { areaOf } from "./areas";
import {
  allPages,
  archivedPages,
  archiveOwners,
  buildTree,
  createPage,
  createTemplate,
  deletePermanently,
  initWorkspace,
  movePage,
  type PageRecord,
  renamePage,
  restorePage,
  setArchived,
  setArea,
  setCover,
  setReadOnly,
  setWorkspaceLook,
  subtreeIds,
  type TreeNode,
  templatePages,
  trashedPages,
  trashPage,
  workspaceLook,
} from "./tree";

const titles = (nodes: TreeNode[]): unknown[] =>
  nodes.map((node) =>
    node.children.length ? [node.page.title, titles(node.children)] : node.page.title,
  );

function workspace(): Y.Doc {
  const doc = new Y.Doc();
  initWorkspace(doc, "Privat", 1);
  return doc;
}

describe("page tree", () => {
  it("creates pages in order and at positions", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, title: "A", now: 1 });
    createPage(doc, { id: "c", parentId: null, title: "C", now: 1 });
    createPage(doc, { id: "b", parentId: null, title: "B", index: 1, now: 1 });
    createPage(doc, { id: "a1", parentId: "a", title: "A1", now: 1 });
    expect(titles(buildTree(doc))).toEqual([["A", ["A1"]], "B", "C"]);
  });

  it("renames and moves pages, including into another parent", () => {
    const doc = workspace();
    for (const id of ["a", "b", "c"]) createPage(doc, { id, parentId: null, title: id, now: 1 });
    renamePage(doc, "a", "Alpha", 2);
    movePage(doc, "c", null, 0, 3);
    movePage(doc, "b", "a", 0, 4);
    expect(titles(buildTree(doc))).toEqual(["c", ["Alpha", ["b"]]]);
  });

  it("refuses to move a page into itself or its subpages", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, now: 1 });
    createPage(doc, { id: "b", parentId: "a", now: 1 });
    expect(() => movePage(doc, "a", "a", 0, 2)).toThrow();
    expect(() => movePage(doc, "a", "b", 0, 2)).toThrow();
  });

  it("trashes a page with its subpages and restores it at its old place", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, title: "A", now: 1 });
    createPage(doc, { id: "b", parentId: "a", title: "B", now: 1 });
    createPage(doc, { id: "c", parentId: "b", title: "C", now: 1 });
    trashPage(doc, "b", 5);
    expect(titles(buildTree(doc))).toEqual(["A"]);
    expect(trashedPages(doc).map((page) => page.id)).toEqual(["b"]);
    restorePage(doc, "b", 6);
    expect(titles(buildTree(doc))).toEqual([["A", [["B", ["C"]]]]]);
  });

  it("restores to the top level if the old parent is in the trash", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, title: "A", now: 1 });
    createPage(doc, { id: "b", parentId: "a", title: "B", now: 1 });
    trashPage(doc, "b", 2);
    trashPage(doc, "a", 3);
    restorePage(doc, "b", 4);
    expect(titles(buildTree(doc))).toEqual(["B"]);
  });

  it("deletes permanently only from the trash", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, now: 1 });
    createPage(doc, { id: "b", parentId: "a", now: 1 });
    expect(() => deletePermanently(doc, "a")).toThrow();
    trashPage(doc, "a", 2);
    expect(deletePermanently(doc, "a").sort()).toEqual(["a", "b"]);
    expect(buildTree(doc)).toEqual([]);
    expect(trashedPages(doc)).toEqual([]);
  });

  it("resolves a cycle from concurrent moves the same way on both devices", () => {
    const one = workspace();
    createPage(one, { id: "a", parentId: null, title: "A", now: 1 });
    createPage(one, { id: "b", parentId: null, title: "B", now: 1 });
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    movePage(one, "a", "b", 0, 2); // device 1: A under B
    movePage(two, "b", "a", 0, 2); // device 2: B under A
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    expect(titles(buildTree(one))).toEqual(titles(buildTree(two)));
    // "a" has the smallest id: it breaks the cycle and moves to the top level.
    expect(titles(buildTree(one))).toEqual([["A", ["B"]]]);
  });

  it("makes a page at the top an area and back; moved down it is a page (M20-1)", () => {
    const doc = workspace();
    createPage(doc, {
      id: "privat",
      parentId: null,
      title: "Privat",
      area: { color: "green", symbol: "home" },
      now: 1,
    });
    createPage(doc, { id: "arbeit", parentId: null, title: "Arbeit", now: 1 });
    createPage(doc, { id: "notiz", parentId: "privat", title: "Notiz", now: 1 });
    expect(allPages(doc).get("privat")?.area).toEqual({ color: "green", symbol: "home" });
    expect(areaOf(allPages(doc).get("privat") as PageRecord)).not.toBeNull();
    setArea(doc, "arbeit", { color: "blue", symbol: "briefcase" }, 2);
    expect(allPages(doc).get("arbeit")?.area).toEqual({ color: "blue", symbol: "briefcase" });
    // Below another page it is shown as a page, and its color comes back at the top.
    movePage(doc, "arbeit", "privat", 0, 3);
    expect(areaOf(allPages(doc).get("arbeit") as PageRecord)).toBeNull();
    movePage(doc, "arbeit", null, 1, 4);
    expect(areaOf(allPages(doc).get("arbeit") as PageRecord)).toEqual({
      color: "blue",
      symbol: "briefcase",
    });
    setArea(doc, "arbeit", null, 5);
    expect(allPages(doc).get("arbeit")?.area).toBeNull();
    // Unknown values (from a newer version) read as no area rather than failing.
    doc.getMap<Y.Map<unknown>>("pages").get("privat")?.set("areaSymbol", "rocket");
    expect(allPages(doc).get("privat")?.area).toBeNull();
    // Children of an area stay below it.
    expect(titles(buildTree(doc))).toEqual([["Privat", ["Notiz"]], "Arbeit"]);
  });

  it("keeps templates out of the tree, lists them and brings them back from the trash (D-108)", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, title: "A", now: 1 });
    createTemplate(doc, { id: "t1", title: "Besprechung", icon: null, kind: "flow", now: 2 });
    createTemplate(doc, { id: "t2", title: "Skizze", icon: "pen", kind: "canvas", now: 3 });
    createPage(doc, { id: "b", parentId: null, title: "B", now: 4 });
    expect(titles(buildTree(doc))).toEqual(["A", "B"]);
    expect(templatePages(doc).map((page) => [page.title, page.kind, page.icon])).toEqual([
      ["Besprechung", "flow", null],
      ["Skizze", "canvas", "pen"],
    ]);
    expect(allPages(doc).get("t1")?.template).toBe(true);
    expect(allPages(doc).get("a")?.template).toBe(false);
    // Templates have neither subpages nor a place in the tree.
    expect(() => createPage(doc, { id: "c", parentId: "t1", now: 5 })).toThrow();
    expect(() => movePage(doc, "a", "t1", 0, 5)).toThrow();
    expect(() => movePage(doc, "t1", null, 0, 5)).toThrow();

    trashPage(doc, "t1", 6);
    expect(templatePages(doc).map((page) => page.id)).toEqual(["t2"]);
    expect(trashedPages(doc).map((page) => page.id)).toEqual(["t1"]);
    restorePage(doc, "t1", 7);
    expect(templatePages(doc).map((page) => page.id)).toEqual(["t1", "t2"]);
    expect(allPages(doc).get("t1")?.parentId).toBeNull();
    expect(titles(buildTree(doc))).toEqual(["A", "B"]);
  });

  it("shows a page below a template at the top instead of losing it", () => {
    const doc = workspace();
    createTemplate(doc, { id: "t", title: "Vorlage", icon: null, kind: "flow", now: 1 });
    createPage(doc, { id: "a", parentId: null, title: "A", now: 2 });
    // As another device's concurrent move could leave it.
    doc.getMap<Y.Map<unknown>>("pages").get("a")?.set("parentId", "t");
    expect(titles(buildTree(doc))).toEqual(["A"]);
    // Deleting the template for good leaves that page alone.
    trashPage(doc, "t", 3);
    expect(titles(buildTree(doc))).toEqual(["A"]);
    expect(subtreeIds(doc, "t")).toEqual(["t"]);
    expect(deletePermanently(doc, "t")).toEqual(["t"]);
    expect(titles(buildTree(doc))).toEqual(["A"]);
  });

  it("keeps the mark of a page made by a schedule (TPL-04)", () => {
    const doc = new Y.Doc();
    createPage(doc, { id: "a", parentId: null, title: "Woche", scheduled: "t/2026-11-16", now: 1 });
    createPage(doc, { id: "b", parentId: null, title: "Andere", now: 1 });
    expect(allPages(doc).get("a")?.scheduled).toBe("t/2026-11-16");
    expect(allPages(doc).get("b")?.scheduled).toBeNull();
  });

  it("gives a page a cover, moves the part shown and takes it away again (ED-35)", () => {
    const doc = workspace();
    const url = `attachment:${"ab".repeat(32)}`;
    createPage(doc, { id: "a", parentId: null, title: "Reise", now: 1 });
    expect(allPages(doc).get("a")?.cover).toBeNull();
    setCover(doc, "a", { url, y: 50 }, 2);
    expect(allPages(doc).get("a")?.cover).toEqual({ url, y: 50 });
    expect(allPages(doc).get("a")?.updatedAt).toBe(2);
    // Past the edges it stays at the top or the bottom.
    setCover(doc, "a", { url, y: 130 }, 3);
    expect(allPages(doc).get("a")?.cover).toEqual({ url, y: 100 });
    setCover(doc, "a", { url, y: -4 }, 4);
    expect(allPages(doc).get("a")?.cover).toEqual({ url, y: 0 });
    setCover(doc, "a", null, 5);
    expect(allPages(doc).get("a")?.cover).toBeNull();
    const entry = doc.getMap<Y.Map<unknown>>("pages").get("a");
    expect([entry?.has("cover"), entry?.has("coverY")]).toEqual([false, false]);
    // Only stored pictures: the app never loads one from the web.
    expect(() => setCover(doc, "a", { url: "https://example.com/a.jpg", y: 50 }, 6)).toThrow();
    // What another version or device wrote reads safely: no picture from elsewhere, a missing or
    // broken position shows the middle.
    entry?.set("cover", "https://example.com/a.jpg");
    expect(allPages(doc).get("a")?.cover).toBeNull();
    entry?.set("cover", url);
    expect(allPages(doc).get("a")?.cover).toEqual({ url, y: 50 });
    entry?.set("coverY", "oben");
    expect(allPages(doc).get("a")?.cover).toEqual({ url, y: 50 });
    entry?.set("coverY", Number.NaN);
    expect(allPages(doc).get("a")?.cover).toEqual({ url, y: 50 });
  });

  it("protects a page and lifts the protection without counting it as a change (ED-40)", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, title: "Vertrag", now: 1 });
    expect(allPages(doc).get("a")?.readOnly).toBe(false);
    setReadOnly(doc, "a", true);
    expect(allPages(doc).get("a")?.readOnly).toBe(true);
    expect(allPages(doc).get("a")?.updatedAt).toBe(1);
    setReadOnly(doc, "a", false);
    expect(allPages(doc).get("a")?.readOnly).toBe(false);
    expect(doc.getMap<Y.Map<unknown>>("pages").get("a")?.has("readOnly")).toBe(false);
    // Only a plain true protects: what another version wrote otherwise leaves the page open.
    doc.getMap<Y.Map<unknown>>("pages").get("a")?.set("readOnly", "ja");
    expect(allPages(doc).get("a")?.readOnly).toBe(false);
  });

  it("keeps the cover of a template for the pages made from it (ED-35)", () => {
    const doc = workspace();
    const url = `attachment:${"cd".repeat(32)}`;
    createTemplate(doc, {
      id: "t",
      title: "Reise",
      icon: null,
      cover: { url, y: 20 },
      kind: "flow",
      now: 1,
    });
    expect(allPages(doc).get("t")?.cover).toEqual({ url, y: 20 });
    createTemplate(doc, { id: "u", title: "Leer", icon: null, kind: "flow", now: 2 });
    expect(allPages(doc).get("u")?.cover).toBeNull();
  });

  it("merges a moved cover on one device with a changed one on another (ED-35)", () => {
    const one = workspace();
    const first = `attachment:${"ab".repeat(32)}`;
    const second = `attachment:${"ef".repeat(32)}`;
    createPage(one, { id: "a", parentId: null, title: "Reise", now: 1 });
    setCover(one, "a", { url: first, y: 50 }, 2);
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    // At the same time one device moves the part shown and the other picks another picture: each
    // field keeps its change.
    one.getMap<Y.Map<unknown>>("pages").get("a")?.set("coverY", 10);
    two.getMap<Y.Map<unknown>>("pages").get("a")?.set("cover", second);
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    expect(allPages(one).get("a")?.cover).toEqual({ url: second, y: 10 });
    expect(allPages(two).get("a")?.cover).toEqual({ url: second, y: 10 });
  });

  it("marks the page a document import landed below, so the import can be undone (D-119)", () => {
    const doc = new Y.Doc();
    createPage(doc, { id: "a", parentId: null, title: "Import", importRoot: true, now: 1 });
    createPage(doc, { id: "b", parentId: "a", title: "Notiz", now: 1 });
    expect(allPages(doc).get("a")?.importRoot).toBe(true);
    expect(allPages(doc).get("b")?.importRoot).toBe(false);
  });

  it("archives a page with its subpages and brings it back to its old place (NAV-27)", () => {
    const doc = workspace();
    for (const id of ["a", "b", "c"]) {
      createPage(doc, { id, parentId: null, title: id.toUpperCase(), now: 1 });
    }
    createPage(doc, { id: "b1", parentId: "b", title: "B1", now: 1 });
    setArchived(doc, "b", 5);
    expect(titles(buildTree(doc))).toEqual(["A", "C"]);
    expect(titles(buildTree(doc, { archived: true }))).toEqual(["A", ["B", ["B1"]], "C"]);
    // Nothing is deleted, and the page keeps its place among the recently changed ones.
    expect(allPages(doc).get("b")).toMatchObject({ archivedAt: 5, updatedAt: 1, trashedAt: null });
    setArchived(doc, "b", null);
    expect(titles(buildTree(doc))).toEqual(["A", ["B", ["B1"]], "C"]);
    expect(doc.getMap<Y.Map<unknown>>("pages").get("b")?.has("archivedAt")).toBe(false);
    createTemplate(doc, { id: "t", title: "Vorlage", icon: null, kind: "flow", now: 6 });
    expect(() => setArchived(doc, "t", 7)).toThrow();
  });

  it("lists the archived pages and what lies in the archive with each (NAV-27)", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, title: "A", now: 1 });
    createPage(doc, { id: "a1", parentId: "a", title: "A1", now: 1 });
    createPage(doc, { id: "a2", parentId: "a1", title: "A2", now: 1 });
    createPage(doc, { id: "b", parentId: null, title: "B", now: 1 });
    createPage(doc, { id: "c", parentId: null, title: "C", now: 1 });
    // A subpage archived before its parent lies in the archive with the parent.
    setArchived(doc, "a1", 2);
    setArchived(doc, "a", 3);
    setArchived(doc, "b", 4);
    // An archived page in the trash is in the trash, not in the archive.
    setArchived(doc, "c", 5);
    trashPage(doc, "c", 6);
    const full = buildTree(doc, { archived: true });
    expect(archivedPages(full).map((page) => page.id)).toEqual(["b", "a"]);
    expect([...archiveOwners(full)]).toEqual([
      ["a", "a"],
      ["a1", "a"],
      ["a2", "a"],
      ["b", "b"],
    ]);
    // Brought back, the parent leaves the subpage archived on its own.
    setArchived(doc, "a", null);
    expect(titles(buildTree(doc))).toEqual(["A"]);
    expect(archivedPages(buildTree(doc, { archived: true })).map((page) => page.id)).toEqual([
      "b",
      "a1",
    ]);
  });

  it("places and moves pages among the siblings the tree shows (NAV-27)", () => {
    const doc = workspace();
    for (const id of ["a", "b", "c"]) createPage(doc, { id, parentId: null, title: id, now: 1 });
    setArchived(doc, "b", 2);
    // At the end of what the tree shows: after "c", not between the archived "b" and "c".
    createPage(doc, { id: "d", parentId: null, title: "d", index: 2, now: 3 });
    expect(titles(buildTree(doc))).toEqual(["a", "c", "d"]);
    movePage(doc, "a", null, 1, 4);
    expect(titles(buildTree(doc))).toEqual(["c", "a", "d"]);
  });

  it("restores a page from the trash into the archive it was taken from (NAV-27)", () => {
    const doc = workspace();
    createPage(doc, { id: "a", parentId: null, title: "A", now: 1 });
    createPage(doc, { id: "a1", parentId: "a", title: "A1", now: 1 });
    setArchived(doc, "a", 2);
    trashPage(doc, "a1", 3);
    restorePage(doc, "a1", 4);
    expect(allPages(doc).get("a1")?.parentId).toBe("a");
    expect(titles(buildTree(doc))).toEqual([]);
    expect(archiveOwners(buildTree(doc, { archived: true })).get("a1")).toBe("a");
  });
});

describe("workspace look (D-129)", () => {
  it("starts with the letter in the accent and keeps each field on its own", () => {
    const doc = new Y.Doc();
    initWorkspace(doc, "Arbeit", 1);
    expect(workspaceLook(doc)).toEqual({ icon: null, iconColor: null });
    setWorkspaceLook(doc, { icon: "rocket" });
    setWorkspaceLook(doc, { iconColor: "teal" });
    expect(workspaceLook(doc)).toEqual({ icon: "rocket", iconColor: "teal" });
    setWorkspaceLook(doc, { icon: null });
    expect(workspaceLook(doc)).toEqual({ icon: null, iconColor: "teal" });
  });

  it("merges two devices that each change one field", () => {
    const a = new Y.Doc();
    initWorkspace(a, "Arbeit", 1);
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    setWorkspaceLook(a, { icon: "leaf" });
    setWorkspaceLook(b, { iconColor: "green" });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(workspaceLook(a)).toEqual({ icon: "leaf", iconColor: "green" });
    expect(workspaceLook(b)).toEqual(workspaceLook(a));
  });
});
