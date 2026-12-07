import { describe, expect, it } from "vitest";
import type { PageRecord, TreeNode } from "../workspace/tree";
import { dropTarget, zoneFor } from "./dropTarget";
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

// a (open) > a1, a2 ; b ; c
const roots = [node("a", [node("a1"), node("a2")]), node("b"), node("c")];
const rows = flattenVisible(roots, new Set(["a"]));
const at = (id: string) => rows.findIndex((row) => row.node.page.id === id);

describe("zoneFor", () => {
  it("splits a row into quarters", () => {
    expect(zoneFor(2, 28)).toBe("before");
    expect(zoneFor(14, 28)).toBe("inside");
    expect(zoneFor(26, 28)).toBe("after");
  });
});

describe("dropTarget", () => {
  it("reorders among siblings", () => {
    expect(dropTarget(rows, "c", at("b"), "before")).toEqual({ parentId: null, index: 1 });
    expect(dropTarget(rows, "b", at("c"), "after")).toEqual({ parentId: null, index: 2 });
  });

  it("nests into a page", () => {
    expect(dropTarget(rows, "c", at("b"), "inside")).toEqual({ parentId: "b", index: 0 });
    expect(dropTarget(rows, "b", at("a"), "inside")).toEqual({ parentId: "a", index: 2 });
  });

  it("dropping below an open page makes it the first child", () => {
    expect(dropTarget(rows, "c", at("a"), "after")).toEqual({ parentId: "a", index: 0 });
  });

  it("moves a child out to the top level", () => {
    expect(dropTarget(rows, "a1", at("b"), "after")).toEqual({ parentId: null, index: 2 });
  });

  it("refuses dropping a page into itself or its subpages", () => {
    expect(dropTarget(rows, "a", at("a"), "inside")).toBeNull();
    expect(dropTarget(rows, "a", at("a1"), "inside")).toBeNull();
    expect(dropTarget(rows, "a", at("a2"), "before")).toBeNull();
  });
});
