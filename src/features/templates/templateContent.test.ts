// @vitest-environment happy-dom
// Content buttons (TPL-06, D-111): the copy a button puts into a page has the template's blocks
// with new ids, filled placeholders and the markers of its blocks – read as the editor reads it.
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { blockIdsOf } from "../editor/splitPage";
import { blocksOf, docWithBlocks } from "../editor/testBlocks";
import { assignedMap, blockMarkers } from "../markers/markers";
import type { PageRecord } from "../workspace/tree";
import { fillPlaceholders } from "./placeholders";
import { blockCopy, templateContent } from "./templateActions";

function template(): Y.Doc {
  const doc = docWithBlocks([
    { id: "t-heading", type: "heading", props: { level: 2 }, content: "Tag {{datum}}" },
    {
      id: "t-item",
      type: "checkListItem",
      content: "Aufgabe",
      children: [{ id: "t-inner", type: "paragraph", content: "Notiz" }],
    },
    { id: "t-button", type: "contentButton", props: { label: "Noch einer", templateId: "t" } },
  ]);
  const marker = new Y.Map<number | null>();
  marker.set("m-todo", null);
  assignedMap(doc).set("t-item", marker);
  return doc;
}

describe("content of a template for a content button (TPL-06)", () => {
  it("has the template's blocks with new ids, filled placeholders and their markers", () => {
    const source = template();
    const copy = blockCopy(source, fillPlaceholders(new Date(2026, 10, 15, 9, 30), "de"));
    const blocks = blocksOf(copy);

    expect(blocks.map((block) => block.type)).toEqual([
      "heading",
      "checkListItem",
      "contentButton",
    ]);
    expect(blocks[0]?.content).toEqual([{ type: "text", text: "Tag 15.11.2026", styles: {} }]);
    expect(blocks[1]?.children.map((child) => child.type)).toEqual(["paragraph"]);
    // A button in the template comes along as it is.
    expect(blocks[2]?.props).toMatchObject({ label: "Noch einer", templateId: "t" });

    const ids = blockIdsOf(blocks);
    expect(ids).toHaveLength(4);
    for (const old of ["t-heading", "t-item", "t-inner", "t-button"])
      expect(ids).not.toContain(old);
    // The marker went to the copy of its block and nowhere else.
    const markers = blockMarkers(copy);
    expect([...markers.keys()]).toEqual([blocks[1]?.id]);
    // The template stays as it was.
    expect(blockMarkers(source).get("t-item")?.[0]?.markerId).toBe("m-todo");
  });

  it("gives nothing for a template that is gone, in the trash or a canvas", async () => {
    const page = (id: string, kind: PageRecord["kind"]) => ({ id, kind }) as PageRecord;
    const templates = [page("canvas", "canvas")];
    const same = (text: string) => text;
    // Neither asks for a document: there is nothing to copy.
    await expect(templateContent(templates, "gone", same)).resolves.toBeNull();
    await expect(templateContent(templates, "canvas", same)).resolves.toBeNull();
  });
});
