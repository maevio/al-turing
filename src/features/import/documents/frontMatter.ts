// YAML front matter at the start of a Markdown file (`---` … `---`), as the Markdown export and many
// Markdown tools write it (D-144). The same rules as the archive import in the core
// (crates/notiz-core/src/import/front_matter.rs): its tags become the page's tags, every other field
// is kept as text. Only the little of YAML is read that tags are written in: a list below `tags:`
// (`- name`), a list in brackets (`[a, b]`) or names after `tags:` separated by commas. A block that
// does not look like YAML is no front matter: the text then stays as it is.
import { cleanTagName, tagNameKey } from "../../workspace/tags";

export interface FrontMatter {
  /** The names of the tags, cleaned, each once. */
  tags: string[];
  /** The lines of the other fields; null if there are none. */
  rest: string | null;
  /** What follows the front matter. */
  body: string;
}

const isIndented = (line: string) => line.startsWith(" ") || line.startsWith("\t");

/** The key of a `key: value` line at the top level. */
function keyOf(line: string): string | null {
  if (/^[ \t\-#]/u.test(line)) return null;
  const at = line.indexOf(":");
  if (at < 0) return null;
  const key = line.slice(0, at).trim();
  const after = line.slice(at + 1);
  return key && (after === "" || isIndented(after)) ? key : null;
}

/** A line that can stand in front matter: empty, a comment, indented, a list item or `key: value`. */
function looksLikeYaml(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed === "" ||
    trimmed.startsWith("#") ||
    isIndented(line) ||
    trimmed === "-" ||
    trimmed.startsWith("- ") ||
    keyOf(line) !== null
  );
}

/** A value without a comment after it (` # …`); quotes protect a `#` inside them. */
function withoutComment(value: string): string {
  let quote: string | null = null;
  let previous = " ";
  for (let at = 0; at < value.length; at += 1) {
    const c = value.charAt(at);
    if (quote === null && (c === '"' || c === "'")) quote = c;
    else if (quote !== null && c === quote && previous !== "\\") quote = null;
    else if (quote === null && c === "#" && /\s/u.test(previous))
      return value.slice(0, at).trimEnd();
    previous = c;
  }
  return value;
}

/** The items of a list in brackets (after the `[`), up to its `]`; commas in quotes stay. */
function flowItems(list: string): string[] {
  const items: string[] = [];
  let item = "";
  let quote: string | null = null;
  let escaped = false;
  for (const c of list) {
    if (quote !== null) {
      item += c;
      if (escaped) escaped = false;
      else if (c === "\\" && quote === '"') escaped = true;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
      item += c;
    } else if (c === ",") {
      items.push(item);
      item = "";
    } else if (c === "]") {
      break;
    } else {
      item += c;
    }
  }
  items.push(item);
  return items.map((one) => one.trim());
}

/** A scalar without its quotes: `"…"` with its escapes, `'…'` with `''` for a quote, or plain. */
function unquoted(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value
      .slice(1, -1)
      .replace(/\\(u[0-9a-fA-F]{4}|.)/gu, (_, sequence: string) =>
        sequence.length === 5
          ? String.fromCodePoint(Number.parseInt(sequence.slice(1), 16))
          : "ntr".includes(sequence)
            ? " "
            : sequence,
      );
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replaceAll("''", "'");
  }
  return value;
}

function read(lines: string[]): { tags: string[]; rest: string | null } {
  const names: string[] = [];
  const rest: string[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] ?? "";
    at += 1;
    const key = keyOf(line)?.toLowerCase();
    if (key !== "tags" && key !== "tag") {
      rest.push(line);
      continue;
    }
    // The value: on the same line, and in the indented or listed lines below it.
    let value = line.slice(line.indexOf(":") + 1);
    const items: string[] = [];
    for (; at < lines.length; at += 1) {
      const next = lines[at] ?? "";
      const trimmed = next.trimStart();
      if (isIndented(next) && !trimmed.startsWith("-")) value += ` ${trimmed}`;
      else if (trimmed === "-" || trimmed.startsWith("- ")) items.push(trimmed.slice(1));
      else break;
    }
    const plain = withoutComment(value.trim());
    if (plain.startsWith("[")) names.push(...flowItems(plain.slice(1)).map(unquoted));
    else if (plain) names.push(...unquoted(plain).split(","));
    names.push(...items.map((item) => unquoted(withoutComment(item.trim()))));
  }
  const seen = new Set<string>();
  const tags = names
    .map((name) => cleanTagName(name.startsWith("#") ? name.slice(1) : name))
    .filter((name) => {
      const key = tagNameKey(name);
      if (!name || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  while (rest.length > 0 && (rest.at(-1) ?? "").trim() === "") rest.pop();
  return { tags, rest: rest.some((line) => line.trim() !== "") ? rest.join("\n") : null };
}

/** Splits front matter off a Markdown text; null if the text does not start with any. */
export function splitFrontMatter(text: string): FrontMatter | null {
  const source = text.startsWith("﻿") ? text.slice(1) : text;
  const firstEnd = source.indexOf("\n");
  if (firstEnd < 0 || source.slice(0, firstEnd).trimEnd() !== "---") return null;
  const inner: string[] = [];
  let offset = firstEnd + 1;
  while (offset < source.length) {
    const end = source.indexOf("\n", offset);
    const next = end < 0 ? source.length : end + 1;
    const line = source.slice(offset, next).replace(/\r?\n$/u, "");
    offset = next;
    const bare = line.trimEnd();
    if (bare === "---" || bare === "...") {
      // At least one field: two dividers with nothing or a list between them stay dividers.
      if (!inner.every(looksLikeYaml) || !inner.some((one) => keyOf(one) !== null)) return null;
      return { ...read(inner), body: source.slice(offset) };
    }
    inner.push(line);
  }
  // Never closed: a line, not front matter.
  return null;
}

/** Fields of front matter as a code block, with a fence longer than any run of backticks in them. */
export function yamlBlock(fields: string): string {
  const longest = Math.max(0, ...Array.from(fields.matchAll(/`+/gu), (run) => run[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}yaml\n${fields}\n${fence}\n\n`;
}
