// Records of collections (M7, D-69): writing, views, CSV and type changes.
import { invoke } from "@tauri-apps/api/core";
import { announced } from "./announce";
import { frame } from "./frame";

/** A stretch of formatted text (DB-04); positions count like JavaScript strings. */
export interface TextMark {
  style: "bold" | "italic" | "strike";
  start: number;
  end: number;
}

/**
 * A property value (D-71). `raw` is an old value of another type that could not be converted: it
 * stays stored unchanged and is shown as text until someone sets a new value (DB-33).
 */
export type CellValue =
  | { t: "text"; v: string }
  | { t: "richText"; v: string; marks: TextMark[] }
  | { t: "number"; v: number }
  | { t: "select"; v: string }
  /** The option of a status property (DB-08); its phase is a setting of the option. */
  | { t: "status"; v: string }
  | { t: "multiSelect"; v: string[] }
  | { t: "date"; start: string; end?: string; tz?: string }
  | { t: "checkbox"; v: boolean }
  /** A web address, an e-mail address (without "mailto:") or a phone number (DB-11), as entered. */
  | { t: "url"; v: string }
  | { t: "email"; v: string }
  | { t: "phone"; v: string }
  | { t: "raw"; text: string }
  /**
   * The linked records of a relation (DB-15) in the order they were linked: sent to set them,
   * returned as the value before. Rows show them through `links`, with titles (D-145).
   */
  | { t: "relation"; v: string[] };

/** A record as a relation shows it (DB-15): enough for a chip that opens it. */
export interface LinkedRecord {
  id: string;
  title: string;
  icon: string | null;
}

/** A record of a collection as views show it (M7-2, D-69). */
export interface RecordRow {
  id: string;
  collectionId: string;
  title: string;
  icon: string | null;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
  /** Values by property id, as the property shows them now. */
  values: Record<string, CellValue>;
  /** A record template (TPL-02, D-109): opened like a record, never in views or search. */
  template?: boolean;
  /**
   * The picture of the record in a gallery (DB-22), as the hash of the attachment: its cover, or
   * else the first stored image of its content; views ask for it.
   */
  preview?: string | null;
  /** The picture at the head of the record (ED-35). */
  cover?: RecordCover | null;
  /** The records linked through each relation property, in the order shown (DB-15, D-145). */
  links?: Record<string, LinkedRecord[]>;
}

/** A stored picture at the head of a record, and which part shows: 0 its top, 100 its bottom. */
export interface RecordCover {
  url: string;
  y: number;
}

/** Creates records in a collection; the core writes their documents and the view data. */
export function createRecords(collectionId: string, titles: string[]): Promise<RecordRow[]> {
  return announced(invoke<RecordRow[]>("create_records", { collectionId, titles }));
}

/** A new, empty record template in a collection (TPL-02, D-109). */
export function createRecordTemplate(collectionId: string, title: string): Promise<RecordRow> {
  return announced(invoke<RecordRow>("create_record_template", { collectionId, title }));
}

/**
 * A copy of a record or template, as a record or as a template (D-109), with its symbol and
 * values; `content` holds its blocks, copied with new block ids. The core writes it in one step.
 */
export function copyRecord(
  sourceId: string,
  copy: { title: string; template: boolean; content: Uint8Array },
): Promise<RecordRow> {
  const header = JSON.stringify({ sourceId, title: copy.title, template: copy.template });
  return announced(invoke<RecordRow>("copy_record", frame(header, copy.content)));
}

/** Which record of a collection became which record of its duplicate (NAV-14, D-133). */
export interface CopiedRecord {
  sourceId: string;
  id: string;
  /** Whether the original has blocks to copy; most records of a large collection have none. */
  hasBlocks: boolean;
}

/**
 * Copies the records and templates of a collection, except those in the trash, into its duplicate
 * (NAV-14, D-133): an empty collection that gets a copy of the schema. Symbols and values come
 * along, in one step; the blocks are the caller's to copy. Resolves with which record became
 * which, the oldest first.
 */
export function copyRecordsInto(
  sourceCollectionId: string,
  targetCollectionId: string,
): Promise<CopiedRecord[]> {
  return announced(
    invoke<CopiedRecord[]>("copy_records_into", { sourceCollectionId, targetCollectionId }),
  );
}

/** The record templates of a collection in use, the oldest first (without values). */
export function recordTemplates(collectionId: string): Promise<RecordRow[]> {
  return invoke<RecordRow[]>("record_templates", { collectionId });
}

/** Renames a record; returns the title before (for undo). */
export function setRecordTitle(recordId: string, title: string): Promise<string> {
  return announced(invoke<string>("set_record_title", { recordId, title }));
}

/** Gives a record a cover, moves it or (`null`) takes it away; returns the cover before (for undo). */
export function setRecordCover(
  recordId: string,
  cover: RecordCover | null,
): Promise<RecordCover | null> {
  return announced(invoke<RecordCover | null>("set_record_cover", { recordId, cover }));
}

/** Puts records into the collection's trash or takes them out again. */
export function trashRecords(recordIds: string[], trashed: boolean): Promise<void> {
  return announced(invoke("trash_records", { recordIds, trashed }));
}

/** Which records a view shows, in which order (see `ViewQuery` in collection/query.rs). */
export interface ViewQuery {
  sorts: { field: string; descending: boolean }[];
  filters: ViewFilter[];
  trashed: boolean;
  /** Without sorts: the order of this view, with records moved by hand (BH-DND-12). */
  manualView?: string;
}

export type ViewFilter = { field: string } & (
  | { op: "contains" | "notContains" | "textIs" | "textIsNot"; text: string }
  | { op: "dateRange"; from: string | null; until: string | null }
  | {
      op: "equals" | "notEquals" | "less" | "lessOrEqual" | "greater" | "greaterOrEqual";
      number: number;
    }
  | { op: "anyOption" | "noOption"; ids: string[] }
  | { op: "checked" | "unchecked" | "empty" | "notEmpty" }
  /** The quick search of a view (DB-35): every word in the title or in one of these properties. */
  | { op: "search"; text: string; fields: string[] }
);

export interface ViewPage {
  total: number;
  rows: RecordRow[];
}

/** One range of a view, and how many records it has in all (DB-18, BH-BIG-07). */
export function queryView(
  collectionId: string,
  query: ViewQuery,
  offset: number,
  limit: number,
): Promise<ViewPage> {
  return invoke<ViewPage>("query_view", { collectionId, query, offset, limit });
}

/** What one column of a view adds up to (DB-30); the view's filters apply. */
export interface ColumnSummary {
  /** Records the view shows. */
  records: number;
  /** Of them, those with a value in the column. */
  filled: number;
  /** Values with a number: numbers, dates, moments. */
  numbers: number;
  sum: number;
  min: number | null;
  max: number | null;
  /** Of a date property: the earliest and the latest day, as entered. */
  first: string | null;
  last: string | null;
  checked: number;
  done: number;
}

export function summarizeColumn(
  collectionId: string,
  query: ViewQuery,
  field: string,
): Promise<ColumnSummary> {
  return invoke<ColumnSummary>("summarize_column", { collectionId, query, field });
}

/** Where a record stands in a view; `null` if the view does not show it. */
export function recordPosition(
  collectionId: string,
  query: ViewQuery,
  recordId: string,
): Promise<number | null> {
  return invoke<number | null>("record_position", { collectionId, query, recordId });
}

/** Sets (or with `null` clears) one value of a record; returns the value before (for undo). */
export function setRecordValue(
  recordId: string,
  propertyId: string,
  value: CellValue | null,
): Promise<CellValue | null> {
  return announced(invoke<CellValue | null>("set_record_value", { recordId, propertyId, value }));
}

/** One record by its id, to open it as a page (DB-32); `null` if there is no such record. */
export function recordInfo(id: string): Promise<RecordRow | null> {
  return invoke<RecordRow | null>("record_info", { id });
}

/** Records in use whose title contains the text, for links. */
export function findRecords(text: string, limit: number): Promise<RecordRow[]> {
  return invoke<RecordRow[]>("find_records", { text, limit });
}

/** The records in the trash of any collection, the most recently trashed first. */
export function trashedRecords(limit: number): Promise<RecordRow[]> {
  return invoke<RecordRow[]>("trashed_records", { limit });
}

/** Deletes records from the trash for good; only after the confirmation in the app. */
export function deleteRecordsForever(recordIds: string[]): Promise<void> {
  return announced(invoke("delete_records_forever", { recordIds }));
}

/** A column of a CSV file, as far as its rows can tell (IO-06). */
export interface CsvColumn {
  name: string;
  /** The property type it looks like. */
  guessed: string;
  samples: string[];
  /** Its different cells: what would become the options of a selection. */
  distinct: string[];
  /** The different parts of its cells: what would become the options of a multi-select. */
  parts: string[];
}

export interface CsvPreview {
  rows: number;
  columns: CsvColumn[];
}

/** Lets the user pick a CSV file; `null` if cancelled. The file stays with the core. */
export function pickCsv(): Promise<CsvPreview | null> {
  return invoke<CsvPreview | null>("csv_pick");
}

export interface CsvImportReport {
  created: string[];
  keptAsText: number;
}

/** Imports the file picked last: a record per row, all or nothing. */
export function importCsv(
  collectionId: string,
  mappings: { column: number; field: string }[],
): Promise<CsvImportReport> {
  return invoke<CsvImportReport>("csv_import", { collectionId, mappings });
}

/** Column names of title, created and changed, in the UI language. */
export interface CsvHeaders {
  title: string;
  created: string;
  changed: string;
}

/** A view as a CSV file the user places; `null` if cancelled. */
export function exportCsv(options: {
  collectionId: string;
  query: ViewQuery;
  fields: string[];
  headers: CsvHeaders;
  suggestedName: string;
}): Promise<{ path: string; records: number } | null> {
  return invoke<{ path: string; records: number } | null>("csv_export", options);
}

/** What changing a property's type would do to its values (DB-33). */
export interface TypeChangePreview {
  values: number;
  notConvertible: number;
  examples: string[];
  /** Texts that would become options (for select types). */
  newOptions: string[];
}

export function typeChangePreview(
  collectionId: string,
  propertyId: string,
  newType: string,
): Promise<TypeChangePreview> {
  return invoke<TypeChangePreview>("type_change_preview", { collectionId, propertyId, newType });
}

/** Brings the view data of a collection's schema up to date after a saved schema change. */
export function refreshCollection(collectionId: string): Promise<void> {
  return invoke("refresh_collection", { collectionId });
}
