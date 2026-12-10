// Page tree on the workspace document (ARCHITECTURE §3.2; NAV-01, NAV-11, NAV-12, NAV-13, NAV-15,
// NAV-27).
//
// The tree lives in a Yjs map so that edits from several devices merge later (sync, M15).
// Concurrent moves can produce cycles or point to missing parents; buildTree() resolves both
// deterministically, so every device shows the same tree and no page is ever lost.
import { generateKeyBetween } from "fractional-indexing";
import * as Y from "yjs";
import { type Area, isAreaColor, isAreaSymbol } from "./areas";

export type PageKind = "flow" | "canvas" | "database";

export interface PageRecord {
  id: string;
  parentId: string | null;
  sortKey: string;
  title: string;
  icon: string | null;
  kind: PageKind;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
  /** The page an import landed below (D-83). */
  importRoot?: boolean;
  /** Place among the favorites (NAV-06, fractional key); missing or null = not a favorite. */
  favoriteKey?: string | null;
  /** Color and symbol when this page is an area at the top of the tree (M20-1, areas.ts). */
  area?: Area | null;
  /** A template (D-108, docs/TEMPLATES.md): a page outside the tree, copied into new pages. */
  template?: boolean;
  /** The day this page is the daily note of, "YYYY-MM-DD" (TPL-05, docs/TEMPLATES.md §6). */
  dailyNote?: string | null;
  /** Made by the schedule of a template for a day, "<template id>/YYYY-MM-DD" (TPL-04, D-112). */
  scheduled?: string | null;
  /** The picture at the head of the page (ED-35). */
  cover?: PageCover | null;
  /** Protected against changes of its content and title until the protection is lifted (ED-40). */
  readOnly?: boolean;
  /**
   * When it went to the archive with its subpages (NAV-27): out of the tree, the favourites and the
   * default search, but not deleted; links still lead to it. Missing or null = not archived.
   */
  archivedAt?: number | null;
}

/** Whether a page was archived itself (its subpages lie in the archive with it). */
export const isArchived = (page: PageRecord): boolean => typeof page.archivedAt === "number";

/** A stored picture, and which part of it shows: 0 its top, 100 its bottom. */
export interface PageCover {
  url: string;
  y: number;
}

/** Where a cover shows when nothing else was chosen: its middle. */
export const COVER_MIDDLE = 50;
// Only stored pictures, like in the core (collection.rs): the app never loads one from the web.
const COVER_URL = /^attachment:[0-9a-fA-F]{64}$/;

export const clampCoverY = (y: number) =>
  Number.isFinite(y) ? Math.min(100, Math.max(0, y)) : COVER_MIDDLE;

export interface TreeNode {
  page: PageRecord;
  children: TreeNode[];
}

export const SCHEMA_VERSION = 1;

/** Byte-wise comparison: identical on every device and in Rust (never localeCompare). */
function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function pagesMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>("pages");
}

/** Sets meta fields once; safe to call on every start. */
export function initWorkspace(doc: Y.Doc, name: string, now: number): void {
  const meta = doc.getMap<unknown>("meta");
  if (meta.has("schemaVersion")) return;
  doc.transact(() => {
    meta.set("schemaVersion", SCHEMA_VERSION);
    meta.set("name", name);
    meta.set("createdAt", now);
  });
}

function read(id: string, entry: Y.Map<unknown>): PageRecord {
  const text = (key: string, fallback: string) => {
    const value = entry.get(key);
    return typeof value === "string" ? value : fallback;
  };
  const number = (key: string) => {
    const value = entry.get(key);
    return typeof value === "number" ? value : null;
  };
  const parent = entry.get("parentId");
  const kind = entry.get("kind");
  return {
    id,
    parentId: typeof parent === "string" ? parent : null,
    sortKey: text("sortKey", "a0"),
    title: text("title", ""),
    icon: typeof entry.get("icon") === "string" ? (entry.get("icon") as string) : null,
    kind: kind === "canvas" || kind === "database" ? kind : "flow",
    createdAt: number("createdAt") ?? 0,
    updatedAt: number("updatedAt") ?? 0,
    trashedAt: number("trashedAt"),
    importRoot: entry.get("importRoot") === true,
    favoriteKey:
      typeof entry.get("favoriteKey") === "string" ? (entry.get("favoriteKey") as string) : null,
    area: readArea(entry),
    template: entry.get("template") === true,
    dailyNote: dayOf(entry.get("dailyNote")),
    scheduled:
      typeof entry.get("scheduled") === "string" ? (entry.get("scheduled") as string) : null,
    cover: readCover(entry),
    readOnly: entry.get("readOnly") === true,
    archivedAt: number("archivedAt"),
  };
}

/** Two plain fields: one device moving the picture while another changes it keeps both changes. */
function readCover(entry: Y.Map<unknown>): PageCover | null {
  const url = entry.get("cover");
  if (typeof url !== "string" || !COVER_URL.test(url)) return null;
  const y = entry.get("coverY");
  return { url, y: typeof y === "number" ? clampCoverY(y) : COVER_MIDDLE };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (value: unknown): string | null =>
  typeof value === "string" && DAY.test(value) ? value : null;

/** Two plain fields, so two devices changing color and symbol at once both keep their change. */
function readArea(entry: Y.Map<unknown>): Area | null {
  const color = entry.get("areaColor");
  const symbol = entry.get("areaSymbol");
  return isAreaColor(color) && isAreaSymbol(symbol) ? { color, symbol } : null;
}

/** Where own events are kept (D-93): a collection and its time and place properties. */
export interface CalendarSetup {
  collectionId: string;
  timePropertyId: string;
  placePropertyId: string;
}

/** The calendar's collection as remembered in the workspace (exported with it), or null. */
export function calendarSetup(doc: Y.Doc): CalendarSetup | null {
  const value = doc.getMap<unknown>("meta").get("calendar");
  if (typeof value !== "object" || value === null) return null;
  const { collectionId, timePropertyId, placePropertyId } = value as Record<string, unknown>;
  return typeof collectionId === "string" &&
    typeof timePropertyId === "string" &&
    typeof placePropertyId === "string"
    ? { collectionId, timePropertyId, placePropertyId }
    : null;
}

export function setCalendarSetup(doc: Y.Doc, setup: CalendarSetup): void {
  doc.getMap<unknown>("meta").set("calendar", { ...setup });
}

/** Daily notes (TPL-05): the page new ones go below, and the template they come from. */
export interface DailySetup {
  journalPage: string | null;
  dailyTemplate: string | null;
}

/** Two plain fields of the meta map, so two devices changing one each both keep their change. */
export function dailySetup(doc: Y.Doc): DailySetup {
  const meta = doc.getMap<unknown>("meta");
  const id = (key: string) => {
    const value = meta.get(key);
    return typeof value === "string" ? value : null;
  };
  return { journalPage: id("journalPage"), dailyTemplate: id("dailyTemplate") };
}

export function setDailySetup(doc: Y.Doc, change: Partial<DailySetup>): void {
  const meta = doc.getMap<unknown>("meta");
  doc.transact(() => {
    for (const key of ["journalPage", "dailyTemplate"] as const) {
      if (key in change) meta.set(key, change[key] ?? null);
    }
  });
}

/**
 * The tile beside the workspace's name (D-129): a symbol from the app's own selection and a tile
 * color, both by id (null: the first letter of the name, in the accent). Stored with the workspace,
 * so it travels with it to every device; ids this version does not know show the letter.
 */
export interface WorkspaceLook {
  icon: string | null;
  iconColor: string | null;
}

export function workspaceLook(doc: Y.Doc): WorkspaceLook {
  const meta = doc.getMap<unknown>("meta");
  const id = (key: string) => {
    const value = meta.get(key);
    return typeof value === "string" && value ? value : null;
  };
  return { icon: id("icon"), iconColor: id("iconColor") };
}

/** Two plain fields, like the daily setup: two devices changing one each both keep their change. */
export function setWorkspaceLook(doc: Y.Doc, change: Partial<WorkspaceLook>): void {
  const meta = doc.getMap<unknown>("meta");
  doc.transact(() => {
    for (const key of ["icon", "iconColor"] as const) {
      if (key in change) meta.set(key, change[key] ?? null);
    }
  });
}

/** The workspace's name, or null before it was named. */
export function workspaceName(doc: Y.Doc): string | null {
  const name = doc.getMap<unknown>("meta").get("name");
  return typeof name === "string" && name.trim() ? name : null;
}

/** All page records, including trashed ones. */
export function allPages(doc: Y.Doc): Map<string, PageRecord> {
  const result = new Map<string, PageRecord>();
  pagesMap(doc).forEach((entry, id) => {
    result.set(id, read(id, entry));
  });
  return result;
}

/**
 * Effective parent of every page after resolving problems from concurrent edits:
 * a missing parent puts the page at the top level; in a cycle, the page with the smallest id
 * moves to the top level. Deterministic, so all devices agree.
 */
export function effectiveParents(pages: Map<string, PageRecord>): Map<string, string | null> {
  const parents = new Map<string, string | null>();
  for (const page of pages.values()) {
    parents.set(page.id, page.parentId !== null && pages.has(page.parentId) ? page.parentId : null);
  }
  const ids = [...pages.keys()].sort(compareKeys);
  for (const start of ids) {
    // Walk up; if we come back to a page already on this path, we found a cycle.
    const path: string[] = [];
    const onPath = new Set<string>();
    let current: string | null = start;
    while (current !== null && !onPath.has(current)) {
      path.push(current);
      onPath.add(current);
      current = parents.get(current) ?? null;
    }
    if (current !== null) {
      const cycle = path.slice(path.indexOf(current));
      const breaker = cycle.sort(compareKeys)[0];
      if (breaker !== undefined) parents.set(breaker, null);
    }
  }
  return parents;
}

function sortSiblings(nodes: TreeNode[]): TreeNode[] {
  nodes.sort(
    (a, b) => compareKeys(a.page.sortKey, b.page.sortKey) || compareKeys(a.page.id, b.page.id),
  );
  return nodes;
}

/** Pages that belong to the tree: everything but templates. */
function treePages(doc: Y.Doc): Map<string, PageRecord> {
  const pages = allPages(doc);
  for (const [id, page] of pages) if (page.template) pages.delete(id);
  return pages;
}

/**
 * The visible tree: trashed pages and everything below them are left out, and so are templates and,
 * unless asked for, archived pages with everything below them (NAV-27). A page below a template
 * (only possible through concurrent edits) counts as having no parent, so it stays visible.
 */
export function buildTree(doc: Y.Doc, options: { archived?: boolean } = {}): TreeNode[] {
  const pages = treePages(doc);
  const parents = effectiveParents(pages);
  const nodes = new Map<string, TreeNode>();
  for (const page of pages.values()) nodes.set(page.id, { page, children: [] });
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parentId = parents.get(node.page.id) ?? null;
    const parent = parentId === null ? undefined : nodes.get(parentId);
    (parent ? parent.children : roots).push(node);
  }
  const prune = (list: TreeNode[]): TreeNode[] =>
    sortSiblings(list.filter((node) => node.page.trashedAt === null)).map((node) => ({
      page: node.page,
      children: prune(node.children),
    }));
  const alive = prune(roots);
  return options.archived === true ? alive : withoutArchived(alive);
}

/** The tree without the archived pages and everything below them (NAV-27). */
export function withoutArchived(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes
    .filter((node) => !isArchived(node.page))
    .map((node) => ({ page: node.page, children: withoutArchived(node.children) }));
}

/** Finds a node anywhere in the visible tree. */
export function findNode(roots: readonly TreeNode[], id: string): TreeNode | null {
  for (const node of roots) {
    if (node.page.id === id) return node;
    const found = findNode(node.children, id);
    if (found) return found;
  }
  return null;
}

/** Finds a page anywhere in the visible tree. */
export function findPage(roots: readonly TreeNode[], id: string | null): PageRecord | null {
  return id === null ? null : (findNode(roots, id)?.page ?? null);
}

/** Parent and position among the visible siblings of a page in the tree, or null. */
export function findPosition(
  roots: readonly TreeNode[],
  id: string,
  parentId: string | null = null,
): { parentId: string | null; index: number } | null {
  for (const [index, node] of roots.entries()) {
    if (node.page.id === id) return { parentId, index };
    const found = findPosition(node.children, id, node.page.id);
    if (found) return found;
  }
  return null;
}

/**
 * Every page in the archive → the archived page it lies there with: itself, or the highest archived
 * page above it, the one the archive lists. Give it the tree with the archived pages
 * (`buildTree(doc, { archived: true })`).
 */
export function archiveOwners(roots: readonly TreeNode[]): Map<string, string> {
  const owners = new Map<string, string>();
  const visit = (node: TreeNode, owner: string | null) => {
    const own = owner ?? (isArchived(node.page) ? node.page.id : null);
    if (own !== null) owners.set(node.page.id, own);
    for (const child of node.children) visit(child, own);
  };
  for (const node of roots) visit(node, null);
  return owners;
}

/**
 * The pages the archive lists: archived themselves and not lying in the archive with a page above
 * them, the latest first. Give it the tree with the archived pages.
 */
export function archivedPages(roots: readonly TreeNode[]): PageRecord[] {
  const found: PageRecord[] = [];
  const visit = (nodes: readonly TreeNode[]) => {
    for (const node of nodes) {
      if (isArchived(node.page)) found.push(node.page);
      else visit(node.children);
    }
  };
  visit(roots);
  return found.sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0) || compareKeys(a.id, b.id));
}

/** Pages that were moved to the trash themselves (their subpages travel with them), newest first. */
export function trashedPages(doc: Y.Doc): PageRecord[] {
  return [...allPages(doc).values()]
    .filter((page) => page.trashedAt !== null)
    .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
}

function siblingKeys(doc: Y.Doc, parentId: string | null, excludeId?: string): string[] {
  const pages = treePages(doc);
  const parents = effectiveParents(pages);
  // Positions count the siblings the tree shows, as where a page is dropped does.
  return [...pages.values()]
    .filter((page) => page.id !== excludeId && (parents.get(page.id) ?? null) === parentId)
    .filter((page) => page.trashedAt === null && !isArchived(page))
    .map((page) => page.sortKey)
    .sort(compareKeys);
}

/** Sort key for position `index` among the visible siblings (index past the end = append). */
function keyAt(doc: Y.Doc, parentId: string | null, index: number, excludeId?: string): string {
  const keys = siblingKeys(doc, parentId, excludeId);
  const clamped = Math.max(0, Math.min(index, keys.length));
  const before = keys[clamped - 1] ?? null;
  const after = keys[clamped] ?? null;
  // Equal neighbours can arise from concurrent inserts; insert after both then.
  if (before !== null && after !== null && before >= after) return generateKeyBetween(after, null);
  return generateKeyBetween(before, after);
}

export interface NewPage {
  id: string;
  parentId: string | null;
  /** Position among siblings; omitted = at the end. */
  index?: number;
  /**
   * The sort key itself, instead of a position: for pages placed below a page made in the same
   * step, whose order is known (a duplicate's subpages, NAV-14).
   */
  sortKey?: string;
  title?: string;
  kind?: PageKind;
  /** Makes it an area (only at the top of the tree). */
  area?: Area;
  /** Makes it the daily note of this day, "YYYY-MM-DD". */
  dailyNote?: string;
  /** Marks it as made by a schedule for a day (TPL-04). */
  scheduled?: string;
  /** Marks it as the page an import landed below (IO-10): from there the import can be undone. */
  importRoot?: boolean;
  now: number;
}

/** Throws unless `parentId` is null or a page of the tree (templates have no subpages). */
function checkParent(doc: Y.Doc, parentId: string | null): void {
  if (parentId === null) return;
  const entry = pagesMap(doc).get(parentId);
  if (!entry) throw new Error(`parent ${parentId} does not exist`);
  if (entry.get("template") === true) throw new Error("a template cannot have subpages");
}

export function createPage(doc: Y.Doc, page: NewPage): void {
  checkParent(doc, page.parentId);
  doc.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set("parentId", page.parentId);
    entry.set(
      "sortKey",
      page.sortKey ?? keyAt(doc, page.parentId, page.index ?? Number.MAX_SAFE_INTEGER),
    );
    entry.set("title", page.title ?? "");
    entry.set("icon", null);
    entry.set("kind", page.kind ?? "flow");
    entry.set("createdAt", page.now);
    entry.set("updatedAt", page.now);
    entry.set("trashedAt", null);
    if (page.area && page.parentId === null) {
      entry.set("areaColor", page.area.color);
      entry.set("areaSymbol", page.area.symbol);
    }
    if (page.dailyNote && DAY.test(page.dailyNote)) entry.set("dailyNote", page.dailyNote);
    if (page.scheduled) entry.set("scheduled", page.scheduled);
    if (page.importRoot) entry.set("importRoot", true);
    pagesMap(doc).set(page.id, entry);
  });
}

function entryOf(doc: Y.Doc, id: string): Y.Map<unknown> {
  const entry = pagesMap(doc).get(id);
  if (!entry) throw new Error(`page ${id} does not exist`);
  return entry;
}

export function renamePage(doc: Y.Doc, id: string, title: string, now: number): void {
  const entry = entryOf(doc, id);
  doc.transact(() => {
    entry.set("title", title);
    entry.set("updatedAt", now);
  });
}

export function setIcon(doc: Y.Doc, id: string, icon: string | null, now: number): void {
  const entry = entryOf(doc, id);
  doc.transact(() => {
    entry.set("icon", icon);
    entry.set("updatedAt", now);
  });
}

/**
 * Protects a page against changes of its content and title, or lifts the protection (ED-40). Like
 * a favourite, this is no change of the page: it keeps its place among the recently changed ones.
 */
export function setReadOnly(doc: Y.Doc, id: string, readOnly: boolean): void {
  const entry = entryOf(doc, id);
  if (readOnly) entry.set("readOnly", true);
  else entry.delete("readOnly");
}

/**
 * Moves a page with its subpages to the archive (NAV-27), or brings it back to its old place. Like
 * a favourite, this is no change of the page itself. Templates are not in the tree.
 */
export function setArchived(doc: Y.Doc, id: string, archivedAt: number | null): void {
  const entry = entryOf(doc, id);
  if (entry.get("template") === true) throw new Error("a template has no place in the tree");
  if (archivedAt === null) entry.delete("archivedAt");
  else entry.set("archivedAt", archivedAt);
}

/** Gives a page a cover, moves the part shown, or (`null`) takes the cover away (ED-35). */
export function setCover(doc: Y.Doc, id: string, cover: PageCover | null, now: number): void {
  if (cover && !COVER_URL.test(cover.url)) throw new Error("a cover is a stored picture");
  const entry = entryOf(doc, id);
  doc.transact(() => {
    if (cover) {
      entry.set("cover", cover.url);
      entry.set("coverY", clampCoverY(cover.y));
    } else {
      entry.delete("cover");
      entry.delete("coverY");
    }
    entry.set("updatedAt", now);
  });
}

/** Makes a page at the top of the tree an area, changes it, or (`null`) makes it a plain page again. */
export function setArea(doc: Y.Doc, id: string, area: Area | null, now: number): void {
  const entry = entryOf(doc, id);
  doc.transact(() => {
    if (area) {
      entry.set("areaColor", area.color);
      entry.set("areaSymbol", area.symbol);
    } else {
      entry.delete("areaColor");
      entry.delete("areaSymbol");
    }
    entry.set("updatedAt", now);
  });
}

/** True if `candidate` is `id` itself or lies below it. */
export function isSelfOrDescendant(doc: Y.Doc, id: string, candidate: string | null): boolean {
  const parents = effectiveParents(allPages(doc));
  let current = candidate;
  while (current !== null) {
    if (current === id) return true;
    current = parents.get(current) ?? null;
  }
  return false;
}

/** Moves a page under `parentId` at position `index` (NAV-12). Moving into itself is refused. */
export function movePage(
  doc: Y.Doc,
  id: string,
  parentId: string | null,
  index: number,
  now: number,
): void {
  const entry = entryOf(doc, id);
  if (entry.get("template") === true) throw new Error("a template has no place in the tree");
  checkParent(doc, parentId);
  if (isSelfOrDescendant(doc, id, parentId)) {
    throw new Error("a page cannot be moved into itself or one of its subpages");
  }
  doc.transact(() => {
    entry.set("parentId", parentId);
    entry.set("sortKey", keyAt(doc, parentId, index, id));
    entry.set("updatedAt", now);
  });
}

/** Moves a page with all its subpages to the trash (NAV-15, OFF-04). Nothing is deleted. */
export function trashPage(doc: Y.Doc, id: string, now: number): void {
  const entry = entryOf(doc, id);
  doc.transact(() => {
    entry.set("trashedAt", now);
    entry.set("updatedAt", now);
  });
}

/** Brings a page back to its old place; if that place is gone or trashed, to the top level. */
export function restorePage(doc: Y.Doc, id: string, now: number): void {
  const entry = entryOf(doc, id);
  if (entry.get("template") === true) {
    // A template goes back to the templates; it has no place in the tree.
    doc.transact(() => {
      entry.set("trashedAt", null);
      entry.set("updatedAt", now);
    });
    return;
  }
  const pages = allPages(doc);
  const parents = effectiveParents(pages);
  let parentId = parents.get(id) ?? null;
  for (let current = parentId; current !== null; current = parents.get(current) ?? null) {
    if (pages.get(current)?.trashedAt !== null) {
      parentId = null;
      break;
    }
  }
  doc.transact(() => {
    entry.set("trashedAt", null);
    entry.set("parentId", parentId);
    if (parentId === null) entry.set("sortKey", keyAt(doc, null, Number.MAX_SAFE_INTEGER, id));
    entry.set("updatedAt", now);
  });
}

/** Ids of a page and everything below it. */
export function subtreeIds(doc: Y.Doc, id: string): string[] {
  const pages = allPages(doc);
  // A template has no subpages: a page below one is shown at the top, and must not go with it.
  if (pages.get(id)?.template) return [id];
  const parents = effectiveParents(pages);
  const result = [id];
  for (let index = 0; index < result.length; index++) {
    for (const [child, parent] of parents) {
      if (parent === result[index]) result.push(child);
    }
  }
  return result;
}

/**
 * Removes a trashed page and its subpages from the tree for good. Only call after an explicit
 * confirmation in the UI (docs/DEVELOPMENT.md). Their content documents are cleaned up separately.
 */
export function deletePermanently(doc: Y.Doc, id: string): string[] {
  if (read(id, entryOf(doc, id)).trashedAt === null) {
    throw new Error("only pages in the trash can be deleted permanently");
  }
  const ids = subtreeIds(doc, id);
  doc.transact(() => {
    for (const pageId of ids) pagesMap(doc).delete(pageId);
  });
  return ids;
}

export interface NewTemplate {
  id: string;
  title: string;
  icon: string | null;
  /** The cover of the page it was saved from (ED-35); new pages get it too. */
  cover?: PageCover | null;
  kind: "flow" | "canvas";
  now: number;
}

/** Adds a template (D-108); its content document must already hold its content. */
export function createTemplate(doc: Y.Doc, template: NewTemplate): void {
  doc.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set("template", true);
    entry.set("parentId", null);
    // Templates are listed by title; the key only keeps the entry like every other page.
    entry.set("sortKey", "a0");
    entry.set("title", template.title);
    entry.set("icon", template.icon);
    entry.set("kind", template.kind);
    entry.set("createdAt", template.now);
    entry.set("updatedAt", template.now);
    entry.set("trashedAt", null);
    if (template.cover && COVER_URL.test(template.cover.url)) {
      entry.set("cover", template.cover.url);
      entry.set("coverY", clampCoverY(template.cover.y));
    }
    pagesMap(doc).set(template.id, entry);
  });
}

/** The templates not in the trash, oldest first. */
export function templatePages(doc: Y.Doc): PageRecord[] {
  return [...allPages(doc).values()]
    .filter((page) => page.template && page.trashedAt === null)
    .sort((a, b) => a.createdAt - b.createdAt || compareKeys(a.id, b.id));
}
