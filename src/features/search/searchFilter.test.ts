import { describe, expect, it } from "vitest";
import type { PageRecord } from "../workspace/tree";
import { NO_FILTER, narrows, periodStart, placesAround, searchFilterOf } from "./searchFilter";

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

describe("search filters (SR-07)", () => {
  // 5 December 2026, 15:30 local time.
  const now = new Date(2026, 11, 5, 15, 30);

  it("narrow nothing without a choice", () => {
    expect(searchFilterOf(NO_FILTER, now)).toBeUndefined();
    expect(narrows(NO_FILTER)).toBe(false);
  });

  it("turn the choices into the filter of the core", () => {
    expect(searchFilterOf({ place: "p1", kind: "database", period: "changed:7" }, now)).toEqual({
      under: "p1",
      kind: "database",
      changedSince: now.getTime() - 7 * 24 * 60 * 60 * 1000,
    });
    expect(searchFilterOf({ ...NO_FILTER, period: "created:today" }, now)).toEqual({
      createdSince: new Date(2026, 11, 5).getTime(),
    });
    expect(narrows({ ...NO_FILTER, kind: "canvas" })).toBe(true);
  });

  it("start today at local midnight and a year 365 days back", () => {
    expect(periodStart("changed:today", now)).toBe(new Date(2026, 11, 5, 0, 0).getTime());
    expect(periodStart("created:365", now)).toBe(now.getTime() - 365 * 24 * 60 * 60 * 1000);
  });

  it("offer the open page and the pages above it, without the trash", () => {
    const pages = new Map(
      [
        page("top", null),
        page("middle", "top", { trashedAt: 5 }),
        page("open", "middle"),
        page("loop-a", "loop-b"),
        page("loop-b", "loop-a"),
      ].map((entry) => [entry.id, entry]),
    );
    expect(placesAround(pages, "open").map((entry) => entry.id)).toEqual(["open", "top"]);
    expect(placesAround(pages, "loop-a").map((entry) => entry.id)).toEqual(["loop-a", "loop-b"]);
    expect(placesAround(pages, "view:markers")).toEqual([]);
    expect(placesAround(pages, null)).toEqual([]);
  });
});
