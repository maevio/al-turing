// Paragraph markers (M14-6, NAV-20, D-99, docs/MARKERS.md): definitions in the workspace document,
// assignments per page in a map beside the content (block id → marker id → done time). Pure Yjs, so
// the model is easy to test; the editor draws the markers (features/editor/markerPlugin.ts).
import { generateKeyBetween } from "fractional-indexing";
import * as Y from "yjs";

const DEFS = "markerDefs";
const ASSIGNED = "blockMarkers";

export const MARKER_SYMBOLS = [
  "check",
  "star",
  "question",
  "idea",
  "bookmark",
  "clock",
  "alert",
  "quote",
  "flag",
  "heart",
  "pin",
  "phone",
  "mail",
  "euro",
  "calendar",
  "user",
  "home",
  "briefcase",
  "book",
  "link",
] as const;
export type MarkerSymbol = (typeof MARKER_SYMBOLS)[number];
const isSymbol = (value: unknown): value is MarkerSymbol =>
  (MARKER_SYMBOLS as readonly unknown[]).includes(value);

export interface MarkerDef {
  id: string;
  name: string;
  symbol: MarkerSymbol;
  checkable: boolean;
  sortKey: string;
}

/** The base set with fixed ids, so two devices creating it at once make the same entries. */
export const BASE_MARKERS: { id: string; symbol: MarkerSymbol; checkable: boolean }[] = [
  { id: "todo", symbol: "check", checkable: true },
  { id: "important", symbol: "star", checkable: false },
  { id: "question", symbol: "question", checkable: false },
  { id: "idea", symbol: "idea", checkable: false },
  { id: "remember", symbol: "bookmark", checkable: false },
  { id: "later", symbol: "clock", checkable: false },
  { id: "critical", symbol: "alert", checkable: false },
  { id: "quote", symbol: "quote", checkable: false },
];

function defsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>(DEFS);
}

function readDef(id: string, entry: Y.Map<unknown>): MarkerDef | null {
  const name = entry.get("name");
  const symbol = entry.get("symbol");
  if (typeof name !== "string" || !isSymbol(symbol) || typeof entry.get("deletedAt") === "number") {
    return null;
  }
  const sortKey = entry.get("sortKey");
  return {
    id,
    name,
    symbol,
    checkable: entry.get("checkable") === true,
    sortKey: typeof sortKey === "string" ? sortKey : "a0",
  };
}

/** The markers in their order; deleted ones are left out. */
export function markerDefs(doc: Y.Doc): MarkerDef[] {
  return [...defsMap(doc)]
    .flatMap(([id, entry]) => readDef(id, entry) ?? [])
    .sort((a, b) =>
      a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1,
    );
}

/** The deleted markers, to bring them back. */
export function deletedMarkerDefs(doc: Y.Doc): MarkerDef[] {
  return [...defsMap(doc)].flatMap(([id, entry]) => {
    if (typeof entry.get("deletedAt") !== "number") return [];
    const name = entry.get("name");
    const symbol = entry.get("symbol");
    if (typeof name !== "string" || !isSymbol(symbol)) return [];
    return [{ id, name, symbol, checkable: entry.get("checkable") === true, sortKey: "" }];
  });
}

/** Creates the base set where it is missing (names in the language of the app at that moment). */
export function ensureBaseMarkers(doc: Y.Doc, names: Record<string, string>): void {
  const defs = defsMap(doc);
  const missing = BASE_MARKERS.filter((base) => !defs.has(base.id));
  if (missing.length === 0) return;
  doc.transact(() => {
    let key: string | null = null;
    for (const base of BASE_MARKERS) {
      key = generateKeyBetween(key, null);
      if (defs.has(base.id)) continue;
      const entry = new Y.Map<unknown>();
      entry.set("name", names[base.id] ?? base.id);
      entry.set("symbol", base.symbol);
      entry.set("checkable", base.checkable);
      entry.set("sortKey", key);
      defs.set(base.id, entry);
    }
  });
}

/** A marker of one's own at the end; returns its id. */
export function addMarker(
  doc: Y.Doc,
  marker: { id: string; name: string; symbol: MarkerSymbol; checkable: boolean },
): string {
  const last = markerDefs(doc).at(-1)?.sortKey ?? null;
  doc.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set("name", marker.name);
    entry.set("symbol", marker.symbol);
    entry.set("checkable", marker.checkable);
    entry.set("sortKey", generateKeyBetween(last, null));
    defsMap(doc).set(marker.id, entry);
  });
  return marker.id;
}

/** Renaming works everywhere: blocks carry only the id (CONCEPTS 3.11). */
export function updateMarker(
  doc: Y.Doc,
  id: string,
  change: Partial<Pick<MarkerDef, "name" | "symbol" | "checkable">>,
): void {
  const entry = defsMap(doc).get(id);
  if (!entry) return;
  doc.transact(() => {
    if (change.name !== undefined) entry.set("name", change.name);
    if (change.symbol !== undefined) entry.set("symbol", change.symbol);
    if (change.checkable !== undefined) entry.set("checkable", change.checkable);
  });
}

/** Deleting leaves a note; the assignments stay and show again when it comes back. */
export function deleteMarker(doc: Y.Doc, id: string, now: number): void {
  defsMap(doc).get(id)?.set("deletedAt", now);
}

export function restoreMarker(doc: Y.Doc, id: string): void {
  defsMap(doc).get(id)?.delete("deletedAt");
}

export interface Assigned {
  markerId: string;
  /** For a checkable marker: when it was done, or null. */
  doneAt: number | null;
}

export function assignedMap(doc: Y.Doc): Y.Map<Y.Map<number | null>> {
  return doc.getMap<Y.Map<number | null>>(ASSIGNED);
}

/** The markers of every block of a page that has some. */
export function blockMarkers(doc: Y.Doc): Map<string, Assigned[]> {
  const found = new Map<string, Assigned[]>();
  for (const [blockId, markers] of assignedMap(doc)) {
    const list = [...markers].map(([markerId, doneAt]) => ({
      markerId,
      doneAt: typeof doneAt === "number" ? doneAt : null,
    }));
    if (list.length > 0) found.set(blockId, list);
  }
  return found;
}

/**
 * Sets or removes a marker on blocks: if all of them have it, it is removed from all, otherwise added
 * where missing. `origin` lets the page's undo track the change (the editor passes its own).
 */
export function toggleMarker(
  doc: Y.Doc,
  blockIds: string[],
  markerId: string,
  origin?: unknown,
): void {
  const assigned = assignedMap(doc);
  const allHave = blockIds.length > 0 && blockIds.every((id) => assigned.get(id)?.has(markerId));
  doc.transact(() => {
    for (const blockId of blockIds) {
      let markers = assigned.get(blockId);
      if (allHave) {
        markers?.delete(markerId);
        if (markers && markers.size === 0) assigned.delete(blockId);
        continue;
      }
      if (!markers) {
        markers = new Y.Map<number | null>();
        assigned.set(blockId, markers);
      }
      if (!markers.has(markerId)) markers.set(markerId, null);
    }
  }, origin);
}

/** Ticks a checkable marker off (or on again). */
export function setDone(
  doc: Y.Doc,
  blockId: string,
  markerId: string,
  done: boolean,
  now: number,
  origin?: unknown,
): void {
  const markers = assignedMap(doc).get(blockId);
  if (!markers?.has(markerId)) return;
  doc.transact(() => markers.set(markerId, done ? now : null), origin);
}

/**
 * Gives the markers of blocks to another page too (splitting a page, M13-1). The source keeps its
 * entries: undoing the split brings the blocks back with their markers.
 */
export function copyMarkers(from: Y.Doc, to: Y.Doc, blockIds: string[]): void {
  const source = assignedMap(from);
  const target = assignedMap(to);
  const copying = blockIds.flatMap((id) => {
    const markers = source.get(id);
    return markers ? [[id, [...markers]] as const] : [];
  });
  if (copying.length === 0) return;
  to.transact(() => {
    for (const [id, entries] of copying) {
      const copy = new Y.Map<number | null>();
      for (const [markerId, doneAt] of entries) copy.set(markerId, doneAt);
      target.set(id, copy);
    }
  });
}
