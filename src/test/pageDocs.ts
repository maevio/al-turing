// Test helper: page documents in the editor's storage layout (see compare.ts), built by hand so
// tests outside the editor feature do not need the editor.
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../core/ydoc";
import { CONTAINER, GROUP } from "../features/history/compare";

export interface BlockSpec {
  id: string;
  text: string;
  type?: string;
  attrs?: Record<string, string>;
  children?: BlockSpec[];
}

function group(blocks: BlockSpec[]): Y.XmlElement {
  const element = new Y.XmlElement(GROUP);
  element.insert(
    0,
    blocks.map((block) => {
      const container = new Y.XmlElement(CONTAINER);
      container.setAttribute("id", block.id);
      const content = new Y.XmlElement(block.type ?? "paragraph");
      for (const [key, value] of Object.entries(block.attrs ?? {}))
        content.setAttribute(key, value);
      const text = new Y.XmlText();
      text.insert(0, block.text);
      content.insert(0, [text]);
      const parts: Y.XmlElement[] = [content];
      if (block.children?.length) parts.push(group(block.children));
      container.insert(0, parts);
      return container;
    }),
  );
  return element;
}

export function pageDoc(blocks: BlockSpec[]): Y.Doc {
  const doc = new Y.Doc();
  doc.getXmlFragment(CONTENT_FRAGMENT).insert(0, [group(blocks)]);
  return doc;
}

export const pageState = (blocks: BlockSpec[]) => Y.encodeStateAsUpdate(pageDoc(blocks));

/** The page as nested id/text pairs, to compare structures in tests. */
export function outline(doc: Y.Doc): string {
  return doc
    .getXmlFragment(CONTENT_FRAGMENT)
    .toString()
    .replace(/<blockgroup>/g, "[")
    .replace(/<\/blockgroup>/g, "]")
    .replace(/<blockcontainer id="([^"]*)">/g, "$1(")
    .replace(/<\/blockcontainer>/g, ")")
    .replace(/<(\w+)[^>]*>([^<]*)<\/\1>/g, "$2");
}
