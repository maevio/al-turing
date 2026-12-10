import { describe, expect, it } from "vitest";
import type { PageRecord } from "../workspace/tree";
import {
  archivedLeftOut,
  NO_FILTER,
  narrows,
  periodStart,
  placesAround,
  placesWithChoice,
  searchFilterOf,
} from "./searchFilter";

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
    expect(
      searchFilterOf({ ...NO_FILTER, place: "p1", kind: "database", period: "changed:7" }, now),
    ).toEqual({
      under: "p1",
      kind: "database",
      changedSince: now.getTime() - 7 * 24 * 60 * 60 * 1000,
    });
    expect(searchFilterOf({ ...NO_FILTER, period: "created:today" }, now)).toEqual({
      createdSince: new Date(2026, 11, 5).getTime(),
    });
    expect(narrows({ ...NO_FILTER, kind: "canvas" })).toBe(true);
    expect(narrows({ ...NO_FILTER, tag: "tag-1" })).toBe(true);
  });

  it("hand the pages of the tags to the core (D-144)", () => {
    expect(searchFilterOf(NO_FILTER, now, { only: null, except: [] })).toBeUndefined();
    expect(searchFilterOf(NO_FILTER, now, { only: ["p1"], except: ["p2"] })).toEqual({
      onlyPages: ["p1"],
      exceptPages: ["p2"],
    });
    // No page carries the tag: nothing is to be found, which is not the same as no filter.
    expect(searchFilterOf(NO_FILTER, now, { only: [], except: [] })).toEqual({ onlyPages: [] });
  });

  it("leave the archive out unless it is included or searched in (NAV-27)", () => {
    // Every page in the archive → the archived page it lies there with.
    const owners = new Map([
      ["a", "a"],
      ["a1", "a"],
    ]);
    expect(archivedLeftOut(NO_FILTER, owners)).toEqual(["a", "a1"]);
    expect(archivedLeftOut({ ...NO_FILTER, archived: true }, owners)).toEqual([]);
    expect(archivedLeftOut({ ...NO_FILTER, place: "a1" }, owners)).toEqual([]);
    expect(archivedLeftOut(NO_FILTER, new Map())).toEqual([]);
    expect(searchFilterOf(NO_FILTER, now, { only: null, except: ["p2"] }, ["a", "a1"])).toEqual({
      exceptPages: ["p2", "a", "a1"],
    });
    // Including the archive widens the search: no filter to reset.
    expect(narrows({ ...NO_FILTER, archived: true })).toBe(false);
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

  it("offers the place of a saved search where it lies elsewhere (D-148)", () => {
    const pages = new Map(
      [page("top", null), page("open", "top"), page("elsewhere", null)].map((entry) => [
        entry.id,
        entry,
      ]),
    );
    const around = placesAround(pages, "open");
    const ids = (place: string) =>
      placesWithChoice(around, { ...NO_FILTER, place }, pages).map((entry) => entry.id);
    expect(ids("elsewhere")).toEqual(["open", "top", "elsewhere"]);
    expect(ids("top")).toEqual(["open", "top"]);
    expect(ids("all")).toEqual(["open", "top"]);
    expect(ids("gone")).toEqual(["open", "top"]);
  });
});
