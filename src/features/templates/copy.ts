// Copies the content of a template into a new page and back (D-108, docs/TEMPLATES.md §4), and of a
// page into its duplicate (NAV-14, D-133), at the level of the Yjs documents: no editor is needed,
// and every kind of block comes along unchanged. Each block gets a new id, so links to paragraphs
// and markers never confuse two pages; texts can be changed on the way (placeholders, TPL-03).
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import { copyBackground } from "../canvas/canvasBackground";
import { type CanvasElement, readElements, writeElement } from "../canvas/canvasDoc";
import { containerFragment } from "../canvas/containerContent";
import { buildLink, parseLink } from "../links/deepLink";
import { assignedMap } from "../markers/markers";

const BLOCK = "blockContainer";
const PAGE_REF = "pageRef";

/** Changes a piece of text on its way into the copy; identity by default. */
export type TextChange = (text: string) => string;

const unchanged: TextChange = (text) => text;

/**
 * Pages copied together (NAV-14): what refers to one of them – a page link, or a link of this app
 * to the page or one of its blocks – refers to its copy instead. One for all pages of a copy.
 */
export interface Retarget {
  /** Old page id → id of its copy. */
  pages: ReadonlyMap<string, string>;
  /** The open workspace; links into another one stay as they are. */
  workspaceId: string | null;
  /** Old block id → new block id, across all pages of the copy: a link may come before its block. */
  blocks: Map<string, string>;
}

interface Copying {
  change: TextChange;
  /** Old block id → new block id, of this page. */
  ids: Map<string, string>;
  retarget?: Retarget;
}

/** The new id of a block, the same one wherever the copy meets the old id. */
function blockIdFor(retarget: Retarget, old: string): string {
  const known = retarget.blocks.get(old);
  if (known) return known;
  const id = crypto.randomUUID();
  retarget.blocks.set(old, id);
  return id;
}

/** A link of this app to a page of the copy (or one of its blocks), pointed at the copy instead. */
export function retargetLink(href: string, retarget: Retarget): string {
  const target = parseLink(href);
  const pageId = target ? retarget.pages.get(target.pageId) : undefined;
  if (!target || !pageId || target.workspaceId !== retarget.workspaceId) return href;
  const blockId = target.blockId === null ? null : blockIdFor(retarget, target.blockId);
  return buildLink({ workspaceId: target.workspaceId, pageId, blockId });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** The marks of a piece of text, its link retargeted. */
function retargetMarks(
  marks: Record<string, unknown>,
  retarget: Retarget,
): Record<string, unknown> {
  const link = marks.link;
  if (!isRecord(link) || typeof link.href !== "string") return marks;
  const href = retargetLink(link.href, retarget);
  return href === link.href ? marks : { ...marks, link: { ...link, href } };
}

function copyText(text: Y.XmlText, copying: Copying): Y.XmlText {
  const { retarget } = copying;
  const ops = text.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[];
  const delta = ops.map((op) => ({
    ...op,
    insert:
      typeof op.insert === "string"
        ? copying.change(op.insert)
        : op.insert instanceof Y.AbstractType
          ? op.insert.clone()
          : op.insert,
    ...(op.attributes && retarget ? { attributes: retargetMarks(op.attributes, retarget) } : {}),
  }));
  const copy = new Y.XmlText();
  copy.applyDelta(delta);
  return copy;
}

function newBlockId(copying: Copying, old: string): string {
  const id = copying.retarget ? blockIdFor(copying.retarget, old) : crypto.randomUUID();
  copying.ids.set(old, id);
  return id;
}

function copyElement(element: Y.XmlElement, copying: Copying): Y.XmlElement {
  const copy = new Y.XmlElement(element.nodeName);
  for (const [key, value] of Object.entries(element.getAttributes())) {
    const pageId =
      element.nodeName === PAGE_REF && key === "pageId" && typeof value === "string"
        ? copying.retarget?.pages.get(value)
        : undefined;
    if (element.nodeName === BLOCK && key === "id" && typeof value === "string") {
      copy.setAttribute(key, newBlockId(copying, value));
    } else if (pageId) {
      copy.setAttribute(key, pageId);
    } else {
      // Attributes may hold other values than text (yjs allows any); they are copied as they are.
      copy.setAttribute(key, value as string);
    }
  }
  copy.insert(0, copyNodes(element.toArray(), copying));
  return copy;
}

function copyNodes(nodes: readonly unknown[], copying: Copying): (Y.XmlElement | Y.XmlText)[] {
  return nodes.flatMap((node): (Y.XmlElement | Y.XmlText)[] => {
    if (node instanceof Y.XmlText) return [copyText(node, copying)];
    if (node instanceof Y.XmlElement) return [copyElement(node, copying)];
    return [];
  });
}

/** Appends copies of `from`'s nodes to `to`; records the new block ids. */
function copyFragment(from: Y.XmlFragment, to: Y.XmlFragment, copying: Copying): void {
  const copies = copyNodes(from.toArray(), copying);
  if (copies.length > 0) to.insert(to.length, copies);
}

/** Gives the copied blocks the markers of their originals (M14-6), as they are. */
function copyMarkers(from: Y.Doc, to: Y.Doc, ids: Map<string, string>): void {
  const source = assignedMap(from);
  const target = assignedMap(to);
  for (const [oldId, newId] of ids) {
    const markers = source.get(oldId);
    if (!markers || markers.size === 0) continue;
    const copy = new Y.Map<number | null>();
    for (const [markerId, doneAt] of markers) copy.set(markerId, doneAt);
    target.set(newId, copy);
  }
}

/** Copies the blocks of a page (and their markers) into an empty page. */
export function copyPage(
  from: Y.Doc,
  to: Y.Doc,
  change: TextChange = unchanged,
  retarget?: Retarget,
): void {
  const copying: Copying = { change, ids: new Map(), retarget };
  to.transact(() => {
    copyFragment(
      from.getXmlFragment(CONTENT_FRAGMENT),
      to.getXmlFragment(CONTENT_FRAGMENT),
      copying,
    );
    copyMarkers(from, to, copying.ids);
  });
}

/**
 * Copies the elements of a canvas into an empty canvas. Element ids stay: they only need to be
 * unique within one canvas, and elements refer to each other by them (groups, arrows, containers).
 * The blocks of text containers get new ids, like those of a page; the background comes along (D-110).
 */
export function copyCanvas(
  from: Y.Doc,
  to: Y.Doc,
  change: TextChange = unchanged,
  retarget?: Retarget,
): void {
  const copying: Copying = { change, ids: new Map(), retarget };
  const elements = readElements(from).filter((element) => !element.isDeleted);
  to.transact(() => {
    for (const element of elements) {
      writeElement(to, retarget ? retargetElement(element, retarget) : element);
      const blocks = containerFragment(from, element.id);
      if (blocks.length > 0) copyFragment(blocks, containerFragment(to, element.id), copying);
    }
    copyBackground(from, to);
  });
}

/** An element whose link (a canvas shape can carry one) is retargeted. */
function retargetElement(element: CanvasElement, retarget: Retarget): CanvasElement {
  const link: unknown = (element as { link?: unknown }).link;
  if (typeof link !== "string") return element;
  const href = retargetLink(link, retarget);
  if (href === link) return element;
  const copy: CanvasElement & { link: string } = { ...element, link: href };
  return copy;
}
