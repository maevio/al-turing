// Duplicating a page (NAV-14, D-133): a copy right below the original, alone or with its subpages.
// Every page of the copy gets its document first, so that references between them can point to the
// copies (copy.ts); the copies enter the tree only once all of their content is stored – together,
// as one step to undo, so a failure never leaves half a copy behind. A collection comes along with
// its records and record templates, which the core copies before the schema (docs/DATABASES.md).
import { generateKeyBetween } from "fractional-indexing";
import type * as Y from "yjs";
import type { CopiedRecord } from "../../core/ipc";
import { copyCollection } from "../collections/copyCollection";
import { copyCanvas, copyPage, type Retarget } from "../templates/copy";
import { copyPageTags } from "./tags";
import {
  buildTree,
  createPage,
  findNode,
  findPosition,
  type NewPage,
  type PageKind,
  type PageRecord,
  setCover,
  setIcon,
  type TreeNode,
} from "./tree";

/** What a duplicate copies: the page, then (if asked) its subpages, each before its own subpages. */
export interface DuplicatePlan {
  rootId: string;
  /** `parentId`: the page of the plan this one is below; null for the page duplicated. */
  pages: { page: PageRecord; parentId: string | null }[];
}

/** How the copy reaches the documents; the workspace provider passes its own. */
export interface CopyStore {
  /** A new, empty document for a page of this kind; resolves with its id. */
  createDoc: (kind: PageKind) => Promise<string>;
  /** Lends `write` the document `sourceId` and the new one `id`; resolves once that is stored. */
  fill: (
    sourceId: string,
    id: string,
    write: (source: Y.Doc, content: Y.Doc) => void,
  ) => Promise<void>;
  /**
   * Copies the records and templates of the collection `sourceId`, except those in the trash, into
   * the new collection `id` (symbols and values, in one step); resolves with which became which.
   */
  copyRecords: (sourceId: string, id: string) => Promise<CopiedRecord[]>;
}

/** Whether a page can be duplicated; with its subpages: whether it has any. */
export function canDuplicate(node: TreeNode, withSubpages: boolean): boolean {
  return !withSubpages || node.children.length > 0;
}

/** The pages a duplicate of `id` copies, from the visible tree; null if it cannot be duplicated. */
export function planDuplicate(
  roots: readonly TreeNode[],
  id: string,
  withSubpages: boolean,
): DuplicatePlan | null {
  const node = findNode(roots, id);
  if (!node || !canDuplicate(node, withSubpages)) return null;
  const pages: DuplicatePlan["pages"] = [];
  const visit = (current: TreeNode, parentId: string | null) => {
    pages.push({ page: current.page, parentId });
    if (withSubpages) for (const child of current.children) visit(child, current.page.id);
  };
  visit(node, null);
  return { rootId: id, pages };
}

/**
 * Makes a document for every page of the plan and copies the records of its collections, then
 * copies each page's content into its document (a collection's schema and views, then the blocks of
 * its records), one after the other, each stored before the next. Resolves with the ids of the
 * copies of the pages.
 */
export async function copyContents(
  plan: DuplicatePlan,
  store: CopyStore,
  workspaceId: string | null,
): Promise<Map<string, string>> {
  const copies: { page: PageRecord; id: string; records: CopiedRecord[] }[] = [];
  for (const { page } of plan.pages) {
    const id = await store.createDoc(page.kind);
    const records = page.kind === "database" ? await store.copyRecords(page.id, id) : [];
    copies.push({ page, id, records });
  }
  const ids = new Map(copies.map(({ page, id }) => [page.id, id]));
  // Records are pages too: a link to one of them points to its copy, like a link to a page.
  const records = new Map(
    copies.flatMap((copy) => copy.records.map(({ sourceId, id }) => [sourceId, id] as const)),
  );
  const retarget: Retarget = {
    pages: new Map([...ids, ...records]),
    workspaceId,
    blocks: new Map(),
  };
  const copyBlocks = (source: Y.Doc, content: Y.Doc) =>
    copyPage(source, content, undefined, retarget);
  for (const copy of copies) {
    const { page, id } = copy;
    if (page.kind === "database") {
      await store.fill(page.id, id, (source, content) =>
        copyCollection(source, content, records, { source: page.id, copy: id }),
      );
      for (const record of copy.records) {
        if (record.hasBlocks) await store.fill(record.sourceId, record.id, copyBlocks);
      }
    } else if (page.kind === "canvas") {
      await store.fill(page.id, id, (source, content) =>
        copyCanvas(source, content, undefined, retarget),
      );
    } else {
      await store.fill(page.id, id, copyBlocks);
    }
  }
  return ids;
}

/**
 * Puts the copies into the tree in one transaction – the copy of the page right after it, titled
 * `title`, its subpages below it in their order – and returns the copy's id. `ids` holds the copy
 * of every page of the plan. Everything is checked before the first change.
 */
export function insertCopies(
  doc: Y.Doc,
  plan: DuplicatePlan,
  ids: ReadonlyMap<string, string>,
  title: string,
  now: number,
): string {
  // Where the page stands now: the user may have moved it while its content was copied.
  const position = findPosition(buildTree(doc), plan.rootId);
  const copyId = ids.get(plan.rootId);
  if (!position || !copyId) throw new Error("the page is no longer in the tree");
  const place = { parentId: position.parentId, index: position.index + 1 };
  // Sort key of the last subpage placed below each copy: they keep the order of the originals.
  const lastKeys = new Map<string, string>();
  const entries = plan.pages.map(({ page, parentId }): { page: NewPage; source: PageRecord } => {
    const id = ids.get(page.id);
    const parent = parentId === null ? undefined : ids.get(parentId);
    if (!id || (parentId !== null && !parent)) throw new Error(`no copy of page ${page.id}`);
    const common = { id, kind: page.kind, now };
    if (!parent) {
      const area = page.area ?? undefined;
      return { page: { ...common, ...place, title, area }, source: page };
    }
    const sortKey = generateKeyBetween(lastKeys.get(parent) ?? null, null);
    lastKeys.set(parent, sortKey);
    return { page: { ...common, parentId: parent, sortKey, title: page.title }, source: page };
  });
  doc.transact(() => {
    for (const { page, source } of entries) {
      createPage(doc, page);
      if (source.icon) setIcon(doc, page.id, source.icon, now);
      if (source.cover) setCover(doc, page.id, source.cover, now);
    }
    // The copies carry the tags of their originals (D-144).
    copyPageTags(doc, ids, now);
  });
  return copyId;
}
