// How a search input is read (SR-06): words, phrases in quotes, `-` in front leaves out what
// contains a piece, `titel:` or `title:` in front looks in the title only. The same rules as the core
// (crates/notiz-core/src/search.rs, `pieces`); everything else is text. `tag:` in front names a tag
// (D-144): such pieces are taken out here, before the rest goes to the core (`splitTags`).

export interface SearchPiece {
  text: string;
  phrase: boolean;
  excluded: boolean;
  titleOnly: boolean;
}

const TITLE_PREFIXES = ["titel:", "title:"];
// Quotes around a phrase: straight ones, and the typographic ones of German („…“) and English (“…”)
// text, which keyboards and pasted text bring along. Each is one UTF-16 unit.
const OPENING_QUOTE = /^["„“]/u;
const CLOSING_QUOTE = /["“”]/u;

/** Whether something follows that a sign in front of it can belong to. */
const followed = (rest: string) => rest.length > 0 && !/^\s/u.test(rest);

export function searchPieces(input: string): SearchPiece[] {
  const found: SearchPiece[] = [];
  let rest = input;
  for (;;) {
    const start = rest.search(/\S/u);
    if (start < 0) break;
    rest = rest.slice(start);
    // A sign only counts in front of something: a `-` or `titel:` alone is text.
    const excluded = rest.startsWith("-") && followed(rest.slice(1));
    if (excluded) rest = rest.slice(1);
    const prefix = TITLE_PREFIXES.find(
      (candidate) =>
        rest.slice(0, candidate.length).toLowerCase() === candidate &&
        followed(rest.slice(candidate.length)),
    );
    if (prefix) rest = rest.slice(prefix.length);
    const titleOnly = prefix !== undefined;
    if (OPENING_QUOTE.test(rest)) {
      // An unclosed quote takes the rest of the input as the phrase.
      const inner = rest.slice(1);
      const end = inner.search(CLOSING_QUOTE);
      found.push({
        text: end < 0 ? inner : inner.slice(0, end),
        phrase: true,
        excluded,
        titleOnly,
      });
      rest = end < 0 ? "" : inner.slice(end + 1);
    } else {
      const end = rest.search(/\s/u);
      found.push({ text: end < 0 ? rest : rest.slice(0, end), phrase: false, excluded, titleOnly });
      rest = end < 0 ? "" : rest.slice(end);
    }
  }
  // Pieces without a letter or digit would be empty to the index.
  return found.filter((piece) => /[\p{L}\p{N}]/u.test(piece.text));
}

/** The words of a piece, as the index sees them. */
export const pieceWords = (piece: SearchPiece): string[] =>
  piece.text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** A `tag:` piece (D-144): pages with this tag, or with `-` in front, pages without it. */
export interface TagPiece {
  name: string;
  excluded: boolean;
  /** Still being typed (the last piece, no space after it): it stands for longer names too, like
   * the last word of a search. */
  growing: boolean;
}

const TAG_PREFIX = "tag:";

/**
 * Takes the `tag:` pieces out of a search input. The rest keeps every other piece as it was typed,
 * read by the same rules as `searchPieces`, so that a `tag:` inside a phrase stays text.
 */
export function splitTags(input: string): { text: string; tags: TagPiece[] } {
  const tags: TagPiece[] = [];
  let text = "";
  let rest = input;
  let lastIsTag = false;
  let lastIsOpen = false;
  for (;;) {
    const start = rest.search(/\S/u);
    if (start < 0) {
      text += rest;
      break;
    }
    text += rest.slice(0, start);
    rest = rest.slice(start);
    let at = rest.startsWith("-") && followed(rest.slice(1)) ? 1 : 0;
    const excluded = at === 1;
    const prefix = [...TITLE_PREFIXES, TAG_PREFIX].find(
      (candidate) =>
        rest.slice(at, at + candidate.length).toLowerCase() === candidate &&
        followed(rest.slice(at + candidate.length)),
    );
    if (prefix) at += prefix.length;
    let end: number;
    let name: string;
    let open = false;
    if (OPENING_QUOTE.test(rest.slice(at))) {
      const inner = rest.slice(at + 1);
      const close = inner.search(CLOSING_QUOTE);
      end = close < 0 ? rest.length : at + 2 + close;
      name = close < 0 ? inner : inner.slice(0, close);
    } else {
      const space = rest.search(/\s/u);
      end = space < 0 ? rest.length : space;
      name = rest.slice(at, end);
      open = true;
    }
    lastIsTag = prefix === TAG_PREFIX;
    lastIsOpen = open && !excluded;
    if (lastIsTag) tags.push({ name, excluded, growing: false });
    else text += rest.slice(0, end);
    rest = rest.slice(end);
  }
  const last = tags.at(-1);
  if (last && lastIsTag && lastIsOpen && !/\s$/u.test(input)) last.growing = true;
  return { text, tags };
}
