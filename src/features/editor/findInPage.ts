// Finds where search words occur in the page – for opening a page at a search hit (SR-01) and for
// the search in the page (SR-02) – compared like the search does: case, accents and umlaut
// spellings do not matter.
import type { Node as PMNode } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import { foldWithPositions } from "../search/fold";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;

/** Document range of the first word that starts with one of the (folded) words, or null. */
export function firstOccurrence(
  editor: Editor,
  words: string[],
): { from: number; to: number } | null {
  const wanted = words.filter(Boolean);
  if (wanted.length === 0) return null;
  let found: { from: number; to: number } | null = null;
  editor.prosemirrorState.doc.descendants((node, position) => {
    if (found) return false;
    if (!node.isText || !node.text) return true;
    const { text, positions } = foldWithPositions(node.text);
    for (const word of text.matchAll(/[\p{L}\p{N}]+/gu)) {
      if (!wanted.some((term) => word[0].startsWith(term))) continue;
      const start = positions[word.index] ?? 0;
      const end = positions[word.index + word[0].length] ?? node.text.length;
      found = { from: position + start, to: position + end };
      return false;
    }
    return false;
  });
  return found;
}

/** Selects the first occurrence and scrolls it into view; false if there is none. */
export function selectFirstOccurrence(editor: Editor, words: string[]): boolean {
  const range = firstOccurrence(editor, words);
  if (!range) return false;
  editor.transact((tr) =>
    tr.setSelection(TextSelection.create(tr.doc, range.from, range.to)).scrollIntoView(),
  );
  return true;
}

export interface Range {
  from: number;
  to: number;
}

/** Length of the character starting at `index` (2 for characters outside the basic plane). */
const charLength = (text: string, index: number) =>
  (text.codePointAt(index) ?? 0) > 0xffff ? 2 : 1;

/** Hits of the folded query in one text block whose content starts at `start`. */
function blockMatches(block: PMNode, start: number, query: string): Range[] {
  // The block's text, with one document position per UTF-16 unit; inline nodes like page links
  // count as one placeholder character, so no hit runs across them.
  let text = "";
  const at: number[] = [];
  block.forEach((child, offset) => {
    const value = child.isText ? (child.text ?? "") : "￼";
    for (let unit = 0; unit < value.length; unit++) at.push(start + offset + unit);
    text += value;
  });
  at.push(start + block.content.size);
  const folded = foldWithPositions(text);
  const found: Range[] = [];
  let previousEnd = 0;
  for (
    let index = folded.text.indexOf(query);
    index >= 0;
    index = folded.text.indexOf(query, index + query.length)
  ) {
    const first = folded.positions[index] ?? 0;
    // "s" fits twice into "ß" (folded "ss"); the character counts once.
    if (first < previousEnd) continue;
    const last = folded.positions[index + query.length - 1] ?? first;
    // Up to the end of the last original character ("ß" folds to two letters, "ue" to one).
    const end = Math.max(
      folded.positions[index + query.length] ?? text.length,
      last + charLength(text, last),
    );
    found.push({ from: at[first] ?? start, to: at[end] ?? start });
    previousEnd = end;
  }
  return found;
}

/** Every place in the document where the (folded) query occurs, in document order. */
export function findMatches(doc: PMNode, query: string): Range[] {
  if (!query.trim()) return [];
  const found: Range[] = [];
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    found.push(...blockMatches(node, position + 1, query));
    return false;
  });
  return found;
}
