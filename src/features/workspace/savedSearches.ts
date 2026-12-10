// Saved searches (SR-12, D-148): the input and the filters of a search under a name, kept in the
// workspace document (`savedSearches`: id → name, input, filters, creation and deletion time) next to
// the tags, so they merge between devices and travel with the export. Pure Yjs like the tags, so the
// model is easy to test; the search dialog saves them, the sidebar and the command palette run them.
import * as Y from "yjs";
import {
  type FilterChoice,
  KINDS,
  type KindChoice,
  NO_FILTER,
  PERIODS,
  type PeriodChoice,
} from "./searchChoice";
import type { PageRecord } from "./tree";

const SEARCHES = "savedSearches";

/** The longest name, in characters; longer input is cut. */
export const SEARCH_NAME_MAX = 80;

export interface SavedSearch {
  id: string;
  name: string;
  /** The input as typed, with `tag:`, `-word`, `titel:` and `#marker`. */
  query: string;
  choice: FilterChoice;
  createdAt: number;
}

/** A name as it is stored: inner spaces and line breaks as one space, trimmed, cut to the limit. */
export function cleanSearchName(name: string): string {
  const spaced = name.replace(/\s+/gu, " ").trim();
  return Array.from(spaced).slice(0, SEARCH_NAME_MAX).join("").trim();
}

/** What makes two names the same: case and the Unicode form do not count. */
const nameKey = (name: string): string => cleanSearchName(name).normalize("NFC").toLowerCase();

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const byName = (a: SavedSearch, b: SavedSearch) =>
  collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function searchesMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>(SEARCHES);
}

const oneOf = <T extends string>(choices: readonly T[], value: unknown, fallback: T): T =>
  (choices as readonly unknown[]).includes(value) ? (value as T) : fallback;

/** The filters as stored; anything unknown (a newer version, a broken entry) counts as no filter. */
function readChoice(entry: Y.Map<unknown>): FilterChoice {
  const place = entry.get("place");
  const tag = entry.get("tag");
  return {
    place: typeof place === "string" && place !== "" ? place : NO_FILTER.place,
    kind: oneOf<KindChoice>(KINDS, entry.get("kind"), NO_FILTER.kind),
    period: oneOf<PeriodChoice>(PERIODS, entry.get("period"), NO_FILTER.period),
    tag: typeof tag === "string" && tag !== "" ? tag : NO_FILTER.tag,
    archived: entry.get("archived") === true,
  };
}

function readSearch(id: string, entry: unknown): SavedSearch | null {
  if (!(entry instanceof Y.Map)) return null;
  const name = entry.get("name");
  if (typeof name !== "string" || !name.trim() || typeof entry.get("deletedAt") === "number") {
    return null;
  }
  const query = entry.get("query");
  const createdAt = entry.get("createdAt");
  return {
    id,
    name,
    query: typeof query === "string" ? query : "",
    choice: readChoice(entry),
    createdAt: typeof createdAt === "number" ? createdAt : 0,
  };
}

/** The saved searches, sorted by name; deleted ones are left out. */
export function savedSearches(doc: Y.Doc): SavedSearch[] {
  return [...searchesMap(doc)].flatMap(([id, entry]) => readSearch(id, entry) ?? []).sort(byName);
}

/** The search among these with this name, regardless of case. */
export function namedSearch(searches: readonly SavedSearch[], name: string): SavedSearch | null {
  const key = nameKey(name);
  return searches.find((search) => nameKey(search.name) === key) ?? null;
}

/** The saved search with this name (regardless of case), if there is one that is not deleted. */
export function findSavedSearch(doc: Y.Doc, name: string): SavedSearch | null {
  return namedSearch(savedSearches(doc), name);
}

function writeSearch(entry: Y.Map<unknown>, query: string, choice: FilterChoice): void {
  entry.set("query", query);
  entry.set("place", choice.place);
  entry.set("kind", choice.kind);
  entry.set("period", choice.period);
  entry.set("tag", choice.tag);
  entry.set("archived", choice.archived);
}

/**
 * Saves the input and the filters under a name; a saved search of that name gets them instead (the
 * dialog says so before). Returns its id, or null for an empty name.
 */
export function saveSearch(
  doc: Y.Doc,
  name: string,
  query: string,
  choice: FilterChoice,
  now: number,
): string | null {
  const clean = cleanSearchName(name);
  if (!clean) return null;
  const map = searchesMap(doc);
  const existing = findSavedSearch(doc, clean);
  const id = existing?.id ?? `search-${crypto.randomUUID()}`;
  doc.transact(() => {
    const stored = existing ? map.get(id) : undefined;
    const entry = stored ?? new Y.Map<unknown>();
    entry.set("name", clean);
    writeSearch(entry, query, choice);
    if (!stored) {
      entry.set("createdAt", now);
      map.set(id, entry);
    }
  });
  return id;
}

export type RenameResult = "renamed" | "empty" | "taken";

export function renameSavedSearch(doc: Y.Doc, id: string, name: string): RenameResult {
  const clean = cleanSearchName(name);
  if (!clean) return "empty";
  const other = findSavedSearch(doc, clean);
  if (other && other.id !== id) return "taken";
  const entry = searchesMap(doc).get(id);
  if (entry && entry.get("name") !== clean) entry.set("name", clean);
  return "renamed";
}

/** Deleting leaves a flag, like the tags: the entry stays in the document. */
export function deleteSavedSearch(doc: Y.Doc, id: string, now: number): void {
  searchesMap(doc).get(id)?.set("deletedAt", now);
}

const sameChoice = (a: FilterChoice, b: FilterChoice) =>
  a.place === b.place &&
  a.kind === b.kind &&
  a.period === b.period &&
  a.tag === b.tag &&
  a.archived === b.archived;

/** The saved search with exactly this input and these filters, if there is one. */
export function savedSearchOf(
  searches: readonly SavedSearch[],
  query: string,
  choice: FilterChoice,
): SavedSearch | null {
  const typed = query.trim();
  return (
    searches.find((search) => search.query.trim() === typed && sameChoice(search.choice, choice)) ??
    null
  );
}

/** A name to start from: the input without extra spaces, or else the chosen tag's name. */
export function suggestedName(query: string, tagName: string | null): string {
  return cleanSearchName(query) || cleanSearchName(tagName ?? "");
}

/**
 * The filters to run a saved search with: a place that is no page of the tree any more – deleted,
 * in the trash or below a page there – searches everywhere instead of finding nothing.
 */
export function choiceToRun(
  choice: FilterChoice,
  pages: ReadonlyMap<string, PageRecord>,
): FilterChoice {
  if (choice.place === NO_FILTER.place) return choice;
  const everywhere = { ...choice, place: NO_FILTER.place };
  if (!pages.has(choice.place)) return everywhere;
  // A broken chain above the place (a move under way) simply ends, as in `placesAround`.
  const seen = new Set<string>();
  let current: string | null = choice.place;
  while (current !== null && !seen.has(current)) {
    seen.add(current);
    const page = pages.get(current);
    if (!page) break;
    if (page.template || page.trashedAt !== null) return everywhere;
    current = page.parentId;
  }
  return choice;
}
