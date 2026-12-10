// Search for web mode (fake backend): the same rules as the Rust core in simple form – words found
// at the start of words in title or text, umlaut spellings equal, the last word as prefix, pages in
// the trash (and below them) left out, title hits first; `-` leaves out whole words or phrases,
// `titel:` looks in the title only (SR-06); filters by place, kind, time (SR-07) and tagged pages,
// which with nothing to search for are listed (D-144).
import * as Y from "yjs";
import type { RecordRow, SearchFilter, SearchHit } from "../core/ipc";
import { CONTENT_FRAGMENT } from "../core/ydoc/pageFormat";
import { toCharRanges } from "../features/search/charRanges";
import { pieceWords, searchPieces } from "../features/search/searchInput";

/** Whether the words stand one after the other among the tokens. */
function inSequence(tokens: string[], words: string[]): boolean {
  return tokens.some((_, at) => words.every((word, offset) => tokens[at + offset] === word));
}

/** Lower case, no accents, "ae"/"oe"/"ue" → "a"/"o"/"u", "ß" → "ss" (like search_text.rs). */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/([aou])e/g, "$1");
}

export function plainText(node: Y.XmlFragment | Y.XmlElement): string {
  const lines: string[] = [];
  let line = "";
  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText) {
      for (const part of child.toDelta() as { insert?: unknown }[]) {
        if (typeof part.insert === "string") line += part.insert;
      }
    } else if (child instanceof Y.XmlElement && child.nodeName === "date") {
      // As the core indexes a date within text (crdt_text.rs): "04.12.2026".
      const [year, month, day] = String(child.getAttribute("day") ?? "").split("-");
      if (year && month && day) line += `${day}.${month}.${year}`;
    } else if (child instanceof Y.XmlElement && child.nodeName !== "pageRef") {
      const inner = plainText(child);
      if (inner) lines.push(inner);
    }
  }
  if (line.trim()) lines.unshift(line.trim());
  return lines.join("\n");
}

export function docOf(updates: Uint8Array[]): Y.Doc {
  const doc = new Y.Doc();
  for (const update of updates) Y.applyUpdate(doc, update);
  return doc;
}

/** UTF-16 ranges of words in `text` that start with one of `words` (all already folded). */
function wordRanges(text: string, words: string[]): [number, number][] {
  const found: [number, number][] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (words.some((word) => fold(match[0]).startsWith(word))) {
      found.push([match.index, match.index + match[0].length]);
    }
  }
  return found;
}

/** Hit ranges in characters, as the core reports them. */
export function ranges(text: string, words: string[]): [number, number][] {
  return toCharRanges(text, wordRanges(text, words));
}

/**
 * The pages and records a filter lets through, like search_filter.rs; null if it narrows nothing.
 * `edited` holds when the content of a document last changed.
 */
export function fakeAllowed(
  documents: Map<string, Uint8Array[]>,
  treeDocId: string,
  filter: SearchFilter | undefined,
  records: RecordRow[] = [],
  edited: Map<string, number> = new Map(),
): Set<string> | null {
  if (
    !filter ||
    (filter.under == null &&
      filter.kind == null &&
      filter.changedSince == null &&
      filter.createdSince == null &&
      filter.onlyPages == null &&
      filter.exceptPages == null)
  ) {
    return null;
  }
  const pages = docOf(documents.get(treeDocId) ?? []).getMap<Y.Map<unknown>>("pages");
  const parentOf = (id: string) =>
    (pages.get(id)?.get("parentId") as string | null | undefined) ?? null;
  const inside = (id: string) => {
    const seen = new Set<string>();
    for (
      let current: string | null = id;
      current && !seen.has(current);
      current = parentOf(current)
    ) {
      if (filter.under == null || current === filter.under) return true;
      seen.add(current);
    }
    return false;
  };
  const inTime = (created: number, changed: number) =>
    (filter.createdSince == null || created >= filter.createdSince) &&
    (filter.changedSince == null || changed >= filter.changedSince);
  const only = filter.onlyPages ? new Set(filter.onlyPages) : null;
  const except = new Set(filter.exceptPages ?? []);
  const tagged = (...ids: string[]) =>
    (only === null || ids.some((id) => only.has(id))) && !ids.some((id) => except.has(id));
  const allowed = new Set<string>();
  for (const [id, entry] of pages.entries()) {
    const kind = String(entry.get("kind") ?? "flow");
    const created = Number(entry.get("createdAt") ?? 0);
    const changed = Math.max(Number(entry.get("updatedAt") ?? 0), edited.get(id) ?? 0);
    if (
      inside(id) &&
      tagged(id) &&
      (filter.kind == null || filter.kind === kind) &&
      inTime(created, changed)
    ) {
      allowed.add(id);
    }
  }
  if (filter.kind == null || filter.kind === "database") {
    for (const row of records) {
      const changed = Math.max(row.updatedAt, edited.get(row.id) ?? 0);
      if (
        (inside(row.collectionId) || inside(row.id)) &&
        tagged(row.collectionId, row.id) &&
        inTime(row.createdAt, changed)
      ) {
        allowed.add(row.id);
      }
    }
  }
  return allowed;
}

export function fakeSearch(
  documents: Map<string, Uint8Array[]>,
  treeDocId: string,
  query: string,
  limit: number,
  records: RecordRow[] = [],
  filter?: SearchFilter,
  edited?: Map<string, number>,
): SearchHit[] {
  const pieces = searchPieces(query).map((piece) => ({
    ...piece,
    words: pieceWords(piece).map(fold).filter(Boolean),
  }));
  const wanted = pieces.filter((piece) => !piece.excluded);
  const words = wanted.flatMap((piece) => piece.words);
  if (words.length === 0 && !filter?.onlyPages) return [];
  const places = placesOf(documents, treeDocId, records);
  const allowed = fakeAllowed(documents, treeDocId, filter, records, edited);
  const textOf = (id: string, place: FakePlace) => {
    const texts = Object.values(place.record?.values ?? {}).flatMap((value) =>
      value.t === "text" ||
      value.t === "richText" ||
      value.t === "url" ||
      value.t === "email" ||
      value.t === "phone"
        ? [value.v]
        : [],
    );
    const body = [
      plainText(docOf(documents.get(id) ?? []).getXmlFragment(CONTENT_FRAGMENT)),
      ...texts,
    ].join("\n");
    return {
      body,
      tokens: fold(`${place.title} ${body}`).split(/[^\p{L}\p{N}]+/u),
      titleTokens: fold(place.title).split(/[^\p{L}\p{N}]+/u),
    };
  };
  const leftOutBy = (tokens: string[], titleTokens: string[]) =>
    pieces.some(
      (piece) =>
        piece.excluded &&
        piece.words.length > 0 &&
        inSequence(piece.titleOnly ? titleTokens : tokens, piece.words),
    );
  if (words.length === 0) {
    // Tags alone: the tagged pages of the tree, the last changed first (like search.rs).
    const tree = docOf(documents.get(treeDocId) ?? []).getMap<Y.Map<unknown>>("pages");
    const changed = (id: string) =>
      Math.max(Number(tree.get(id)?.get("updatedAt") ?? 0), edited?.get(id) ?? 0);
    const listed: SearchHit[] = [...tree.keys()]
      .filter((id) => allowed?.has(id))
      .sort((a, b) => changed(b) - changed(a) || (a < b ? -1 : 1))
      .flatMap((id) => {
        const place = places.of(id);
        if (!place) return [];
        const { body, tokens, titleTokens } = textOf(id, place);
        if (leftOutBy(tokens, titleTokens)) return [];
        return [
          {
            pageId: id,
            title: place.title,
            titleHighlights: [],
            path: place.path,
            excerpt: body.slice(0, 160).replace(/\n/g, " "),
            excerptHighlights: [],
          },
        ];
      });
    return listed.slice(0, limit);
  }
  const hits: (SearchHit & { inTitle: boolean })[] = [];
  for (const id of places.ids) {
    const place = places.of(id);
    if (!place || (allowed && !allowed.has(id))) continue;
    const title = place.title;
    const { body, tokens, titleTokens } = textOf(id, place);
    const found = wanted.every((piece) =>
      piece.words.every((word) =>
        (piece.titleOnly ? titleTokens : tokens).some((token) => token.startsWith(word)),
      ),
    );
    const leftOut = leftOutBy(tokens, titleTokens);
    if (!found || leftOut) continue;
    const titleHighlights = ranges(title, words);
    const first = wordRanges(body, words)[0]?.[0] ?? 0;
    const start = Math.max(0, first - 40);
    const excerpt = body.slice(start, start + 160).replace(/\n/g, " ");
    hits.push({
      pageId: id,
      title,
      titleHighlights,
      path: place.path,
      excerpt,
      excerptHighlights: ranges(excerpt, words),
      inTitle: titleHighlights.length > 0,
    });
  }
  hits.sort((a, b) => Number(b.inTitle) - Number(a.inTitle));
  return hits.slice(0, limit).map(({ inTitle: _, ...hit }) => hit);
}

/** A visible page or record: its title, the titles above it, and the record if it is one. */
export interface FakePlace {
  title: string;
  path: string[];
  record: RecordRow | undefined;
}

/**
 * Where pages and records are shown: pages in the trash (and below them) are not, a record is shown
 * with its collection and has it as its place (D-75).
 */
export function placesOf(
  documents: Map<string, Uint8Array[]>,
  treeDocId: string,
  records: RecordRow[] = [],
): { ids: string[]; of: (id: string) => FakePlace | null } {
  const pages = docOf(documents.get(treeDocId) ?? []).getMap<Y.Map<unknown>>("pages");
  const info = (id: string) => {
    const entry = pages.get(id);
    return {
      title: String(entry?.get("title") ?? ""),
      parent: (entry?.get("parentId") as string | null | undefined) ?? null,
      trashed: entry?.get("trashedAt") != null,
    };
  };
  const hidden = (id: string): boolean => {
    const seen = new Set<string>();
    for (
      let current: string | null = id;
      current && !seen.has(current);
      current = info(current).parent
    ) {
      seen.add(current);
      if (info(current).trashed) return true;
    }
    return false;
  };
  const pathFrom = (parent: string | null) => {
    const path: string[] = [];
    let current = parent;
    while (current && path.length < 50) {
      path.unshift(info(current).title);
      current = info(current).parent;
    }
    return path;
  };
  const shownRecords = records.filter(
    (row) => row.trashedAt === null && pages.has(row.collectionId) && !hidden(row.collectionId),
  );
  return {
    ids: [...pages.keys(), ...shownRecords.map((row) => row.id)],
    of: (id) => {
      const record = shownRecords.find((row) => row.id === id);
      if (record) return { title: record.title, path: pathFrom(record.collectionId), record };
      if (!pages.has(id) || hidden(id)) return null;
      return { title: info(id).title, path: pathFrom(info(id).parent), record: undefined };
    },
  };
}
