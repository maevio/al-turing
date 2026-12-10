// The schema of a collection (DB-01, DB-33; docs/DATABASES.md §3, §7): its properties live in the
// collection document, which the frontend edits directly like a page document. Deleting is soft
// (`deletedAt`), so a property and every value it had come back with "restore".
import { generateKeyBetween } from "fractional-indexing";
import * as Y from "yjs";

/** Property types (DB-04…DB-11). */
export const PROPERTY_TYPES = [
  "text",
  "number",
  "select",
  "multiSelect",
  "status",
  "date",
  "checkbox",
  "url",
  "email",
  "phone",
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

/**
 * A relation (DB-15, D-145): links records of a target collection. It keeps its type, so it is not
 * among the types a property changes between.
 */
export const RELATION = "relation";
export type NewPropertyType = PropertyType | typeof RELATION;
/** The types a new property can have. */
export const NEW_PROPERTY_TYPES: readonly NewPropertyType[] = [...PROPERTY_TYPES, RELATION];

/** The three fixed phases of a status (DB-08) in their order: not begun, under way, done. */
export const PHASES = ["todo", "doing", "done"] as const;
export type Phase = (typeof PHASES)[number];

export const isPhase = (value: unknown): value is Phase =>
  (PHASES as readonly unknown[]).includes(value);

/** Colors of options; the theme defines one token per color (`optionGray`, …). */
export const OPTION_COLORS = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "red",
] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];

export interface PropertyOption {
  id: string;
  name: string;
  color: OptionColor;
  sortKey: string;
  deletedAt: number | null;
  /** Where the option stands in a status; anything else than a phase counts as the first. */
  phase: Phase;
}

/** An option still to be made: a status option names its phase; without a color it takes the next. */
export interface NewOption {
  name: string;
  phase?: Phase;
  color?: OptionColor;
}

/** How numbers are shown (DB-05); the stored value stays the number as entered. */
export const NUMBER_STYLES = ["plain", "percent", "EUR", "USD", "GBP", "CHF"] as const;
export type NumberStyle = (typeof NUMBER_STYLES)[number];

/** Settings of a property that only change how values are shown and entered. */
export interface PropertyConfig {
  numberStyle: NumberStyle;
  /** Fixed decimal places; `null` shows what the number has. */
  decimals: number | null;
  bar: boolean;
  /** Dates (DB-09): with a time of day, and as a range. */
  withTime: boolean;
  range: boolean;
  /** Relations (DB-15): the collection whose records it lists. */
  target: string | null;
  /** On the owning property of a two-way relation: the property that shows it in the target. */
  reverse: string | null;
  /** On that property in the target: the owning property it shows from the other side. */
  reverseOf: string | null;
}

export interface Property {
  id: string;
  name: string;
  type: string;
  sortKey: string;
  deletedAt: number | null;
  /** All options in their order, deleted ones too (their values show "deleted option"). */
  options: PropertyOption[];
  config: PropertyConfig;
}

export const PROPERTIES = "properties";
export const META = "meta";
const SCHEMA_VERSION = 1;

const propertiesMap = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(PROPERTIES);

/** Marks a new collection document with its format version (once). */
export function initCollection(doc: Y.Doc): void {
  const meta = doc.getMap<unknown>(META);
  if (meta.has("schemaVersion")) return;
  doc.transact(() => meta.set("schemaVersion", SCHEMA_VERSION));
}

const byKey = (a: { sortKey: string; id: string }, b: { sortKey: string; id: string }) =>
  a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1;

const textOf = (entry: Y.Map<unknown>, key: string, fallback: string) => {
  const value = entry.get(key);
  return typeof value === "string" ? value : fallback;
};

const timeOf = (entry: Y.Map<unknown>) => {
  const deletedAt = entry.get("deletedAt");
  return typeof deletedAt === "number" ? deletedAt : null;
};

function readOptions(entry: Y.Map<unknown>): PropertyOption[] {
  const options = entry.get("options");
  if (!(options instanceof Y.Map)) return [];
  return [...(options as Y.Map<Y.Map<unknown>>)]
    .map(([id, option]) => {
      const color = textOf(option, "color", "gray");
      return {
        id,
        name: textOf(option, "name", ""),
        color: (OPTION_COLORS as readonly string[]).includes(color)
          ? (color as OptionColor)
          : "gray",
        sortKey: textOf(option, "sortKey", "a0"),
        deletedAt: timeOf(option),
        phase: isPhase(option.get("phase")) ? (option.get("phase") as Phase) : "todo",
      };
    })
    .sort(byKey);
}

function readConfig(entry: Y.Map<unknown>): PropertyConfig {
  const config = entry.get("config");
  const get = (key: string) => (config instanceof Y.Map ? config.get(key) : undefined);
  const style = get("numberStyle");
  const decimals = get("decimals");
  const id = (key: string) => {
    const value = get(key);
    return typeof value === "string" && value !== "" ? value : null;
  };
  return {
    numberStyle: (NUMBER_STYLES as readonly unknown[]).includes(style)
      ? (style as NumberStyle)
      : "plain",
    decimals: typeof decimals === "number" ? decimals : null,
    bar: get("bar") === true,
    withTime: get("withTime") === true,
    range: get("range") === true,
    target: id("target"),
    reverse: id("reverse"),
    reverseOf: id("reverseOf"),
  };
}

function read(id: string, entry: Y.Map<unknown>): Property {
  return {
    id,
    name: textOf(entry, "name", ""),
    type: textOf(entry, "type", "text"),
    sortKey: textOf(entry, "sortKey", "a0"),
    deletedAt: timeOf(entry),
    options: readOptions(entry),
    config: readConfig(entry),
  };
}

/** The properties in their order (byte-wise like the core, ties by id); deleted ones only if asked. */
export function properties(doc: Y.Doc, options: { deleted?: boolean } = {}): Property[] {
  return [...propertiesMap(doc)]
    .map(([id, entry]) => read(id, entry))
    .filter((property) => (property.deletedAt !== null) === (options.deleted ?? false))
    .sort(byKey);
}

function entryOf(doc: Y.Doc, id: string): Y.Map<unknown> {
  const entry = propertiesMap(doc).get(id);
  if (!entry) throw new Error(`property ${id} does not exist`);
  return entry;
}

/** Adds a property at the end, with these options; returns its id. */
export function addProperty(
  doc: Y.Doc,
  name: string,
  type: NewPropertyType,
  options: NewOption[] = [],
): string {
  const id = crypto.randomUUID();
  const last = properties(doc).at(-1)?.sortKey ?? null;
  doc.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set("name", name);
    entry.set("type", type);
    entry.set("sortKey", generateKeyBetween(last, null));
    entry.set("config", new Y.Map<unknown>());
    // Created right away: two devices creating it later would each make their own, and the
    // options of one of them would be lost when they merge.
    entry.set("options", new Y.Map<unknown>());
    entry.set("deletedAt", null);
    propertiesMap(doc).set(id, entry);
    for (const option of options) addOption(doc, id, option.name, option.phase, option.color);
  });
  return id;
}

/** Adds a relation to the records of `target` at the end; returns its id. */
export function addRelation(doc: Y.Doc, name: string, target: string): string {
  let id = "";
  doc.transact(() => {
    id = addProperty(doc, name, RELATION);
    setPropertyConfig(doc, id, "target", target);
  });
  return id;
}

/**
 * Adds the reverse property of a two-way relation (D-145): it lists the records of `owningCollection`
 * that link a record through `ownerId`, and is written from either side. Returns its id.
 */
export function addReverseRelation(
  doc: Y.Doc,
  name: string,
  owningCollection: string,
  ownerId: string,
): string {
  let id = "";
  doc.transact(() => {
    id = addProperty(doc, name, RELATION);
    setPropertyConfig(doc, id, "target", owningCollection);
    setPropertyConfig(doc, id, "reverseOf", ownerId);
  });
  return id;
}

/** Renaming keeps every value: values point to the property's id, not its name (CONCEPTS 3.5). */
export function renameProperty(doc: Y.Doc, id: string, name: string): void {
  const entry = entryOf(doc, id);
  doc.transact(() => entry.set("name", name));
}

/** Moves a property to `index` among the properties in use. */
export function moveProperty(doc: Y.Doc, id: string, index: number): void {
  const others = properties(doc).filter((property) => property.id !== id);
  const clamped = Math.max(0, Math.min(index, others.length));
  const before = others[clamped - 1]?.sortKey ?? null;
  const after = others[clamped]?.sortKey ?? null;
  // Equal keys (from two devices) cannot take a key between them; going after the later one works.
  const key =
    before !== null && after !== null && before >= after
      ? generateKeyBetween(after, null)
      : generateKeyBetween(before, after);
  const entry = entryOf(doc, id);
  doc.transact(() => entry.set("sortKey", key));
}

/** Soft delete (DB-33): the property and its values stay and can be restored. */
export function deleteProperty(doc: Y.Doc, id: string, now: number): void {
  const entry = entryOf(doc, id);
  doc.transact(() => entry.set("deletedAt", now));
}

export function restoreProperty(doc: Y.Doc, id: string): void {
  const entry = entryOf(doc, id);
  doc.transact(() => entry.set("deletedAt", null));
}

/**
 * Changes the type; the values in the records stay as they are and are converted when read (§7).
 * `newOptions` become options in the same step, so that the values convert right away.
 */
export function changePropertyType(
  doc: Y.Doc,
  id: string,
  type: PropertyType,
  newOptions: NewOption[] = [],
): void {
  const entry = entryOf(doc, id);
  doc.transact(() => {
    for (const option of newOptions) {
      addOption(doc, id, option.name, option.phase, option.color);
    }
    entry.set("type", type);
  });
}

/** Changes a display setting of a property (kept when the type changes back and forth). */
export function setPropertyConfig(
  doc: Y.Doc,
  id: string,
  key: keyof PropertyConfig,
  value: PropertyConfig[keyof PropertyConfig],
): void {
  const entry = entryOf(doc, id);
  doc.transact(() => {
    let config = entry.get("config");
    if (!(config instanceof Y.Map)) {
      config = new Y.Map<unknown>();
      entry.set("config", config);
    }
    (config as Y.Map<unknown>).set(key, value);
  });
}

function optionsMap(entry: Y.Map<unknown>): Y.Map<Y.Map<unknown>> {
  const options = entry.get("options");
  if (options instanceof Y.Map) return options as Y.Map<Y.Map<unknown>>;
  const created = new Y.Map<Y.Map<unknown>>();
  entry.set("options", created);
  return created;
}

/**
 * Adds an option at the end, with the next color in turn (DB-06); returns its id. Only options of a
 * status get a phase: the core converts a selection by phase only where its options have one.
 */
export function addOption(
  doc: Y.Doc,
  propertyId: string,
  name: string,
  phase?: Phase,
  color?: OptionColor,
): string {
  const entry = entryOf(doc, propertyId);
  const existing = readOptions(entry);
  const id = crypto.randomUUID();
  doc.transact(() => {
    const option = new Y.Map<unknown>();
    option.set("name", name);
    option.set("color", color ?? OPTION_COLORS[existing.length % OPTION_COLORS.length] ?? "gray");
    option.set("sortKey", generateKeyBetween(existing.at(-1)?.sortKey ?? null, null));
    option.set("deletedAt", null);
    if (phase) option.set("phase", phase);
    optionsMap(entry).set(id, option);
  });
  return id;
}

function optionOf(doc: Y.Doc, propertyId: string, optionId: string): Y.Map<unknown> {
  const option = optionsMap(entryOf(doc, propertyId)).get(optionId);
  if (!option) throw new Error(`option ${optionId} does not exist`);
  return option;
}

export function renameOption(doc: Y.Doc, propertyId: string, optionId: string, name: string): void {
  const option = optionOf(doc, propertyId, optionId);
  doc.transact(() => option.set("name", name));
}

/** Moves a status option to another phase; its values move along (DB-08). */
export function setOptionPhase(
  doc: Y.Doc,
  propertyId: string,
  optionId: string,
  phase: Phase,
): void {
  const option = optionOf(doc, propertyId, optionId);
  doc.transact(() => option.set("phase", phase));
}

export function setOptionColor(
  doc: Y.Doc,
  propertyId: string,
  optionId: string,
  color: OptionColor,
): void {
  const option = optionOf(doc, propertyId, optionId);
  doc.transact(() => option.set("color", color));
}

/** Soft delete: values with this option stay and show "deleted option" until they are changed. */
export function deleteOption(doc: Y.Doc, propertyId: string, optionId: string, now: number): void {
  const option = optionOf(doc, propertyId, optionId);
  doc.transact(() => option.set("deletedAt", now));
}

export function restoreOption(doc: Y.Doc, propertyId: string, optionId: string): void {
  const option = optionOf(doc, propertyId, optionId);
  doc.transact(() => option.set("deletedAt", null));
}
