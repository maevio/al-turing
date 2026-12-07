// Record templates (TPL-02, D-109, docs/TEMPLATES.md §7): a record marked as template, opened and
// edited like any record but never listed in a view. A new record is a copy of it: the core copies
// symbol and values, the blocks come along as one Yjs update made here (new block ids, filled-in
// placeholders). The default template of a collection lives in the collection document, so it
// syncs with the collection.
import * as Y from "yjs";
import {
  copyRecord,
  createRecords,
  type RecordRow,
  recordTemplates,
  trashRecords,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";
import type { Language } from "../../i18n/messages";
import { copyPage, type TextChange } from "../templates/copy";
import { fillPlaceholders } from "../templates/placeholders";
import type { ActionHistory } from "./actionHistory";
import { META } from "./schema";

export const DEFAULT_TEMPLATE = "defaultTemplate";

/** The id the collection names as its default template, whether that still exists or not. */
export function defaultTemplateId(doc: Y.Doc): string | null {
  const id = doc.getMap<unknown>(META).get(DEFAULT_TEMPLATE);
  return typeof id === "string" ? id : null;
}

/** Sets or clears the template "Neuer Datensatz" starts from. */
export function setDefaultTemplate(doc: Y.Doc, id: string | null): void {
  const meta = doc.getMap<unknown>(META);
  doc.transact(() => {
    if (id) meta.set(DEFAULT_TEMPLATE, id);
    else meta.delete(DEFAULT_TEMPLATE);
  });
}

/** The default template if it is still one of the collection's (not trashed, not gone). */
export function defaultTemplate(doc: Y.Doc, templates: RecordRow[]): RecordRow | null {
  const id = defaultTemplateId(doc);
  return templates.find((template) => template.id === id) ?? null;
}

/** The blocks of a record (and their markers) as one update for a copy. */
async function copiedBlocks(sourceId: string, change?: TextChange): Promise<Uint8Array> {
  const source = await documents.acquire(sourceId);
  try {
    const copy = new Y.Doc();
    copyPage(source, copy, change);
    return Y.encodeStateAsUpdate(copy);
  } finally {
    await documents.release(sourceId);
  }
}

/** A new record from a template; placeholders in its title and text are filled in. */
export async function recordFromTemplate(
  template: RecordRow,
  now: Date,
  language: Language,
): Promise<RecordRow> {
  const change = fillPlaceholders(now, language);
  const content = await copiedBlocks(template.id, change);
  return copyRecord(template.id, { title: change(template.title), template: false, content });
}

/** A new template with the record's title, symbol, values and blocks. */
export async function saveRecordAsTemplate(record: RecordRow): Promise<RecordRow> {
  const content = await copiedBlocks(record.id);
  return copyRecord(record.id, { title: record.title, template: true, content });
}

/**
 * "Neuer Datensatz": from the collection's default template if it has one, otherwise empty.
 * `doc` is the collection document (null while it loads: then the record is empty).
 */
export async function makeRecord(
  collectionId: string,
  doc: Y.Doc | null,
  language: Language,
): Promise<RecordRow | undefined> {
  if (doc && defaultTemplateId(doc)) {
    const template = defaultTemplate(doc, await recordTemplates(collectionId));
    if (template) return recordFromTemplate(template, new Date(), language);
  }
  const [record] = await createRecords(collectionId, [""]);
  return record;
}

/** Makes a record (or template) as one step of the collection's history: undo puts it in the trash. */
export function madeWithUndo(
  history: ActionHistory,
  make: () => Promise<RecordRow | undefined>,
): Promise<RecordRow | undefined> {
  return history.perform(make, (record) => {
    const ids = record ? [record.id] : [];
    return { undo: () => trashRecords(ids, true), redo: () => trashRecords(ids, false) };
  });
}
