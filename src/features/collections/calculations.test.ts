import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ColumnSummary } from "../../core/ipc";
import de from "../../i18n/de.json";
import type { MessageKey } from "../../i18n/messages";
import { calculationsFor, formatCalculation } from "./calculations";
import { addProperty, addRelation, type Property, properties, setPropertyConfig } from "./schema";
import { FIELD_CREATED, FIELD_TITLE } from "./view";

const t = (key: MessageKey) => de[key];
const EMPTY: ColumnSummary = {
  records: 0,
  filled: 0,
  numbers: 0,
  sum: 0,
  min: null,
  max: null,
  first: null,
  last: null,
  checked: 0,
  done: 0,
};

function columns() {
  const doc = new Y.Doc();
  const ids = Object.fromEntries(
    (["text", "number", "date", "checkbox", "status", "multiSelect"] as const).map((type) => [
      type,
      addProperty(doc, type, type),
    ]),
  );
  ids.relation = addRelation(doc, "relation", "persons");
  return { doc, ids, list: () => properties(doc) };
}

// Intl writes a no-break space before "%" and "€".
const plain = (text: string) => text.replace(/\s/g, " ");

const context = (property?: Property) => ({
  property,
  language: "de",
  t,
  formatTime: (ms: number) => `@${ms}`,
});

describe("calculations at the foot of a table (DB-30)", () => {
  it("offer what fits the type of the column", () => {
    const { ids, list } = columns();
    expect(calculationsFor(FIELD_TITLE, list())).toEqual(["count", "filled", "empty"]);
    expect(calculationsFor(FIELD_CREATED, list())).toEqual(["count", "earliest", "latest"]);
    expect(calculationsFor(ids.number as string, list())).toContain("average");
    expect(calculationsFor(ids.text as string, list())).not.toContain("sum");
    expect(calculationsFor(ids.date as string, list())).toContain("latest");
    expect(calculationsFor(ids.checkbox as string, list())).toEqual([
      "count",
      "checked",
      "unchecked",
      "percentChecked",
    ]);
    expect(calculationsFor(ids.status as string, list())).toContain("percentDone");
    // Linked records are not added up (D-145).
    expect(calculationsFor(ids.relation as string, list())).toEqual([]);
    expect(calculationsFor(ids.multiSelect as string, list())).toEqual([
      "count",
      "filled",
      "empty",
      "percentFilled",
      "percentEmpty",
    ]);
    expect(calculationsFor("gone", list())).toEqual([]);
  });

  it("read counts and shares; a share of nothing is a dash", () => {
    const summary = { ...EMPTY, records: 8, filled: 6, checked: 2, done: 3 };
    expect(plain(formatCalculation("count", summary, context()))).toBe("8");
    expect(plain(formatCalculation("empty", summary, context()))).toBe("2");
    expect(plain(formatCalculation("percentFilled", summary, context()))).toBe("75 %");
    expect(plain(formatCalculation("unchecked", summary, context()))).toBe("6");
    expect(plain(formatCalculation("percentChecked", summary, context()))).toBe("25 %");
    expect(plain(formatCalculation("percentDone", summary, context()))).toBe("38 %");
    expect(plain(formatCalculation("percentDone", EMPTY, context()))).toBe("–");
  });

  it("show numbers as the property does, without the noise of adding up", () => {
    const { doc, ids, list } = columns();
    const number = () => list().find((column) => column.id === ids.number) as Property;
    const summary = {
      ...EMPTY,
      records: 3,
      filled: 3,
      numbers: 3,
      sum: 0.1 + 0.2,
      min: 0.1,
      max: 0.2,
    };
    expect(plain(formatCalculation("sum", summary, context(number())))).toBe("0,3");
    // An average gets two places at most, unless the property sets them.
    const thirds = { ...summary, sum: 1 };
    expect(plain(formatCalculation("average", thirds, context(number())))).toBe("0,33");
    setPropertyConfig(doc, ids.number as string, "numberStyle", "EUR");
    setPropertyConfig(doc, ids.number as string, "decimals", 2);
    expect(plain(formatCalculation("sum", { ...summary, sum: 1234.5 }, context(number())))).toBe(
      "1.234,50 €",
    );
    expect(plain(formatCalculation("average", { ...summary, numbers: 0 }, context(number())))).toBe(
      "–",
    );
    expect(plain(formatCalculation("max", EMPTY, context(number())))).toBe("–");
  });

  it("show the earliest and latest day as entered, and moments as the table does", () => {
    const dates = { ...EMPTY, first: "2026-01-05", last: "2026-12-24T09:30", min: 1, max: 2 };
    expect(plain(formatCalculation("earliest", dates, context()))).toBe("05.01.2026");
    expect(plain(formatCalculation("latest", dates, context()))).toBe("24.12.2026 09:30");
    const moments = { ...EMPTY, min: 1000, max: 2000 };
    expect(plain(formatCalculation("earliest", moments, context()))).toBe("@1000");
    expect(plain(formatCalculation("latest", moments, context()))).toBe("@2000");
    expect(plain(formatCalculation("latest", EMPTY, context()))).toBe("–");
  });
});
