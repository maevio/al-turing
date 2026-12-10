// Web mode's stand-in for relations between records (DB-15; the real rules live in
// crates/notiz-core/src/collection/links.rs and are tested there, D-145). Only what the web tests
// need, nothing here runs in the app.
import type { CellValue, LinkedRecord, RecordRow } from "../core/ipc";
import type { FakeSchema } from "./fakeValues";

/**
 * "<owning record>/<property>/<linked record>" → when it was linked. A counter instead of a time:
 * only the order counts, and two links never tie.
 */
const linkedAt = new Map<string, number>();
let clock = 0;

const keyOf = (recordId: string, propertyId: string, linkedId: string) =>
  `${recordId}/${propertyId}/${linkedId}`;

export function resetFakeLinks(): void {
  linkedAt.clear();
  clock = 0;
}

/** The records a record links through a property, in the order they were linked. */
export function linkedIds(recordId: string, propertyId: string): string[] {
  const prefix = `${recordId}/${propertyId}/`;
  return [...linkedAt]
    .filter(([key]) => key.startsWith(prefix))
    .sort((a, b) => a[1] - b[1])
    .map(([key]) => key.slice(prefix.length));
}

/** The owning records that link a record through a property, in the order they linked it. */
export function owningIds(propertyId: string, linkedId: string): string[] {
  const suffix = `/${propertyId}/${linkedId}`;
  return [...linkedAt]
    .filter(([key]) => key.endsWith(suffix))
    .sort((a, b) => a[1] - b[1])
    .map(([key]) => key.slice(0, -suffix.length));
}

/**
 * Changes links like the core: links that stay keep their place, new ones come last in the order
 * sent, and links the interface does not show stay. Returns the value before.
 */
function setLinks(
  before: string[],
  ids: string[],
  shown: (id: string) => boolean,
  key: (id: string) => string,
): CellValue | null {
  const wanted = [...ids, ...before.filter((id) => !ids.includes(id) && !shown(id))];
  for (const id of before) if (!wanted.includes(id)) linkedAt.delete(key(id));
  for (const id of wanted) if (!linkedAt.has(key(id))) linkedAt.set(key(id), ++clock);
  return before.length > 0 ? { t: "relation", v: before } : null;
}

/** Sets the links of a relation from its owning side; returns the value before. */
export function setFakeLinks(
  recordId: string,
  propertyId: string,
  ids: string[],
  shown: (id: string) => boolean,
): CellValue | null {
  return setLinks(linkedIds(recordId, propertyId), ids, shown, (id) =>
    keyOf(recordId, propertyId, id),
  );
}

/**
 * Sets which owning records link a record, from the reverse side of a two-way relation: the links
 * change in the owning records, as in the core. Only records of the owning collection count (a
 * duplicate of it keeps the property's id). Returns the value before.
 */
export function setFakeReverse(
  recordId: string,
  ownerProperty: string,
  ownerIds: string[],
  shown: (id: string) => boolean,
  owning: (id: string) => boolean,
): CellValue | null {
  const before = owningIds(ownerProperty, recordId).filter(owning);
  return setLinks(before, ownerIds, shown, (owner) => keyOf(owner, ownerProperty, recordId));
}

/**
 * Gives a copy of a record the links of the original, in their order. For a duplicated collection,
 * links of its relations within the collection (`own`) point to the copies (`copies`), or go if
 * the record was not copied.
 */
export function copyFakeLinks(
  sourceId: string,
  copyId: string,
  own: ReadonlySet<string> = new Set(),
  copies: ReadonlyMap<string, string> = new Map(),
): void {
  const prefix = `${sourceId}/`;
  const links = [...linkedAt].filter(([key]) => key.startsWith(prefix)).sort((a, b) => a[1] - b[1]);
  for (const [key] of links) {
    const [propertyId = "", linkedId = ""] = key.slice(prefix.length).split("/");
    const target = own.has(propertyId) ? copies.get(linkedId) : linkedId;
    if (target) linkedAt.set(keyOf(copyId, propertyId, target), ++clock);
  }
}

const shownRecord = (row: RecordRow): LinkedRecord => ({
  id: row.id,
  title: row.title,
  icon: row.icon,
});

/**
 * The linked records of a row, as the core fills them in: records in the trash are left out, a
 * reverse property lists the records of the owning collection that link to the row.
 */
export function fakeLinksOf(
  row: RecordRow,
  schema: FakeSchema,
  records: RecordRow[],
  schemaOf: (collectionId: string) => FakeSchema,
): Record<string, LinkedRecord[]> {
  const links: Record<string, LinkedRecord[]> = {};
  for (const [propertyId, property] of Object.entries(schema)) {
    if (property.type !== "relation" || property.deleted || !property.target) continue;
    const owner = property.reverseOf;
    if (owner) {
      const owning = schemaOf(property.target)[owner];
      if (!owning || owning.deleted || owning.type !== "relation" || owning.reverseOf) continue;
      if (owning.target !== row.collectionId) continue;
    }
    const ids = owner ? owningIds(owner, row.id) : linkedIds(row.id, propertyId);
    const linked = ids.flatMap((id) => {
      const other = records.find((candidate) => candidate.id === id);
      return other && other.collectionId === property.target && other.trashedAt === null
        ? [shownRecord(other)]
        : [];
    });
    if (linked.length > 0) links[propertyId] = linked;
  }
  return links;
}
