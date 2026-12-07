// The records of groups (DB-19, DB-29): one question per group, each with its count and its first
// records, so that a group with 50,000 records costs no more than one with 50. A folded group only
// asks for its count. More records of a group are loaded on request, a page at a time.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  queryView,
  type RecordRow,
  type ViewFilter,
  type ViewPage,
  type ViewQuery,
} from "../../core/ipc";
import type { RecordGroup } from "./groups";
import type { ViewSort } from "./view";

const MAX_ANSWER = 500;
const NO_GROUPS: RecordGroup[] = [];

export interface GroupRows {
  group: RecordGroup;
  /** The first records of the group, in the order of the view; none while it is folded. */
  rows: RecordRow[];
  total: number;
}

/** The first records of a group; one answer of the core holds at most `MAX_ANSWER` of them. */
async function rowsUpTo(collectionId: string, query: ViewQuery, limit: number): Promise<ViewPage> {
  // Asked for none, the core still counts them.
  const offsets =
    limit === 0
      ? [0]
      : Array.from({ length: Math.ceil(limit / MAX_ANSWER) }, (_, at) => at * MAX_ANSWER);
  const pages = await Promise.all(
    offsets.map((offset) =>
      queryView(collectionId, query, offset, Math.min(MAX_ANSWER, limit - offset)),
    ),
  );
  return { total: pages[0]?.total ?? 0, rows: pages.flatMap((page) => page.rows) };
}

export interface GroupOptions {
  collectionId: string;
  /** `null`: not grouped, nothing is asked. */
  groups: RecordGroup[] | null;
  sorts: ViewSort[];
  filters: ViewFilter[];
  /** The view whose order by hand counts when nothing is sorted. */
  manualView: string;
  /** Keys of the groups that only count. */
  folded: readonly string[];
  /** How many records a group shows at first, and how many more each time. */
  pageSize: number;
  onError: (failure: unknown) => void;
}

export function groupQuery(
  group: RecordGroup,
  { sorts, filters, manualView }: Pick<GroupOptions, "sorts" | "filters" | "manualView">,
): ViewQuery {
  return {
    sorts,
    filters: [group.filter, ...filters],
    trashed: false,
    ...(sorts.length === 0 ? { manualView } : {}),
  };
}

export function useGroupRows(options: GroupOptions) {
  // By key: the groups themselves (names, colors) are always the current ones.
  const [loaded, setLoaded] = useState<Map<string, { rows: RecordRow[]; total: number }>>(
    () => new Map(),
  );
  // Until the first answer, the groups have no counts yet: nothing is said to be empty.
  const [answered, setAnswered] = useState(false);
  const limits = useRef(new Map<string, number>());
  const generation = useRef(0);
  const latest = useRef(options);
  latest.current = options;
  const groups = options.groups ?? NO_GROUPS;
  const key = JSON.stringify([
    options.groups === null,
    groups.map((group) => [group.key, group.filter]),
    options.sorts,
    options.filters,
    options.manualView,
    options.folded,
    options.collectionId,
  ]);

  const reload = useCallback(async () => {
    generation.current++;
    const current = generation.current;
    const { collectionId, groups, folded, pageSize } = latest.current;
    if (!groups) {
      setLoaded((known) => (known.size === 0 ? known : new Map()));
      setAnswered(false);
      return;
    }
    const pages = await Promise.all(
      groups.map((group) =>
        rowsUpTo(
          collectionId,
          groupQuery(group, latest.current),
          folded.includes(group.key) ? 0 : (limits.current.get(group.key) ?? pageSize),
        ),
      ),
    ).catch((failure: unknown) => {
      // A question overtaken by a newer one says nothing about the view any more.
      if (current === generation.current) throw failure;
      return null;
    });
    if (!pages || current !== generation.current) return;
    setLoaded(
      new Map(
        groups.map((group, at) => [
          group.key,
          { rows: pages[at]?.rows ?? [], total: pages[at]?.total ?? 0 },
        ]),
      ),
    );
    setAnswered(true);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for what is asked.
  useEffect(() => {
    reload().catch((failure: unknown) => latest.current.onError(failure));
  }, [key, reload]);

  const raise = useCallback((groupKey: string, atLeast: number) => {
    const { pageSize } = latest.current;
    const now = limits.current.get(groupKey) ?? pageSize;
    if (atLeast > now) limits.current.set(groupKey, Math.ceil(atLeast / pageSize) * pageSize);
  }, []);

  const showMore = useCallback(
    (groupKey: string) => {
      const { pageSize } = latest.current;
      raise(groupKey, (limits.current.get(groupKey) ?? pageSize) + pageSize);
      reload().catch((failure: unknown) => latest.current.onError(failure));
    },
    [raise, reload],
  );

  const shown = useMemo(
    () =>
      groups.map(
        (group): GroupRows => ({
          group,
          rows: loaded.get(group.key)?.rows ?? [],
          total: loaded.get(group.key)?.total ?? 0,
        }),
      ),
    [groups, loaded],
  );

  return { groups: shown, answered, reload, showMore, raise };
}
