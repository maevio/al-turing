// How a search input is read (SR-06): words, phrases in quotes, `-` in front leaves out what
// contains a piece, `titel:` or `title:` in front looks in the title only. The same rules as the core
// (crates/notiz-core/src/search.rs, `pieces`); everything else is text.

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
