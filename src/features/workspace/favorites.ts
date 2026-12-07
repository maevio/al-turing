// Favorites (NAV-06): pages pinned to the top of the sidebar in an order of their own. The place is a
// field of the page (`favoriteKey`, a fractional key like `sortKey`), not a list of its own: export
// and import carry every page field along (EXPORT_FORMAT), a page in the trash keeps it for when it
// comes back, and edits from several devices merge per page (sync, M15).
import { generateKeyBetween } from "fractional-indexing";
import type * as Y from "yjs";
import type { PageRecord } from "./tree";

const FIELD = "favoriteKey";

/** Byte-wise, the same on every device; equal keys (concurrent pins) are ordered by id. */
function byPlace(a: PageRecord, b: PageRecord): number {
  const [first, second] = [a.favoriteKey ?? "", b.favoriteKey ?? ""];
  if (first !== second) return first < second ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

/** The favorites that can be shown (not in the trash, not below it), in their order. */
export function favoritePages(pages: Iterable<PageRecord>, visibleIds: Set<string>): PageRecord[] {
  return [...pages]
    .filter((page) => typeof page.favoriteKey === "string" && visibleIds.has(page.id))
    .sort(byPlace);
}

function entryOf(doc: Y.Doc, id: string): Y.Map<unknown> | undefined {
  return doc.getMap<Y.Map<unknown>>("pages").get(id);
}

/** Pins a page at the end of the favorites, or unpins it. */
export function setFavorite(
  doc: Y.Doc,
  pages: Iterable<PageRecord>,
  id: string,
  favorite: boolean,
): void {
  const entry = entryOf(doc, id);
  if (!entry) return;
  if (!favorite) {
    entry.delete(FIELD);
    return;
  }
  if (typeof entry.get(FIELD) === "string") return;
  const last = [...pages]
    .filter((page) => typeof page.favoriteKey === "string" && page.id !== id)
    .sort(byPlace)
    .at(-1)?.favoriteKey;
  entry.set(FIELD, generateKeyBetween(last ?? null, null));
}

/**
 * Moves a favorite to stand before `beforeId` (null: at the end). Only the shown favorites count as
 * neighbours; keys of pages in the trash stay as they are.
 */
export function moveFavorite(
  doc: Y.Doc,
  shown: PageRecord[],
  id: string,
  beforeId: string | null,
): void {
  const entry = entryOf(doc, id);
  if (!entry || id === beforeId) return;
  const others = shown.filter((page) => page.id !== id);
  const at = beforeId === null ? others.length : others.findIndex((page) => page.id === beforeId);
  if (at < 0) return;
  const before = others[at - 1]?.favoriteKey ?? null;
  const after = others[at]?.favoriteKey ?? null;
  // Equal neighbours (concurrent pins) leave no room between them: then after both.
  const key =
    before !== null && after !== null && before >= after
      ? generateKeyBetween(after, null)
      : generateKeyBetween(before, after);
  entry.set(FIELD, key);
}
