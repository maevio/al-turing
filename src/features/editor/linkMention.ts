// Turns a mention of a page's title into a page link (NAV-16, "Link" under the backlinks).
// Works on the stored document, so the page with the mention need not be open; an open editor of it
// takes the change over like any other. In the editor's structure a block's text is a row of
// Y.XmlText pieces and inline elements; a page link is the element `pageRef` with the target's id
// (PageRef.tsx, read by the core in crdt_text.rs).
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";

const PAGE_LINK = "pageRef";
const PAGE_LINK_TARGET = "pageId";

interface Insert {
  insert: unknown;
  attributes?: Record<string, unknown>;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The first text piece naming `title` as whole words (case ignored), and where. */
function findMention(
  node: Y.XmlFragment | Y.XmlElement,
  pattern: RegExp,
): { text: Y.XmlText; start: number; end: number } | null {
  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText) {
      const plain = (child.toDelta() as Insert[])
        .map((part) => (typeof part.insert === "string" ? part.insert : ""))
        .join("");
      const match = pattern.exec(plain);
      if (match) return { text: child, start: match.index, end: match.index + match[0].length };
    } else if (child instanceof Y.XmlElement && child.nodeName !== PAGE_LINK) {
      const found = findMention(child, pattern);
      if (found) return found;
    }
  }
  return null;
}

/** The formatted pieces of `delta` from character `from` on. */
function tail(delta: Insert[], from: number): Insert[] {
  const rest: Insert[] = [];
  let at = 0;
  for (const part of delta) {
    const text = typeof part.insert === "string" ? part.insert : "";
    const cut = Math.max(0, from - at);
    if (cut < text.length) {
      rest.push({ ...part, insert: text.slice(cut) });
    }
    at += text.length;
  }
  return rest;
}

/**
 * Replaces the first mention of `title` in the page with a link to `targetId`; what follows keeps
 * its formatting. Returns false if no mention was found as typed (e.g. only in another spelling,
 * which the search also counts as a mention).
 */
export function linkFirstMention(doc: Y.Doc, title: string, targetId: string): boolean {
  const words = title.trim();
  if (!words) return false;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(words)}(?![\\p{L}\\p{N}])`, "iu");
  const found = findMention(doc.getXmlFragment(CONTENT_FRAGMENT), pattern);
  const parent = found?.text.parent;
  if (!found || !(parent instanceof Y.XmlElement)) return false;
  const { text, start, end } = found;
  doc.transact(() => {
    const rest = tail(text.toDelta() as Insert[], end);
    const index = parent.toArray().indexOf(text);
    text.delete(start, text.length - start);
    const link = new Y.XmlElement(PAGE_LINK);
    link.setAttribute(PAGE_LINK_TARGET, targetId);
    const after: (Y.XmlElement | Y.XmlText)[] = [link];
    const following = rest.length > 0 ? new Y.XmlText() : null;
    if (following) after.push(following);
    // An empty piece before the link would stay behind as nothing.
    if (start === 0) {
      parent.delete(index, 1);
      parent.insert(index, after);
    } else {
      parent.insert(index + 1, after);
    }
    following?.applyDelta(rest);
  });
  return true;
}
