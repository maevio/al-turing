import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  assignedMap,
  cleanTagName,
  copyPageTags,
  deletedTagDefs,
  deleteTag,
  ensureTag,
  findTag,
  pageTagIds,
  removePageTags,
  renameTag,
  restoreTag,
  setTagColor,
  TAG_NAME_MAX,
  tagCounts,
  tagDefs,
  tagPage,
  tagPageByName,
  untagPage,
} from "./tags";

const sync = (one: Y.Doc, two: Y.Doc) => {
  Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
  Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
};

const names = (doc: Y.Doc, pageId: string) => {
  const defs = new Map(tagDefs(doc).map((def) => [def.id, def.name]));
  return (pageTagIds(doc).get(pageId) ?? []).map((id) => defs.get(id));
};

describe("page tags (NAV-22, D-144)", () => {
  it("cleans names: one space between words, trimmed, cut to the limit", () => {
    expect(cleanTagName("  Projekt \n  Alpha\t")).toBe("Projekt Alpha");
    expect(cleanTagName("   ")).toBe("");
    expect(Array.from(cleanTagName("ä".repeat(80)))).toHaveLength(TAG_NAME_MAX);
  });

  it("tags a page by name, reusing a tag regardless of case", () => {
    const doc = new Y.Doc();
    const first = tagPageByName(doc, "A", "Projekt", 1);
    const second = tagPageByName(doc, "B", " projekt ", 2);
    expect(second).toBe(first);
    expect(tagDefs(doc)).toEqual([{ id: first, name: "Projekt", color: "gray", createdAt: 1 }]);
    expect(names(doc, "A")).toEqual(["Projekt"]);
    expect(names(doc, "B")).toEqual(["Projekt"]);
    expect(tagPageByName(doc, "A", "  ", 3)).toBeNull();
    expect(tagDefs(doc)).toHaveLength(1);
  });

  it("lists the tags of a page by name, numbers in their order", () => {
    const doc = new Y.Doc();
    for (const name of ["zeta", "Alpha", "Tag 10", "Tag 9", "Äpfel"])
      tagPageByName(doc, "A", name, 1);
    expect(names(doc, "A")).toEqual(["Alpha", "Äpfel", "Tag 9", "Tag 10", "zeta"]);
  });

  it("gives the same tag the same id on two devices", () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    tagPageByName(one, "A", "Reise", 1);
    tagPageByName(two, "B", "reise", 2);
    sync(one, two);
    expect(tagDefs(one)).toHaveLength(1);
    expect(names(one, "A")).toHaveLength(1);
    expect(names(one, "B")).toHaveLength(1);
    expect(pageTagIds(one)).toEqual(pageTagIds(two));
  });

  it("keeps the tags two devices set on the same page at the same time", () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    const shared = tagPageByName(one, "A", "Gemeinsam", 1) as string;
    sync(one, two);
    tagPageByName(one, "A", "Eins", 2);
    tagPageByName(two, "A", "Zwei", 3);
    untagPage(two, "A", shared);
    sync(one, two);
    expect(names(one, "A")).toEqual(["Eins", "Zwei"]);
    expect(names(two, "A")).toEqual(["Eins", "Zwei"]);
  });

  it("renames everywhere at once and refuses a name another tag has", () => {
    const doc = new Y.Doc();
    const work = tagPageByName(doc, "A", "Arbeit", 1) as string;
    tagPageByName(doc, "B", "Arbeit", 1);
    tagPageByName(doc, "B", "Privat", 1);
    expect(renameTag(doc, work, "Beruf")).toBe("renamed");
    expect(names(doc, "A")).toEqual(["Beruf"]);
    expect(names(doc, "B")).toEqual(["Beruf", "Privat"]);
    expect(renameTag(doc, work, "PRIVAT")).toBe("taken");
    expect(renameTag(doc, work, " ")).toBe("empty");
    expect(renameTag(doc, work, "beruf")).toBe("renamed");
    expect(findTag(doc, "BERUF")?.name).toBe("beruf");
  });

  it("colors a tag", () => {
    const doc = new Y.Doc();
    const id = ensureTag(doc, "Wichtig", 1) as string;
    setTagColor(doc, id, "red");
    expect(tagDefs(doc)[0]?.color).toBe("red");
  });

  it("deletes a tag as a note: its assignments come back with it", () => {
    const doc = new Y.Doc();
    const id = tagPageByName(doc, "A", "Alt", 1) as string;
    deleteTag(doc, id, 5);
    expect(tagDefs(doc)).toEqual([]);
    expect(pageTagIds(doc).get("A")).toBeUndefined();
    expect(deletedTagDefs(doc).map((def) => def.name)).toEqual(["Alt"]);
    expect(assignedMap(doc).size).toBe(1);
    expect(restoreTag(doc, id)).toBe("restored");
    expect(names(doc, "A")).toEqual(["Alt"]);
  });

  it("makes a new tag when the name of a deleted one is used again", () => {
    const doc = new Y.Doc();
    const old = tagPageByName(doc, "A", "Alt", 1) as string;
    deleteTag(doc, old, 2);
    const fresh = tagPageByName(doc, "B", "alt", 3) as string;
    expect(fresh).not.toBe(old);
    expect(names(doc, "A")).toEqual([]);
    expect(names(doc, "B")).toEqual(["alt"]);
    expect(restoreTag(doc, old)).toBe("taken");
    expect(deletedTagDefs(doc).map((def) => def.id)).toEqual([old]);
  });

  it("removes a tag from one page only", () => {
    const doc = new Y.Doc();
    const id = tagPageByName(doc, "A", "Idee", 1) as string;
    tagPage(doc, "B", id, 1);
    untagPage(doc, "A", id);
    expect(names(doc, "A")).toEqual([]);
    expect(names(doc, "B")).toEqual(["Idee"]);
  });

  it("copies tags to duplicates and removes those of pages deleted for good", () => {
    const doc = new Y.Doc();
    tagPageByName(doc, "A", "Eins", 1);
    tagPageByName(doc, "A", "Zwei", 1);
    tagPageByName(doc, "C", "Eins", 1);
    copyPageTags(doc, new Map([["A", "A2"]]), 2);
    expect(names(doc, "A2")).toEqual(["Eins", "Zwei"]);
    removePageTags(doc, ["A", "A2"]);
    expect(pageTagIds(doc).has("A")).toBe(false);
    expect(pageTagIds(doc).has("A2")).toBe(false);
    expect(names(doc, "C")).toEqual(["Eins"]);
  });

  it("counts the pages of each tag among the given ones", () => {
    const doc = new Y.Doc();
    const one = tagPageByName(doc, "A", "Eins", 1) as string;
    tagPage(doc, "B", one, 1);
    tagPage(doc, "trashed", one, 1);
    const counts = tagCounts(pageTagIds(doc), new Set(["A", "B"]));
    expect(counts.get(one)).toBe(2);
  });

  it("ignores assignment keys it cannot read", () => {
    const doc = new Y.Doc();
    tagPageByName(doc, "A", "Eins", 1);
    assignedMap(doc).set("broken", 1);
    assignedMap(doc).set(":tag", 1);
    assignedMap(doc).set("page:", 1);
    expect([...pageTagIds(doc).keys()]).toEqual(["A"]);
  });
});
