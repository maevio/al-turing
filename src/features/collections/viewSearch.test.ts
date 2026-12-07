import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addProperty, properties } from "./schema";
import { EMPTY_VIEW, FIELD_CHANGED } from "./view";
import { emptyViewText, FIELD_TEXT, searchFilters, viewQueryFilters } from "./viewSearch";

function schema() {
  const doc = new Y.Doc();
  const ids = {
    note: addProperty(doc, "Notiz", "text"),
    price: addProperty(doc, "Preis", "number"),
    site: addProperty(doc, "Seite", "url"),
    mail: addProperty(doc, "Mail", "email"),
    call: addProperty(doc, "Telefon", "phone"),
    shop: addProperty(doc, "Laden", "select"),
  };
  return { ids, list: properties(doc) };
}

describe("the quick search of a view (DB-35)", () => {
  const { ids, list } = schema();

  it("asks nothing while nothing is typed", () => {
    expect(searchFilters(EMPTY_VIEW, list, "")).toEqual([]);
    expect(searchFilters(EMPTY_VIEW, list, "  \t ")).toEqual([]);
  });

  it("reads the title and the texts, addresses and phone numbers the view shows", () => {
    expect(searchFilters(EMPTY_VIEW, list, "  brot  ")).toEqual([
      {
        field: FIELD_TEXT,
        op: "search",
        text: "brot",
        fields: [ids.note, ids.site, ids.mail, ids.call],
      },
    ]);
    const hidden = { ...EMPTY_VIEW, hidden: [ids.site, FIELD_CHANGED] };
    expect(searchFilters(hidden, list, "brot")[0]).toMatchObject({
      fields: [ids.note, ids.mail, ids.call],
    });
    const reordered = { ...EMPTY_VIEW, order: [ids.call, ids.note] };
    expect(searchFilters(reordered, list, "brot")[0]).toMatchObject({
      fields: [ids.call, ids.note, ids.site, ids.mail],
    });
  });

  it("comes after the filters of the view", () => {
    const view = {
      ...EMPTY_VIEW,
      filters: [{ id: "f", field: ids.price, op: "greater" as const, number: 2 }],
    };
    expect(viewQueryFilters(view, list, "brot").map((filter) => filter.op)).toEqual([
      "greater",
      "search",
    ]);
    expect(viewQueryFilters(view, list, "")).toHaveLength(1);
  });

  it("says why a view stays empty", () => {
    const filter = { field: ids.price, op: "greater" as const, number: 2 };
    expect(emptyViewText("brot", [filter])).toBe("collection.searchEmpty");
    expect(emptyViewText(" ", [filter])).toBe("collection.filteredEmpty");
    expect(emptyViewText("", [])).toBe("collection.noRecords");
  });
});
