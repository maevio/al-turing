// The filters of the search dialog (SR-07, D-137): where to search, which kind of page, when it
// changed or was created, which tag it carries (D-144) and whether the archive counts (NAV-27). What
// the controls hold, the places they offer and the filter the core gets
// (crates/notiz-core/src/search_filter.rs).
import type { SearchFilter } from "../../core/ipc";
import type { FilterChoice, PeriodChoice } from "../workspace/searchChoice";
import type { PageRecord } from "../workspace/tree";
import type { TaggedPages } from "./tagQuery";

// The choices themselves are part of the workspace document since they can be saved (D-148).
export {
  type FilterChoice,
  KINDS,
  type KindChoice,
  NO_FILTER,
  PERIODS,
  type PeriodChoice,
} from "../workspace/searchChoice";

const DAY = 24 * 60 * 60 * 1000;

/** When a period starts: today at midnight in local time, or so many days before now. */
export function periodStart(period: Exclude<PeriodChoice, "any">, now: Date): number {
  const span = period.slice(period.indexOf(":") + 1);
  if (span === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }
  return now.getTime() - Number(span) * DAY;
}

/**
 * The archived pages a search leaves out (NAV-27): every page in the archive, unless the choice
 * includes the archive or searches in a page that lies there.
 */
export function archivedLeftOut(
  choice: FilterChoice,
  archiveOwners: ReadonlyMap<string, string>,
): string[] {
  return choice.archived || archiveOwners.has(choice.place) ? [] : [...archiveOwners.keys()];
}

/**
 * The filter for the core; undefined when nothing is narrowed. The tag of the choice comes in
 * `tagged`, together with the tags of the input, as the pages that carry them; `leftOut` are the
 * archived pages to leave out (`archivedLeftOut`).
 */
export function searchFilterOf(
  choice: FilterChoice,
  now: Date,
  tagged?: TaggedPages,
  leftOut: readonly string[] = [],
): SearchFilter | undefined {
  const filter: SearchFilter = {};
  if (choice.place !== "all") filter.under = choice.place;
  if (choice.kind !== "all") filter.kind = choice.kind;
  if (choice.period !== "any") {
    const since = periodStart(choice.period, now);
    if (choice.period.startsWith("changed:")) filter.changedSince = since;
    else filter.createdSince = since;
  }
  if (tagged?.only) filter.onlyPages = tagged.only;
  // The core leaves out these pages and the records of the collections among them.
  const except = [...(tagged?.except ?? []), ...leftOut];
  if (except.length > 0) filter.exceptPages = except;
  return Object.keys(filter).length > 0 ? filter : undefined;
}

/** Whether the choice narrows the search at all (the archive only widens it). */
export const narrows = (choice: FilterChoice): boolean =>
  choice.place !== "all" ||
  choice.kind !== "all" ||
  choice.period !== "any" ||
  choice.tag !== "all";

/**
 * The places to offer: those around the open page, and the chosen place where it lies elsewhere (a
 * saved search, D-148), so that the filter shows where the search looks.
 */
export function placesWithChoice(
  places: PageRecord[],
  choice: FilterChoice,
  pages: ReadonlyMap<string, PageRecord>,
): PageRecord[] {
  if (choice.place === "all" || places.some((page) => page.id === choice.place)) return places;
  const chosen = pages.get(choice.place);
  return chosen ? [...places, chosen] : places;
}

/**
 * The places to search in: the open page and the pages above it, nearest first. Pages in the trash
 * are left out (nothing in them is found); a broken chain (a move under way) simply ends.
 */
export function placesAround(pages: Map<string, PageRecord>, id: string | null): PageRecord[] {
  const found: PageRecord[] = [];
  const seen = new Set<string>();
  let current = id;
  while (current !== null && !seen.has(current)) {
    seen.add(current);
    const page = pages.get(current);
    if (!page || page.template) break;
    if (page.trashedAt === null) found.push(page);
    current = page.parentId;
  }
  return found;
}
