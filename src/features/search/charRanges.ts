// The core counts hit ranges in characters (Unicode scalar values, like Rust's `chars()`); the
// browser counts UTF-16 units. They differ for characters outside the basic plane, like emoji.
import { pieceWords, searchPieces } from "./searchInput";

/** Converts character ranges in `text` to UTF-16 ranges. */
export function toUtf16Ranges(text: string, ranges: [number, number][]): [number, number][] {
  const offsets: number[] = [];
  let offset = 0;
  for (const char of text) {
    offsets.push(offset);
    offset += char.length;
  }
  offsets.push(offset);
  const at = (index: number) => offsets[Math.min(index, offsets.length - 1)] ?? offset;
  return ranges.map(([start, end]) => [at(start), at(end)]);
}

/** Converts UTF-16 ranges in `text` to character ranges (what the core sends). */
export function toCharRanges(text: string, ranges: [number, number][]): [number, number][] {
  const count = (end: number) => Array.from(text.slice(0, end)).length;
  return ranges.map(([start, end]) => [count(start), count(end)]);
}

/**
 * The words of a search input, for jumping to the first one in the opened page: what is to be left
 * out is not in the page, and `titel:` is no word (SR-06).
 */
export function searchWords(query: string): string[] {
  return searchPieces(query)
    .filter((piece) => !piece.excluded)
    .flatMap(pieceWords);
}
