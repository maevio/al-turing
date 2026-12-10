import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { CsvColumn } from "../../core/ipc";
import { csvTargets, initialPlan, NEW_PROPERTY, prepareSchema, SKIP } from "./csvImport";
import { addOption, addProperty, addRelation, properties } from "./schema";
import { FIELD_TITLE } from "./view";

const column = (
  name: string,
  guessed = "text",
  distinct: string[] = [],
  parts: string[] = distinct,
): CsvColumn => ({ name, guessed, samples: [], distinct, parts });

describe("the plan of a CSV import (IO-06)", () => {
  it("finds the title and properties of the same name", () => {
    const doc = new Y.Doc();
    const price = addProperty(doc, "Preis", "number");
    const plan = initialPlan(
      [column("Laden", "select"), column("NAME"), column("preis", "number")],
      properties(doc),
    );
    expect(plan.map((step) => step.target)).toEqual([NEW_PROPERTY, FIELD_TITLE, price]);
    expect(plan[0]?.type).toBe("select");
    // Without a column called so, the first one is the title.
    const first = initialPlan([column("Sache"), column("Menge")], []);
    expect(first.map((step) => step.target)).toEqual([FIELD_TITLE, NEW_PROPERTY]);
    // Linked records are not read from a file (D-145): a relation of the same name is no target.
    const people = addRelation(doc, "Personen", "persons");
    const again = initialPlan([column("Name"), column("Personen")], properties(doc));
    expect(again.map((step) => step.target)).toEqual([FIELD_TITLE, NEW_PROPERTY]);
    expect(csvTargets(properties(doc)).map((property) => property.id)).not.toContain(people);
  });

  it("adds new properties and only the options that are missing", () => {
    const doc = new Y.Doc();
    const shop = addProperty(doc, "Laden", "select");
    addOption(doc, shop, "Markt");
    const columns = [
      column("Name"),
      column("Laden", "select", ["markt", "Kiosk"]),
      column("Listen", "multiSelect", ["A", "B"]),
      column("Egal"),
    ];
    const plan = initialPlan(columns, properties(doc));
    plan[3] = { target: SKIP, type: "text" };
    const mappings = prepareSchema(doc, columns, plan, properties(doc));
    const after = properties(doc);
    const lists = after.find((one) => one.name === "Listen");
    expect(lists?.type).toBe("multiSelect");
    expect(lists?.options.map((option) => option.name)).toEqual(["A", "B"]);
    expect(after.find((one) => one.id === shop)?.options.map((option) => option.name)).toEqual([
      "Markt",
      "Kiosk",
    ]);
    expect(mappings).toEqual([
      { column: 0, field: FIELD_TITLE },
      { column: 1, field: shop },
      { column: 2, field: lists?.id },
    ]);
    expect(after.some((one) => one.name === "Egal")).toBe(false);
  });

  it("makes options for the type that was chosen, not the one that was guessed", () => {
    const doc = new Y.Doc();
    const columns = [
      column("Name"),
      column("Listen", "select", ["Markt, Bäcker", "Markt"], ["Markt", "Bäcker"]),
    ];
    const plan = initialPlan(columns, []);
    plan[1] = { target: NEW_PROPERTY, type: "multiSelect" };
    prepareSchema(doc, columns, plan, []);
    expect(properties(doc)[0]?.options.map((option) => option.name)).toEqual(["Markt", "Bäcker"]);
  });

  it("does not create anything twice when an import is tried again", () => {
    const doc = new Y.Doc();
    const columns = [column("Name"), column("Laden", "select", ["Markt"])];
    const plan = initialPlan(columns, []);
    const first = prepareSchema(doc, columns, plan, []);
    const again = plan.map((step, at) => ({ ...step, target: first[at]?.field ?? step.target }));
    const second = prepareSchema(doc, columns, again, properties(doc));
    expect(second).toEqual(first);
    expect(properties(doc)).toHaveLength(1);
    expect(properties(doc)[0]?.options).toHaveLength(1);
  });
});
