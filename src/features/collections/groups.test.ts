import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import de from "../../i18n/de.json";
import type { MessageKey } from "../../i18n/messages";
import {
  CHECKED_GROUP,
  forBoard,
  forTable,
  groupsOf,
  NO_VALUE_GROUP,
  UNCHECKED_GROUP,
} from "./groups";
import { addOption, addProperty, deleteOption, type Property, properties } from "./schema";
import { defaultStatusOptions } from "./status";

const t = (key: MessageKey) => de[key];

function property(type: Parameters<typeof addProperty>[2], options: string[] = []) {
  const doc = new Y.Doc();
  const id = addProperty(doc, "Feld", type);
  const ids = options.map((name) => addOption(doc, id, name));
  return { doc, id, ids, get: () => properties(doc)[0] as Property };
}

describe("groups of records (DB-29)", () => {
  it("of a selection: without a value first, then one per option in use, in their order", () => {
    const { doc, id, ids, get } = property("select", ["Rot", "Grün", "Blau"]);
    deleteOption(doc, id, ids[1] as string, 1);
    const groups = groupsOf(get());
    expect(groups.map((group) => group.key)).toEqual([NO_VALUE_GROUP, ids[0], ids[2]]);
    // A deleted option's values stand without a value: no record falls out.
    expect(groups[0]?.filter).toEqual({ field: id, op: "noOption", ids: [ids[0], ids[2]] });
    expect(groups[1]?.filter).toEqual({ field: id, op: "anyOption", ids: [ids[0]] });
    expect(groups[0]?.value).toBeNull();
    expect(groups[1]?.value).toEqual({ t: "select", v: ids[0] });
    expect(groups[1]?.option?.name).toBe("Rot");
  });

  it("of a status: in the order of its phases", () => {
    const doc = new Y.Doc();
    const id = addProperty(doc, "Stand", "status", defaultStatusOptions(t));
    addOption(doc, id, "Später", "todo");
    const groups = groupsOf(properties(doc)[0] as Property);
    expect(groups.map((group) => group.option?.name ?? null)).toEqual([
      null,
      "Offen",
      "Später",
      "In Arbeit",
      "Erledigt",
    ]);
    expect(groups[2]?.value).toEqual({ t: "status", v: groups[2]?.key });
  });

  it("of a multiple selection: a record created in a group gets that option", () => {
    const { ids, get } = property("multiSelect", ["Haus", "Garten"]);
    expect(groupsOf(get())[2]?.value).toEqual({ t: "multiSelect", v: [ids[1]] });
  });

  it("of a checkbox: not checked, then checked", () => {
    const { id, get } = property("checkbox");
    expect(groupsOf(get())).toEqual([
      { key: UNCHECKED_GROUP, option: null, filter: { field: id, op: "unchecked" }, value: null },
      {
        key: CHECKED_GROUP,
        option: null,
        filter: { field: id, op: "checked" },
        value: { t: "checkbox", v: true },
      },
    ]);
  });

  it("of a property without options: all records stand without a value", () => {
    const { id, get } = property("select");
    expect(groupsOf(get())).toEqual([
      {
        key: NO_VALUE_GROUP,
        option: null,
        filter: { field: id, op: "noOption", ids: [] },
        value: null,
      },
    ]);
  });

  it("only for properties with options or a checkbox; a board takes one value per record", () => {
    const types = [
      "text",
      "number",
      "select",
      "multiSelect",
      "status",
      "date",
      "checkbox",
    ] as const;
    const table = types.filter((type) => forTable(property(type).get()));
    const board = types.filter((type) => forBoard(property(type).get()));
    expect(table).toEqual(["select", "multiSelect", "status", "checkbox"]);
    expect(board).toEqual(["select", "status"]);
    expect(groupsOf(property("text").get())).toEqual([]);
  });
});
