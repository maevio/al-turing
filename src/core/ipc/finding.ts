// Finding things: full-text search, calendar, recently edited, markers and backlinks.
import { invoke } from "@tauri-apps/api/core";

/**
 * A search hit (see `SearchHit` in crates/notiz-core/src/search.rs). Ranges are [start, end) in
 * characters (Unicode scalar values), not UTF-16 units: `features/search/charRanges.ts` converts.
 */
export interface SearchHit {
  pageId: string;
  title: string;
  titleHighlights: [number, number][];
  /** Titles of the ancestors, from the top of the tree down to the parent. */
  path: string[];
  excerpt: string;
  excerptHighlights: [number, number][];
}

/**
 * What a search is narrowed to (SR-07, see `SearchFilter` in crates/notiz-core/src/search_filter.rs);
 * a field left out narrows nothing.
 */
export interface SearchFilter {
  /** Only this page, the pages below it and the records of the collections among them. */
  under?: string;
  /** "database" is a collection with its records. */
  kind?: "flow" | "database" | "canvas";
  /** Only what changed at this moment or later (ms since 1970). */
  changedSince?: number;
  /** Only what was created at this moment or later (ms since 1970). */
  createdSince?: number;
  /** Only these pages and the records of the collections among them: the pages with the tags asked
   * for (D-144). With nothing to search for, these pages are listed. */
  onlyPages?: string[];
  /** Not these pages, nor the records of the collections among them (D-144). */
  exceptPages?: string[];
}

/** A date value of a record, as the calendar shows it (M19-2, D-93). */
export interface CalendarItem {
  recordId: string;
  collectionId: string;
  collectionTitle: string;
  propertyId: string;
  propertyName: string;
  title: string;
  /** "2026-11-10" for a whole day (floating), else ISO with offset. */
  start: string;
  end: string | null;
  tz: string | null;
}

/** The date values of all collections between two moments (ms since 1970). */
export function calendarItems(fromMs: number, toMs: number): Promise<CalendarItem[]> {
  return invoke<CalendarItem[]>("calendar_items", { fromMs, toMs });
}

/** A page and when its content changed last (NAV-07, M14-3). */
export interface RecentEdit {
  pageId: string;
  editedAt: number;
}

/** The pages of the tree whose content changed last, newest first. */
export function recentlyEdited(limit: number): Promise<RecentEdit[]> {
  return invoke<RecentEdit[]>("recently_edited", { limit });
}

/** Stands for a check list item in {@link MarkerPlace.markerId} (ED-06, NAV-21). */
export const CHECKLIST = ":checklist";

/** A paragraph marker on a block, or a check list item (M14-7, NAV-21). */
export interface MarkerPlace {
  pageId: string;
  title: string;
  /** Titles above the page. */
  path: string[];
  blockId: string;
  /** A marker's id, or {@link CHECKLIST}. */
  markerId: string;
  /** When it was ticked off; null while open; 0 = done, time unknown. */
  doneAt: number | null;
  /** The block's text; page links in it stand as {@link LINK_MARK}, id, {@link LINK_MARK}. */
  context: string;
  /** When the page's content changed last. */
  editedAt: number | null;
}

export interface MarkerOverview {
  places: MarkerPlace[];
  /** More places exist than the list holds (open ones come first). */
  truncated: boolean;
}

/**
 * All paragraph markers and check list items on the visible pages, open ones first; with a filter,
 * those it lets through (SR-07).
 */
export function markerPlaces(limit = 5000, filter?: SearchFilter): Promise<MarkerOverview> {
  return invoke<MarkerOverview>("marker_places", { limit, filter });
}

/** A block on another page that links to this one (NAV-16). */
export interface Backlink {
  pageId: string;
  title: string;
  /** Titles of the ancestors, from the top of the tree down to the parent. */
  path: string[];
  /** The block with the link; empty if it stands outside a block. */
  blockId: string;
  /** The block's text; page links in it stand as U+FFFC, target id, U+FFFC (`LINK_MARK`). */
  context: string;
}

/** A page whose text names this page's title without linking to it. */
export interface Mention {
  pageId: string;
  title: string;
  path: string[];
  excerpt: string;
  excerptHighlights: [number, number][];
}

export interface Backlinks {
  /** The page's current title, as the mentions were looked for (empty if it has none). */
  title: string;
  links: Backlink[];
  mentions: Mention[];
}

/** Marks a page link inside {@link Backlink.context}. */
export const LINK_MARK = "\uFFFC";

/** What links to a page, and where its title is named without a link (NAV-16). */
export function backlinks(pageId: string): Promise<Backlinks> {
  return invoke<Backlinks>("backlinks", { pageId });
}

/**
 * Full-text search over all pages outside the trash; best hits first (SR-01, SR-03, SR-04), narrowed
 * by the filter (SR-07).
 */
export function search(query: string, limit = 50, filter?: SearchFilter): Promise<SearchHit[]> {
  return invoke<SearchHit[]>("search", { query, limit, filter });
}
