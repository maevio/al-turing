// Copies a collection document into the empty document of its duplicate (NAV-14, D-133). Schema,
// views and settings come along as they are; property and option ids stay, so the copied values
// still fit. What names a record – where a view shows records moved by hand, the default template –
// names its copy instead, or nothing if the record was not copied (it is in the trash). Relations
// (D-145) within the collection link the copy's own records; one into another collection shows
// only in the copy, and the reverse side of a relation from another collection stays behind.
import * as Y from "yjs";
import { DEFAULT_TEMPLATE } from "./recordTemplates";
import { META, PROPERTIES, RELATION } from "./schema";
import { MANUAL_ORDER, VIEWS } from "./view";

/** Everything a collection document holds; the test of this module keeps the list complete. */
export const COLLECTION_ROOTS = [PROPERTIES, VIEWS, META] as const;

const clone = (value: unknown): unknown =>
  value instanceof Y.AbstractType ? value.clone() : value;

/** The collection copied and its copy. */
export interface CopiedCollection {
  source: string;
  copy: string;
}

/**
 * `records`: old record id → id of its copy, for the records and templates copied; `ids`: which
 * collection is copied into which.
 */
export function copyCollection(
  from: Y.Doc,
  to: Y.Doc,
  records: ReadonlyMap<string, string>,
  ids: CopiedCollection,
): void {
  const properties = to.getMap<unknown>(PROPERTIES);
  const views = to.getMap<unknown>(VIEWS);
  const meta = to.getMap<unknown>(META);
  to.transact(() => {
    from.getMap<unknown>(PROPERTIES).forEach((property, id) => {
      const copy = copyProperty(property, ids);
      if (copy !== null) properties.set(id, copy);
    });
    from.getMap<unknown>(VIEWS).forEach((view, id) => {
      views.set(id, view instanceof Y.Map ? copyView(view, records) : clone(view));
    });
    from.getMap<unknown>(META).forEach((value, key) => {
      if (key !== DEFAULT_TEMPLATE) meta.set(key, clone(value));
      else {
        const copy = typeof value === "string" ? records.get(value) : undefined;
        if (copy) meta.set(key, copy);
      }
    });
  });
}

/**
 * A property for the copy, or `null` for the reverse side of a relation from another collection:
 * that relation links the original, never the copy. Read from the original, like a view below.
 */
function copyProperty(property: unknown, ids: CopiedCollection): unknown {
  if (!(property instanceof Y.Map) || property.get("type") !== RELATION) return clone(property);
  const config = property.get("config");
  const read = (key: string) => (config instanceof Y.Map ? config.get(key) : undefined);
  const within = read("target") === ids.source;
  if (read("reverseOf") && !within) return null;
  const copy = property.clone();
  const settings = new Y.Map<unknown>();
  if (config instanceof Y.Map) {
    config.forEach((value, key) => {
      // A relation into another collection gets no reverse side there: it is one-way.
      if (key === "reverse" && !within) return;
      settings.set(key, key === "target" && within ? ids.copy : clone(value));
    });
  }
  copy.set("config", settings);
  return copy;
}

function copyView(view: Y.Map<unknown>, records: ReadonlyMap<string, string>): Y.Map<unknown> {
  const copy = view.clone();
  const order = view.get(MANUAL_ORDER);
  if (order instanceof Y.Map) {
    // Built from the original: a copy not yet in a document cannot be read.
    const positions = new Y.Map<unknown>();
    order.forEach((position, recordId) => {
      const id = records.get(recordId);
      if (id) positions.set(id, position);
    });
    copy.set(MANUAL_ORDER, positions);
  }
  return copy;
}
