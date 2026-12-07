// The blocks of a text container (D-81) as far as the canvas needs them without the editor: they live
// in a fragment of the canvas document, named after the element. Shown without an editor, a canvas
// with hundreds of containers opens at once (D-77).
import * as Y from "yjs";
import { dayText } from "../../ui/dateFormat";

const containerName = (elementId: string) => `container:${elementId}`;

/** Where the blocks of a container are; the Rust core reads the same name (canvas.rs). */
export const containerFragment = (doc: Y.Doc, elementId: string) =>
  doc.getXmlFragment(containerName(elementId));

export interface PreviewLine {
  kind: string;
  text: string;
  depth: number;
  level?: number;
  checked?: boolean;
  /** Name of a picture or file standing there. */
  file?: string;
}

const MEDIA = ["image", "file", "video", "audio"];
/** Blocks that mean something without any text. */
const WITHOUT_TEXT = ["divider", "pageBreak"];
/** Shown for a link to a page: the title would need the page tree, this view stands on its own. */
const PAGE_LINK_MARK = "↗";

function textOf(node: Y.XmlElement): string {
  return node
    .toArray()
    .map((child) => {
      if (child instanceof Y.XmlText) {
        return (child.toDelta() as { insert?: unknown }[])
          .map((part) => (typeof part.insert === "string" ? part.insert : ""))
          .join("");
      }
      if (child instanceof Y.XmlElement) {
        if (child.nodeName === "pageRef") return PAGE_LINK_MARK;
        // A date within text (ED-25) as the interface writes it; it also keeps the container
        // from counting as empty.
        if (child.nodeName === "date") return dayText(String(child.getAttribute("day") ?? ""));
        return textOf(child);
      }
      return "";
    })
    .join("");
}

function collect(node: Y.XmlFragment | Y.XmlElement, depth: number, out: PreviewLine[]): void {
  for (const child of node.toArray()) {
    if (!(child instanceof Y.XmlElement)) continue;
    const name = child.nodeName;
    if (name === "blockContainer") {
      collect(child, depth, out);
    } else if (name === "blockGroup") {
      // An element is a fragment too, so ask for that: only blocks within blocks are indented.
      collect(child, node instanceof Y.XmlElement ? depth + 1 : depth, out);
    } else if (name === "tableRow") {
      const cells = child
        .toArray()
        .map((cell) => (cell instanceof Y.XmlElement ? textOf(cell) : ""));
      out.push({ kind: "tableRow", text: cells.join(" | "), depth });
    } else if (name === "table" || name === "tableContent") {
      collect(child, depth, out);
    } else if (MEDIA.includes(name)) {
      const label = child.getAttribute("name") ?? child.getAttribute("url") ?? name;
      out.push({ kind: name, text: "", depth, file: String(label) });
    } else {
      const checked = child.getAttribute("checked") as unknown;
      const level = Number(child.getAttribute("level"));
      out.push({
        kind: name,
        text: textOf(child),
        depth,
        ...(name === "heading" ? { level: level || 1 } : {}),
        ...(name === "checkListItem" ? { checked: checked === true || checked === "true" } : {}),
      });
    }
  }
}

export function previewLines(fragment: Y.XmlFragment): PreviewLine[] {
  const lines: PreviewLine[] = [];
  collect(fragment, 0, lines);
  return lines;
}

/** A container without text or files: leaving it removes it (BH-CV-03). */
export const isEmptyContainer = (fragment: Y.XmlFragment) =>
  previewLines(fragment).every(
    (line) => !line.text.trim() && !line.file && !WITHOUT_TEXT.includes(line.kind),
  );

function block(content: Y.XmlElement): Y.XmlElement {
  const container = new Y.XmlElement("blockContainer");
  container.setAttribute("id", crypto.randomUUID());
  container.insert(0, [content]);
  return container;
}

function fill(doc: Y.Doc, elementId: string, blocks: Y.XmlElement[]): void {
  const group = new Y.XmlElement("blockGroup");
  group.insert(0, blocks);
  doc.transact(() => containerFragment(doc, elementId).insert(0, [group]));
}

/** Writes text into a new container, one paragraph per line. */
export function fillWithText(doc: Y.Doc, elementId: string, text: string): void {
  fill(
    doc,
    elementId,
    text.split(/\r?\n/).map((line) => {
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [new Y.XmlText(line)]);
      return block(paragraph);
    }),
  );
}

/** Puts a file into a new container, as the block a page shows it with. */
export function fillWithFile(doc: Y.Doc, elementId: string, url: string, name: string): void {
  const file = new Y.XmlElement("file");
  file.setAttribute("url", url);
  file.setAttribute("name", name);
  fill(doc, elementId, [block(file)]);
}

function clones(fragment: Y.XmlFragment): (Y.XmlElement | Y.XmlText)[] {
  return fragment
    .toArray()
    .filter(
      (node): node is Y.XmlElement | Y.XmlText =>
        node instanceof Y.XmlElement || node instanceof Y.XmlText,
    )
    .map((node) => node.clone());
}

/** A copied element gets its own copy of the blocks, also those of a stored version. */
export function copyContainer(from: Y.Doc, fromId: string, doc: Y.Doc, toId: string): void {
  const copies = clones(containerFragment(from, fromId));
  const target = containerFragment(doc, toId);
  doc.transact(() => {
    target.delete(0, target.length);
    target.insert(0, copies);
  });
}
