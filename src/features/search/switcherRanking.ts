// Ranking for the quick switcher (NAV-09): fuzzy title search over the page tree in the frontend,
// fast enough to answer every keystroke (PF-02: ≤ 50 ms with 20,000 pages).
import { type Folded, foldWithPositions } from "./fold";

export interface SwitcherPage {
  id: string;
  title: string;
  /** Titles of the ancestors, top down. */
  path: string[];
}

export interface SwitcherHit {
  page: SwitcherPage;
  /** Ranges [start, end) of matched characters in the title. */
  marks: [number, number][];
}

/** A page prepared once: its folded title. */
export interface Prepared {
  page: SwitcherPage;
  folded: Folded;
}

export function prepare(pages: SwitcherPage[]): Prepared[] {
  return pages.map((page) => ({ page, folded: foldWithPositions(page.title) }));
}

interface WordMatch {
  score: number;
  /** Matched positions in the folded title. */
  at: number[];
}

const isWordStart = (text: string, index: number) =>
  index === 0 || !/[\p{L}\p{N}]/u.test(text[index - 1] ?? "");

/** How well one query word matches a folded title; null if it does not. */
function matchWord(title: string, word: string): WordMatch | null {
  const span = (start: number) =>
    Array.from({ length: word.length }, (_, offset) => start + offset);
  if (title === word) return { score: 1000, at: span(0) };
  if (title.startsWith(word)) return { score: 800, at: span(0) };
  let index = title.indexOf(word);
  let inside: number | null = null;
  while (index >= 0) {
    if (isWordStart(title, index)) return { score: 600, at: span(index) };
    inside ??= index;
    index = title.indexOf(word, index + 1);
  }
  if (inside !== null) return { score: 400, at: span(inside) };
  // Letters in order ("kschr" → "kühlschrank"): fewer gaps and word starts rank higher.
  const at: number[] = [];
  let from = 0;
  for (const letter of word) {
    const found = title.indexOf(letter, from);
    if (found < 0) return null;
    at.push(found);
    from = found + 1;
  }
  const first = at[0] ?? 0;
  const spread = (at.at(-1) ?? 0) - first + 1 - word.length;
  const starts = at.filter((position) => isWordStart(title, position)).length;
  return { score: Math.max(1, 200 - spread * 10 + starts * 20 - first), at };
}

/** Turns matched folded positions into ranges of the original title. */
function marks(folded: Folded, title: string, at: number[]): [number, number][] {
  const ranges: [number, number][] = [];
  for (const position of [...new Set(at)].sort((a, b) => a - b)) {
    const start = folded.positions[position] ?? 0;
    const end = folded.positions[position + 1] ?? title.length;
    const last = ranges.at(-1);
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  }
  return ranges;
}

/** The best pages for the query (every word must match), at most `limit`. */
export function rank(prepared: Prepared[], query: string, limit = 20): SwitcherHit[] {
  const words = foldWithPositions(query).text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { hit: SwitcherHit; score: number }[] = [];
  for (const { page, folded } of prepared) {
    let score = 0;
    const at: number[] = [];
    let matched = true;
    for (const word of words) {
      const match = matchWord(folded.text, word);
      if (!match) {
        matched = false;
        break;
      }
      score += match.score;
      at.push(...match.at);
    }
    if (matched) scored.push({ hit: { page, marks: marks(folded, page.title, at) }, score });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.hit.page.title.length - b.hit.page.title.length ||
      a.hit.page.title.localeCompare(b.hit.page.title),
  );
  return scored.slice(0, limit).map(({ hit }) => hit);
}
