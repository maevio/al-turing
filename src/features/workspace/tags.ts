// Page tags (NAV-22, D-144): definitions in the workspace document (`tagDefs`: id → name, color,
// creation and deletion time) and one entry per assignment (`pageTags`: "<pageId>:<tagId>" → time
// of tagging). One entry per assignment merges when two devices tag the same page differently; a
// list in a field of the page would keep only one side. Pure Yjs like the markers, so the model is
// easy to test; the interface lives in features/tags.
import * as Y from "yjs";

const DEFS = "tagDefs";
const ASSIGNED = "pageTags";

/** The colors of a tag: those of the options of a select property (`--bw-option-<color>`). */
export const TAG_COLORS = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "red",
] as const;
export type TagColor = (typeof TAG_COLORS)[number];
const isColor = (value: unknown): value is TagColor =>
  (TAG_COLORS as readonly unknown[]).includes(value);

/** The longest name, in characters; longer input is cut. */
export const TAG_NAME_MAX = 60;

export interface TagDef {
  id: string;
  name: string;
  color: TagColor;
  createdAt: number;
}

/** A name as it is stored: inner spaces and line breaks as one space, trimmed, cut to the limit. */
export function cleanTagName(name: string): string {
  const spaced = name.replace(/\s+/gu, " ").trim();
  return Array.from(spaced).slice(0, TAG_NAME_MAX).join("").trim();
}

/** What makes two names the same tag: case and the Unicode form do not count. */
export const tagNameKey = (name: string): string =>
  cleanTagName(name).normalize("NFC").toLowerCase();

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const byName = (a: TagDef, b: TagDef) =>
  collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function defsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>(DEFS);
}

export function assignedMap(doc: Y.Doc): Y.Map<number> {
  return doc.getMap<number>(ASSIGNED);
}

const keyOf = (pageId: string, tagId: string) => `${pageId}:${tagId}`;

/** Page and tag of an assignment; tag ids never contain a colon, so the last one separates. */
function splitKey(key: string): { pageId: string; tagId: string } | null {
  const at = key.lastIndexOf(":");
  if (at <= 0 || at === key.length - 1) return null;
  return { pageId: key.slice(0, at), tagId: key.slice(at + 1) };
}

function readDef(id: string, entry: unknown, deleted: boolean): TagDef | null {
  if (!(entry instanceof Y.Map)) return null;
  const name = entry.get("name");
  if (typeof name !== "string" || (typeof entry.get("deletedAt") === "number") !== deleted) {
    return null;
  }
  const color = entry.get("color");
  const createdAt = entry.get("createdAt");
  return {
    id,
    name,
    color: isColor(color) ? color : "gray",
    createdAt: typeof createdAt === "number" ? createdAt : 0,
  };
}

/** The tags, sorted by name; deleted ones are left out. */
export function tagDefs(doc: Y.Doc): TagDef[] {
  return [...defsMap(doc)].flatMap(([id, entry]) => readDef(id, entry, false) ?? []).sort(byName);
}

/** The deleted tags, to bring them back. */
export function deletedTagDefs(doc: Y.Doc): TagDef[] {
  return [...defsMap(doc)].flatMap(([id, entry]) => readDef(id, entry, true) ?? []).sort(byName);
}

/** The tag with this name (regardless of case), if there is one that is not deleted. */
export function findTag(doc: Y.Doc, name: string): TagDef | null {
  const key = tagNameKey(name);
  return tagDefs(doc).find((def) => tagNameKey(def.name) === key) ?? null;
}

/**
 * The id a new tag of this name gets: derived from the name, so two devices that create the same tag
 * at the same time make one entry (like the base markers). If that id is taken (the tag was renamed
 * or deleted since), a random one.
 */
function newTagId(doc: Y.Doc, name: string): string {
  // FNV-1a over the UTF-16 units of the name's key, 64 bits.
  let hash = 0xcbf29ce484222325n;
  const key = tagNameKey(name);
  for (let index = 0; index < key.length; index += 1) {
    hash ^= BigInt(key.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  const derived = `tag-${hash.toString(16).padStart(16, "0")}`;
  return defsMap(doc).has(derived) ? `tag-${crypto.randomUUID()}` : derived;
}

/** The tag of this name, created if there is none; null for an empty name. Returns its id. */
export function ensureTag(doc: Y.Doc, name: string, now: number): string | null {
  const clean = cleanTagName(name);
  if (!clean) return null;
  const existing = findTag(doc, clean);
  if (existing) return existing.id;
  const id = newTagId(doc, clean);
  doc.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set("name", clean);
    entry.set("color", "gray");
    entry.set("createdAt", now);
    defsMap(doc).set(id, entry);
  });
  return id;
}

export type RenameResult = "renamed" | "empty" | "taken";

/** Renaming works on every page at once: assignments carry only the id. */
export function renameTag(doc: Y.Doc, id: string, name: string): RenameResult {
  const clean = cleanTagName(name);
  if (!clean) return "empty";
  const other = findTag(doc, clean);
  if (other && other.id !== id) return "taken";
  const entry = defsMap(doc).get(id);
  if (entry && entry.get("name") !== clean) entry.set("name", clean);
  return "renamed";
}

export function setTagColor(doc: Y.Doc, id: string, color: TagColor): void {
  const entry = defsMap(doc).get(id);
  if (entry && entry.get("color") !== color) entry.set("color", color);
}

/** Deleting leaves a note like the markers: the assignments stay and come back with the tag. */
export function deleteTag(doc: Y.Doc, id: string, now: number): void {
  defsMap(doc).get(id)?.set("deletedAt", now);
}

/** Brings a deleted tag back, unless another tag took its name meanwhile. */
export function restoreTag(doc: Y.Doc, id: string): "restored" | "taken" {
  const entry = defsMap(doc).get(id);
  const name = entry?.get("name");
  if (!entry || typeof name !== "string") return "restored";
  if (findTag(doc, name)) return "taken";
  entry.delete("deletedAt");
  return "restored";
}

/** Every page with tags → the ids of its tags that are not deleted, sorted by name. */
export function pageTagIds(
  doc: Y.Doc,
  defs: readonly TagDef[] = tagDefs(doc),
): Map<string, string[]> {
  const order = new Map(defs.map((def, index) => [def.id, index]));
  const found = new Map<string, string[]>();
  for (const key of assignedMap(doc).keys()) {
    const parts = splitKey(key);
    if (!parts || !order.has(parts.tagId)) continue;
    const list = found.get(parts.pageId);
    if (list) list.push(parts.tagId);
    else found.set(parts.pageId, [parts.tagId]);
  }
  for (const list of found.values()) {
    list.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  }
  return found;
}

export function hasTag(doc: Y.Doc, pageId: string, tagId: string): boolean {
  return assignedMap(doc).has(keyOf(pageId, tagId));
}

export function tagPage(doc: Y.Doc, pageId: string, tagId: string, now: number): void {
  const assigned = assignedMap(doc);
  if (!assigned.has(keyOf(pageId, tagId))) assigned.set(keyOf(pageId, tagId), now);
}

export function untagPage(doc: Y.Doc, pageId: string, tagId: string): void {
  assignedMap(doc).delete(keyOf(pageId, tagId));
}

/** Tags a page with a name: an existing tag of that name, otherwise a new one. Returns its id. */
export function tagPageByName(
  doc: Y.Doc,
  pageId: string,
  name: string,
  now: number,
): string | null {
  let id: string | null = null;
  doc.transact(() => {
    id = ensureTag(doc, name, now);
    if (id) tagPage(doc, pageId, id, now);
  });
  return id;
}

/** Gives the copies of pages the tags of their originals (duplicating, NAV-14). */
export function copyPageTags(doc: Y.Doc, copies: ReadonlyMap<string, string>, now: number): void {
  const adding: string[] = [];
  for (const key of assignedMap(doc).keys()) {
    const parts = splitKey(key);
    const copy = parts && copies.get(parts.pageId);
    if (parts && copy) adding.push(keyOf(copy, parts.tagId));
  }
  if (adding.length === 0) return;
  doc.transact(() => {
    for (const key of adding) assignedMap(doc).set(key, now);
  });
}

/** Removes the assignments of pages deleted for good; deleted tags keep theirs. */
export function removePageTags(doc: Y.Doc, pageIds: readonly string[]): void {
  const gone = new Set(pageIds);
  const removing = [...assignedMap(doc).keys()].filter((key) => {
    const parts = splitKey(key);
    return parts !== null && gone.has(parts.pageId);
  });
  if (removing.length === 0) return;
  doc.transact(() => {
    for (const key of removing) assignedMap(doc).delete(key);
  });
}

/** How many of the given pages carry each tag. */
export function tagCounts(
  tagsOfPages: ReadonlyMap<string, readonly string[]>,
  pageIds: ReadonlySet<string>,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [pageId, tagIds] of tagsOfPages) {
    if (!pageIds.has(pageId)) continue;
    for (const tagId of tagIds) counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
  }
  return counts;
}
