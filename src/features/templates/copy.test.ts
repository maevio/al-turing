import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import { readBackground, setBackground } from "../canvas/canvasBackground";
import { readElements, writeElement } from "../canvas/canvasDoc";
import { containerFragment, fillWithText } from "../canvas/containerContent";
import { assignedMap, blockMarkers } from "../markers/markers";
import { copyCanvas, copyPage } from "./copy";

function block(id: string, content: Y.XmlElement, children: Y.XmlElement[] = []): Y.XmlElement {
  const container = new Y.XmlElement("blockContainer");
  container.setAttribute("id", id);
  container.setAttribute("backgroundColor", "default");
  const nested = children.length > 0 ? [new Y.XmlElement("blockGroup")] : [];
  nested[0]?.insert(0, children);
  container.insert(0, [content, ...nested]);
  return container;
}

function paragraph(...runs: [string, object?][]): Y.XmlElement {
  const element = new Y.XmlElement("paragraph");
  const text = new Y.XmlText();
  text.applyDelta(runs.map(([insert, attributes]) => ({ insert, attributes })));
  element.insert(0, [text]);
  return element;
}

/** A page: a heading with a check list item below it, a formatted paragraph; markers on two blocks. */
function samplePage(): Y.Doc {
  const doc = new Y.Doc();
  const heading = new Y.XmlElement("heading");
  heading.setAttribute("level", 2 as unknown as string);
  heading.insert(0, [new Y.XmlText("Tagesordnung {{datum}}")]);
  const item = new Y.XmlElement("checkListItem");
  item.setAttribute("checked", false as unknown as string);
  item.insert(0, [new Y.XmlText("Protokoll")]);
  const group = new Y.XmlElement("blockGroup");
  group.insert(0, [
    block("b-heading", heading, [block("b-item", item)]),
    block("b-text", paragraph(["fett", { bold: true }], [" und {{datum}} normal"])),
  ]);
  doc.getXmlFragment(CONTENT_FRAGMENT).insert(0, [group]);
  const markers = assignedMap(doc);
  const one = new Y.Map<number | null>();
  one.set("wichtig", null);
  markers.set("b-heading", one);
  const done = new Y.Map<number | null>();
  done.set("aufgabe", 1234);
  markers.set("b-text", done);
  return doc;
}

/** The content as JSON with block ids replaced by their position, to compare structure. */
function shape(doc: Y.Doc): string {
  let counter = 0;
  const ids = new Map<string, string>();
  return doc
    .getXmlFragment(CONTENT_FRAGMENT)
    .toString()
    .replace(/id="([^"]+)"/g, (_, id: string) => {
      if (!ids.has(id)) ids.set(id, `#${counter++}`);
      return `id="${ids.get(id)}"`;
    });
}

function blockIds(doc: Y.Doc): string[] {
  return [
    ...doc
      .getXmlFragment(CONTENT_FRAGMENT)
      .createTreeWalker(
        (node) => node instanceof Y.XmlElement && node.nodeName === "blockContainer",
      ),
  ].map((node) => String((node as Y.XmlElement).getAttribute("id")));
}

describe("copying a template's content (D-108)", () => {
  it("copies every block with new ids, its formatting and its markers", () => {
    const template = samplePage();
    const page = new Y.Doc();
    copyPage(template, page);
    expect(shape(page)).toBe(shape(template));
    const [before, after] = [blockIds(template), blockIds(page)];
    expect(after).toHaveLength(3);
    expect(after.some((id) => before.includes(id))).toBe(false);
    // The markers follow their blocks, done or not.
    const markers = blockMarkers(page);
    const byOld = new Map(before.map((id, index) => [id, after[index]]));
    expect(markers.get(byOld.get("b-heading") ?? "")).toEqual([
      { markerId: "wichtig", doneAt: null },
    ]);
    expect(markers.get(byOld.get("b-text") ?? "")).toEqual([{ markerId: "aufgabe", doneAt: 1234 }]);
    expect(markers.size).toBe(2);
    // The template itself is untouched.
    expect(blockIds(template)).toEqual(["b-heading", "b-item", "b-text"]);
  });

  it("changes texts on the way and keeps their formatting", () => {
    const page = new Y.Doc();
    copyPage(samplePage(), page, (text) => text.replaceAll("{{datum}}", "15.11.2026"));
    const xml = page.getXmlFragment(CONTENT_FRAGMENT).toString();
    expect(xml).toContain("Tagesordnung 15.11.2026");
    expect(xml).toContain("<bold>fett</bold> und 15.11.2026 normal");
    expect(xml).not.toContain("{{datum}}");
  });

  it("copies a canvas without deleted elements, with points and container blocks", () => {
    const template = new Y.Doc();
    const base = { version: 1, versionNonce: 1, index: "a0" };
    writeElement(template, {
      ...base,
      id: "stroke",
      isDeleted: false,
      points: [
        [0, 0],
        [5, 5],
      ],
      pressures: [0.5, 0.7],
    });
    writeElement(template, { ...base, id: "gone", isDeleted: true, index: "a1" });
    writeElement(template, {
      ...base,
      id: "box",
      isDeleted: false,
      index: "a2",
      type: "embeddable",
    } as Parameters<typeof writeElement>[1]);
    fillWithText(template, "box", "Notiz vom {{datum}}");

    const canvas = new Y.Doc();
    copyCanvas(template, canvas, (text) => text.replace("{{datum}}", "heute"));
    expect(readElements(canvas).map((element) => element.id)).toEqual(["stroke", "box"]);
    expect(readElements(canvas)[0]?.points).toEqual([
      [0, 0],
      [5, 5],
    ]);
    const copied = containerFragment(canvas, "box").toString();
    expect(copied).toContain("Notiz vom heute");
    const oldId = containerFragment(template, "box")
      .toString()
      .match(/id="([^"]+)"/)?.[1];
    expect(oldId).toBeTruthy();
    expect(copied).not.toContain(oldId);
  });

  it("hands the background of a canvas template on (TPL-08)", () => {
    const template = new Y.Doc();
    setBackground(template, { pattern: "dots", spacing: 40 });
    const canvas = new Y.Doc();
    copyCanvas(template, canvas);
    expect(readBackground(canvas)).toEqual({ pattern: "dots", spacing: 40 });
    // Later changes to the template leave the canvas as it is.
    setBackground(template, { pattern: "grid" });
    expect(readBackground(canvas).pattern).toBe("dots");
  });
});
