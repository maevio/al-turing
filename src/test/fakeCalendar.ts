// The calendar's data for web mode (fake backend): the rules of the Rust core (calendar.rs) in simple
// form – date values of visible collections that touch the window; deleted properties and records in
// the trash stay out.
import type * as Y from "yjs";
import type { CalendarItem, RecordRow } from "../core/ipc";
import { docOf, placesOf } from "./fakeSearch";

const DAY_MS = 86_400_000;

/** Like date_ms in the core: days at midnight UTC, times with their offset. */
function dateMs(text: string): number | null {
  const value = text.length === 10 ? Date.parse(`${text}T00:00:00Z`) : Date.parse(text);
  return Number.isNaN(value) ? null : value;
}

function touches(start: string, end: string | null, fromMs: number, toMs: number): boolean {
  const begin = dateMs(start);
  if (begin === null) return false;
  const last = (end ? dateMs(end) : null) ?? begin;
  const finish = (end ?? start).length === 10 ? last + DAY_MS : last;
  return begin < toMs && finish > fromMs;
}

export function fakeCalendarItems(
  documents: Map<string, Uint8Array[]>,
  treeDocId: string,
  records: RecordRow[],
  fromMs: number,
  toMs: number,
): CalendarItem[] {
  const places = placesOf(documents, treeDocId, records);
  const found: CalendarItem[] = [];
  const schemas = new Map<string, Map<string, string>>();
  const dateProperties = (collectionId: string) => {
    let known = schemas.get(collectionId);
    if (!known) {
      known = new Map();
      const properties = docOf(documents.get(collectionId) ?? []).getMap<Y.Map<unknown>>(
        "properties",
      );
      for (const [id, entry] of properties) {
        if (entry.get("type") === "date" && entry.get("deletedAt") == null) {
          known.set(id, String(entry.get("name") ?? ""));
        }
      }
      schemas.set(collectionId, known);
    }
    return known;
  };
  for (const record of records) {
    if (record.trashedAt !== null) continue;
    const collection = places.of(record.collectionId);
    if (!collection || collection.record) continue;
    for (const [propertyId, propertyName] of dateProperties(record.collectionId)) {
      const value = record.values[propertyId];
      if (value?.t !== "date" || !touches(value.start, value.end ?? null, fromMs, toMs)) continue;
      found.push({
        recordId: record.id,
        collectionId: record.collectionId,
        collectionTitle: collection.title,
        propertyId,
        propertyName,
        title: record.title,
        start: value.start,
        end: value.end ?? null,
        tz: value.tz ?? null,
      });
    }
  }
  return found.sort((a, b) => (dateMs(a.start) ?? 0) - (dateMs(b.start) ?? 0));
}
