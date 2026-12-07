import { describe, expect, it } from "vitest";
import { ySyncPluginKey } from "y-prosemirror";
import * as Y from "yjs";
import {
  addMarker,
  assignedMap,
  blockMarkers,
  copyMarkers,
  deleteMarker,
  ensureBaseMarkers,
  markerDefs,
  restoreMarker,
  setDone,
  toggleMarker,
  updateMarker,
} from "./markers";

const NAMES = { todo: "Aufgabe", important: "Wichtig", question: "Frage" };

describe("paragraph markers (M14-6)", () => {
  it("creates the base set once, also on two devices at the same time", () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    ensureBaseMarkers(one, NAMES);
    ensureBaseMarkers(two, NAMES);
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    const defs = markerDefs(one);
    expect(defs.map((def) => def.id)).toEqual([
      "todo",
      "important",
      "question",
      "idea",
      "remember",
      "later",
      "critical",
      "quote",
    ]);
    expect(defs[0]).toMatchObject({ name: "Aufgabe", symbol: "check", checkable: true });
    expect(markerDefs(two).map((def) => def.id)).toEqual(defs.map((def) => def.id));
  });

  it("adds, renames, deletes and restores markers of one's own", () => {
    const doc = new Y.Doc();
    ensureBaseMarkers(doc, NAMES);
    addMarker(doc, { id: "m1", name: "Rechnung", symbol: "euro", checkable: true });
    expect(markerDefs(doc).at(-1)).toMatchObject({ id: "m1", name: "Rechnung" });
    updateMarker(doc, "m1", { name: "Rechnungen", symbol: "mail" });
    expect(markerDefs(doc).at(-1)).toMatchObject({ name: "Rechnungen", symbol: "mail" });
    deleteMarker(doc, "m1", 5);
    expect(markerDefs(doc).some((def) => def.id === "m1")).toBe(false);
    restoreMarker(doc, "m1");
    expect(markerDefs(doc).some((def) => def.id === "m1")).toBe(true);
  });

  it("toggles markers on blocks, several per block, and ticks them off", () => {
    const page = new Y.Doc();
    toggleMarker(page, ["b1"], "important");
    toggleMarker(page, ["b1", "b2"], "todo");
    expect(blockMarkers(page).get("b1")).toEqual([
      { markerId: "important", doneAt: null },
      { markerId: "todo", doneAt: null },
    ]);
    setDone(page, "b2", "todo", true, 42);
    expect(blockMarkers(page).get("b2")).toEqual([{ markerId: "todo", doneAt: 42 }]);
    // All have it: removed from all; a block without markers leaves the map.
    toggleMarker(page, ["b1", "b2"], "todo");
    expect(blockMarkers(page).get("b2")).toBeUndefined();
    expect(assignedMap(page).has("b2")).toBe(false);
    expect(blockMarkers(page).get("b1")).toEqual([{ markerId: "important", doneAt: null }]);
  });

  it("is undone with the page when changed with the editor's origin (D-99)", () => {
    const page = new Y.Doc();
    const fragment = page.getXmlFragment("document-store");
    // The editor's undo manager tracks its own origin; the markers join its scope.
    const undo = new Y.UndoManager(fragment, { trackedOrigins: new Set([ySyncPluginKey]) });
    undo.addToScope(assignedMap(page));
    toggleMarker(page, ["b1"], "important", ySyncPluginKey);
    undo.stopCapturing();
    setDone(page, "b1", "important", true, 7, ySyncPluginKey);
    expect(blockMarkers(page).get("b1")).toEqual([{ markerId: "important", doneAt: 7 }]);
    undo.undo();
    expect(blockMarkers(page).get("b1")).toEqual([{ markerId: "important", doneAt: null }]);
    undo.undo();
    expect(blockMarkers(page).get("b1")).toBeUndefined();
    undo.redo();
    expect(blockMarkers(page).get("b1")).toEqual([{ markerId: "important", doneAt: null }]);
  });

  it("gives the markers of blocks to another page (splitting a page), keeping its own", () => {
    const from = new Y.Doc();
    const to = new Y.Doc();
    toggleMarker(from, ["b1", "b2"], "todo");
    setDone(from, "b2", "todo", true, 9);
    copyMarkers(from, to, ["b2", "b3"]);
    expect(blockMarkers(to).get("b2")).toEqual([{ markerId: "todo", doneAt: 9 }]);
    expect(blockMarkers(to).has("b1")).toBe(false);
    // The source keeps them, so undoing the split brings the blocks back with their markers.
    expect(blockMarkers(from).get("b2")).toEqual([{ markerId: "todo", doneAt: 9 }]);
  });
});

describe("ticking off from the overview (M14-7)", () => {
  it("ticks a check list item in the page document, and nothing else", async () => {
    const { setChecked } = await import("./tickOff");
    const page = new Y.Doc();
    const group = new Y.XmlElement("blockGroup");
    page.getXmlFragment("document-store").insert(0, [group]);
    const container = new Y.XmlElement("blockContainer");
    container.setAttribute("id", "b1");
    const item = new Y.XmlElement("checkListItem");
    container.insert(0, [item]);
    const other = new Y.XmlElement("blockContainer");
    other.setAttribute("id", "b2");
    other.insert(0, [new Y.XmlElement("paragraph")]);
    group.insert(0, [container, other]);
    expect(setChecked(page, "b1", true)).toBe(true);
    expect(item.getAttribute("checked")).toBe(true);
    expect(setChecked(page, "b2", true)).toBe(false);
    expect(setChecked(page, "gone", true)).toBe(false);
  });
});
