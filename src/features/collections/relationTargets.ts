// Which collections a relation can link to (DB-15, D-145): those in the page tree and not in the
// trash, the own one included (records linking records of the same collection).
import type { PageRecord } from "../workspace/tree";

export interface RelationTarget {
  id: string;
  title: string;
}

export function relationTargets(
  pages: Iterable<PageRecord>,
  visibleIds: ReadonlySet<string>,
): RelationTarget[] {
  return [...pages]
    .filter((page) => page.kind === "database" && visibleIds.has(page.id) && !page.template)
    .map((page) => ({ id: page.id, title: page.title }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}
