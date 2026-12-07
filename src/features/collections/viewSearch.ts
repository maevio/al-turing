// The quick search of a view (DB-35): words that each record shown has in its title or in a text of
// the view's visible columns, without regard to case and accents (like `add_search` in
// crates/notiz-core/src/collection/query.rs). It narrows the view only while it is typed and is
// never saved with the view (docs/DATABASES.md §6).
import type { ViewFilter } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";
import type { WeekStart } from "../../ui/weekStart";
import type { Property } from "./schema";
import { type ViewState, visibleFields } from "./view";
import { coreFilters } from "./viewFilters";

export const FIELD_TEXT = "@text";

/** Types whose values the search reads: texts, addresses and phone numbers. */
const SEARCHED_TYPES: readonly string[] = ["text", "url", "email", "phone"];

/** The search as a question to the core, or none while nothing is typed. */
export function searchFilters(view: ViewState, columns: Property[], search: string): ViewFilter[] {
  const text = search.trim();
  if (text === "") return [];
  const searched = new Set(
    columns.filter((column) => SEARCHED_TYPES.includes(column.type)).map((column) => column.id),
  );
  const fields = visibleFields(view, columns).filter((field) => searched.has(field));
  return [{ field: FIELD_TEXT, op: "search", text, fields }];
}

/** What a view asks the core: its filters that work now, and the search typed in it. */
export function viewQueryFilters(
  view: ViewState,
  columns: Property[],
  search: string,
  today: Date = new Date(),
  weekStart?: WeekStart,
): ViewFilter[] {
  return [
    ...coreFilters(view.filters, columns, today, weekStart),
    ...searchFilters(view, columns, search),
  ];
}

/** What a view without records says: nothing found, nothing left by its filters, or none yet. */
export function emptyViewText(search: string, filters: ViewFilter[]): MessageKey {
  if (search.trim() !== "") return "collection.searchEmpty";
  return filters.length > 0 ? "collection.filteredEmpty" : "collection.noRecords";
}
