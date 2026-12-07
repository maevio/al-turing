// The results at the foot of a table (DB-30): one summary per column with a calculation, asked for
// again whenever the table loads its rows again. While new answers are on their way, the old ones
// stay, so nothing flickers.
import { useCallback, useEffect, useRef, useState } from "react";
import { type ColumnSummary, summarizeColumn, type ViewQuery } from "../../core/ipc";

export function useColumnSummaries(
  collectionId: string,
  query: ViewQuery,
  fields: string[],
  onError: (failure: unknown) => void,
) {
  const [summaries, setSummaries] = useState<ReadonlyMap<string, ColumnSummary>>(() => new Map());
  const generation = useRef(0);
  const latest = useRef({ collectionId, query, fields, onError });
  latest.current = { collectionId, query, fields, onError };
  // The order does not change what is counted.
  const key = JSON.stringify([collectionId, query.filters, query.trashed, fields]);

  const refresh = useCallback(async () => {
    generation.current++;
    const current = generation.current;
    const { collectionId, query, fields } = latest.current;
    // Without a calculation nothing is asked, and nothing renders again.
    if (fields.length === 0) {
      setSummaries((known) => (known.size === 0 ? known : new Map()));
      return;
    }
    const answers = await Promise.all(
      fields.map((field) => summarizeColumn(collectionId, query, field)),
    ).catch((failure: unknown) => {
      // A question overtaken by a newer one says nothing about the table any more.
      if (current === generation.current) throw failure;
      return null;
    });
    if (!answers || current !== generation.current) return;
    setSummaries(new Map(fields.map((field, at) => [field, answers[at] as ColumnSummary])));
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for what is asked.
  useEffect(() => {
    refresh().catch((failure: unknown) => latest.current.onError(failure));
  }, [key, refresh]);

  return { summaries, refresh };
}
