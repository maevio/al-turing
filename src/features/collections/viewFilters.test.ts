import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addProperty, addRelation, deleteProperty, properties } from "./schema";
import { FIELD_CREATED, FIELD_TITLE } from "./view";
import { coreFilters, newFilter, operatorsFor, type StoredFilter } from "./viewFilters";

function schema() {
  const doc = new Y.Doc();
  const ids = {
    text: addProperty(doc, "Notiz", "text"),
    number: addProperty(doc, "Preis", "number"),
    select: addProperty(doc, "Laden", "select"),
    date: addProperty(doc, "Tag", "date"),
    check: addProperty(doc, "Fertig", "checkbox"),
    people: addRelation(doc, "Personen", "persons"),
  };
  return { doc, ids, list: properties(doc) };
}

// A Friday.
const today = new Date(2026, 10, 6);

describe("filters of a view (DB-26)", () => {
  const { ids, list } = schema();
  const asked = (filter: Omit<StoredFilter, "id">) =>
    coreFilters([{ id: "f", ...filter }], list, today);

  it("offers what fits the type", () => {
    expect(operatorsFor(ids.number, list)).toContain("greater");
    expect(operatorsFor(ids.number, list)).not.toContain("contains");
    expect(operatorsFor(ids.select, list)).toContain("anyOption");
    expect(operatorsFor(ids.date, list)).toContain("thisWeek");
    expect(operatorsFor(ids.check, list)).toEqual(["checked", "unchecked"]);
    expect(operatorsFor(FIELD_TITLE, list)).toContain("contains");
    expect(newFilter(ids.check, list).op).toBe("checked");
    // Linked records (DB-15): whether any is linked, and on their titles.
    expect(operatorsFor(ids.people, list)).toEqual([
      "contains",
      "notContains",
      "empty",
      "notEmpty",
    ]);
    expect(asked({ field: ids.people, op: "contains", text: "Anna" })).toEqual([
      { field: ids.people, op: "contains", text: "Anna" },
    ]);
  });

  it("asks only what is filled in", () => {
    expect(asked({ field: ids.text, op: "contains" })).toEqual([]);
    expect(asked({ field: ids.text, op: "contains", text: "Bio" })).toEqual([
      { field: ids.text, op: "contains", text: "Bio" },
    ]);
    expect(asked({ field: ids.number, op: "greater" })).toEqual([]);
    expect(asked({ field: ids.number, op: "greater", number: 0 })).toEqual([
      { field: ids.number, op: "greater", number: 0 },
    ]);
    expect(asked({ field: ids.select, op: "anyOption", ids: [] })).toEqual([]);
    expect(asked({ field: ids.date, op: "dateOn" })).toEqual([]);
    expect(asked({ field: ids.check, op: "checked" })).toEqual([
      { field: ids.check, op: "checked" },
    ]);
  });

  it("turns days into ranges, relative ones by today's date", () => {
    const range = (op: StoredFilter["op"], day?: string) =>
      asked({ field: ids.date, op, ...(day ? { day } : {}) })[0];
    const expected = (from: string | null, until: string | null) => ({
      field: ids.date,
      op: "dateRange",
      from,
      until,
    });
    expect(range("dateOn", "2026-12-31")).toEqual(expected("2026-12-31", "2027-01-01"));
    expect(range("dateBefore", "2026-11-06")).toEqual(expected(null, "2026-11-06"));
    expect(range("dateAfter", "2026-11-06")).toEqual(expected("2026-11-07", null));
    expect(range("today")).toEqual(expected("2026-11-06", "2026-11-07"));
    expect(range("yesterday")).toEqual(expected("2026-11-05", "2026-11-06"));
    expect(range("tomorrow")).toEqual(expected("2026-11-07", "2026-11-08"));
    expect(range("thisWeek")).toEqual(expected("2026-11-02", "2026-11-09"));
    expect(range("thisMonth")).toEqual(expected("2026-11-01", "2026-12-01"));
    expect(range("last7")).toEqual(expected("2026-10-31", "2026-11-07"));
    expect(range("next7")).toEqual(expected("2026-11-06", "2026-11-13"));
    expect(range("last30")).toEqual(expected("2026-10-08", "2026-11-07"));
    expect(range("next30")).toEqual(expected("2026-11-06", "2026-12-06"));
  });

  it("a week starts on Monday, also on a Sunday", () => {
    const sunday = new Date(2026, 10, 8);
    const [filter] = coreFilters(
      [{ id: "f", field: ids.date, op: "thisWeek" }],
      list,
      sunday,
      "monday",
    );
    expect(filter).toMatchObject({ from: "2026-11-02", until: "2026-11-09" });
  });

  it("this week counts from Sunday when that is the first day of the week (D-134)", () => {
    const week = (day: Date) =>
      coreFilters([{ id: "f", field: ids.date, op: "thisWeek" }], list, day, "sunday")[0];
    // On the Sunday a new week begins; on the Saturday before, the old one ends.
    expect(week(new Date(2026, 10, 8))).toMatchObject({ from: "2026-11-08", until: "2026-11-15" });
    expect(week(new Date(2026, 10, 7))).toMatchObject({ from: "2026-11-01", until: "2026-11-08" });
    // Other relative days do not depend on it.
    expect(coreFilters([{ id: "f", field: ids.date, op: "next7" }], list, today, "sunday")).toEqual(
      coreFilters([{ id: "f", field: ids.date, op: "next7" }], list, today, "monday"),
    );
  });

  it("asks for created and changed from local midnight", () => {
    const midnight = new Date(2026, 10, 6).getTime();
    expect(asked({ field: FIELD_CREATED, op: "today" })).toEqual([
      { field: FIELD_CREATED, op: "greaterOrEqual", number: midnight },
      { field: FIELD_CREATED, op: "less", number: new Date(2026, 10, 7).getTime() },
    ]);
  });

  it("a filter on a deleted property is switched off, not lost", () => {
    const { doc, ids } = schema();
    const filter: StoredFilter = { id: "f", field: ids.number, op: "greater", number: 1 };
    expect(coreFilters([filter], properties(doc), today)).toHaveLength(1);
    deleteProperty(doc, ids.number, 1000);
    expect(coreFilters([filter], properties(doc), today)).toEqual([]);
  });
});
