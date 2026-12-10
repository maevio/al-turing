import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addProperty, addReverseRelation, deleteProperty } from "./schema";
import { reversesOf } from "./twoWay";

describe("reversesOf", () => {
  it("finds the reverse properties of one relation, not deleted ones or those of others", () => {
    const doc = new Y.Doc();
    addProperty(doc, "Notiz", "text");
    const reverse = addReverseRelation(doc, "Projekte", "collection-1", "owner-1");
    addReverseRelation(doc, "Andere", "collection-1", "owner-2");
    addReverseRelation(doc, "Fremd", "collection-9", "owner-1");
    const gone = addReverseRelation(doc, "Alt", "collection-1", "owner-1");
    deleteProperty(doc, gone, 1);
    expect(reversesOf(doc, "collection-1", "owner-1").map((property) => property.id)).toEqual([
      reverse,
    ]);
  });
});
