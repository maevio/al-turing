// Restoring single blocks of a version (OFF-03, D-62). A block that still exists gets its old
// content back; a removed block is put back where it stood, after the nearest earlier block that
// still exists. Block ids never repeat: children that live on elsewhere are not copied again.
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc";
import { CONTAINER, childGroup, contentOf, GROUP } from "./compare";

interface Place {
  container: Y.XmlElement;
  /** The group that holds the container. */
  group: Y.XmlElement;
  parent: Y.XmlElement | null;
}

const isContainer = (node: unknown): node is Y.XmlElement =>
  node instanceof Y.XmlElement && node.nodeName === CONTAINER;

const idOf = (container: Y.XmlElement) => String(container.getAttribute("id") ?? "");

function rootGroup(fragment: Y.XmlFragment): Y.XmlElement | undefined {
  return fragment
    .toArray()
    .find((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName === GROUP);
}

function places(fragment: Y.XmlFragment): Map<string, Place> {
  const found = new Map<string, Place>();
  const visit = (group: Y.XmlElement, parent: Y.XmlElement | null) => {
    for (const container of group.toArray().filter(isContainer)) {
      found.set(idOf(container), { container, group, parent });
      const children = childGroup(container);
      if (children) visit(children, container);
    }
  };
  const root = rootGroup(fragment);
  if (root) visit(root, null);
  return found;
}

/** A copy of a container and its children, leaving out blocks the page still has. */
function copyWithout(container: Y.XmlElement, present: ReadonlyMap<string, Place>): Y.XmlElement {
  const copy = new Y.XmlElement(CONTAINER);
  for (const [key, value] of Object.entries(container.getAttributes())) {
    if (value !== undefined) copy.setAttribute(key, value);
  }
  const parts: Y.XmlElement[] = [];
  const content = contentOf(container);
  if (content) parts.push(content.clone());
  const children = (childGroup(container)?.toArray() ?? [])
    .filter(isContainer)
    .filter((child) => !present.has(idOf(child)))
    .map((child) => copyWithout(child, present));
  // An empty group is not a valid block structure.
  if (children.length > 0) {
    const group = new Y.XmlElement(GROUP);
    group.insert(0, children);
    parts.push(group);
  }
  copy.insert(0, parts);
  return copy;
}

/** Where a removed block goes back to in the current page. */
function slotFor(
  source: Place,
  old: ReadonlyMap<string, Place>,
  now: ReadonlyMap<string, Place>,
  fragment: Y.XmlFragment,
): { group: Y.XmlElement; index: number } {
  let group: Y.XmlElement;
  if (source.parent === null) {
    group = rootGroup(fragment) ?? insertGroup(fragment, 0);
  } else {
    const parent = now.get(idOf(source.parent));
    if (!parent) {
      // The parent is gone too: the block takes the place the parent would get.
      const parentSource = old.get(idOf(source.parent));
      if (!parentSource) throw new Error("the version has an inconsistent block structure");
      return slotFor(parentSource, old, now, fragment);
    }
    group = childGroup(parent.container) ?? insertGroup(parent.container, parent.container.length);
  }
  const siblings = source.group.toArray().filter(isContainer);
  for (let k = siblings.indexOf(source.container) - 1; k >= 0; k--) {
    const sibling = now.get(idOf(siblings[k] as Y.XmlElement));
    if (sibling && sibling.group === group) {
      return { group, index: group.toArray().indexOf(sibling.container) + 1 };
    }
  }
  return { group, index: 0 };
}

function insertGroup(parent: Y.XmlFragment | Y.XmlElement, index: number): Y.XmlElement {
  const group = new Y.XmlElement(GROUP);
  parent.insert(index, [group]);
  return group;
}

/** Puts one block of a version back into the page, as one change of the page document. */
export function restoreBlock(doc: Y.Doc, versionState: Uint8Array, blockId: string): void {
  const version = new Y.Doc();
  Y.applyUpdate(version, versionState);
  try {
    const old = places(version.getXmlFragment(CONTENT_FRAGMENT));
    const source = old.get(blockId);
    const content = source && contentOf(source.container);
    if (!source || !content) throw new Error("the block is not part of this version");
    const fragment = doc.getXmlFragment(CONTENT_FRAGMENT);
    const now = places(fragment);
    doc.transact(() => {
      const existing = now.get(blockId);
      if (existing) {
        const current = contentOf(existing.container);
        const index = current ? existing.container.toArray().indexOf(current) : 0;
        if (current) existing.container.delete(index, 1);
        existing.container.insert(index, [content.clone()]);
        return;
      }
      const { group, index } = slotFor(source, old, now, fragment);
      group.insert(index, [copyWithout(source.container, now)]);
    });
  } finally {
    version.destroy();
  }
}
