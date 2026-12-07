// The marker overview (M14-7, NAV-21) as data: places from the core grouped by marker, by page or by
// the day the page was last edited. Pure functions, so the rules are easy to test.
import { CHECKLIST, type MarkerPlace } from "../../core/ipc";

export type GroupBy = "marker" | "page" | "date";
export const GROUP_BY: readonly GroupBy[] = ["marker", "page", "date"];

export type DateBucket = "today" | "yesterday" | "week" | "older" | "unknown";
const DATE_ORDER: readonly DateBucket[] = ["today", "yesterday", "week", "older", "unknown"];

/** A block in the overview with the markers shown for it. */
export interface Row {
  key: string;
  pageId: string;
  title: string;
  path: string[];
  blockId: string;
  context: string;
  markers: { markerId: string; doneAt: number | null }[];
}

export type Group =
  | { key: string; kind: "marker"; markerId: string; rows: Row[] }
  | { key: string; kind: "page"; pageId: string; title: string; path: string[]; rows: Row[] }
  | { key: string; kind: "date"; bucket: DateBucket; rows: Row[] };

const DAY = 24 * 60 * 60 * 1000;

/** Which day group a page edited at `at` belongs to, seen from `now` (local days). */
export function dateBucket(at: number | null, now: Date): DateBucket {
  if (at === null) return "unknown";
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at >= today) return "today";
  if (at >= today - DAY) return "yesterday";
  if (at >= today - 6 * DAY) return "week";
  return "older";
}

/** One row per block, markers in the order of the definitions (check list first). */
function rowsOf(places: MarkerPlace[], rank: (markerId: string) => number): Row[] {
  const rows = new Map<string, Row>();
  for (const place of places) {
    const key = `${place.pageId}\u0000${place.blockId}`;
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        pageId: place.pageId,
        title: place.title,
        path: place.path,
        blockId: place.blockId,
        context: place.context,
        markers: [],
      };
      rows.set(key, row);
    }
    row.markers.push({ markerId: place.markerId, doneAt: place.doneAt });
  }
  for (const row of rows.values()) {
    row.markers.sort((a, b) => rank(a.markerId) - rank(b.markerId));
  }
  return [...rows.values()];
}

/**
 * Groups the places. `markerIds` are the existing markers in their order: places of deleted markers
 * stay out (they come back with the marker). Without `showDone`, ticked-off places stay out.
 */
export function groupPlaces(
  places: MarkerPlace[],
  by: GroupBy,
  markerIds: string[],
  showDone: boolean,
  now: Date,
): Group[] {
  const order = [CHECKLIST, ...markerIds];
  const rank = (markerId: string) => order.indexOf(markerId);
  const shown = places.filter(
    (place) => rank(place.markerId) >= 0 && (showDone || place.doneAt === null),
  );
  if (by === "marker") {
    return order.flatMap((markerId) => {
      const rows = rowsOf(
        shown.filter((place) => place.markerId === markerId),
        rank,
      );
      return rows.length > 0 ? [{ key: markerId, kind: "marker" as const, markerId, rows }] : [];
    });
  }
  if (by === "page") {
    const pages = new Map<string, MarkerPlace[]>();
    for (const place of shown) pages.set(place.pageId, [...(pages.get(place.pageId) ?? []), place]);
    const sortKey = (place: MarkerPlace) =>
      [...place.path, place.title, place.pageId].join("\u0000");
    return [...pages.values()]
      .sort((a, b) => {
        const [first, second] = [a[0], b[0]];
        if (!first || !second) return 0;
        return sortKey(first) < sortKey(second) ? -1 : sortKey(first) > sortKey(second) ? 1 : 0;
      })
      .flatMap((list) => {
        const first = list[0];
        if (!first) return [];
        return [
          {
            key: first.pageId,
            kind: "page" as const,
            pageId: first.pageId,
            title: first.title,
            path: first.path,
            rows: rowsOf(list, rank),
          },
        ];
      });
  }
  return DATE_ORDER.flatMap((bucket) => {
    const rows = rowsOf(
      shown.filter((place) => dateBucket(place.editedAt, now) === bucket),
      rank,
    );
    return rows.length > 0 ? [{ key: bucket, kind: "date" as const, bucket, rows }] : [];
  });
}
