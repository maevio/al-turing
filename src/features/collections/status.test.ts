import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import de from "../../i18n/de.json";
import type { MessageKey } from "../../i18n/messages";
import {
  addOption,
  addProperty,
  changePropertyType,
  deleteOption,
  type Property,
  properties,
  setOptionPhase,
} from "./schema";
import { defaultStatusOptions, inPhaseOrder, optionsForTypeChange, optionValue } from "./status";
import { coreFilters, operatorsFor, type StoredFilter } from "./viewFilters";

const t = (key: MessageKey) => de[key];

/** A status "Stand" with Offen, In Arbeit, Erledigt, and "Später" (not begun) added last. */
function setup() {
  const doc = new Y.Doc();
  const id = addProperty(doc, "Stand", "status", defaultStatusOptions(t));
  addOption(doc, id, "Später", "todo");
  const property = () => properties(doc)[0] as Property;
  return { doc, id, property };
}

describe("status properties (DB-08, D-135)", () => {
  it("start with one option per phase, named and colored by it", () => {
    const { property } = setup();
    expect(property().type).toBe("status");
    expect(property().options.map(({ name, phase, color }) => [name, phase, color])).toEqual([
      ["Offen", "todo", "gray"],
      ["In Arbeit", "doing", "blue"],
      ["Erledigt", "done", "green"],
      ["Später", "todo", "yellow"],
    ]);
  });

  it("list options by phase and move them with their values", () => {
    const { doc, id, property } = setup();
    expect(inPhaseOrder(property().options).map((option) => option.name)).toEqual([
      "Offen",
      "Später",
      "In Arbeit",
      "Erledigt",
    ]);
    const later = property().options[3];
    if (!later) throw new Error("no option");
    setOptionPhase(doc, id, later.id, "done");
    expect(property().options[3]?.phase).toBe("done");
    expect(optionValue(property(), later.id)).toEqual({ t: "status", v: later.id });
  });

  it("read an unknown phase as not begun; a selection's options get no phase", () => {
    const doc = new Y.Doc();
    const id = addProperty(doc, "Laden", "select");
    const option = addOption(doc, id, "Markt");
    const options = doc.getMap<Y.Map<unknown>>("properties").get(id)?.get("options");
    if (!(options instanceof Y.Map)) throw new Error("no options");
    const stored = (options as Y.Map<Y.Map<unknown>>).get(option);
    expect(stored?.has("phase")).toBe(false);
    stored?.set("phase", "später");
    expect(properties(doc)[0]?.options[0]?.phase).toBe("todo");
    expect(optionValue(properties(doc)[0] as Property, option)).toEqual({ t: "select", v: option });
  });

  it("plan the options of a change of type", () => {
    const doc = new Y.Doc();
    const id = addProperty(doc, "Erledigt", "checkbox");
    const checkbox = properties(doc)[0] as Property;
    expect(optionsForTypeChange(checkbox, "status", [], t).map((option) => option.phase)).toEqual([
      "todo",
      "doing",
      "done",
    ]);
    expect(optionsForTypeChange(checkbox, "status", ["neu"], t)).toEqual([
      { name: "neu", phase: "todo" },
    ]);
    expect(optionsForTypeChange(checkbox, "select", ["neu"], t)).toEqual([{ name: "neu" }]);
    changePropertyType(doc, id, "status", optionsForTypeChange(checkbox, "status", [], t));
    const status = properties(doc)[0] as Property;
    expect(status.options.map((option) => option.name)).toEqual(["Offen", "In Arbeit", "Erledigt"]);
    // Options in use stay; none are added.
    expect(optionsForTypeChange(status, "status", [], t)).toEqual([]);
  });

  it("filter by phase with the options in use of that phase, asked anew each time", () => {
    const { doc, id, property } = setup();
    const filter = (op: StoredFilter["op"], phases: unknown[]): StoredFilter => ({
      id: "f",
      field: id,
      op,
      phases: phases as StoredFilter["phases"],
    });
    expect(operatorsFor(id, [property()])).toContain("phaseIs");
    const ids = (names: string[]) =>
      property()
        .options.filter((option) => names.includes(option.name))
        .map((option) => option.id);
    expect(coreFilters([filter("phaseIs", ["todo"])], [property()])).toEqual([
      { field: id, op: "anyOption", ids: ids(["Offen", "Später"]) },
    ]);
    expect(coreFilters([filter("phaseIsNot", ["done", "später"])], [property()])).toEqual([
      { field: id, op: "noOption", ids: ids(["Erledigt"]) },
    ]);
    // Not filled in: no filter. A phase without options in use: nothing is in it.
    expect(coreFilters([filter("phaseIs", [])], [property()])).toEqual([]);
    const done = property().options.find((option) => option.name === "Erledigt");
    if (!done) throw new Error("no option");
    deleteOption(doc, id, done.id, 1);
    expect(coreFilters([filter("phaseIs", ["done"])], [property()])).toEqual([
      { field: id, op: "anyOption", ids: [] },
    ]);
  });
});
