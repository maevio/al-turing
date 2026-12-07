// Back/forward history of opened pages (NAV-08), like in a browser. Pages that are in the trash or
// deleted are skipped instead of reopened.

export interface History {
  entries: readonly string[];
  /** Position of the open page in `entries`; -1 while nothing was opened. */
  index: number;
}

export const emptyHistory: History = { entries: [], index: -1 };

/** Enough for a working session; the oldest entries fall out first. */
const MAX_ENTRIES = 100;

/** Opening a page drops everything ahead of the current position, as in a browser. */
export function visit(history: History, pageId: string): History {
  if (history.entries[history.index] === pageId) return history;
  const entries = [...history.entries.slice(0, history.index + 1), pageId].slice(-MAX_ENTRIES);
  return { entries, index: entries.length - 1 };
}

/** The nearest available page in the given direction, or null if there is none. */
export function step(
  history: History,
  direction: -1 | 1,
  isAvailable: (pageId: string) => boolean,
): { history: History; pageId: string } | null {
  for (let index = history.index + direction; index >= 0; index += direction) {
    const pageId = history.entries[index];
    if (pageId === undefined) return null;
    if (isAvailable(pageId)) return { history: { ...history, index }, pageId };
  }
  return null;
}
