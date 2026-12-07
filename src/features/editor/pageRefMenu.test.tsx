import { describe, expect, it, vi } from "vitest";
import type { PageRecord } from "../workspace/tree";
import { matchingPages, pageRefItems } from "./pageRefMenu";

const page = (id: string, title: string): PageRecord => ({
  id,
  parentId: null,
  sortKey: "a",
  title,
  icon: null,
  kind: "flow",
  createdAt: 0,
  updatedAt: 0,
  trashedAt: null,
});

const pages = [
  page("1", "Projektplan"),
  page("2", "Plan für Übermorgen"),
  page("3", "Alter Plan"),
  page("4", "Einkauf"),
];
const visible = new Set(["1", "2", "4"]);

describe("page link menu", () => {
  it("finds visible pages by title, ignoring case and accents; prefix matches first", () => {
    expect(matchingPages(pages, visible, "plan").map((p) => p.id)).toEqual(["2", "1"]);
    expect(matchingPages(pages, visible, "UBERMORGEN").map((p) => p.id)).toEqual(["2"]);
    expect(matchingPages(pages, visible, "").map((p) => p.id)).toEqual(["4", "2", "1"]);
  });

  it("always offers to create a page with the typed title", () => {
    const create = vi.fn();
    const insert = vi.fn();
    const items = pageRefItems(" Neues Ziel ", {
      pages,
      visibleIds: visible,
      untitled: "Ohne Titel",
      group: "Seiten",
      createLabel: (title) => `Neue Seite „${title}“ anlegen`,
      insert,
      create,
    });
    const last = items.at(-1);
    expect(last?.title).toBe("Neue Seite „Neues Ziel“ anlegen");
    last?.onItemClick();
    expect(create).toHaveBeenCalledWith("Neues Ziel");
    expect(insert).not.toHaveBeenCalled();
  });
});
