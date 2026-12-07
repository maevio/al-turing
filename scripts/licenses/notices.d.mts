export interface Notice {
  kind: "npm" | "cargo" | "font" | "file";
  name: string;
  version: string;
  license: string;
  /** Indices into `texts`. */
  texts: number[];
  /** No license file of its own: the standard text of its license stands in. */
  standardText: boolean;
  /** Where its source can be had. */
  source: string | null;
}
export interface Notices {
  texts: string[];
  packages: Notice[];
}
export interface GrammarNotice {
  name: string;
  license: string;
  source: string;
  /** The authors' copyright lines; none for a grammar under the TextMate bundle license. */
  copyright?: string[];
  /** The names the highlighter knows the grammars by. */
  grammars: string[];
}
export const GRAMMAR_NOTICES: GrammarNotice[];
export interface EmojiNotice {
  name: string;
  license: string;
  source: string;
  /** Its own license file, relative to the project; without one the standard text stands in. */
  file?: string;
}
export const EMOJI_NOTICES: EmojiNotice[];
export function buildNotices(root: string): Notices;
export function licenseIds(expression: string | undefined): string[];
