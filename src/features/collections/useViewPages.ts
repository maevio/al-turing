// The rows of a view, loaded in pages as they scroll into sight (BH-BIG-07): a collection with
// 100,000 records is never in memory as a whole. While new answers are on their way, the table
// keeps showing what it has, so nothing flickers.
import { useCallback, useEffect, useRef, useState } from "react";
import { queryView, type RecordRow, type ViewQuery } from "../../core/ipc";

const PAGE_SIZE = 100;

interface Pages {
  total: number | null;
  rows: Map<number, RecordRow[]>;
}

const NO_PAGES: Pages = { total: null, rows: new Map() };

export interface ViewPages {
  /** How many records the view has; `null` until the first answer. */
  total: number | null;
  rowAt: (index: number) => RecordRow | undefined;
  /** Asks for the rows from `first` to `last`; `keep` is another index that must stay loaded. */
  ensure: (first: number, last: number, keep: number | null) => void;
  /** Loads what is in sight again, after a change. Resolves when the table shows it. */
  refresh: () => Promise<number>;
}

const pageOf = (index: number) => Math.floor(index / PAGE_SIZE);

/** `query` is `null` while the view asks group by group (useGroupRows): then nothing is asked. */
export function useViewPages(
  collectionId: string,
  query: ViewQuery | null,
  onError: (failure: unknown) => void,
): ViewPages {
  const [pages, setPages] = useState<Pages>(NO_PAGES);
  // Answers to an older question (another order, a change since) are thrown away.
  const generation = useRef(0);
  const loading = useRef(new Set<number>());
  const wanted = useRef(new Set<number>([0]));
  const key = JSON.stringify(query);
  const latest = useRef({ collectionId, query, onError });
  latest.current = { collectionId, query, onError };

  const fetchPage = useCallback((page: number) => {
    const { collectionId, query } = latest.current;
    return query
      ? queryView(collectionId, query, page * PAGE_SIZE, PAGE_SIZE)
      : Promise.resolve({ total: 0, rows: [] });
  }, []);

  const reload = useCallback(async (): Promise<number> => {
    generation.current++;
    const current = generation.current;
    loading.current.clear();
    if (!latest.current.query) {
      setPages(NO_PAGES);
      return 0;
    }
    const list = [...wanted.current];
    const answers = await Promise.all(list.map(fetchPage));
    if (current !== generation.current) return answers[0]?.total ?? 0;
    const total = answers.at(-1)?.total ?? 0;
    setPages({
      total,
      rows: new Map(list.map((page, at) => [page, answers[at]?.rows ?? []])),
    });
    return total;
  }, [fetchPage]);

  // A new question starts at the top: only the first page counts.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the query it asks.
  useEffect(() => {
    wanted.current = new Set([0]);
    reload().catch((failure: unknown) => latest.current.onError(failure));
  }, [key, collectionId, reload]);

  const ensure = useCallback(
    (first: number, last: number, keep: number | null) => {
      if (!latest.current.query) return;
      const needed = new Set<number>();
      for (let page = pageOf(first); page <= pageOf(last); page++) needed.add(page);
      if (keep !== null) needed.add(pageOf(keep));
      wanted.current = needed;
      const current = generation.current;
      for (const page of needed) {
        if (pages.rows.has(page) || loading.current.has(page)) continue;
        loading.current.add(page);
        fetchPage(page).then(
          (answer) => {
            loading.current.delete(page);
            if (current !== generation.current) return;
            setPages((state) => {
              const rows = new Map(state.rows);
              rows.set(page, answer.rows);
              // Far away pages are let go again; they come back when they scroll into sight.
              for (const known of rows.keys()) {
                if (!wanted.current.has(known) && Math.abs(known - page) > 3) rows.delete(known);
              }
              return { total: answer.total, rows };
            });
          },
          (failure: unknown) => {
            loading.current.delete(page);
            latest.current.onError(failure);
          },
        );
      }
    },
    [fetchPage, pages.rows],
  );

  const rowAt = useCallback(
    (index: number) => pages.rows.get(pageOf(index))?.[index % PAGE_SIZE],
    [pages.rows],
  );

  return { total: pages.total, rowAt, ensure, refresh: reload };
}
