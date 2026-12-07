import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  containerFragment,
  copyContainer,
  fillWithFile,
  fillWithText,
  isEmptyContainer,
  previewLines,
} from "./containerContent";

function element(name: string, attributes: Record<string, string>, text?: string) {
  const node = new Y.XmlElement(name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.insert(0, [new Y.XmlText(text)]);
  return node;
}

function holding(...nodes: Y.XmlElement[]) {
  const group = new Y.XmlElement("blockGroup");
  group.insert(
    0,
    nodes.map((node) => {
      const container = new Y.XmlElement("blockContainer");
      container.insert(0, [node]);
      return container;
    }),
  );
  return group;
}

describe("the blocks of a text container (D-81)", () => {
  it("shows what the editor stored as lines", () => {
    const doc = new Y.Doc();
    const fragment = containerFragment(doc, "c");
    const nested = holding(element("bulletListItem", {}, "innen"));
    const parent = holding(
      element("heading", { level: "2" }, "Titel"),
      element("checkListItem", { checked: "true" }, "fertig"),
    );
    fragment.insert(0, [parent]);
    (parent.get(1) as Y.XmlElement).insert(1, [nested]);
    expect(previewLines(fragment)).toEqual([
      { kind: "heading", text: "Titel", depth: 0, level: 2 },
      { kind: "checkListItem", text: "fertig", depth: 0, checked: true },
      { kind: "bulletListItem", text: "innen", depth: 1 },
    ]);
  });

  it("reads formatted text without its marks, and a table row as one line", () => {
    const doc = new Y.Doc();
    const fragment = containerFragment(doc, "c");
    const bold = new Y.XmlText();
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [bold]);
    const row = new Y.XmlElement("tableRow");
    row.insert(0, [element("tableCell", {}, "links"), element("tableCell", {}, "rechts")]);
    const table = new Y.XmlElement("table");
    table.insert(0, [row]);
    fragment.insert(0, [holding(paragraph, table)]);
    bold.insert(0, "fett", { bold: {} });
    expect(previewLines(fragment).map((line) => line.text)).toEqual(["fett", "links | rechts"]);
  });

  it("knows an empty container; a file or text makes it not empty", () => {
    const doc = new Y.Doc();
    const fragment = containerFragment(doc, "leer");
    expect(isEmptyContainer(fragment)).toBe(true);
    fragment.insert(0, [holding(element("paragraph", {}, "  "))]);
    expect(isEmptyContainer(fragment)).toBe(true);
    fillWithFile(doc, "datei", "attachment:abc", "Plan.pdf");
    expect(isEmptyContainer(containerFragment(doc, "datei"))).toBe(false);
    expect(previewLines(containerFragment(doc, "datei"))[0]?.file).toBe("Plan.pdf");
    const link = new Y.XmlElement("paragraph");
    link.insert(0, [element("pageRef", { pageId: "p" })]);
    containerFragment(doc, "verweis").insert(0, [holding(link)]);
    expect(isEmptyContainer(containerFragment(doc, "verweis"))).toBe(false);
    containerFragment(doc, "linie").insert(0, [holding(element("divider", {}))]);
    expect(isEmptyContainer(containerFragment(doc, "linie"))).toBe(false);
    fillWithText(doc, "text", "a\nb");
    expect(previewLines(containerFragment(doc, "text")).map((line) => line.text)).toEqual([
      "a",
      "b",
    ]);
  });

  it("shows a date within text and keeps a container that holds only a date (ED-25)", () => {
    vi.stubGlobal("document", { documentElement: { lang: "de" } });
    try {
      const doc = new Y.Doc();
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [element("date", { day: "2026-12-04" })]);
      containerFragment(doc, "datum").insert(0, [holding(paragraph)]);
      expect(isEmptyContainer(containerFragment(doc, "datum"))).toBe(false);
      expect(previewLines(containerFragment(doc, "datum"))[0]?.text).toBe("04.12.2026");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a copy has its own blocks", () => {
    const doc = new Y.Doc();
    fillWithText(doc, "eins", "Hallo");
    copyContainer(doc, "eins", doc, "zwei");
    fillWithText(doc, "eins", "mehr");
    expect(previewLines(containerFragment(doc, "zwei")).map((line) => line.text)).toEqual([
      "Hallo",
    ]);
    expect(previewLines(containerFragment(doc, "eins"))).toHaveLength(2);
  });
});
