import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  choiceToRun,
  cleanSearchName,
  deleteSavedSearch,
  findSavedSearch,
  renameSavedSearch,
  SEARCH_NAME_MAX,
  savedSearches,
  savedSearchOf,
  saveSearch,
  suggestedName,
} from "./savedSearches";
import { type FilterChoice, NO_FILTER } from "./searchChoice";
import type { PageRecord } from "./tree";

const NOW = 1_800_000_000_000;
const INVOICES: FilterChoice = {
  place: "p-office",
  kind: "flow",
  period: "changed:30",
  tag: "tag-1",
  archived: true,
};

const page = (
  id: string,
  parentId: string | null,
  extra: Partial<PageRecord> = {},
): PageRecord => ({
  id,
  parentId,
  sortKey: "a0",
  title: id,
  icon: null,
  kind: "flow",
  createdAt: 0,
  updatedAt: 0,
  trashedAt: null,
  ...extra,
});

describe("saved searches (SR-12, D-148)", () => {
  it("keep the input and the filters under a name, sorted by name", () => {
    const doc = new Y.Doc();
    const id = saveSearch(doc, "  Rechnungen\n 2027 ", "rechnung -entwurf", INVOICES, NOW);
    saveSearch(doc, "alles mit Tag", "", { ...NO_FILTER, tag: "tag-2" }, NOW);
    expect(savedSearches(doc)).toEqual([
      expect.objectContaining({
        name: "alles mit Tag",
        query: "",
        choice: { ...NO_FILTER, tag: "tag-2" },
      }),
      { id, name: "Rechnungen 2027", query: "rechnung -entwurf", choice: INVOICES, createdAt: NOW },
    ]);
    expect(saveSearch(doc, "   ", "x", NO_FILTER, NOW)).toBeNull();
  });

  it("give a name in use the new input and filters instead of a second entry", () => {
    const doc = new Y.Doc();
    const id = saveSearch(doc, "Rechnungen", "rechnung", NO_FILTER, NOW);
    expect(saveSearch(doc, "RECHNUNGEN", "rechnung 2027", INVOICES, NOW + 1)).toBe(id);
    expect(savedSearches(doc)).toEqual([
      { id, name: "RECHNUNGEN", query: "rechnung 2027", choice: INVOICES, createdAt: NOW },
    ]);
  });

  it("are renamed unless the name is taken or empty, and deleted with a flag", () => {
    const doc = new Y.Doc();
    const first = saveSearch(doc, "Eins", "a", NO_FILTER, NOW) ?? "";
    saveSearch(doc, "Zwei", "b", NO_FILTER, NOW);
    expect(renameSavedSearch(doc, first, "zwei")).toBe("taken");
    expect(renameSavedSearch(doc, first, "  ")).toBe("empty");
    expect(renameSavedSearch(doc, first, "Drei")).toBe("renamed");
    expect(findSavedSearch(doc, "drei")?.id).toBe(first);
    deleteSavedSearch(doc, first, NOW);
    expect(savedSearches(doc).map((search) => search.name)).toEqual(["Zwei"]);
    expect(doc.getMap<Y.Map<unknown>>("savedSearches").get(first)?.get("deletedAt")).toBe(NOW);
    // The name of a deleted search is free again.
    expect(saveSearch(doc, "Drei", "c", NO_FILTER, NOW)).not.toBe(first);
  });

  it("read unknown or broken filters as no filter", () => {
    const doc = new Y.Doc();
    const entry = new Y.Map<unknown>();
    entry.set("name", "Alt");
    entry.set("kind", "video");
    entry.set("period", "changed:3");
    entry.set("place", 7);
    entry.set("archived", "yes");
    doc.getMap("savedSearches").set("s-1", entry);
    doc.getMap("savedSearches").set("s-2", "kaputt");
    expect(savedSearches(doc)).toEqual([
      { id: "s-1", name: "Alt", query: "", choice: NO_FILTER, createdAt: 0 },
    ]);
  });

  it("merge between two devices", () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    saveSearch(one, "Eins", "a", NO_FILTER, NOW);
    saveSearch(two, "Zwei", "b", NO_FILTER, NOW);
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    expect(savedSearches(one).map((search) => search.name)).toEqual(["Eins", "Zwei"]);
    expect(savedSearches(two)).toEqual(savedSearches(one));
  });

  it("know the search that is open, and suggest a name", () => {
    const doc = new Y.Doc();
    saveSearch(doc, "Rechnungen", "rechnung", INVOICES, NOW);
    const searches = savedSearches(doc);
    expect(savedSearchOf(searches, " rechnung ", INVOICES)?.name).toBe("Rechnungen");
    expect(savedSearchOf(searches, "rechnung", { ...INVOICES, archived: false })).toBeNull();
    expect(suggestedName("  rechnung\t-entwurf ", "Büro")).toBe("rechnung -entwurf");
    expect(suggestedName("", "Büro")).toBe("Büro");
    expect(suggestedName(" ", null)).toBe("");
    expect(Array.from(cleanSearchName("x".repeat(200)))).toHaveLength(SEARCH_NAME_MAX);
  });

  it("search everywhere when their place is gone", () => {
    const pages = new Map(
      [
        page("top", null),
        page("office", "top"),
        page("trashed", null, { trashedAt: NOW }),
        page("below-trashed", "trashed"),
        page("template", null, { template: true }),
        page("orphan", "missing"),
      ].map((entry) => [entry.id, entry]),
    );
    const run = (place: string) => choiceToRun({ ...INVOICES, place }, pages).place;
    expect(run("office")).toBe("office");
    expect(run("orphan")).toBe("orphan");
    expect(run("deleted")).toBe("all");
    expect(run("trashed")).toBe("all");
    expect(run("below-trashed")).toBe("all");
    expect(run("template")).toBe("all");
    expect(choiceToRun(INVOICES, pages).kind).toBe("flow");
  });
});
