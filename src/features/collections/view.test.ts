import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addProperty, properties } from "./schema";
import {
  createView,
  deleteView,
  EMPTY_VIEW,
  FIELD_CHANGED,
  FIELD_CREATED,
  FIELD_TITLE,
  listViews,
  moveView,
  nextSort,
  orderedFields,
  renameView,
  setBoardProperty,
  setCalculation,
  setCalendarMode,
  setCalendarProperty,
  setCardPicture,
  setCardSize,
  setColumnOrder,
  setColumnWidth,
  setGroupBy,
  setGroupFolded,
  setHiddenColumns,
  setHideEmptyGroups,
  setManualPositions,
  setViewFilters,
  setViewSorts,
  TABLE_VIEW,
  viewState,
  visibleFields,
} from "./view";

const BOARD_VIEW = "b";

describe("the view of a collection (DB-18)", () => {
  it("starts without an order and with default widths, and writes nothing for that", () => {
    const doc = new Y.Doc();
    expect(viewState(doc)).toEqual(EMPTY_VIEW);
    expect(doc.getMap("views").size).toBe(0);
  });

  it("keeps order and widths in the document", () => {
    const doc = new Y.Doc();
    setViewSorts(doc, [{ field: FIELD_TITLE, descending: true }]);
    setColumnWidth(doc, FIELD_TITLE, 300);
    setColumnWidth(doc, "p1", 120);
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    expect(viewState(copy)).toEqual({
      ...EMPTY_VIEW,
      sorts: [{ field: FIELD_TITLE, descending: true }],
      widths: { [FIELD_TITLE]: 300, p1: 120 },
    });
  });

  it("each view has its own order; moves by hand stay out of the document's undo history", () => {
    const doc = new Y.Doc();
    const manager = new Y.UndoManager(doc.getMap("views"), { captureTimeout: 0 });
    setManualPositions(doc, BOARD_VIEW, { a: 1.5, b: 2 });
    expect(viewState(doc, BOARD_VIEW).manualOrder).toEqual({ a: 1.5, b: 2 });
    expect(viewState(doc).manualOrder).toEqual({});
    expect(manager.undoStack).toHaveLength(0);

    setManualPositions(doc, BOARD_VIEW, { a: null });
    expect(viewState(doc, BOARD_VIEW).manualOrder).toEqual({ b: 2 });

    setBoardProperty(doc, "p1", BOARD_VIEW);
    setViewSorts(doc, [{ field: "p2", descending: false }], BOARD_VIEW);
    expect(viewState(doc, BOARD_VIEW)).toMatchObject({
      boardProperty: "p1",
      sorts: [{ field: "p2", descending: false }],
    });
    expect(viewState(doc).sorts).toEqual([]);
    expect(manager.undoStack).toHaveLength(2);
  });

  it("keeps its grouping (DB-29); folding a group is no step to undo", () => {
    const doc = new Y.Doc();
    const manager = new Y.UndoManager(doc.getMap("views"), { captureTimeout: 0 });
    setGroupBy(doc, "p1", TABLE_VIEW);
    setHideEmptyGroups(doc, true, TABLE_VIEW);
    expect(manager.undoStack).toHaveLength(2);
    setGroupFolded(doc, "o1", true, TABLE_VIEW);
    setGroupFolded(doc, "o2", true, TABLE_VIEW);
    setGroupFolded(doc, "o1", false, TABLE_VIEW);
    expect(manager.undoStack).toHaveLength(2);
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    expect(viewState(copy)).toMatchObject({
      groupBy: "p1",
      foldedGroups: ["o2"],
      hideEmptyGroups: true,
    });
    expect(viewState(copy, BOARD_VIEW)).toMatchObject({
      groupBy: null,
      foldedGroups: [],
      hideEmptyGroups: false,
    });
    setGroupBy(doc, null, TABLE_VIEW);
    expect(viewState(doc)).toMatchObject({ groupBy: null, foldedGroups: [] });
    // Folded groups stay for when it is grouped by that property again; another has its own.
    setGroupBy(doc, "p2", TABLE_VIEW);
    expect(viewState(doc).foldedGroups).toEqual([]);
    setGroupFolded(doc, "no-value", true, TABLE_VIEW);
    setGroupBy(doc, "p1", TABLE_VIEW);
    expect(viewState(doc).foldedGroups).toEqual(["o2"]);
  });

  it("keeps the folds of two devices, and those of the first version (DB-29)", () => {
    const doc = new Y.Doc();
    setGroupBy(doc, "p1", TABLE_VIEW);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    setGroupFolded(doc, "o1", true, TABLE_VIEW);
    setGroupFolded(other, "o2", true, TABLE_VIEW);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    expect([...viewState(doc).foldedGroups].sort()).toEqual(["o1", "o2"]);
    expect([...viewState(other).foldedGroups].sort()).toEqual(["o1", "o2"]);
    // A list from before still folds, and unfolds for good.
    const old = new Y.Doc();
    setGroupBy(old, "p1", TABLE_VIEW);
    old.transact(() =>
      old.getMap<Y.Map<unknown>>("views").get(TABLE_VIEW)?.set("foldedGroups", ["o3"]),
    );
    expect(viewState(old).foldedGroups).toEqual(["o3"]);
    setGroupFolded(old, "o3", false, TABLE_VIEW);
    expect(viewState(old).foldedGroups).toEqual([]);
  });

  it("keeps one calculation per column (DB-30); choosing one is a step to undo", () => {
    const doc = new Y.Doc();
    const manager = new Y.UndoManager(doc.getMap("views"), { captureTimeout: 0 });
    setCalculation(doc, "p1", "sum", TABLE_VIEW);
    setCalculation(doc, FIELD_TITLE, "count", TABLE_VIEW);
    setCalculation(doc, "p1", "average", TABLE_VIEW);
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    expect(viewState(copy).calculations).toEqual({ p1: "average", [FIELD_TITLE]: "count" });
    expect(viewState(copy, BOARD_VIEW).calculations).toEqual({});
    setCalculation(doc, FIELD_TITLE, null, TABLE_VIEW);
    expect(viewState(doc).calculations).toEqual({ p1: "average" });
    manager.undo();
    expect(viewState(doc).calculations).toEqual({ p1: "average", [FIELD_TITLE]: "count" });
  });

  it("a click on a header goes up, down, and back to no order", () => {
    const up = nextSort([], "p1");
    expect(up).toEqual([{ field: "p1", descending: false }]);
    const down = nextSort(up, "p1");
    expect(down).toEqual([{ field: "p1", descending: true }]);
    expect(nextSort(down, "p1")).toEqual([]);
    // Another column starts over.
    expect(nextSort(down, "p2")).toEqual([{ field: "p2", descending: false }]);
  });

  it("ignores what it does not understand", () => {
    const doc = new Y.Doc();
    setViewSorts(doc, [{ field: "p1", descending: false }]);
    const view = doc.getMap<Y.Map<unknown>>("views").get("default");
    view?.set("sorts", [{ field: 3 }, { field: "p2", descending: true }]);
    expect(viewState(doc).sorts).toEqual([{ field: "p2", descending: true }]);
    view?.set("sorts", "nonsense");
    expect(viewState(doc).sorts).toEqual([]);
  });

  it("a click with the shift key adds a level to the order (DB-28)", () => {
    const first = nextSort([], "p1", true);
    const both = nextSort(first, "p2", true);
    expect(both).toEqual([
      { field: "p1", descending: false },
      { field: "p2", descending: false },
    ]);
    const turned = nextSort(both, "p1", true);
    expect(turned[0]).toEqual({ field: "p1", descending: true });
    expect(turned[1]?.field).toBe("p2");
    expect(nextSort(turned, "p1", true)).toEqual([{ field: "p2", descending: false }]);
    // A plain click leaves only that column.
    expect(nextSort(both, "p2")).toEqual([{ field: "p2", descending: true }]);
  });
});

describe("several views of a collection (DB-25)", () => {
  const names = (doc: Y.Doc) => listViews(doc).map((view) => view.name ?? view.layout);

  it("always has the table, and adding keeps it", () => {
    const doc = new Y.Doc();
    expect(listViews(doc)).toMatchObject([{ id: TABLE_VIEW, layout: "table", name: null }]);
    const board = createView(doc, "board", "Nach Stand");
    expect(names(doc)).toEqual(["table", "Nach Stand"]);
    expect(listViews(doc)[1]).toMatchObject({ id: board, layout: "board" });
    renameView(doc, TABLE_VIEW, "Alle");
    expect(names(doc)).toEqual(["Alle", "Nach Stand"]);
  });

  it("each view has its own settings", () => {
    const doc = new Y.Doc();
    const other = createView(doc, "table", "Offen");
    setViewSorts(doc, [{ field: "p1", descending: true }], other);
    setViewFilters(doc, [{ id: "f", field: "p1", op: "notEmpty" }], other);
    setColumnWidth(doc, "p1", 99, other);
    expect(viewState(doc, other)).toMatchObject({
      sorts: [{ field: "p1", descending: true }],
      filters: [{ id: "f", field: "p1", op: "notEmpty" }],
      widths: { p1: 99 },
    });
    expect(viewState(doc, TABLE_VIEW)).toEqual(EMPTY_VIEW);
  });

  it("moves and deletes softly, the last view stays", () => {
    const doc = new Y.Doc();
    const second = createView(doc, "table", "Zwei");
    const third = createView(doc, "board", "Drei");
    moveView(doc, third, -1);
    expect(names(doc)).toEqual(["table", "Drei", "Zwei"]);
    moveView(doc, TABLE_VIEW, -1);
    expect(names(doc)).toEqual(["table", "Drei", "Zwei"]);
    moveView(doc, TABLE_VIEW, 1);
    expect(names(doc)).toEqual(["Drei", "table", "Zwei"]);

    deleteView(doc, second, 1000);
    deleteView(doc, third, 1000);
    expect(names(doc)).toEqual(["table"]);
    deleteView(doc, TABLE_VIEW, 1000);
    expect(names(doc)).toEqual(["table"]);
    // Its settings are still there: undoing the delete brings all of it back.
    const entry = doc.getMap<Y.Map<unknown>>("views").get(second);
    entry?.delete("deletedAt");
    expect(names(doc)).toEqual(["table", "Zwei"]);
  });

  it("columns: order and visibility of each view; new properties join at the end", () => {
    const doc = new Y.Doc();
    const a = addProperty(doc, "A", "text");
    const b = addProperty(doc, "B", "text");
    const list = () => properties(doc);
    const state = () => viewState(doc, TABLE_VIEW);
    expect(orderedFields(state(), list())).toEqual([a, b, FIELD_CREATED, FIELD_CHANGED]);

    setColumnOrder(doc, [b, FIELD_CHANGED, a, FIELD_CREATED], TABLE_VIEW);
    setHiddenColumns(doc, [FIELD_CREATED], TABLE_VIEW);
    expect(visibleFields(state(), list())).toEqual([b, FIELD_CHANGED, a]);

    const c = addProperty(doc, "C", "text");
    expect(visibleFields(state(), list())).toEqual([b, FIELD_CHANGED, a, c]);
    // A property that is gone is left out, and comes back at its place.
    expect(
      visibleFields(
        state(),
        list().filter((column) => column.id !== a),
      ),
    ).toEqual([b, FIELD_CHANGED, c]);
  });

  it("keeps a calendar view with its date property and month or week (DB-21, M19-3)", () => {
    const doc = new Y.Doc();
    const id = createView(doc, "calendar", "Kalender");
    expect(listViews(doc).find((view) => view.id === id)?.layout).toBe("calendar");
    expect(viewState(doc, id)).toMatchObject({ calendarProperty: null, calendarMode: "month" });
    setCalendarProperty(doc, "due", id);
    setCalendarMode(doc, "week", id);
    expect(viewState(doc, id)).toMatchObject({ calendarProperty: "due", calendarMode: "week" });
    // A layout from a newer version shows as a table instead of failing.
    doc.getMap<Y.Map<unknown>>("views").get(id)?.set("layout", "timeline");
    expect(listViews(doc).find((view) => view.id === id)?.layout).toBe("table");
  });

  it("keeps lists and galleries (DB-20, DB-22); a new list leaves out the moments", () => {
    const doc = new Y.Doc();
    const list = createView(doc, "list", "Liste");
    const gallery = createView(doc, "gallery", "Galerie");
    expect(listViews(doc).map((view) => view.layout)).toEqual(["table", "list", "gallery"]);
    expect(viewState(doc, list).hidden).toEqual([FIELD_CREATED, FIELD_CHANGED]);
    expect(viewState(doc, gallery).hidden).toEqual([]);
    expect(viewState(doc, TABLE_VIEW).hidden).toEqual([]);
  });

  it("keeps the size of a gallery's cards and whether they show a picture", () => {
    const doc = new Y.Doc();
    const id = createView(doc, "gallery", "Galerie");
    expect(viewState(doc, id)).toMatchObject({ cardSize: "medium", cardPicture: true });
    setCardSize(doc, "large", id);
    setCardPicture(doc, false, id);
    expect(viewState(doc, id)).toMatchObject({ cardSize: "large", cardPicture: false });
    // A size from a newer version falls back to the middle one.
    doc.getMap<Y.Map<unknown>>("views").get(id)?.set("cardSize", "huge");
    expect(viewState(doc, id).cardSize).toBe("medium");
  });
});
