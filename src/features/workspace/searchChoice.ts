// The filters of the search (SR-07, D-137) as a value: what the controls under the search field
// hold, and what a saved search keeps of them in the workspace document (D-148). The search builds
// the filter for the core from it (features/search/searchFilter.ts).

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
  /** "all", or the id of the tag the pages carry. */
  tag: string;
  /** Whether pages in the archive are searched too (NAV-27). */
  archived: boolean;
}

/** Every search starts without filters, so that no earlier choice hides hits unnoticed. */
export const NO_FILTER: FilterChoice = {
  place: "all",
  kind: "all",
  period: "any",
  tag: "all",
  archived: false,
};
