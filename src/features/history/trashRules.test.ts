import { describe, expect, it } from "vitest";
import type { PageRecord } from "../workspace/tree";
import { expiredPages, retentionDays } from "./trashRules";

const DAY = 24 * 60 * 60 * 1000;

function trashed(id: string, daysAgo: number, now: number): PageRecord {
  return {
    id,
    parentId: null,
    sortKey: "a0",
    title: id,
    icon: null,
    kind: "flow",
    createdAt: 0,
    updatedAt: 0,
    trashedAt: now - daysAgo * DAY,
  };
}

describe("trash rules", () => {
  it("never goes below seven days", () => {
    expect(retentionDays(undefined)).toBe(30);
    expect(retentionDays(3)).toBe(7);
    expect(retentionDays(90)).toBe(90);
  });

  it("finds pages older than the retention period", () => {
    const now = 1_000 * DAY;
    const trash = [trashed("young", 5, now), trashed("old", 31, now), trashed("edge", 30, now)];
    expect(expiredPages(trash, now, 30).map((page) => page.id)).toEqual(["old"]);
  });
});
