import { describe, expect, it } from "vitest";
import type { PageRecord } from "../workspace/tree";
import { relationTargets } from "./relationTargets";

const page = (id: string, title: string, changes: Partial<PageRecord> = {}): PageRecord => ({
  id,
  parentId: null,
  sortKey: "a0",
  title,
  icon: null,
  kind: "database",
  createdAt: 0,
  updatedAt: 0,
  trashedAt: null,
  ...changes,
});

describe("relation targets (DB-15)", () => {
  it("are the collections that can be seen, by title", () => {
    const pages = [
      page("p", "Personen"),
      page("a", "Aufgaben"),
      page("n", "Notiz", { kind: "flow" }),
      page("t", "Vorlage", { template: true }),
      page("x", "Alt"),
    ];
    const visible = new Set(["p", "a", "n", "t"]);
    expect(relationTargets(pages, visible)).toEqual([
      { id: "a", title: "Aufgaben" },
      { id: "p", title: "Personen" },
    ]);
  });
});
