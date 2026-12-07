// The lines of a table (DB-18, DB-29): its records, loaded in pages as they scroll into sight – or,
// grouped, the head of each group, its first records and "load more". Either way the table only
// renders the lines in sight.
import { useCallback, useMemo } from "react";
import { type RecordRow, recordPosition, type ViewQuery } from "../../core/ipc";
import type { RecordGroup } from "./groups";
import { groupQuery, useGroupRows } from "./useGroupRows";
import { useViewPages } from "./useViewPages";

/** How many records a group shows at first, and how many more each time. */
export const GROUP_PAGE = 50;

export type TableLine =
  | { kind: "row"; row: RecordRow; key: string }
  | { kind: "loading" }
  | { kind: "group"; group: RecordGroup; total: number; folded: boolean }
  | { kind: "more"; group: RecordGroup; shown: number; total: number };

const LOADING: TableLine = { kind: "loading" };

interface Options {
  collectionId: string;
  viewId: string;
  /** What the view asks: its order and filters. */
  query: ViewQuery;
  /** `null`: not grouped. */
  groups: RecordGroup[] | null;
  folded: readonly string[];
  hideEmpty: boolean;
  onError: (failure: unknown) => void;
}

export interface TableLines {
  /** How many lines the table has; `null` until the first answer. */
  count: number | null;
  /** The view holds no record at all. */
  empty: boolean;
  lineAt: (index: number) => TableLine;
  /** Asks for the lines from `first` to `last`; `keep` is another line that must stay loaded. */
  ensure: (first: number, last: number, keep: number | null) => void;
  refresh: () => Promise<unknown>;
  showMore: (groupKey: string) => void;
  /** The first line of a record that is loaded, or -1. */
  indexOf: (recordId: string) => number;
  /**
   * Grouped: the group a record stands in, loaded far enough to show it; `null` if it is in none
   * (left out by a filter).
   */
  locate: (recordId: string) => Promise<string | null>;
}

export function useTableLines({
  collectionId,
  viewId,
  query,
  groups,
  folded,
  hideEmpty,
  onError,
}: Options): TableLines {
  const grouped = groups !== null;
  const pages = useViewPages(collectionId, grouped ? null : query, onError);
  const byGroup = useGroupRows({
    collectionId,
    groups,
    sorts: query.sorts,
    filters: query.filters,
    manualView: viewId,
    folded,
    pageSize: GROUP_PAGE,
    onError,
  });

  const lines = useMemo(() => {
    const list: TableLine[] = [];
    for (const { group, rows, total } of byGroup.groups) {
      if (hideEmpty && total === 0) continue;
      const isFolded = folded.includes(group.key);
      list.push({ kind: "group", group, total, folded: isFolded });
      if (isFolded) continue;
      // A record with several options stands in several groups: its key names the group too.
      for (const row of rows) list.push({ kind: "row", row, key: `${group.key}/${row.id}` });
      if (rows.length < total) list.push({ kind: "more", group, shown: rows.length, total });
    }
    return list;
  }, [byGroup.groups, hideEmpty, folded]);

  const { rowAt } = pages;
  const lineAt = useCallback(
    (index: number): TableLine => {
      if (grouped) return lines[index] ?? LOADING;
      const row = rowAt(index);
      return row ? { kind: "row", row, key: row.id } : LOADING;
    },
    [grouped, lines, rowAt],
  );

  const indexOf = useCallback(
    (recordId: string) =>
      lines.findIndex((line) => line.kind === "row" && line.row.id === recordId),
    [lines],
  );

  const { raise } = byGroup;
  const locate = useCallback(
    async (recordId: string) => {
      const places = await Promise.all(
        (groups ?? []).map((group) =>
          recordPosition(
            collectionId,
            groupQuery(group, { ...query, manualView: viewId }),
            recordId,
          ),
        ),
      );
      const at = places.findIndex((place) => place !== null);
      const group = groups?.[at];
      const place = places[at];
      if (!group || place === null || place === undefined) return null;
      raise(group.key, place + 1);
      return group.key;
    },
    [groups, collectionId, query, viewId, raise],
  );

  const nothing = useCallback(() => undefined, []);
  if (!grouped) {
    return {
      count: pages.total,
      empty: pages.total === 0,
      lineAt,
      ensure: pages.ensure,
      refresh: pages.refresh,
      showMore: nothing,
      indexOf: () => -1,
      locate: async () => null,
    };
  }
  return {
    count: byGroup.answered ? lines.length : null,
    empty: byGroup.answered && byGroup.groups.every((group) => group.total === 0),
    lineAt,
    ensure: nothing,
    refresh: byGroup.reload,
    showMore: byGroup.showMore,
    indexOf,
    locate,
  };
}
