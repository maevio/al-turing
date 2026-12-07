import { describe, expect, it } from "vitest";
import type { PageRecord, TreeNode } from "../workspace/tree";
import { flattenVisible } from "./flatten";

function node(id: string, children: TreeNode[] = []): TreeNode {
  const page: PageRecord = {
    id,
    parentId: null,
    sortKey: "a0",
    title: id,
    icon: null,
    kind: "flow",
    createdAt: 0,
    updatedAt: 0,
    trashedAt: null,
  };
  return { page, children };
}

const roots = [node("a", [node("a1", [node("a1x")]), node("a2")]), node("b")];

describe("flattenVisible", () => {
  it("shows only top-level pages when nothing is expanded", () => {
    expect(flattenVisible(roots, new Set()).map((row) => row.node.page.id)).toEqual(["a", "b"]);
  });

  it("shows children of expanded pages with depth and parent", () => {
    const rows = flattenVisible(roots, new Set(["a", "a1"]));
    expect(rows.map((row) => [row.node.page.id, row.depth, row.parentId])).toEqual([
      ["a", 0, null],
      ["a1", 1, "a"],
      ["a1x", 2, "a1"],
      ["a2", 1, "a"],
      ["b", 0, null],
    ]);
    expect(rows[0]).toMatchObject({ hasChildren: true, expanded: true });
    expect(rows[3]).toMatchObject({ hasChildren: false, expanded: false });
  });

  it("ignores expanded ids of pages without children", () => {
    expect(flattenVisible(roots, new Set(["b"]))[1]).toMatchObject({ expanded: false });
  });
});
