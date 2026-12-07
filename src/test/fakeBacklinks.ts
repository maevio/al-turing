// Backlinks for web mode (fake backend): the rules of the Rust core (backlinks.rs) in simple form –
// the blocks linking to a page with their text, mentions of its title without a link, pages in the
// trash left out.
import * as Y from "yjs";
import {
  type Backlink,
  type Backlinks,
  LINK_MARK,
  type Mention,
  type RecordRow,
} from "../core/ipc";
import { CONTENT_FRAGMENT } from "../core/ydoc/pageFormat";
import { docOf, fold, placesOf, plainText, ranges } from "./fakeSearch";

const MENTIONS = 20;

/** Every page link in a fragment with its block and that block's text line (links marked). */
function linkPlaces(node: Y.XmlFragment | Y.XmlElement, block = "") {
  const found: { target: string; block: string; context: string }[] = [];
  let context = "";
  const targets: string[] = [];
  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText) {
      for (const part of child.toDelta() as { insert?: unknown }[]) {
        if (typeof part.insert === "string") context += part.insert;
      }
    } else if (child instanceof Y.XmlElement && child.nodeName === "pageRef") {
      const target = String(child.getAttribute("pageId") ?? "");
      context += `${LINK_MARK}${target}${LINK_MARK}`;
      targets.push(target);
    } else if (child instanceof Y.XmlElement) {
      const id =
        child.nodeName === "blockContainer" ? String(child.getAttribute("id") ?? block) : block;
      found.push(...linkPlaces(child, id));
    }
  }
  for (const target of new Set(targets)) found.push({ target, block, context: context.trim() });
  return found;
}

const tokens = (text: string) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Whether the words of `phrase` occur one after another in `words`. */
function containsPhrase(words: string[], phrase: string[]): boolean {
  return words.some((_, at) => phrase.every((word, offset) => words[at + offset] === word));
}

export function fakeBacklinks(
  documents: Map<string, Uint8Array[]>,
  treeDocId: string,
  pageId: string,
  records: RecordRow[] = [],
): Backlinks {
  const places = placesOf(documents, treeDocId, records);
  const links: Backlink[] = [];
  const linking = new Set<string>();
  const bodies = new Map<string, string>();
  for (const id of places.ids) {
    if (id === pageId) continue;
    const fragment = docOf(documents.get(id) ?? []).getXmlFragment(CONTENT_FRAGMENT);
    bodies.set(id, plainText(fragment));
    const place = places.of(id);
    for (const { target, block, context } of linkPlaces(fragment)) {
      if (target !== pageId) continue;
      linking.add(id);
      if (place) {
        links.push({ pageId: id, title: place.title, path: place.path, blockId: block, context });
      }
    }
  }
  const order = (link: Backlink) => [...link.path, link.title, link.pageId].join("\u0000");
  links.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));

  const title = places.of(pageId)?.title ?? "";
  const phrase = tokens(title);
  const mentions: Mention[] = [];
  if (phrase.join("").length >= 3) {
    for (const [id, body] of bodies) {
      const place = places.of(id);
      if (!place || linking.has(id) || !containsPhrase(tokens(body), phrase)) continue;
      const excerpt = body.replace(/\n/g, " ").slice(0, 160);
      mentions.push({
        pageId: id,
        title: place.title,
        path: place.path,
        excerpt,
        excerptHighlights: ranges(excerpt, phrase),
      });
      if (mentions.length === MENTIONS) break;
    }
  }
  return { title, links, mentions };
}
