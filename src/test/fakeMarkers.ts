// The marker overview for web mode (fake backend): the rules of the Rust core (markers.rs,
// crdt_text.rs) in simple form – markers of blocks that exist and check list items, pages in the
// trash left out, open ones first; a search filter narrows it (SR-07).
import * as Y from "yjs";
import {
  CHECKLIST,
  LINK_MARK,
  type MarkerOverview,
  type MarkerPlace,
  type RecordRow,
  type SearchFilter,
} from "../core/ipc";
import { CONTENT_FRAGMENT } from "../core/ydoc/pageFormat";
import { docOf, fakeAllowed, placesOf } from "./fakeSearch";

interface BlockLine {
  id: string;
  context: string;
  checked: boolean | null;
}

/** Every block in document order with its first text line (page links marked). */
function blockLines(node: Y.XmlFragment | Y.XmlElement, block: BlockLine | null, out: BlockLine[]) {
  let context = "";
  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText) {
      for (const part of child.toDelta() as { insert?: unknown }[]) {
        if (typeof part.insert === "string") context += part.insert;
      }
    } else if (child instanceof Y.XmlElement && child.nodeName === "pageRef") {
      context += `${LINK_MARK}${String(child.getAttribute("pageId") ?? "")}${LINK_MARK}`;
    } else if (child instanceof Y.XmlElement && child.nodeName === "blockContainer") {
      const line = { id: String(child.getAttribute("id") ?? ""), context: "", checked: null };
      if (line.id) out.push(line);
      blockLines(child, line.id ? line : block, out);
    } else if (child instanceof Y.XmlElement) {
      if (child.nodeName === "checkListItem" && block) {
        const checked: unknown = child.getAttribute("checked");
        block.checked = checked === true || checked === "true";
      }
      blockLines(child, block, out);
    }
  }
  if (block && !block.context && context.trim()) block.context = context.trim();
}

export function fakeMarkerPlaces(
  documents: Map<string, Uint8Array[]>,
  treeDocId: string,
  edited: Map<string, number>,
  records: RecordRow[] = [],
  limit = 5000,
  filter?: SearchFilter,
): MarkerOverview {
  const places = placesOf(documents, treeDocId, records);
  const allowed = fakeAllowed(documents, treeDocId, filter, records, edited);
  const found: (MarkerPlace & { order: number })[] = [];
  for (const pageId of places.ids) {
    const place = places.of(pageId);
    const updates = documents.get(pageId);
    if (!place || !updates || (allowed && !allowed.has(pageId))) continue;
    const doc = docOf(updates);
    const lines: BlockLine[] = [];
    blockLines(doc.getXmlFragment(CONTENT_FRAGMENT), null, lines);
    const common = {
      pageId,
      title: place.title,
      path: place.path,
      editedAt: edited.get(pageId) ?? null,
    };
    lines.forEach((line, order) => {
      if (line.checked !== null) {
        found.push({
          ...common,
          blockId: line.id,
          markerId: CHECKLIST,
          doneAt: line.checked ? 0 : null,
          context: line.context,
          order,
        });
      }
    });
    const assigned = doc.getMap<Y.Map<number | null>>("blockMarkers");
    lines.forEach((line, order) => {
      for (const [markerId, doneAt] of assigned.get(line.id) ?? []) {
        found.push({
          ...common,
          blockId: line.id,
          markerId,
          doneAt: typeof doneAt === "number" ? doneAt : null,
          context: line.context,
          order,
        });
      }
    });
  }
  const key = (place: MarkerPlace & { order: number }) =>
    [
      place.doneAt === null ? "0" : "1",
      ...place.path,
      place.title,
      place.pageId,
      String(place.order).padStart(8, "0"),
      place.markerId,
    ].join("\u0000");
  found.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return {
    places: found.slice(0, limit).map(({ order: _, ...place }) => place),
    truncated: found.length > limit,
  };
}
