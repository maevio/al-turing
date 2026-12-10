import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  addOption,
  addProperty,
  addRelation,
  addReverseRelation,
  changePropertyType,
  deleteOption,
  deleteProperty,
  initCollection,
  moveProperty,
  OPTION_COLORS,
  properties,
  renameOption,
  renameProperty,
  restoreOption,
  restoreProperty,
  setOptionColor,
  setPropertyConfig,
} from "./schema";

const names = (doc: Y.Doc, deleted = false) => properties(doc, { deleted }).map((p) => p.name);

describe("collection schema (DB-33)", () => {
  it("adds, renames and orders properties", () => {
    const doc = new Y.Doc();
    initCollection(doc);
    const price = addProperty(doc, "Preis", "number");
    const shop = addProperty(doc, "Laden", "text");
    addProperty(doc, "Erledigt", "checkbox");
    expect(names(doc)).toEqual(["Preis", "Laden", "Erledigt"]);
    renameProperty(doc, shop, "Geschäft");
    moveProperty(doc, shop, 0);
    expect(names(doc)).toEqual(["Geschäft", "Preis", "Erledigt"]);
    moveProperty(doc, shop, 99);
    expect(names(doc)).toEqual(["Preis", "Erledigt", "Geschäft"]);
    expect(properties(doc).find((p) => p.id === price)?.type).toBe("number");
    expect(doc.getMap("meta").get("schemaVersion")).toBe(1);
  });

  it("deletes softly and restores at the old place", () => {
    const doc = new Y.Doc();
    addProperty(doc, "A", "text");
    const b = addProperty(doc, "B", "text");
    addProperty(doc, "C", "text");
    deleteProperty(doc, b, 1000);
    expect(names(doc)).toEqual(["A", "C"]);
    expect(names(doc, true)).toEqual(["B"]);
    restoreProperty(doc, b);
    expect(names(doc)).toEqual(["A", "B", "C"]);
  });

  it("orders equal keys from two devices the same way everywhere", () => {
    const one = new Y.Doc();
    const x = addProperty(one, "X", "text");
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    const y = addProperty(one, "Y", "text");
    const z = addProperty(two, "Z", "text");
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    expect(names(one)).toEqual(names(two));
    // Moving one of them still works although both had the same key.
    moveProperty(one, x, 3);
    expect(names(one).at(-1)).toBe("X");
    expect(new Set([y, z]).size).toBe(2);
  });

  it("options keep their order and colors, deleting them is soft (DB-06)", () => {
    const doc = new Y.Doc();
    const shop = addProperty(doc, "Laden", "select");
    const ids = ["Markt", "Bäcker", "Kiosk"].map((name) => addOption(doc, shop, name));
    const options = () => properties(doc)[0]?.options ?? [];
    expect(options().map((option) => option.name)).toEqual(["Markt", "Bäcker", "Kiosk"]);
    expect(options().map((option) => option.color)).toEqual(OPTION_COLORS.slice(0, 3));

    renameOption(doc, shop, ids[0] as string, "Wochenmarkt");
    setOptionColor(doc, shop, ids[0] as string, "blue");
    expect(options()[0]).toMatchObject({ name: "Wochenmarkt", color: "blue" });

    deleteOption(doc, shop, ids[1] as string, 1000);
    expect(options()[1]).toMatchObject({ name: "Bäcker", deletedAt: 1000 });
    restoreOption(doc, shop, ids[1] as string);
    expect(options()[1]?.deletedAt).toBeNull();
  });

  it("options added on two devices both stay (BH-OFF-04)", () => {
    const doc = new Y.Doc();
    const shop = addProperty(doc, "Laden", "select");
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    addOption(doc, shop, "Markt");
    addOption(other, shop, "Kiosk");
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const names = (d: Y.Doc) =>
      properties(d)[0]
        ?.options.map((o) => o.name)
        .sort();
    expect(names(doc)).toEqual(["Kiosk", "Markt"]);
    expect(names(other)).toEqual(names(doc));
  });

  it("a type change keeps options and settings, and adds texts as options", () => {
    const doc = new Y.Doc();
    const id = addProperty(doc, "Laden", "text");
    setPropertyConfig(doc, id, "decimals", 2);
    changePropertyType(doc, id, "select", [{ name: "Markt" }, { name: "Kiosk" }]);
    const property = () => properties(doc)[0];
    expect(property()?.type).toBe("select");
    expect(property()?.options.map((option) => option.name)).toEqual(["Markt", "Kiosk"]);
    changePropertyType(doc, id, "text");
    changePropertyType(doc, id, "number");
    expect(property()?.options).toHaveLength(2);
    expect(property()?.config.decimals).toBe(2);
  });

  it("settings have defaults and unknown ones are ignored", () => {
    const doc = new Y.Doc();
    const id = addProperty(doc, "Preis", "number");
    expect(properties(doc)[0]?.config).toEqual({
      numberStyle: "plain",
      decimals: null,
      bar: false,
      withTime: false,
      range: false,
      target: null,
      reverse: null,
      reverseOf: null,
    });
    setPropertyConfig(doc, id, "numberStyle", "EUR");
    setPropertyConfig(doc, id, "bar", true);
    expect(properties(doc)[0]?.config).toMatchObject({ numberStyle: "EUR", bar: true });
    const entry = doc.getMap<Y.Map<unknown>>("properties").get(id);
    const stored = entry?.get("config") as Y.Map<unknown>;
    stored.set("numberStyle", "from the future");
    expect(properties(doc)[0]?.config.numberStyle).toBe("plain");
  });

  it("a relation names its target collection (DB-15)", () => {
    const doc = new Y.Doc();
    addProperty(doc, "Notiz", "text");
    const id = addRelation(doc, "Personen", "collection-2");
    const relation = properties(doc).find((property) => property.id === id);
    expect(relation).toMatchObject({ name: "Personen", type: "relation" });
    expect(relation?.config).toMatchObject({ target: "collection-2", reverse: null });
    // At the end, like any new property.
    expect(properties(doc).at(-1)?.id).toBe(id);
  });

  it("adds the reverse side of a two-way relation, pointing at the owning property", () => {
    const doc = new Y.Doc();
    const id = addReverseRelation(doc, "Projekte", "collection-1", "owner-1");
    const reverse = properties(doc).find((property) => property.id === id);
    expect(reverse).toMatchObject({ name: "Projekte", type: "relation" });
    expect(reverse?.config).toMatchObject({
      target: "collection-1",
      reverseOf: "owner-1",
      reverse: null,
    });
  });
});
