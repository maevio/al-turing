// The picture of a record in web mode (DB-22): the first stored image of its content, as the core's
// indexer finds it (crdt_text.rs). Addresses from the web are never loaded, so they are no picture.
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../core/ydoc/pageFormat";

/** Only `attachment:` with a SHA-256 is a stored file, as in the core. */
const STORED = /^attachment:([0-9a-fA-F]{64})$/;

function findImage(node: Y.XmlFragment | Y.XmlElement): string | null {
  for (const child of node.toArray()) {
    if (!(child instanceof Y.XmlElement)) continue;
    if (child.nodeName === "image") {
      const url = child.getAttribute("url");
      const hash = typeof url === "string" ? STORED.exec(url)?.[1] : undefined;
      if (hash) return hash;
    }
    const inner = findImage(child);
    if (inner) return inner;
  }
  return null;
}

export function fakePreview(updates: Uint8Array[] | undefined): string | null {
  if (!updates || updates.length === 0) return null;
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.mergeUpdates(updates));
  const found = findImage(doc.getXmlFragment(CONTENT_FRAGMENT));
  doc.destroy();
  return found;
}
