// The filters of the search dialog (SR-07, D-137): where to search, which kind of page, and when it
// changed or was created. What the controls hold, the places they offer and the filter the core gets
// (crates/notiz-core/src/search_filter.rs).
import type { SearchFilter } from "../../core/ipc";
import type { PageRecord } from "../workspace/tree";

export const KINDS = ["all", "flow", "database", "canvas"] as const;
export type KindChoice = (typeof KINDS)[number];

export const PERIODS = [
  "any",
  "changed:today",
  "changed:7",
  "changed:30",
  "changed:365",
  "created:today",
  "created:7",
  "created:30",
  "created:365",
] as const;
export type PeriodChoice = (typeof PERIODS)[number];

export interface FilterChoice {
  /** "all", or the id of the page to search in, together with what lies below it. */
  place: string;
  kind: KindChoice;
  period: PeriodChoice;
}

/** Every search starts without filters, so that no earlier choice hides hits unnoticed. */
export const NO_FILTER: FilterChoice = { place: "all", kind: "all", period: "any" };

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

/** The filter for the core; undefined when nothing is narrowed. */
export function searchFilterOf(choice: FilterChoice, now: Date): SearchFilter | undefined {
  const filter: SearchFilter = {};
  if (choice.place !== "all") filter.under = choice.place;
  if (choice.kind !== "all") filter.kind = choice.kind;
  if (choice.period !== "any") {
    const since = periodStart(choice.period, now);
    if (choice.period.startsWith("changed:")) filter.changedSince = since;
    else filter.createdSince = since;
  }
  return Object.keys(filter).length > 0 ? filter : undefined;
}

/** Whether the choice narrows the search at all. */
export const narrows = (choice: FilterChoice): boolean =>
  choice.place !== "all" || choice.kind !== "all" || choice.period !== "any";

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
