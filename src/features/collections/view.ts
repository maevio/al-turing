// The views of a collection (DB-18 to DB-22, DB-25, DB-28 to DB-30): named, each with its layout,
// order, filters, columns, grouping, calculations, cards and where cards were moved by hand. They
// live in the collection document, so they stay with the collection (docs/DATABASES.md §3, D-74). A
// collection without any view shows a table.
import { generateKeyBetween } from "fractional-indexing";
import * as Y from "yjs";
import type { Property } from "./schema";
import type { StoredFilter } from "./viewFilters";

export const VIEWS = "views";
/** Where a view keeps the records moved by hand: record id → position. */
export const MANUAL_ORDER = "manualOrder";
export const TABLE_VIEW = "default";

/**
 * Moves by hand are undone together with the value of the card, as one step (BH-DND-12). So they
 * stay out of the document's own undo history, which only tracks changes without an origin.
 */
const MOVE_ORIGIN = Symbol("move by hand");
/** Folding a group only hides what is there: no step to undo either. */
const FOLD_ORIGIN = Symbol("fold a group");

/** System columns next to the property ids; the core knows the same names. */
export const FIELD_TITLE = "@title";
export const FIELD_CREATED = "@created";
export const FIELD_CHANGED = "@changed";

export type ViewLayout = "table" | "board" | "calendar" | "list" | "gallery";
const LAYOUTS: readonly ViewLayout[] = ["table", "board", "calendar", "list", "gallery"];

/** How large the cards of a gallery are (DB-22). */
export type CardSize = "small" | "medium" | "large";
const CARD_SIZES: readonly CardSize[] = ["small", "medium", "large"];

export interface ViewInfo {
  id: string;
  /** `null`: named after its layout. */
  name: string | null;
  layout: ViewLayout;
  sortKey: string;
}

export interface ViewSort {
  field: string;
  descending: boolean;
}

export interface ViewState {
  sorts: ViewSort[];
  filters: StoredFilter[];
  widths: Record<string, number>;
  /** Columns switched off, and the order of columns if it differs from the schema. */
  hidden: string[];
  order: string[];
  /** The title column stays in sight when the table scrolls sideways. */
  pinTitle: boolean;
  /** The property a board groups by. */
  boardProperty: string | null;
  /** The date property a calendar view shows its records by (DB-21), and month or week. */
  calendarProperty: string | null;
  calendarMode: "month" | "week";
  /** Where records were moved by hand; all others stand at their creation time. */
  manualOrder: Record<string, number>;
  /** The property a table groups its records by (DB-29); `null`: not grouped. */
  groupBy: string | null;
  /** The keys of the groups folded away (groups.ts), for the property grouped by now. */
  foldedGroups: string[];
  /** Groups without records are left out. */
  hideEmptyGroups: boolean;
  /** The calculation at the foot of a column (DB-30): field → its kind (calculations.ts). */
  calculations: Record<string, string>;
  /** The cards of a gallery (DB-22): their size, and whether they show the record's picture. */
  cardSize: CardSize;
  cardPicture: boolean;
}

export const EMPTY_VIEW: ViewState = {
  sorts: [],
  filters: [],
  widths: {},
  hidden: [],
  order: [],
  pinTitle: true,
  boardProperty: null,
  calendarProperty: null,
  calendarMode: "month",
  manualOrder: {},
  groupBy: null,
  foldedGroups: [],
  hideEmptyGroups: false,
  calculations: {},
  cardSize: "medium",
  cardPicture: true,
};

const IMPLICIT_TABLE: ViewInfo = { id: TABLE_VIEW, name: null, layout: "table", sortKey: "a0" };

function isSort(value: unknown): value is ViewSort {
  const sort = value as Partial<ViewSort> | null;
  return typeof sort?.field === "string" && typeof sort.descending === "boolean";
}

function isFilter(value: unknown): value is StoredFilter {
  const filter = value as Partial<StoredFilter> | null;
  return (
    typeof filter?.id === "string" &&
    typeof filter.field === "string" &&
    typeof filter.op === "string"
  );
}

function numbersIn(map: unknown): Record<string, number> {
  if (!(map instanceof Y.Map)) return {};
  return Object.fromEntries(
    [...(map as Y.Map<unknown>)].filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  );
}

function textsByKey(map: unknown): Record<string, string> {
  if (!(map instanceof Y.Map)) return {};
  return Object.fromEntries(
    [...(map as Y.Map<unknown>)].filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

const textsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const viewsMap = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(VIEWS);

/**
 * Folded groups, one field each so that folds made on two devices both stay: `<property>/<group>`.
 * By property, because the groups "without a value" or "checked" of two properties share their key.
 */
const FOLDS = "folds";
/** The folded groups of the first version (M34-3): a list for any property. */
const OLD_FOLDS = "foldedGroups";

function foldedIn(view: Y.Map<unknown> | undefined, groupBy: string): string[] {
  const prefix = `${groupBy}/`;
  const folds = view?.get(FOLDS);
  const keys =
    folds instanceof Y.Map
      ? [...(folds as Y.Map<unknown>).keys()]
          .filter((key) => key.startsWith(prefix))
          .map((key) => key.slice(prefix.length))
      : [];
  return [...new Set([...textsIn(view?.get(OLD_FOLDS)), ...keys])];
}

/** A layout this version does not know (from a newer one) shows as a table. */
function layoutOf(value: unknown): ViewLayout {
  return LAYOUTS.find((layout) => layout === value) ?? "table";
}

/** The views in use, in their order; there is always at least the table. */
export function listViews(doc: Y.Doc): ViewInfo[] {
  const list = [...viewsMap(doc)]
    .filter(([, view]) => typeof view.get("deletedAt") !== "number")
    .map(([id, view]): ViewInfo => {
      const name = view.get("name");
      const sortKey = view.get("sortKey");
      return {
        id,
        name: typeof name === "string" ? name : null,
        layout: layoutOf(view.get("layout")),
        sortKey: typeof sortKey === "string" ? sortKey : "a0",
      };
    })
    .sort((a, b) =>
      a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1,
    );
  return list.length > 0 ? list : [IMPLICIT_TABLE];
}

export function viewState(doc: Y.Doc, viewId = TABLE_VIEW): ViewState {
  const view = viewsMap(doc).get(viewId);
  const sorts = view?.get("sorts");
  const filters = view?.get("filters");
  const boardProperty = view?.get("boardProperty");
  const calendarProperty = view?.get("calendarProperty");
  const groupBy = view?.get("groupBy");
  const cardSize = view?.get("cardSize");
  return {
    sorts: Array.isArray(sorts) ? sorts.filter(isSort) : [],
    filters: Array.isArray(filters) ? filters.filter(isFilter) : [],
    widths: numbersIn(view?.get("widths")),
    hidden: textsIn(view?.get("hidden")),
    order: textsIn(view?.get("order")),
    pinTitle: view?.get("pinTitle") !== false,
    boardProperty: typeof boardProperty === "string" ? boardProperty : null,
    calendarProperty: typeof calendarProperty === "string" ? calendarProperty : null,
    calendarMode: view?.get("calendarMode") === "week" ? "week" : "month",
    manualOrder: numbersIn(view?.get(MANUAL_ORDER)),
    groupBy: typeof groupBy === "string" ? groupBy : null,
    foldedGroups: typeof groupBy === "string" ? foldedIn(view, groupBy) : [],
    hideEmptyGroups: view?.get("hideEmptyGroups") === true,
    calculations: textsByKey(view?.get("calculations")),
    cardSize: CARD_SIZES.find((size) => size === cardSize) ?? "medium",
    cardPicture: view?.get("cardPicture") !== false,
  };
}

function newViewEntry(layout: ViewLayout, sortKey: string, name: string | null): Y.Map<unknown> {
  const view = new Y.Map<unknown>();
  view.set("layout", layout);
  view.set("sortKey", sortKey);
  if (name !== null) view.set("name", name);
  // Created right away: two devices creating them later would each make their own (D-71).
  view.set("widths", new Y.Map<unknown>());
  view.set(MANUAL_ORDER, new Y.Map<unknown>());
  view.set("calculations", new Y.Map<unknown>());
  view.set(FOLDS, new Y.Map<unknown>());
  // A list is short: when a record was made or changed is there to switch on, not shown at first.
  if (layout === "list") view.set("hidden", [FIELD_CREATED, FIELD_CHANGED]);
  return view;
}

/** The entry of a view; the table of a collection without views is written when it first changes. */
function viewOf(doc: Y.Doc, viewId: string): Y.Map<unknown> {
  const views = viewsMap(doc);
  const existing = views.get(viewId);
  if (existing) return existing;
  const view = newViewEntry("table", IMPLICIT_TABLE.sortKey, null);
  views.set(viewId, view);
  return view;
}

function innerMap(view: Y.Map<unknown>, key: string): Y.Map<unknown> {
  const existing = view.get(key);
  if (existing instanceof Y.Map) return existing as Y.Map<unknown>;
  const created = new Y.Map<unknown>();
  view.set(key, created);
  return created;
}

/** Adds a view at the end; returns its id. */
export function createView(doc: Y.Doc, layout: ViewLayout, name: string): string {
  const id = crypto.randomUUID();
  doc.transact(() => {
    // The implicit table becomes a real one first, or the new view would replace it in the list.
    if (viewsMap(doc).size === 0) viewOf(doc, TABLE_VIEW);
    const last = listViews(doc).at(-1)?.sortKey ?? null;
    viewsMap(doc).set(id, newViewEntry(layout, generateKeyBetween(last, null), name));
  });
  return id;
}

export function renameView(doc: Y.Doc, viewId: string, name: string): void {
  doc.transact(() => viewOf(doc, viewId).set("name", name));
}

/** Soft, and it can be undone; the last view stays (`listViews` needs one to show). */
export function deleteView(doc: Y.Doc, viewId: string, now: number): void {
  if (listViews(doc).length <= 1) return;
  doc.transact(() => viewOf(doc, viewId).set("deletedAt", now));
}

/** Moves a view one place to the left (-1) or right (+1). */
export function moveView(doc: Y.Doc, viewId: string, by: -1 | 1): void {
  doc.transact(() => {
    if (viewsMap(doc).size === 0) viewOf(doc, TABLE_VIEW);
    const list = listViews(doc);
    const at = list.findIndex((view) => view.id === viewId);
    const others = list.filter((view) => view.id !== viewId);
    const target = at + by;
    if (at === -1 || target < 0 || target >= list.length) return;
    const before = others[target - 1]?.sortKey ?? null;
    const after = others[target]?.sortKey ?? null;
    const key =
      before !== null && after !== null && before >= after
        ? generateKeyBetween(after, null)
        : generateKeyBetween(before, after);
    viewOf(doc, viewId).set("sortKey", key);
  });
}

export function setViewSorts(doc: Y.Doc, sorts: ViewSort[], viewId = TABLE_VIEW): void {
  doc.transact(() => viewOf(doc, viewId).set("sorts", sorts));
}

export function setViewFilters(doc: Y.Doc, filters: StoredFilter[], viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("filters", filters));
}

export function setColumnWidth(
  doc: Y.Doc,
  field: string,
  width: number,
  viewId = TABLE_VIEW,
): void {
  doc.transact(() => innerMap(viewOf(doc, viewId), "widths").set(field, width));
}

export function setHiddenColumns(doc: Y.Doc, hidden: string[], viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("hidden", hidden));
}

export function setColumnOrder(doc: Y.Doc, order: string[], viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("order", order));
}

export function setPinTitle(doc: Y.Doc, pinned: boolean, viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("pinTitle", pinned));
}

export function setCardSize(doc: Y.Doc, size: CardSize, viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("cardSize", size));
}

export function setCardPicture(doc: Y.Doc, shown: boolean, viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("cardPicture", shown));
}

export function setBoardProperty(doc: Y.Doc, propertyId: string, viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("boardProperty", propertyId));
}

export function setCalendarProperty(doc: Y.Doc, propertyId: string, viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("calendarProperty", propertyId));
}

export function setCalendarMode(doc: Y.Doc, mode: "month" | "week", viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("calendarMode", mode));
}

/** `null`: not grouped. */
export function setGroupBy(doc: Y.Doc, propertyId: string | null, viewId: string): void {
  doc.transact(() => {
    const view = viewOf(doc, viewId);
    if (propertyId === null) view.delete("groupBy");
    else view.set("groupBy", propertyId);
  });
}

export function setHideEmptyGroups(doc: Y.Doc, hide: boolean, viewId: string): void {
  doc.transact(() => viewOf(doc, viewId).set("hideEmptyGroups", hide));
}

/**
 * Folds a group of the property grouped by now. Folded groups stay noted when the grouping changes:
 * they fold again when it comes back.
 */
export function setGroupFolded(doc: Y.Doc, key: string, folded: boolean, viewId: string): void {
  doc.transact(() => {
    const view = viewOf(doc, viewId);
    const groupBy = view.get("groupBy");
    if (typeof groupBy !== "string") return;
    const folds = innerMap(view, FOLDS);
    if (folded) folds.set(`${groupBy}/${key}`, true);
    else folds.delete(`${groupBy}/${key}`);
    const old = textsIn(view.get(OLD_FOLDS));
    if (!folded && old.includes(key)) {
      view.set(
        OLD_FOLDS,
        old.filter((other) => other !== key),
      );
    }
  }, FOLD_ORIGIN);
}

/** `null` takes the calculation of a column away. */
export function setCalculation(
  doc: Y.Doc,
  field: string,
  kind: string | null,
  viewId: string,
): void {
  doc.transact(() => {
    const calculations = innerMap(viewOf(doc, viewId), "calculations");
    if (kind === null) calculations.delete(field);
    else calculations.set(field, kind);
  });
}

/** Writes positions; `null` puts a record back at its creation time. */
export function setManualPositions(
  doc: Y.Doc,
  viewId: string,
  positions: Record<string, number | null>,
): void {
  doc.transact(() => {
    const order = innerMap(viewOf(doc, viewId), MANUAL_ORDER);
    for (const [recordId, position] of Object.entries(positions)) {
      if (position === null) order.delete(recordId);
      else order.set(recordId, position);
    }
  }, MOVE_ORIGIN);
}

/**
 * One click on a column header: ascending, then descending, then back to no order. With `add` (the
 * shift key) the other sorts stay, for a sort in several steps (DB-28).
 */
export function nextSort(current: ViewSort[], field: string, add = false): ViewSort[] {
  const sort = current.find((candidate) => candidate.field === field);
  const others = add ? current.filter((candidate) => candidate.field !== field) : [];
  if (!sort) return [...others, { field, descending: false }];
  if (sort.descending) return others;
  return add
    ? current.map((candidate) =>
        candidate.field === field ? { field, descending: true } : candidate,
      )
    : [{ field, descending: true }];
}

/** All columns of a view in its order: those it has placed, then the rest as in the schema. */
export function orderedFields(view: ViewState, columns: Property[]): string[] {
  const all = [...columns.map((column) => column.id), FIELD_CREATED, FIELD_CHANGED];
  const placed = view.order.filter((field) => all.includes(field));
  return [...placed, ...all.filter((field) => !placed.includes(field))];
}

export function visibleFields(view: ViewState, columns: Property[]): string[] {
  return orderedFields(view, columns).filter((field) => !view.hidden.includes(field));
}
