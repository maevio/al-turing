// Web mode's stand-in for the conversion of values when a property changes its type (the real
// rules live in crates/notiz-core/src/collection/values.rs and are tested there; D-71). Only what
// the web tests need, nothing here runs in the app.
import * as Y from "yjs";
import type {
  CellValue,
  ColumnSummary,
  CsvHeaders,
  CsvPreview,
  RecordRow,
  TypeChangePreview,
  ViewFilter,
  ViewQuery,
} from "../core/ipc";
import {
  isLinkKind,
  plausibleEmail,
  plausiblePhone,
  plausibleUrl,
} from "../features/collections/linkValues";

interface FakeOption {
  id: string;
  name: string;
  sortKey: string;
  /** Of a status option (DB-08); empty for the others. */
  phase: string;
  deleted: boolean;
}

const PHASES = ["todo", "doing", "done"];
const rankOf = (option: FakeOption | undefined) => Math.max(0, PHASES.indexOf(option?.phase ?? ""));

export type FakeSchema = Record<
  string,
  {
    name: string;
    type: string;
    options: FakeOption[];
    /** Of a relation (DB-15): the collection it lists, and on a reverse property the owning one. */
    target: string;
    reverseOf: string;
    deleted: boolean;
  }
>;

const stringOf = (value: unknown) => (typeof value === "string" ? value : "");

export function fakeSchema(updates: Uint8Array[] | undefined): FakeSchema {
  const doc = new Y.Doc();
  for (const update of updates ?? []) Y.applyUpdate(doc, update);
  const schema: FakeSchema = {};
  doc.getMap<Y.Map<unknown>>("properties").forEach((entry, id) => {
    const options = entry.get("options");
    const config = entry.get("config");
    const setting = (key: string) =>
      stringOf(config instanceof Y.Map ? config.get(key) : undefined);
    schema[id] = {
      name: stringOf(entry.get("name")),
      type: stringOf(entry.get("type")),
      target: setting("target"),
      reverseOf: setting("reverseOf"),
      deleted: typeof entry.get("deletedAt") === "number",
      options:
        options instanceof Y.Map
          ? [...(options as Y.Map<Y.Map<unknown>>)]
              .map(([optionId, option]) => ({
                id: optionId,
                name: stringOf(option.get("name")),
                sortKey: stringOf(option.get("sortKey")),
                phase: stringOf(option.get("phase")),
                deleted: typeof option.get("deletedAt") === "number",
              }))
              .sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1))
          : [],
    };
  });
  return schema;
}

/** The text of a value that is one: a text, an address or a phone number. */
function textOf(value: CellValue): string | null {
  return value.t === "text" ||
    value.t === "richText" ||
    value.t === "url" ||
    value.t === "email" ||
    value.t === "phone"
    ? value.v
    : null;
}

function asText(value: CellValue, options: FakeOption[]): string {
  const name = (id: string) => options.find((option) => option.id === id)?.name ?? id;
  switch (value.t) {
    case "text":
    case "richText":
    case "url":
    case "email":
    case "phone":
      return value.v;
    case "number":
      return String(value.v);
    case "select":
    case "status":
      return name(value.v);
    case "multiSelect":
      return value.v.map(name).join(", ");
    case "date":
      return value.end ? `${value.start} – ${value.end}` : value.start;
    case "checkbox":
      return value.v ? "✓" : "✗";
    case "raw":
      return value.text;
    case "relation":
      return value.v.join(", ");
  }
}

function shown(value: CellValue, type: string, options: FakeOption[]): CellValue {
  if (value.t === type || (value.t === "richText" && type === "text")) return value;
  if (value.t === "richText") return shown({ t: "text", v: value.v }, type, options);
  const named = (text: string) =>
    options.find((option) => option.name.toLowerCase() === text.trim().toLowerCase())?.id;
  const raw: CellValue = { t: "raw", text: asText(value, options) };
  if (type === "text" && value.t !== "checkbox") return { t: "text", v: asText(value, options) };
  // Addresses and phone numbers come from texts that look like them, also from each other.
  if (isLinkKind(type)) {
    const source = textOf(value);
    const plausible = { url: plausibleUrl, email: plausibleEmail, phone: plausiblePhone }[type];
    const v = source === null ? null : plausible(source);
    return v === null ? raw : { t: type, v };
  }
  if (value.t === "text") {
    const text = value.v;
    if (type === "number") {
      const number = Number(text.trim().replace(",", "."));
      return text.trim() && Number.isFinite(number) ? { t: "number", v: number } : raw;
    }
    if (type === "select") {
      const id = named(text);
      return id ? { t: "select", v: id } : raw;
    }
    if (type === "multiSelect") {
      const ids = text.split(",").map(named);
      return ids.every(Boolean) ? { t: "multiSelect", v: ids as string[] } : raw;
    }
  }
  if ((value.t === "select" || value.t === "status") && type === "multiSelect") {
    return { t: "multiSelect", v: [value.v] };
  }
  if (value.t === "multiSelect" && type === "select" && value.v[0]) {
    return { t: "select", v: value.v[0] };
  }
  // Status (DB-08): the option stays the same; a checked box is done.
  const inUse = (id: string) => options.find((option) => option.id === id && !option.deleted);
  if (type === "status") {
    if (value.t === "text") {
      const id = named(value.v);
      return id ? { t: "status", v: id } : raw;
    }
    if (value.t === "select") return { t: "status", v: value.v };
    if (value.t === "multiSelect" && value.v[0]) return { t: "status", v: value.v[0] };
    if (value.t === "checkbox") {
      const wanted = value.v ? "done" : "todo";
      const first = options.find((option) => !option.deleted && PHASES[rankOf(option)] === wanted);
      return first ? { t: "status", v: first.id } : raw;
    }
  }
  if (value.t === "status" && type === "select") return { t: "select", v: value.v };
  if (type === "checkbox" && (value.t === "status" || value.t === "select")) {
    const option = inUse(value.v);
    const phased = options.some((one) => one.id === value.v && one.phase !== "");
    if (value.t === "status" || phased) {
      return { t: "checkbox", v: option !== undefined && PHASES[rankOf(option)] === "done" };
    }
  }
  return raw;
}

export function shownValues(
  values: Record<string, CellValue>,
  schema: FakeSchema,
): Record<string, CellValue> {
  return Object.fromEntries(
    Object.entries(values).map(([id, value]) => {
      const property = schema[id];
      return [id, property ? shown(value, property.type, property.options) : value];
    }),
  );
}

export function previewTypeChange(
  stored: CellValue[],
  options: FakeOption[],
  newType: string,
): TypeChangePreview {
  const known = [...options];
  const newOptions: string[] = [];
  if (newType === "select" || newType === "multiSelect" || newType === "status") {
    for (const value of stored) {
      if (value.t !== "text" && value.t !== "richText") continue;
      const parts = newType === "multiSelect" ? value.v.split(",") : [value.v];
      for (const part of parts.map((text) => text.trim()).filter(Boolean)) {
        if (known.some((option) => option.name.toLowerCase() === part.toLowerCase())) continue;
        newOptions.push(part);
        known.push({ id: `new:${part}`, name: part, sortKey: "", phase: "", deleted: false });
      }
    }
  }
  // A status without options gets one per phase (status.ts).
  if (newType === "status" && known.every((option) => option.deleted)) {
    for (const phase of PHASES) {
      known.push({ id: `new:${phase}`, name: "", sortKey: "", phase, deleted: false });
    }
  }
  const raw = stored
    .map((value) => shown(value, newType, known))
    .flatMap((value) => (value.t === "raw" ? [value.text] : []));
  return {
    values: stored.length,
    notConvertible: raw.length,
    examples: raw.slice(0, 5),
    newOptions,
  };
}

/** The order of a view; empty values stay at the end in both directions, like in the core. */
export function sortRows(
  rows: RecordRow[],
  sorts: ViewQuery["sorts"],
  schema: FakeSchema,
  manual: Record<string, number> = {},
): RecordRow[] {
  const keyOf = (row: RecordRow, field: string): string | number | null => {
    if (field === "@title") return row.title.toLocaleLowerCase("de") || null;
    if (field === "@created") return row.createdAt;
    if (field === "@changed") return row.updatedAt;
    const value = row.values[field];
    const options = schema[field]?.options ?? [];
    if (!value) return null;
    switch (value.t) {
      case "number":
        return value.v;
      case "checkbox":
        return value.v ? 1 : 0;
      case "date":
        return value.start;
      case "select":
        return options.findIndex((option) => option.id === value.v);
      case "status": {
        // By phase, then in the order of the options.
        const at = options.findIndex((option) => option.id === value.v);
        // Like the core: a deleted option has no place and goes last with the empty values.
        return at === -1 || options[at]?.deleted ? null : rankOf(options[at]) * 100_000 + at;
      }
      case "multiSelect":
        return Math.min(...value.v.map((id) => options.findIndex((option) => option.id === id)));
      case "text":
      case "richText":
      case "url":
      case "email":
      case "phone":
        return value.v.toLocaleLowerCase("de");
      case "raw":
      case "relation":
        return null;
    }
  };
  return [...rows].sort((a, b) => {
    for (const { field, descending } of sorts) {
      const [left, right] = [keyOf(a, field), keyOf(b, field)];
      if (left === right) continue;
      if (left === null) return 1;
      if (right === null) return -1;
      // Like the core's text order: umlauts next to their base letters.
      const order =
        typeof left === "string" && typeof right === "string"
          ? left.localeCompare(right, "de")
          : left < right
            ? -1
            : 1;
      return descending ? -order : order;
    }
    return (
      (manual[a.id] ?? a.createdAt) - (manual[b.id] ?? b.createdAt) || a.createdAt - b.createdAt
    );
  });
}

/** Where records were moved by hand in a view. */
export function fakeManualOrder(
  updates: Uint8Array[] | undefined,
  viewId: string,
): Record<string, number> {
  const doc = new Y.Doc();
  for (const update of updates ?? []) Y.applyUpdate(doc, update);
  const order = doc.getMap<Y.Map<unknown>>("views").get(viewId)?.get("manualOrder");
  return order instanceof Y.Map ? (Object.fromEntries(order) as Record<string, number>) : {};
}

function optionsOf(value: CellValue | undefined): string[] {
  if (value?.t === "select" || value?.t === "status") return [value.v];
  return value?.t === "multiSelect" ? value.v : [];
}

/** Lower case without accents, "ß" as "ss" (like text_order::fold in the core). */
const folded = (text: string) =>
  text
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** The quick search of a view (DB-35): every word in the title or in one of the fields. */
function found(row: RecordRow, text: string, fields: string[]): boolean {
  const values = fields.flatMap((field) => row.values[field] ?? []);
  const texts = [row.title, ...values.map(textOf)]
    .filter((value): value is string => value !== null)
    .map(folded);
  const words = text.split(/\s+/).filter(Boolean).slice(0, 20);
  return words.every((word) => texts.some((value) => value.includes(folded(word))));
}

function matches(row: RecordRow, filter: ViewFilter): boolean {
  // "@title" and the moments of "@created" and "@changed" are fields of the record itself.
  const system: Record<string, CellValue | undefined> = {
    "@title": row.title ? { t: "text", v: row.title } : undefined,
    "@created": { t: "number", v: row.createdAt },
    "@changed": { t: "number", v: row.updatedAt },
  };
  const linked = row.links?.[filter.field];
  if (linked && linked.length > 0) return matchesLinks(linked, filter);
  const value = filter.field.startsWith("@") ? system[filter.field] : row.values[filter.field];
  const number = value?.t === "number" ? value.v : null;
  const lower = value ? (textOf(value)?.toLowerCase() ?? null) : null;
  switch (filter.op) {
    case "textIs":
      return lower === filter.text.toLowerCase();
    case "textIsNot":
      return lower !== filter.text.toLowerCase();
    case "dateRange": {
      if (value?.t !== "date") return false;
      return (
        (filter.from === null || value.start >= filter.from) &&
        (filter.until === null || value.start < filter.until)
      );
    }
    case "anyOption":
      return optionsOf(value).some((id) => filter.ids.includes(id));
    case "noOption":
      return !optionsOf(value).some((id) => filter.ids.includes(id));
    case "empty":
      return value === undefined;
    case "notEmpty":
      return value !== undefined;
    case "checked":
      return value?.t === "checkbox" && value.v;
    case "unchecked":
      return !(value?.t === "checkbox" && value.v);
    case "contains":
      return lower?.includes(filter.text.toLowerCase()) ?? false;
    case "notContains":
      return !lower?.includes(filter.text.toLowerCase());
    case "equals":
      return number === filter.number;
    case "notEquals":
      return number !== filter.number;
    case "less":
      return number !== null && number < filter.number;
    case "lessOrEqual":
      return number !== null && number <= filter.number;
    case "greater":
      return number !== null && number > filter.number;
    case "greaterOrEqual":
      return number !== null && number >= filter.number;
    case "search":
      return found(row, filter.text, filter.fields);
  }
}

/** A filter on a relation that has links (DB-15): by the titles of the linked records. */
function matchesLinks(linked: { title: string }[], filter: ViewFilter): boolean {
  const titled = (text: string) =>
    linked.some((record) => folded(record.title).includes(folded(text)));
  switch (filter.op) {
    case "empty":
      return false;
    case "notEmpty":
      return true;
    case "contains":
      return titled(filter.text);
    case "notContains":
      return !titled(filter.text);
    default:
      return false;
  }
}

export function filterRows(rows: RecordRow[], filters: ViewFilter[]): RecordRow[] {
  return rows.filter((row) => filters.every((filter) => matches(row, filter)));
}

/** What a column of these rows adds up to, like summarize_column in the core (DB-30). */
export function summarizeRows(rows: RecordRow[], schema: FakeSchema, field: string): ColumnSummary {
  const summary: ColumnSummary = {
    records: rows.length,
    filled: 0,
    numbers: 0,
    sum: 0,
    min: null,
    max: null,
    first: null,
    last: null,
    checked: 0,
    done: 0,
  };
  const property = schema[field];
  const done = (property?.type === "status" ? property.options : [])
    .filter((option) => !option.deleted && option.phase === "done")
    .map((option) => option.id);
  const add = (number: number) => {
    summary.numbers++;
    summary.sum += number;
    summary.min = summary.min === null ? number : Math.min(summary.min, number);
    summary.max = summary.max === null ? number : Math.max(summary.max, number);
  };
  for (const row of rows) {
    if (field === "@title") {
      if (row.title) summary.filled++;
      continue;
    }
    if (field === "@created" || field === "@changed") {
      summary.filled++;
      add(field === "@created" ? row.createdAt : row.updatedAt);
      continue;
    }
    const value = property ? row.values[field] : undefined;
    if (!value) continue;
    summary.filled++;
    if (value.t === "number") add(value.v);
    if (value.t === "checkbox") {
      add(value.v ? 1 : 0);
      if (value.v && property?.type === "checkbox") summary.checked++;
    }
    if (value.t === "date") {
      add(Date.parse(value.start));
      if (summary.first === null || value.start < summary.first) summary.first = value.start;
      if (summary.last === null || value.start > summary.last) summary.last = value.start;
    }
    if (value.t === "status" && done.includes(value.v)) summary.done++;
  }
  return summary;
}

export interface FakeCsv {
  headers: string[];
  rows: string[][];
}

/** Comma-separated with quotes; what the web tests need of what the core reads. */
export function parseFakeCsv(text: string): FakeCsv {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let at = 0; at < text.length; at++) {
    const c = text[at];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[at + 1] === '"') {
        cell += '"';
        at++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else if (c !== "\r") cell += c;
  }
  if (cell || row.length > 0) rows.push([...row, cell]);
  return { headers: rows[0] ?? [], rows: rows.slice(1) };
}

export function previewFakeCsv(csv: FakeCsv): CsvPreview {
  return {
    rows: csv.rows.length,
    columns: csv.headers.map((name, at) => {
      const cells = csv.rows.map((row) => row[at] ?? "").filter((cell) => cell.trim());
      const distinct = [...new Set(cells.map((cell) => cell.trim()))];
      const numbers = cells.every((cell) => Number.isFinite(Number(cell.replace(",", "."))));
      const all = (test: (cell: string) => boolean) => cells.length > 0 && cells.every(test);
      const guessed = all((cell) => /^(https?:\/\/|www\.)/i.test(cell.trim()))
        ? "url"
        : all((cell) => plausibleEmail(cell) !== null)
          ? "email"
          : all((cell) => /^\(?(\+|0\d)/.test(cell.trim()) && plausiblePhone(cell) !== null)
            ? "phone"
            : numbers
              ? "number"
              : distinct.length * 2 <= cells.length
                ? "select"
                : "text";
      return {
        name,
        guessed,
        samples: cells.slice(0, 5),
        distinct,
        parts: [...new Set(cells.flatMap((cell) => cell.split(",")).map((part) => part.trim()))],
      };
    }),
  };
}

export function fakeCellValue(
  cell: string,
  property: FakeSchema[string] | undefined,
): { value: CellValue; kept: boolean } {
  const text: CellValue = { t: "text", v: cell };
  const converted = property ? shown(text, property.type, property.options) : text;
  return converted.t === "raw" ? { value: text, kept: true } : { value: converted, kept: false };
}

export function writeFakeCsv(
  rows: RecordRow[],
  fields: string[],
  headers: CsvHeaders,
  schema: FakeSchema,
): string {
  const quote = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
  const lines = [[headers.title, ...fields.map((field) => schema[field]?.name ?? field)]];
  for (const row of rows) {
    lines.push([
      row.title,
      ...fields.map((field) => {
        const value = row.values[field];
        return value ? asText(value, schema[field]?.options ?? []) : "";
      }),
    ]);
  }
  return lines.map((line) => line.map(quote).join(",")).join("\r\n");
}
