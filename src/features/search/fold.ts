// Text as search compares it, like the Rust core (search_text.rs, D-10): lower case, no accents,
// "ae"/"oe"/"ue" counted as "a"/"o"/"u", "ß" as "ss" – with the original position of every folded
// character, so that hits can be marked in the original text.

export interface Folded {
  text: string;
  /**
   * For every UTF-16 unit of `text` (what `indexOf`, regex indices and `slice` count): the index of
   * its character in the original string.
   */
  positions: number[];
}

function base(char: string): string {
  const lower = char.toLowerCase();
  if (lower === "ß") return "ss";
  return lower.normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

export function foldWithPositions(text: string): Folded {
  const chars = Array.from(text);
  let folded = "";
  const positions: number[] = [];
  // Index into the original UTF-16 string (what String.slice and highlights use).
  let offset = 0;
  for (let index = 0; index < chars.length; index++) {
    const char = chars[index] ?? "";
    const plain = base(char);
    for (const letter of plain) {
      folded += letter;
      // An emoji is two units in both strings; both must point to the same original character.
      for (let unit = 0; unit < letter.length; unit++) positions.push(offset);
    }
    offset += char.length;
    const next = chars[index + 1];
    if (
      (plain === "a" || plain === "o" || plain === "u") &&
      next !== undefined &&
      base(next) === "e"
    ) {
      offset += next.length;
      index++;
    }
  }
  return { text: folded, positions };
}

export function fold(text: string): string {
  return foldWithPositions(text).text;
}
