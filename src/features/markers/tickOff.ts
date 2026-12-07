// Ticking off from the overview (M14-7, NAV-21): the change goes into the page's own document, like
// a click in the page – the overview's list is derived from it (DS-09). An open editor of the page
// follows through Yjs.
import * as Y from "yjs";
import { CHECKLIST, type MarkerPlace } from "../../core/ipc";
import { CONTENT_FRAGMENT, documents } from "../../core/ydoc";
import { setDone } from "./markers";

/** The content element of the block `blockId`, e.g. its check list item. */
function contentOf(node: Y.XmlFragment | Y.XmlElement, blockId: string): Y.XmlElement | null {
  for (const child of node.toArray()) {
    if (!(child instanceof Y.XmlElement)) continue;
    if (child.nodeName === "blockContainer" && child.getAttribute("id") === blockId) {
      return (
        child
          .toArray()
          .find(
            (inner): inner is Y.XmlElement =>
              inner instanceof Y.XmlElement && inner.nodeName !== "blockGroup",
          ) ?? null
      );
    }
    const found = contentOf(child, blockId);
    if (found) return found;
  }
  return null;
}

/** Ticks a check list item in a page document; false if the block is gone or no check list item. */
export function setChecked(doc: Y.Doc, blockId: string, checked: boolean): boolean {
  const content = contentOf(doc.getXmlFragment(CONTENT_FRAGMENT), blockId);
  if (content?.nodeName !== "checkListItem") return false;
  // The editor keeps the attribute as a boolean (Yjs types attributes as text by default).
  (content as unknown as Y.XmlElement<{ checked: boolean }>).setAttribute("checked", checked);
  return true;
}

/** Ticks a place off (or on again) in its page. */
export async function setPlaceDone(place: MarkerPlace, done: boolean): Promise<void> {
  const doc = await documents.acquire(place.pageId);
  try {
    if (place.markerId === CHECKLIST) setChecked(doc, place.blockId, done);
    else setDone(doc, place.blockId, place.markerId, done, Date.now());
  } finally {
    await documents.release(place.pageId);
  }
}
