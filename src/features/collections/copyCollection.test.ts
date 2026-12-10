import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { COLLECTION_ROOTS, copyCollection } from "./copyCollection";
import { defaultTemplateId, setDefaultTemplate } from "./recordTemplates";
import {
  addOption,
  addProperty,
  addRelation,
  addReverseRelation,
  deleteProperty,
  initCollection,
  properties,
  renameProperty,
  setPropertyConfig,
} from "./schema";
import {
  createView,
  deleteView,
  listViews,
  setBoardProperty,
  setColumnWidth,
  setHiddenColumns,
  setManualPositions,
  setViewFilters,
  setViewSorts,
  TABLE_VIEW,
  viewState,
} from "./view";

/** A collection with what its document can hold; "r-alt" stands for a record in the trash. */
function sample() {
  const doc = new Y.Doc();
  initCollection(doc);
  const status = addProperty(doc, "Status", "select");
  const open = addOption(doc, status, "Offen");
  const hours = addProperty(doc, "Stunden", "number");
  setPropertyConfig(doc, hours, "numberStyle", "EUR");
  deleteProperty(doc, addProperty(doc, "Alt", "text"), 5);
  const board = createView(doc, "board", "Tafel");
  deleteView(doc, createView(doc, "calendar", "Weg"), 6);
  setBoardProperty(doc, status, board);
  setViewSorts(doc, [{ field: hours, descending: true }]);
  setViewFilters(doc, [{ id: "f", field: status, op: "anyOption", ids: [open] }], board);
  setColumnWidth(doc, hours, 120);
  setHiddenColumns(doc, [status], TABLE_VIEW);
  setManualPositions(doc, TABLE_VIEW, { "r-1": 1.5, "r-2": 0.5 });
  setManualPositions(doc, board, { "r-2": 3, "r-alt": 1 });
  setDefaultTemplate(doc, "t-1");
  return { doc, status, board };
}

const IDS = { source: "coll-1", copy: "coll-2" };

const RECORDS = new Map([
  ["r-1", "c-1"],
  ["r-2", "c-2"],
  ["t-1", "c-t"],
]);

describe("copying a collection document (NAV-14, D-133)", () => {
  it("copies schema, views and settings; records moved by hand and the default template become their copies", () => {
    const { doc, board } = sample();
    const copy = new Y.Doc();
    copyCollection(doc, copy, RECORDS, IDS);

    expect(properties(copy, { deleted: true })).toEqual(properties(doc, { deleted: true }));
    expect(copy.getMap("views").size).toBe(doc.getMap("views").size);
    expect(listViews(copy)).toEqual(listViews(doc));
    expect(viewState(copy, TABLE_VIEW)).toEqual({
      ...viewState(doc, TABLE_VIEW),
      manualOrder: { "c-1": 1.5, "c-2": 0.5 },
    });
    // The record in the trash was not copied: its place goes too.
    expect(viewState(copy, board)).toEqual({ ...viewState(doc, board), manualOrder: { "c-2": 3 } });
    expect(copy.getMap("meta").get("schemaVersion")).toBe(doc.getMap("meta").get("schemaVersion"));
    expect(defaultTemplateId(copy)).toBe("c-t");
  });

  it("leaves the default template out when it was not copied, and stays apart from the original", () => {
    const { doc, status } = sample();
    const copy = new Y.Doc();
    copyCollection(doc, copy, new Map([["r-1", "c-1"]]), IDS);
    expect(copy.getMap("meta").has("defaultTemplate")).toBe(false);

    renameProperty(copy, status, "Stand");
    expect(properties(doc).find((property) => property.id === status)?.name).toBe("Status");
    // As stored and loaded again.
    const loaded = new Y.Doc();
    Y.applyUpdate(loaded, Y.encodeStateAsUpdate(copy));
    for (const root of COLLECTION_ROOTS) {
      expect(loaded.getMap(root).toJSON()).toEqual(copy.getMap(root).toJSON());
    }
  });

  it("lets relations within the collection link the copy, and keeps the copy out of others (D-145)", () => {
    const doc = new Y.Doc();
    initCollection(doc);
    // Within the collection, two-way; into another collection, two-way there; and the reverse side
    // of a relation that another collection owns.
    const blocks = addRelation(doc, "Blockiert", IDS.source);
    const blockedBy = addReverseRelation(doc, "Blockiert von", IDS.source, blocks);
    setPropertyConfig(doc, blocks, "reverse", blockedBy);
    const people = addRelation(doc, "Leute", "persons");
    setPropertyConfig(doc, people, "reverse", "persons-projects");
    const fromElsewhere = addReverseRelation(doc, "Aufgaben", "tasks", "tasks-project");
    const copy = new Y.Doc();
    copyCollection(doc, copy, RECORDS, IDS);

    const config = (id: string) => properties(copy).find((property) => property.id === id)?.config;
    expect(config(blocks)).toMatchObject({ target: IDS.copy, reverse: blockedBy, reverseOf: null });
    expect(config(blockedBy)).toMatchObject({ target: IDS.copy, reverseOf: blocks, reverse: null });
    expect(config(people)).toMatchObject({ target: "persons", reverse: null });
    expect(config(fromElsewhere)).toBeUndefined();
    // The original keeps everything.
    expect(properties(doc).map((property) => property.id)).toContain(fromElsewhere);
    expect(properties(doc).find((property) => property.id === people)?.config.reverse).toBe(
      "persons-projects",
    );
  });

  it("covers everything a collection document holds", () => {
    expect([...sample().doc.share.keys()].sort()).toEqual([...COLLECTION_ROOTS].sort());
  });
});
