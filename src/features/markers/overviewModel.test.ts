import { describe, expect, it } from "vitest";
import { CHECKLIST, type MarkerPlace } from "../../core/ipc";
import { dateBucket, groupPlaces } from "./overviewModel";

const NOW = new Date(2026, 10, 8, 15, 0);
const at = (days: number) => new Date(2026, 10, 8 - days, 9, 0).getTime();

function place(
  pageId: string,
  blockId: string,
  markerId: string,
  extra: Partial<MarkerPlace> = {},
) {
  return {
    pageId,
    title: pageId === "p1" ? "Plan" : "Notizen",
    path: [],
    blockId,
    markerId,
    doneAt: null,
    context: `Text ${blockId}`,
    editedAt: at(0),
    ...extra,
  } satisfies MarkerPlace;
}

const PLACES: MarkerPlace[] = [
  place("p1", "b1", "important"),
  place("p1", "b1", "todo"),
  place("p1", "b2", CHECKLIST),
  place("p2", "c1", "question", { editedAt: at(1) }),
  place("p2", "c2", "todo", { doneAt: 5, editedAt: at(3) }),
  place("p2", "c3", "deleted-marker", { editedAt: at(30) }),
];
const DEFS = ["todo", "important", "question"];

describe("marker overview (M14-7, NAV-21)", () => {
  it("groups by marker: tasks first, then the markers in their order; deleted ones stay out", () => {
    const groups = groupPlaces(PLACES, "marker", DEFS, false, NOW);
    expect(groups.map((group) => group.key)).toEqual([CHECKLIST, "todo", "important", "question"]);
    expect(groups[1]?.rows.map((row) => row.blockId)).toEqual(["b1"]);
  });

  it("shows ticked-off places only when asked", () => {
    const todo = (showDone: boolean) =>
      groupPlaces(PLACES, "marker", DEFS, showDone, NOW).find((group) => group.key === "todo");
    expect(todo(false)?.rows).toHaveLength(1);
    expect(todo(true)?.rows.map((row) => row.markers[0]?.doneAt)).toEqual([null, 5]);
  });

  it("groups by page with one row per block and its markers in order", () => {
    const groups = groupPlaces(PLACES, "page", DEFS, false, NOW);
    expect(groups.map((group) => group.key)).toEqual(["p2", "p1"]);
    const plan = groups[1];
    expect(plan?.rows.map((row) => [row.blockId, row.markers.map((m) => m.markerId)])).toEqual([
      ["b1", ["todo", "important"]],
      ["b2", [CHECKLIST]],
    ]);
  });

  it("groups by the day the page was edited", () => {
    const groups = groupPlaces(PLACES, "date", DEFS, true, NOW);
    expect(groups.map((group) => group.key)).toEqual(["today", "yesterday", "week"]);
    expect(dateBucket(null, NOW)).toBe("unknown");
    expect(dateBucket(at(10), NOW)).toBe("older");
  });
});
