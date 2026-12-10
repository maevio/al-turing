// In-memory stand-in for the Rust commands, used in the browser (web mode) and in tests.
// It must mirror the real command names and result shapes in src-tauri/src/commands.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import * as Y from "yjs";
import { APP_VERSION } from "../app/buildInfo";
import type {
  AppInfo,
  Backlinks,
  BackupInfo,
  BackupNowResult,
  BackupStatus,
  CalendarItem,
  CellValue,
  ColumnSummary,
  CopiedRecord,
  CsvHeaders,
  CsvImportReport,
  CsvPreview,
  ExportResult,
  ImportLabels,
  ImportOutcome,
  ImportProgress,
  ImportResult,
  ImportRun,
  LocationCheck,
  RecordCover,
  RecordRow,
  SaveResult,
  SearchFilter,
  SearchHit,
  SettingsView,
  StoredAttachment,
  SwitchResult,
  TypeChangePreview,
  VersionInfo,
  ViewPage,
  ViewQuery,
  WorkspaceEntry,
  WorkspaceInfo,
} from "../core/ipc";
import {
  FAKE_IMPORT_PROGRESS_EVENT,
  FAKE_INTEGRITY_EVENT,
  FAKE_OUTSIDE_CHANGE_EVENT,
} from "../core/ipc";
import { frame, splitFrame } from "../core/ipc/frame";
import { CONTENT_FRAGMENT } from "../core/ydoc/pageFormat";
import { type Background, readBackground } from "../features/canvas/canvasBackground";
import { type CanvasElement, elementsOfState, readElements } from "../features/canvas/canvasDoc";
import { containerFragment, previewLines } from "../features/canvas/containerContent";
import { createPage } from "../features/workspace/tree";
import { fakeBacklinks } from "./fakeBacklinks";
import { fakeCalendarItems } from "./fakeCalendar";
import { fakeCalendarFiles } from "./fakeCalendarFiles";
import { enigmaHandlers, resetFakeEnigma } from "./fakeEnigma";
import { mailHandlers, resetFakeMail } from "./fakeMail";
import { fakeMarkerPlaces } from "./fakeMarkers";
import { fakePreview } from "./fakePreview";
import { profileHandlers } from "./fakeProfiles";
import {
  copyFakeLinks,
  fakeLinksOf,
  linkedIds,
  owningIds,
  resetFakeLinks,
  setFakeLinks,
  setFakeReverse,
} from "./fakeRelations";
import { fakeSearch, placesOf } from "./fakeSearch";
import {
  type FakeCsv,
  type FakeSchema,
  fakeCellValue,
  fakeManualOrder,
  fakeSchema,
  filterRows,
  parseFakeCsv,
  previewFakeCsv,
  previewTypeChange,
  shownValues,
  sortRows,
  summarizeRows,
  writeFakeCsv,
} from "./fakeValues";

// The core of a build carries the version of package.json (Cargo.toml is kept in step by
// scripts/release.mjs, D-114, D-139), so the stand-in reports that one, not a made-up number.
export const FAKE_CORE_VERSION = APP_VERSION;

/** Documents of the fake: id → list of stored updates. Exposed for tests. */
export const fakeDocuments = new Map<string, Uint8Array[]>();
const fakeEdited = new Map<string, number>();

/** Attachments of the fake: SHA-256 hex → type and bytes. Exposed for tests. */
export const fakeAttachments = new Map<
  string,
  { mime: string; bytes: Uint8Array; name?: string }
>();

let nextSeq = 1;

// Settings and backups of web mode. Folder dialogs cannot run in a browser: tests set the place
// a dialog "returns" in localStorage (`fake.locationCheck`).
const LOCATION_CHECK_KEY = "fake.locationCheck";
// First start in web mode: off unless a test asks for it, so other tests start as before.
const FIRST_START_KEY = "fake.firstStart";
// Other workspaces "known on this device", set by tests (`fake.workspaces`, a JSON list).
const KNOWN_WORKSPACES_KEY = "fake.workspaces";
const DEEP_LINKS_KEY = "fake.deepLinks";
const knownWorkspaces = (): WorkspaceEntry[] =>
  JSON.parse(testSetting(KNOWN_WORKSPACES_KEY) ?? "[]") as WorkspaceEntry[];
let fakeSettings: SettingsView = defaultSettings();
let fakeBackups: { info: BackupInfo; documents: [string, Uint8Array[]][] }[] = [];

function defaultSettings(): SettingsView {
  return {
    workspaceDir: "/fake/Application Support/workspaces/default",
    defaultLocation: true,
    location: { kind: "local" },
    available: true,
    openError: null,
    backupIntervalMinutes: 60,
    backupIntervals: [15, 30, 60, 240, 1440],
    secondLocation: null,
    secondLocationKind: null,
    backupProblem: null,
    network: { linkPreviews: false, remoteImages: false, updateCheck: false },
    welcomeDone: testSetting(FIRST_START_KEY) !== "1",
  };
}

function switchTo(path: string, name: string): SwitchResult {
  // Web mode cannot open another database; tests read the switch from the console.
  console.info(`[fake] switch_workspace ${path}`);
  return { path, name };
}

const updateCount = () => [...fakeDocuments.values()].reduce((sum, list) => sum + list.length, 0);

/** Versions of the fake: document id → versions (oldest first) with their state. */
const fakeVersions = new Map<string, { info: VersionInfo; state: Uint8Array; upto: number }[]>();
let nextVersionId = 1;

function addVersion(docId: string, kind: VersionInfo["kind"], label: string | null): VersionInfo {
  const updates = fakeDocuments.get(docId);
  if (!updates) fail("other", `unknown document ${docId}`);
  const info: VersionInfo = { id: nextVersionId++, kind, label, createdAt: Date.now() };
  const list = fakeVersions.get(docId) ?? [];
  list.push({ info, state: Y.mergeUpdates(updates), upto: updates.length });
  fakeVersions.set(docId, list);
  return info;
}

// Test switches for web mode, set in localStorage by E2E tests: a save failure kind ("diskFull",
// "permissionDenied", …, or "journal" for a journal-only save), the time of the last backup and
// whether to log the size of every write.
const SAVE_FAILURE_KEY = "fake.saveFailure";
const LAST_BACKUP_KEY = "fake.lastBackupAt";
// Makes the fake report a failed automatic backup, as the real app does after one (D-125).
const BACKUP_PROBLEM_KEY = "fake.backupProblem";
const LOG_WRITES_KEY = "fake.logWrites";
// The last export of web mode, so that a test can export, reload (an empty fake workspace) and
// import it again. Not the real archive format: that is tested in the Rust core.
const LAST_EXPORT_KEY = "fake.lastExport";

interface FakeExport {
  tree: string;
  docs: Record<string, string>;
  attachments: Record<string, { mime: string; bytes: string }>;
}

const toBase64 = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

function testSetting(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

const FAKE_WORKSPACE_DOC = "fake-workspace-doc";

const fakeRecords: RecordRow[] = [];
// Record templates (D-109) apart from the records, like the core's own projection table: nothing
// that lists records sees them.
const fakeTemplates: RecordRow[] = [];
const anyRecord = (id: string) =>
  fakeRecords.find((row) => row.id === id) ?? fakeTemplates.find((row) => row.id === id);
const BULK_RECORDS_KEY = "fake.bulkRecords";
// CSV in web mode: what the file dialog would pick, and what was written last.
const CSV_FILE_KEY = "fake.csvFile";
const LAST_CSV_KEY = "fake.lastCsv";
let fakeCsv: FakeCsv | null = null;
const isEmptySet = (value: unknown) => Array.isArray(value) && value.length === 0;

/** Uploads in pieces (D-68) that are still open. */
const fakeUploads = new Map<number, Uint8Array[]>();
let nextUpload = 1;

const UNUSED_KEY = "fake.unusedAttachments";
const INVENTORY_KEY = "fake.inventory";

function unusedReport(): {
  due: number;
  dueBytes: number;
  waiting: number;
  waitingBytes: number;
  scannedAt: number | null;
} {
  const stored = globalThis.localStorage?.getItem(UNUSED_KEY);
  return stored
    ? JSON.parse(stored)
    : { due: 0, dueBytes: 0, waiting: 0, waitingBytes: 0, scannedAt: null };
}

/** A row as views show it: values as their properties show them, relations with their records. */
const shownRow = (row: RecordRow, schema: FakeSchema): RecordRow => ({
  ...row,
  values: shownValues(row.values, schema),
  links: fakeLinksOf(row, schema, fakeRecords, (id) => fakeSchema(fakeDocuments.get(id))),
});

function fail(kind: string, message: string): never {
  throw { kind, message };
}

type Handler = (payload: unknown) => unknown;

/** An export as files (Markdown, HTML): counts the pages like the core, writes nothing. */
function treeExport(suggestedName: string, root: string | null): ExportResult {
  const tree = new Y.Doc();
  Y.applyUpdate(tree, Y.mergeUpdates(fakeDocuments.get(FAKE_WORKSPACE_DOC) ?? []));
  const pages = tree.getMap<Y.Map<unknown>>("pages");
  const children = new Map<string | null, string[]>();
  for (const [id, entry] of pages) {
    const parent = (entry.get("parentId") as string | null | undefined) ?? null;
    children.set(parent, [...(children.get(parent) ?? []), id]);
  }
  // Like the core: pages in the trash and everything below them stay out.
  const count = (ids: string[]): number =>
    ids
      .filter((id) => pages.get(id)?.get("trashedAt") == null)
      .reduce((sum, id) => sum + 1 + count(children.get(id) ?? []), 0);
  const exported = count(root ? [root] : (children.get(null) ?? []));
  return {
    path: `/fake/${suggestedName}`,
    pages: exported,
    attachments: 0,
    bytes: 1024 * exported,
  };
}

const handlers: Record<string, Handler> = {
  // ENIGMA, the password vault (M23): fakeEnigma.ts.
  ...enigmaHandlers,
  // Mail (M26): fakeMail.ts.
  ...mailHandlers,
  // Profiles (D-136): fakeProfiles.ts.
  ...profileHandlers,
  // Web mode has no process of its own: the page's start stands in for it.
  app_info: (): AppInfo => ({
    coreVersion: FAKE_CORE_VERSION,
    startedAtMs: Math.round(performance.timeOrigin),
  }),
  take_startup_notice: (): unknown => {
    const stored = globalThis.localStorage?.getItem(STARTUP_NOTICE_KEY) ?? null;
    globalThis.localStorage?.removeItem(STARTUP_NOTICE_KEY);
    return stored ? JSON.parse(stored) : null;
  },
  workspace_info: (): WorkspaceInfo => {
    if (!fakeDocuments.has(FAKE_WORKSPACE_DOC)) fakeDocuments.set(FAKE_WORKSPACE_DOC, []);
    return { workspaceId: "fake-workspace", workspaceDocId: FAKE_WORKSPACE_DOC };
  },
  create_doc: (): string => {
    const id = crypto.randomUUID();
    fakeDocuments.set(id, []);
    return id;
  },
  append_update: (payload): SaveResult => {
    if (!(payload instanceof Uint8Array)) fail("invalidRequest", "expected a binary body");
    const failure = testSetting(SAVE_FAILURE_KEY);
    if (failure === "journal") {
      return { status: "journaled", kind: "diskFull", message: "database or disk is full" };
    }
    if (failure) fail(failure, `simulated failure: ${failure}`);
    const parts = splitFrame(payload);
    if (!parts) fail("invalidRequest", "malformed update frame");
    const updates = fakeDocuments.get(parts.header);
    if (!updates) fail("other", `unknown document ${parts.header}`);
    updates.push(parts.payload.slice());
    // When a document's content last changed, like page_activity in the core (M14-3).
    if (parts.header !== FAKE_WORKSPACE_DOC) fakeEdited.set(parts.header, Date.now());
    // Size of every write, for the "bytes per keystroke" check (BH-BIG-05).
    if (testSetting(LOG_WRITES_KEY)) console.info(`[fake] append_update ${parts.payload.length}`);
    return { status: "saved", lastSeq: nextSeq++ };
  },
  load_doc: (payload): ArrayBuffer => {
    const docId = (payload as { docId?: unknown } | undefined)?.docId;
    const updates = typeof docId === "string" ? fakeDocuments.get(docId) : undefined;
    if (!updates) fail("other", `unknown document ${String(docId)}`);
    const merged = Y.mergeUpdates(updates);
    // Copy into a plain ArrayBuffer, like the real binary IPC response.
    const copy = new Uint8Array(merged.byteLength);
    copy.set(merged);
    return copy.buffer;
  },
  put_attachment: async (payload): Promise<StoredAttachment> => {
    if (!(payload instanceof Uint8Array)) fail("invalidRequest", "expected a binary body");
    const parts = splitFrame(payload);
    if (!parts) fail("invalidRequest", "malformed attachment frame");
    const { mime, name } = JSON.parse(parts.header) as { mime: string; name?: string };
    const bytes = new Uint8Array(parts.payload);
    const hash = await sha256Hex(bytes);
    if (!fakeAttachments.has(hash)) fakeAttachments.set(hash, { mime, bytes, name });
    return { hash, size: bytes.length };
  },
  upload_begin: (): number => {
    const id = nextUpload++;
    fakeUploads.set(id, []);
    return id;
  },
  upload_chunk: (payload): number => {
    if (!(payload instanceof Uint8Array)) fail("invalidRequest", "expected a binary body");
    const parts = splitFrame(payload);
    const pieces = parts ? fakeUploads.get(Number(parts.header)) : undefined;
    if (!parts || !pieces) fail("invalidRequest", "unknown upload");
    pieces.push(new Uint8Array(parts.payload));
    return pieces.reduce((sum, piece) => sum + piece.length, 0);
  },
  upload_finish: async (payload): Promise<StoredAttachment> => {
    const { id, mime, name } = payload as { id: number; mime: string; name: string | null };
    const pieces = fakeUploads.get(id);
    if (!pieces) fail("invalidRequest", "unknown upload");
    fakeUploads.delete(id);
    const bytes = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
    let offset = 0;
    for (const piece of pieces) {
      bytes.set(piece, offset);
      offset += piece.length;
    }
    const hash = await sha256Hex(bytes);
    if (!fakeAttachments.has(hash)) {
      fakeAttachments.set(hash, { mime, bytes, name: name ?? undefined });
    }
    // Tests read how many pieces a file took.
    globalThis.localStorage?.setItem("fake.lastUploadPieces", String(pieces.length));
    return { hash, size: bytes.length };
  },
  upload_abort: (payload): undefined => {
    fakeUploads.delete((payload as { id: number }).id);
    return undefined;
  },
  load_attachment: (payload): ArrayBuffer => {
    const hash = (payload as { hash?: unknown } | undefined)?.hash;
    const stored = typeof hash === "string" ? fakeAttachments.get(hash) : undefined;
    if (!stored) fail("other", `unknown attachment ${String(hash)}`);
    return frame(stored.mime, stored.bytes).slice().buffer;
  },
  attachment_details: (payload): unknown => {
    const hash = (payload as { hash?: unknown } | undefined)?.hash;
    const stored = typeof hash === "string" ? fakeAttachments.get(hash) : undefined;
    return stored
      ? { size: stored.bytes.length, mime: stored.mime, name: stored.name ?? null }
      : null;
  },
  // Records (M7-2) live in memory; the real core keeps them in documents and a projection.
  create_records: (payload): RecordRow[] => {
    const { collectionId, titles: asked } = payload as { collectionId: string; titles: string[] };
    // A test switch for large collections: the next new record brings that many others along.
    const bulk = Number(testSetting(BULK_RECORDS_KEY) ?? 0);
    globalThis.localStorage?.removeItem(BULK_RECORDS_KEY);
    const titles = bulk
      ? Array.from({ length: bulk }, (_, at) => `Eintrag ${String(at).padStart(5, "0")}`)
      : asked;
    const now = Date.now();
    const rows = titles.map((title, index) => ({
      id: crypto.randomUUID(),
      collectionId,
      title,
      icon: null,
      createdAt: now + index,
      updatedAt: now + index,
      trashedAt: null,
      values: {},
    }));
    fakeRecords.push(...rows);
    for (const row of rows) fakeDocuments.set(row.id, []);
    return rows;
  },
  create_record_template: (payload): RecordRow => {
    const { collectionId, title } = payload as { collectionId: string; title: string };
    const now = Date.now();
    const row: RecordRow = {
      id: crypto.randomUUID(),
      collectionId,
      title,
      icon: null,
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
      values: {},
      template: true,
    };
    fakeTemplates.push(row);
    fakeDocuments.set(row.id, []);
    return row;
  },
  copy_record: (payload): RecordRow => {
    if (!(payload instanceof Uint8Array)) fail("invalidRequest", "expected a binary body");
    const parts = splitFrame(payload);
    if (!parts) fail("invalidRequest", "malformed copy frame");
    const { sourceId, title, template } = JSON.parse(parts.header) as {
      sourceId: string;
      title: string;
      template: boolean;
    };
    const source = anyRecord(sourceId);
    if (!source) fail("unknownDocument", `${sourceId} is not a record`);
    const now = Date.now();
    const row: RecordRow = {
      ...source,
      id: crypto.randomUUID(),
      title,
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
      values: structuredClone(source.values),
      template,
    };
    (template ? fakeTemplates : fakeRecords).push(row);
    copyFakeLinks(source.id, row.id);
    fakeDocuments.set(row.id, [parts.payload.slice()]);
    const schema = fakeSchema(fakeDocuments.get(row.collectionId));
    return { ...row, values: shownValues(row.values, schema) };
  },
  copy_records_into: (payload): CopiedRecord[] => {
    const { sourceCollectionId, targetCollectionId } = payload as {
      sourceCollectionId: string;
      targetCollectionId: string;
    };
    if (!fakeDocuments.has(targetCollectionId)) {
      fail("unknownDocument", `${targetCollectionId} is not a collection`);
    }
    const rows = [...fakeRecords, ...fakeTemplates];
    if (rows.some((row) => row.collectionId === targetCollectionId)) {
      fail("invalidUpdate", "records are only copied into an empty collection");
    }
    const now = Date.now();
    const planned = rows
      .filter((row) => row.collectionId === sourceCollectionId && row.trashedAt === null)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .map((source) => ({ source, id: crypto.randomUUID() }));
    // Links within the collection point to the copies (D-145).
    const copies = new Map(planned.map(({ source, id }) => [source.id, id]));
    const own = new Set(
      Object.entries(fakeSchema(fakeDocuments.get(sourceCollectionId)))
        .filter(
          ([, property]) =>
            property.type === "relation" &&
            property.target === sourceCollectionId &&
            !property.reverseOf,
        )
        .map(([id]) => id),
    );
    return planned.map(({ source, id }, index) => {
      const row: RecordRow = {
        ...source,
        id,
        collectionId: targetCollectionId,
        createdAt: now + index,
        updatedAt: now + index,
        values: structuredClone(source.values),
      };
      (source.template ? fakeTemplates : fakeRecords).push(row);
      copyFakeLinks(source.id, row.id, own, copies);
      fakeDocuments.set(row.id, []);
      const hasBlocks = (fakeDocuments.get(source.id)?.length ?? 0) > 0;
      return { sourceId: source.id, id: row.id, hasBlocks };
    });
  },
  record_templates: (payload): RecordRow[] => {
    const { collectionId } = payload as { collectionId: string };
    return fakeTemplates
      .filter((row) => row.collectionId === collectionId && row.trashedAt === null)
      .map((row) => ({ ...row, values: {} }));
  },
  record_info: (payload): RecordRow | null => {
    const { id } = payload as { id: string };
    const row = anyRecord(id);
    if (!row) return null;
    return shownRow(row, fakeSchema(fakeDocuments.get(row.collectionId)));
  },
  find_records: (payload): RecordRow[] => {
    const { text, limit } = payload as { text: string; limit: number };
    const wanted = text.toLowerCase();
    return fakeRecords
      .filter((row) => row.trashedAt === null && row.title.toLowerCase().includes(wanted))
      .slice(0, limit);
  },
  trashed_records: (payload): RecordRow[] => {
    const { limit } = payload as { limit: number };
    return [...fakeRecords, ...fakeTemplates]
      .filter((row) => row.trashedAt !== null)
      .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0))
      .slice(0, limit);
  },
  delete_records_forever: (payload): undefined => {
    const { recordIds } = payload as { recordIds: string[] };
    for (const id of recordIds) {
      const list = fakeRecords.some((row) => row.id === id) ? fakeRecords : fakeTemplates;
      const at = list.findIndex((row) => row.id === id);
      const row = list[at];
      if (!row) fail("unknownDocument", `unknown record ${id}`);
      if (row.trashedAt === null) fail("invalidUpdate", "not in the trash");
      list.splice(at, 1);
    }
    return undefined;
  },
  set_record_title: (payload): string => {
    const { recordId, title } = payload as { recordId: string; title: string };
    const row = anyRecord(recordId);
    if (!row) fail("unknownDocument", `unknown record ${recordId}`);
    const previous = row.title;
    row.title = title;
    row.updatedAt = Date.now();
    return previous;
  },
  set_record_cover: (payload): RecordCover | null => {
    const { recordId, cover } = payload as { recordId: string; cover: RecordCover | null };
    const row = anyRecord(recordId);
    if (!row) fail("unknownDocument", `unknown record ${recordId}`);
    // Like the core: only stored pictures, the part shown kept between top and bottom.
    if (cover && !/^attachment:[0-9a-fA-F]{64}$/.test(cover.url)) {
      fail("invalidUpdate", "a cover is a stored picture");
    }
    const previous = row.cover ?? null;
    row.cover = cover ? { url: cover.url, y: Math.min(100, Math.max(0, cover.y)) } : null;
    row.updatedAt = Date.now();
    return previous;
  },
  trash_records: (payload): undefined => {
    const { recordIds, trashed } = payload as { recordIds: string[]; trashed: boolean };
    for (const row of [...fakeRecords, ...fakeTemplates]) {
      if (recordIds.includes(row.id)) row.trashedAt = trashed ? Date.now() : null;
    }
    return undefined;
  },
  query_view: (payload): ViewPage => {
    const { collectionId, query, offset, limit } = payload as {
      collectionId: string;
      query: ViewQuery;
      offset: number;
      limit: number;
    };
    const schema = fakeSchema(fakeDocuments.get(collectionId));
    const rows = fakeRecords
      .filter(
        (row) => row.collectionId === collectionId && (row.trashedAt !== null) === query.trashed,
      )
      .map((row) => shownRow(row, schema));
    const sorted = sortRows(
      filterRows(rows, query.filters),
      query.sorts,
      schema,
      query.manualView ? fakeManualOrder(fakeDocuments.get(collectionId), query.manualView) : {},
    );
    // Like the core: one answer holds at most 500 rows, each with its picture (DB-22).
    const page = sorted.slice(offset, offset + Math.min(limit, 500));
    return {
      total: sorted.length,
      rows: page.map((row) => ({
        ...row,
        preview:
          row.cover?.url.slice("attachment:".length) ?? fakePreview(fakeDocuments.get(row.id)),
      })),
    };
  },
  summarize_column: (payload): ColumnSummary => {
    const { collectionId, query, field } = payload as {
      collectionId: string;
      query: ViewQuery;
      field: string;
    };
    const schema = fakeSchema(fakeDocuments.get(collectionId));
    const rows = filterRows(
      fakeRecords
        .filter(
          (row) => row.collectionId === collectionId && (row.trashedAt !== null) === query.trashed,
        )
        .map((row) => shownRow(row, schema)),
      query.filters,
    );
    return summarizeRows(rows, schema, field);
  },
  record_position: (payload): number | null => {
    const { collectionId, query, recordId } = payload as {
      collectionId: string;
      query: ViewQuery;
      recordId: string;
    };
    const schema = fakeSchema(fakeDocuments.get(collectionId));
    const sorted = sortRows(
      filterRows(
        fakeRecords
          .filter((row) => row.collectionId === collectionId && row.trashedAt === null)
          .map((row) => shownRow(row, schema)),
        query.filters,
      ),
      query.sorts,
      schema,
      query.manualView ? fakeManualOrder(fakeDocuments.get(collectionId), query.manualView) : {},
    );
    const at = sorted.findIndex((row) => row.id === recordId);
    return at === -1 ? null : at;
  },
  set_record_value: (payload): CellValue | null => {
    const { recordId, propertyId, value } = payload as {
      recordId: string;
      propertyId: string;
      value: CellValue | null;
    };
    const row = anyRecord(recordId);
    if (!row) fail("unknownDocument", `unknown record ${recordId}`);
    if (value?.t === "raw") fail("invalidUpdate", "an unconverted old value cannot be written");
    // Relations (DB-15) keep their links apart from the values, like the core.
    const property = fakeSchema(fakeDocuments.get(row.collectionId))[propertyId];
    const isRelation = property?.type === "relation";
    if (value !== null && (value.t === "relation") !== isRelation) {
      fail("invalidUpdate", `property ${propertyId} takes no such value`);
    }
    if (property && isRelation) {
      // The reverse side of a two-way relation lists records of the owning collection (`target`).
      const inTarget = (id: string, untrashed: boolean) =>
        fakeRecords.some(
          (other) =>
            other.id === id &&
            other.collectionId === property.target &&
            (!untrashed || other.trashedAt === null),
        );
      const ids = value?.t === "relation" ? value.v : [];
      const owner = property.reverseOf;
      if (owner) {
        const owning = property.target
          ? fakeSchema(fakeDocuments.get(property.target))[owner]
          : null;
        if (!owning || owning.deleted || owning.target !== row.collectionId) {
          fail("invalidUpdate", "the owning side of this relation is gone");
        }
      }
      const owning = (id: string) => inTarget(id, false);
      const linked = owner
        ? owningIds(owner, recordId).filter(owning)
        : linkedIds(recordId, propertyId);
      if (ids.some((id) => !linked.includes(id) && !inTarget(id, false))) {
        fail("invalidUpdate", "no record of the linked collection");
      }
      const shown = (id: string) => inTarget(id, true);
      if (owner) return setFakeReverse(recordId, owner, ids, shown, owning);
      row.updatedAt = Date.now();
      return setFakeLinks(recordId, propertyId, ids, shown);
    }
    const previous = row.values[propertyId] ?? null;
    const empty = !value || ("v" in value && (value.v === "" || isEmptySet(value.v)));
    if (empty) delete row.values[propertyId];
    // A plain edit keeps the formatting; the core maps it to the new text, this stand-in does not
    // need to, because the web tests only compare whole texts.
    else if (value.t === "text" && previous?.t === "richText") {
      row.values[propertyId] = { ...previous, v: value.v };
    } else if (value.t === "richText" && value.marks.length === 0) {
      row.values[propertyId] = { t: "text", v: value.v };
    } else row.values[propertyId] = value;
    row.updatedAt = Date.now();
    return previous;
  },
  csv_pick: (): CsvPreview | null => {
    const text = testSetting(CSV_FILE_KEY);
    if (text === null) return null;
    fakeCsv = parseFakeCsv(text);
    return previewFakeCsv(fakeCsv);
  },
  csv_import: (payload): CsvImportReport => {
    const { collectionId, mappings } = payload as {
      collectionId: string;
      mappings: { column: number; field: string }[];
    };
    if (!fakeCsv) fail("other", "no CSV file was chosen");
    const schema = fakeSchema(fakeDocuments.get(collectionId));
    const now = Date.now();
    let keptAsText = 0;
    const rows = fakeCsv.rows.map((cells, index) => {
      const row: RecordRow = {
        id: crypto.randomUUID(),
        collectionId,
        title: "",
        icon: null,
        createdAt: now + index,
        updatedAt: now + index,
        trashedAt: null,
        values: {},
      };
      for (const { column, field } of mappings) {
        const cell = cells[column] ?? "";
        if (!cell.trim()) continue;
        if (field === "@title") {
          row.title = cell;
          continue;
        }
        const value = fakeCellValue(cell, schema[field]);
        if (value.kept) keptAsText++;
        row.values[field] = value.value;
      }
      fakeDocuments.set(row.id, []);
      return row;
    });
    fakeRecords.push(...rows);
    fakeCsv = null;
    return { created: rows.map((row) => row.id), keptAsText };
  },
  csv_export: (payload): { path: string; records: number } => {
    const { collectionId, query, fields, headers, suggestedName } = payload as {
      collectionId: string;
      query: ViewQuery;
      fields: string[];
      headers: CsvHeaders;
      suggestedName: string;
    };
    const schema = fakeSchema(fakeDocuments.get(collectionId));
    const rows = sortRows(
      filterRows(
        fakeRecords
          .filter((row) => row.collectionId === collectionId && row.trashedAt === null)
          .map((row) => ({ ...row, values: shownValues(row.values, schema) })),
        query.filters,
      ),
      query.sorts,
      schema,
      query.manualView ? fakeManualOrder(fakeDocuments.get(collectionId), query.manualView) : {},
    );
    globalThis.localStorage?.setItem(LAST_CSV_KEY, writeFakeCsv(rows, fields, headers, schema));
    return { path: `/fake/${suggestedName}`, records: rows.length };
  },
  type_change_preview: (payload): TypeChangePreview => {
    const { collectionId, propertyId, newType } = payload as {
      collectionId: string;
      propertyId: string;
      newType: string;
    };
    const schema = fakeSchema(fakeDocuments.get(collectionId));
    const stored = fakeRecords
      .filter((row) => row.collectionId === collectionId)
      .flatMap((row) => row.values[propertyId] ?? []);
    return previewTypeChange(stored, schema[propertyId]?.options ?? [], newType);
  },
  refresh_collection: (): undefined => undefined,
  // Unused attachments come from a test switch (JSON of UnusedAttachments) in web mode.
  unused_attachments: (): unknown => unusedReport(),
  scan_attachments: (): unknown => {
    const report = { ...unusedReport(), scannedAt: Date.now() };
    globalThis.localStorage?.setItem(UNUSED_KEY, JSON.stringify(report));
    return report;
  },
  delete_unused_attachments: (): unknown => {
    const report = unusedReport();
    globalThis.localStorage?.setItem(
      UNUSED_KEY,
      JSON.stringify({ ...report, due: 0, dueBytes: 0 }),
    );
    return { files: report.due, bytes: report.dueBytes };
  },
  // Sound, counting the attachments of this session; UI tests put a report with findings under
  // INVENTORY_KEY to see how the settings show it.
  check_inventory: (): unknown => {
    const stored = globalThis.localStorage?.getItem(INVENTORY_KEY);
    if (stored) return { ...JSON.parse(stored), checkedAt: Date.now() };
    let attachmentBytes = 0;
    for (const attachment of fakeAttachments.values()) attachmentBytes += attachment.bytes.length;
    return {
      databaseProblems: [],
      attachmentsChecked: fakeAttachments.size,
      attachmentBytes,
      missing: [],
      damaged: [],
      checkedAt: Date.now(),
    };
  },
  // Web mode cannot open files; E2E tests read what would have been opened or shown.
  open_attachment: (payload): undefined => {
    const { hash, name } = payload as { hash: string; name: string };
    if (!fakeAttachments.has(hash)) fail("attachmentNotFound", `unknown attachment ${hash}`);
    // The real list is in crates/notiz-core/src/opening.rs; a few are enough here.
    if (/\.(app|command|exe|sh|bat)$/i.test(name)) {
      fail("unsafeType", "files of this type can run programs");
    }
    globalThis.localStorage?.setItem("fake.lastOpened", name);
    return undefined;
  },
  reveal_attachment: (payload): undefined => {
    const { name } = payload as { hash: string; name: string };
    globalThis.localStorage?.setItem("fake.lastRevealed", name);
    return undefined;
  },
  open_external: (payload): undefined => {
    const url = String((payload as { url?: unknown } | undefined)?.url);
    if (!/^(https?|mailto|tel):/i.test(url))
      fail("invalidRequest", "only web, e-mail and phone links");
    // Web mode cannot open anything; tests read this line from the console.
    console.info(`[fake] open_external ${url}`);
    return undefined;
  },
  recently_edited: (payload): { pageId: string; editedAt: number }[] => {
    const limit = Number((payload as { limit?: unknown }).limit ?? 20);
    const places = placesOf(fakeDocuments, FAKE_WORKSPACE_DOC);
    return [...fakeEdited]
      .filter(([id]) => places.of(id) !== null && fakeDocuments.has(id))
      .filter(([id]) => !fakeRecords.some((row) => row.id === id))
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, limit)
      .map(([pageId, editedAt]) => ({ pageId, editedAt }));
  },
  marker_places: (payload) => {
    const { limit, filter } = payload as { limit?: number; filter?: SearchFilter };
    return fakeMarkerPlaces(
      fakeDocuments,
      FAKE_WORKSPACE_DOC,
      fakeEdited,
      fakeRecords,
      limit ?? 5000,
      filter,
    );
  },
  calendar_items: (payload): CalendarItem[] => {
    const { fromMs, toMs } = payload as { fromMs: number; toMs: number };
    return fakeCalendarItems(fakeDocuments, FAKE_WORKSPACE_DOC, fakeRecords, fromMs, toMs);
  },
  calendar_sources: () => fakeCalendarFiles.sources(),
  add_calendar_file: () => {
    try {
      return fakeCalendarFiles.add();
    } catch (error) {
      return fail("other", `calendar: ${String((error as Error).message)}`);
    }
  },
  read_calendar_again: (payload) => {
    try {
      return fakeCalendarFiles.readAgain(String((payload as { id?: unknown }).id));
    } catch (error) {
      return fail("other", `calendar: ${String((error as Error).message)}`);
    }
  },
  remove_calendar: (payload): undefined => {
    fakeCalendarFiles.remove(String((payload as { id?: unknown }).id));
    return undefined;
  },
  external_events: (payload) => {
    const { fromMs, toMs } = payload as { fromMs: number; toMs: number };
    return fakeCalendarFiles.events(fromMs, toMs);
  },
  backlinks: (payload): Backlinks => {
    const { pageId } = payload as { pageId: string };
    return fakeBacklinks(fakeDocuments, FAKE_WORKSPACE_DOC, pageId, fakeRecords);
  },
  search: (payload): SearchHit[] => {
    const { query, limit, filter } = payload as {
      query: string;
      limit?: number;
      filter?: SearchFilter;
    };
    return fakeSearch(
      fakeDocuments,
      FAKE_WORKSPACE_DOC,
      query,
      limit ?? 50,
      fakeRecords,
      filter,
      fakeEdited,
    );
  },
  list_versions: (payload): VersionInfo[] => {
    const { docId } = payload as { docId: string };
    return [...(fakeVersions.get(docId) ?? [])].reverse().map((version) => version.info);
  },
  load_version: (payload): ArrayBuffer => {
    const { docId, versionId } = payload as { docId: string; versionId: number };
    const version = fakeVersions.get(docId)?.find((entry) => entry.info.id === versionId);
    if (!version) fail("other", `unknown version ${versionId}`);
    return version.state.slice().buffer;
  },
  create_version: (payload): VersionInfo => {
    const { docId, kind, label } = payload as { docId: string; kind: string; label: string | null };
    if (kind === "named" && !label?.trim()) fail("invalidRequest", "a named version needs a name");
    if (kind !== "named" && kind !== "pre-restore") fail("invalidRequest", "unknown version kind");
    return addVersion(docId, kind, kind === "named" ? (label ?? "").trim().slice(0, 100) : null);
  },
  version_point: (payload): boolean => {
    const { docId } = payload as { docId: string };
    const updates = fakeDocuments.get(docId);
    if (!updates || docId === FAKE_WORKSPACE_DOC) return false;
    const versioned = fakeVersions.get(docId)?.at(-1)?.upto ?? 0;
    if (updates.length <= versioned) return false;
    addVersion(docId, "auto", null);
    return true;
  },
  export_workspace: (payload): ExportResult => {
    const { suggestedName } = payload as { suggestedName: string };
    const tree = Y.mergeUpdates(fakeDocuments.get(FAKE_WORKSPACE_DOC) ?? []);
    const pages = new Y.Doc();
    Y.applyUpdate(pages, tree);
    const ids = [...pages.getMap("pages").keys()];
    const exported: FakeExport = { tree: toBase64(tree), docs: {}, attachments: {} };
    for (const id of ids) {
      const updates = fakeDocuments.get(id);
      if (updates) exported.docs[id] = toBase64(Y.mergeUpdates(updates));
    }
    for (const [hash, { mime, bytes }] of fakeAttachments) {
      exported.attachments[hash] = { mime, bytes: toBase64(bytes) };
    }
    const json = JSON.stringify(exported);
    globalThis.localStorage?.setItem(LAST_EXPORT_KEY, json);
    return {
      path: `/fake/${suggestedName}`,
      pages: ids.length,
      attachments: fakeAttachments.size,
      bytes: json.length,
    };
  },
  export_markdown: (payload): ExportResult => {
    const { suggestedName, root } = payload as { suggestedName: string; root: string | null };
    return treeExport(suggestedName, root);
  },
  export_html: (payload): ExportResult => {
    const { options } = payload as { options: { suggestedName: string; root: string | null } };
    return treeExport(options.suggestedName, options.root);
  },
  import_start: async (payload): Promise<ImportOutcome> => {
    const { labels } = payload as { labels: ImportLabels };
    fakeImportCancelled = false;
    // Slowly enough to see it run, to cancel it and to work on meanwhile.
    const total = 5;
    for (let done = 0; done < total; done++) {
      globalThis.dispatchEvent?.(
        new CustomEvent(FAKE_IMPORT_PROGRESS_EVENT, {
          detail: { phase: "reading", done, total } satisfies ImportProgress,
        }),
      );
      // Tests on slow machines ask for slower steps, so the run can still be watched and cancelled.
      const step = Number(testSetting(IMPORT_STEP_KEY)) || FAKE_IMPORT_STEP_MS;
      await new Promise((resolve) => setTimeout(resolve, step));
      if (fakeImportCancelled) return { status: "cancelled" };
    }
    if (testSetting(IMPORT_FAILS_KEY)) fail("other", "archive: damaged");
    return { status: "done", ...storeFakeImport(labels) };
  },
  import_cancel: () => {
    fakeImportCancelled = true;
  },
  import_workspace: (): ImportResult | null => {
    const json = testSetting(LAST_EXPORT_KEY);
    if (!json) return null;
    const exported = JSON.parse(json) as FakeExport;
    const current = new Y.Doc();
    Y.applyUpdate(current, Y.mergeUpdates(fakeDocuments.get(FAKE_WORKSPACE_DOC) ?? []));
    if (current.getMap("pages").size > 0) {
      fail(
        "other",
        "export archive: the workspace already has pages; import into an empty workspace",
      );
    }
    for (const id of Object.keys(exported.docs)) {
      if (fakeDocuments.has(id)) fail("other", `export archive: document ${id} already exists`);
    }
    // New entries with the archive's fields, like the core's import.
    const archived = new Y.Doc();
    Y.applyUpdate(archived, fromBase64(exported.tree));
    const before = Y.encodeStateVector(current);
    current.transact(() => {
      for (const [key, value] of archived.getMap("meta")) current.getMap("meta").set(key, value);
      for (const [id, entry] of archived.getMap<Y.Map<unknown>>("pages")) {
        current.getMap("pages").set(id, new Y.Map(Object.entries(entry.toJSON())));
      }
    });
    fakeDocuments.get(FAKE_WORKSPACE_DOC)?.push(Y.encodeStateAsUpdate(current, before));
    for (const [id, state] of Object.entries(exported.docs))
      fakeDocuments.set(id, [fromBase64(state)]);
    for (const [hash, { mime, bytes }] of Object.entries(exported.attachments)) {
      fakeAttachments.set(hash, { mime, bytes: fromBase64(bytes) });
    }
    return {
      pages: archived.getMap("pages").size,
      attachments: Object.keys(exported.attachments).length,
    };
  },
  get_settings: (): SettingsView => ({
    ...fakeSettings,
    backupProblem: testSetting(BACKUP_PROBLEM_KEY),
  }),
  set_backup_interval: (payload): SettingsView => {
    const { minutes } = payload as { minutes: number };
    if (!fakeSettings.backupIntervals.includes(minutes)) fail("invalidRequest", "unsupported");
    fakeSettings = { ...fakeSettings, backupIntervalMinutes: minutes };
    return fakeSettings;
  },
  choose_second_location: (): SettingsView => {
    fakeSettings = {
      ...fakeSettings,
      secondLocation: "/Volumes/Backup-Platte",
      secondLocationKind: { kind: "removable" },
    };
    return fakeSettings;
  },
  clear_second_location: (): SettingsView => {
    fakeSettings = { ...fakeSettings, secondLocation: null, secondLocationKind: null };
    return fakeSettings;
  },
  list_backups: (): BackupInfo[] => [...fakeBackups].reverse().map((backup) => backup.info),
  backup_now: (): BackupNowResult => {
    const counter = updateCount();
    const newest = fakeBackups.at(-1);
    const mirrored = fakeSettings.secondLocation ? { backup: true, attachments: 0 } : null;
    if (newest && newest.info.size === counter)
      return { created: null, mirrored, mirrorError: null };
    const createdAt = Math.max(Date.now(), (newest?.info.createdAt ?? 0) + 1);
    // The fake's "size" is its change counter, so an unchanged state is recognised.
    const info: BackupInfo = {
      file: `${createdAt}.sqlite`,
      createdAt,
      size: counter,
      beforeUpdate: false,
    };
    fakeBackups.push({
      info,
      documents: [...fakeDocuments].map(([id, updates]) => [id, [...updates]]),
    });
    return { created: info, mirrored, mirrorError: null };
  },
  verify_backup: (payload): BackupInfo => {
    const { file } = payload as { file: string };
    const backup = fakeBackups.find((entry) => entry.info.file === file);
    if (!backup) fail("damaged", `backup ${file} is damaged`);
    return backup.info;
  },
  restore_backup: (payload): { safetyCopy: string } => {
    const { file } = payload as { file: string };
    const backup = fakeBackups.find((entry) => entry.info.file === file);
    if (!backup) fail("damaged", `backup ${file} is damaged`);
    console.info(`[fake] restore_backup ${file}`);
    return { safetyCopy: "/fake/recovered/before-restore.sqlite" };
  },
  choose_workspace_location: (): LocationCheck => {
    const stored = testSetting(LOCATION_CHECK_KEY);
    return stored
      ? (JSON.parse(stored) as LocationCheck)
      : { path: "/fake/Neuer Ort/alturing", location: { kind: "local" }, problem: null };
  },
  move_workspace: (): { oldDir: string; newDir: string } => {
    const oldDir = fakeSettings.workspaceDir ?? "";
    const newDir = "/fake/Neuer Ort/alturing";
    console.info(`[fake] move_workspace ${newDir}`);
    fakeSettings = { ...fakeSettings, workspaceDir: newDir, defaultLocation: false };
    return { oldDir, newDir };
  },
  use_default_location: (): SettingsView => {
    fakeSettings = { ...fakeSettings, defaultLocation: true };
    return fakeSettings;
  },
  reveal_folder: (payload): undefined => {
    console.info(`[fake] reveal_folder ${(payload as { which: string }).which}`);
    return undefined;
  },
  // Deep links (D-107): tests put them in `fake.deepLinks` and send FAKE_DEEP_LINK_EVENT.
  take_deep_links: (): string[] => {
    const links = JSON.parse(testSetting(DEEP_LINKS_KEY) ?? "[]") as string[];
    globalThis.localStorage?.removeItem(DEEP_LINKS_KEY);
    return links;
  },
  // Known workspaces of the tests may carry an `id`; the open one is "fake-workspace".
  find_workspace: (payload): WorkspaceEntry | null => {
    const { id } = payload as { id: string };
    if (id === "fake-workspace") {
      return {
        path: fakeSettings.workspaceDir ?? "",
        name: "Mein Arbeitsbereich",
        current: true,
        available: true,
      };
    }
    const found = knownWorkspaces().find((entry) => (entry as { id?: string }).id === id);
    return found ? { path: found.path, name: found.name, current: false, available: true } : null;
  },
  list_workspaces: (): WorkspaceEntry[] => [
    {
      path: fakeSettings.workspaceDir ?? "",
      name: "Mein Arbeitsbereich",
      current: true,
      available: true,
    },
    ...knownWorkspaces(),
  ],
  create_workspace: (payload): SwitchResult => {
    const name = (payload as { name: string }).name.trim();
    if (!name) fail("invalidRequest", "a workspace needs a name");
    return switchTo(`/fake/${name}`, name);
  },
  open_workspace_folder: (): SwitchResult => switchTo("/fake/Vorhanden/alturing", "Vorhanden"),
  switch_workspace: (payload): SwitchResult => {
    const { path } = payload as { path: string };
    const known = knownWorkspaces().find((entry) => entry.path === path);
    if (!known) fail("invalidRequest", "unknown workspace");
    return switchTo(path, known.name);
  },
  finish_welcome: (): undefined => {
    fakeSettings = { ...fakeSettings, welcomeDone: true };
    return undefined;
  },
  backup_status: (): BackupStatus => {
    const at = Number(testSetting(LAST_BACKUP_KEY));
    const newest = fakeBackups.at(-1)?.info.createdAt ?? null;
    return {
      lastBackupAt: Number.isFinite(at) && at > 0 ? at : newest,
      problem: testSetting(BACKUP_PROBLEM_KEY),
    };
  },
  save_rescue_file: (payload): string => {
    const { name, contents } = payload as { name: string; contents: string };
    // Web mode cannot show a save dialog; tests read the file from the console.
    console.info(`[fake] save_rescue_file ${name}\n${contents}`);
    return `/fake/${name}`;
  },
  // Web mode has no file dialogs: the saved file goes to "fake.savedShortcuts", the chosen one comes
  // from "fake.shortcutsFile" (none there: the dialog was cancelled).
  save_shortcuts_file: (payload): string => {
    localStorage.setItem(
      "fake.savedShortcuts",
      String((payload as { contents?: unknown }).contents),
    );
    return "/fake/alturing-shortcuts.json";
  },
  open_shortcuts_file: (): string | null => localStorage.getItem("fake.shortcutsFile"),
  register_close_guard: () => undefined,
  confirm_close: () => undefined,
  selftest_scenario: () => null,
  selftest_mark: () => undefined,
  selftest_report: () => undefined,
};

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

declare global {
  interface Window {
    /** Web-mode test hooks (E2E): what another program would do to the database. */
    notizFake?: {
      outsideWrite: (pageTitle: string, text: string) => void;
      integrity: (kind: "recovered" | "failed") => void;
      canvasElements: (pageTitle: string) => CanvasElement[];
      canvasTexts: (pageTitle: string) => string[];
      canvasBackground: (pageTitle: string) => Background;
      savedChanges: (pageTitle: string) => number;
    };
  }
}

function storedPage(pageTitle: string): { pageId: string; updates: Uint8Array[] } {
  const tree = new Y.Doc();
  Y.applyUpdate(tree, Y.mergeUpdates(fakeDocuments.get(FAKE_WORKSPACE_DOC) ?? []));
  const pageId = [...tree.getMap<Y.Map<unknown>>("pages")].find(
    ([, entry]) => entry.get("title") === pageTitle,
  )?.[0];
  const updates = pageId ? fakeDocuments.get(pageId) : undefined;
  if (!pageId || !updates) throw new Error(`no page ${pageTitle}`);
  return { pageId, updates };
}

/** What is stored of a canvas page: what a test would otherwise only see as pixels. */
function canvasElements(pageTitle: string): CanvasElement[] {
  const { updates } = storedPage(pageTitle);
  return updates.length > 0 ? elementsOfState(Y.mergeUpdates(updates)) : [];
}

const FAKE_IMPORT_STEP_MS = 150;
const IMPORT_STEP_KEY = "fake.importStepMs";
const IMPORT_FAILS_KEY = "fake.importFails";
let fakeImportCancelled = false;

/** What an import of a small archive leaves behind, as the core would store it. */
function storeFakeImport(labels: ImportLabels): ImportRun {
  const tree = new Y.Doc();
  Y.applyUpdate(tree, Y.mergeUpdates(fakeDocuments.get(FAKE_WORKSPACE_DOC) ?? []));
  const before = Y.encodeStateVector(tree);
  const rootId = crypto.randomUUID();
  const childId = crypto.randomUUID();
  const now = Date.now();
  createPage(tree, {
    id: rootId,
    parentId: null,
    title: labels.title.replace("{name}", "Beispiel.zip"),
    now,
  });
  tree.getMap<Y.Map<unknown>>("pages").get(rootId)?.set("importRoot", true);
  createPage(tree, { id: childId, parentId: rootId, title: "Aus dem Archiv", now });
  const page = (lines: string[]) => {
    const doc = new Y.Doc();
    const group = new Y.XmlElement("blockGroup");
    group.insert(
      0,
      lines.map((line) => {
        const container = new Y.XmlElement("blockContainer");
        container.setAttribute("id", crypto.randomUUID());
        const paragraph = new Y.XmlElement("paragraph");
        paragraph.insert(0, [new Y.XmlText(line)]);
        container.insert(0, [paragraph]);
        return container;
      }),
    );
    doc.getXmlFragment(CONTENT_FRAGMENT).insert(0, [group]);
    return Y.encodeStateAsUpdate(doc);
  };
  const summary = labels.summary.replace("{pages}", "1").replace("{attachments}", "0");
  fakeDocuments.set(rootId, [page([summary, labels.problems, "Seite.md: Bild fehlt"])]);
  fakeDocuments.set(childId, [page(["Importierter Text"])]);
  const update = Y.encodeStateAsUpdate(tree, before);
  fakeDocuments.get(FAKE_WORKSPACE_DOC)?.push(update);
  return {
    rootId,
    pages: 1,
    attachments: 0,
    findings: [{ code: "missing", location: "Seite.md", detail: null }],
  };
}

/** The stored background of a canvas page (D-110). */
function canvasBackground(pageTitle: string): Background {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.mergeUpdates(storedPage(pageTitle).updates));
  return readBackground(doc);
}

/** The text of each text container on a canvas page, line by line. */
function canvasTexts(pageTitle: string): string[] {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.mergeUpdates(storedPage(pageTitle).updates));
  return readElements(doc)
    .filter((element) => !element.isDeleted && "link" in element && element.link)
    .map((element) =>
      previewLines(containerFragment(doc, element.id))
        .map((line) => line.file ?? line.text)
        .join("\n"),
    );
}

/** Another program appends a paragraph to a page and the app is told (BH-SAVE-09). */
function outsideWrite(pageTitle: string, text: string): void {
  const { updates } = storedPage(pageTitle);
  const page = new Y.Doc();
  Y.applyUpdate(page, Y.mergeUpdates(updates));
  const before = Y.encodeStateVector(page);
  const group = page.getXmlFragment(CONTENT_FRAGMENT).get(0);
  if (!(group instanceof Y.XmlElement)) throw new Error("page has no blocks");
  const container = new Y.XmlElement("blockContainer");
  container.setAttribute("id", `outside-${Date.now()}`);
  const paragraph = new Y.XmlElement("paragraph");
  paragraph.insert(0, [new Y.XmlText(text)]);
  container.insert(0, [paragraph]);
  group.insert(group.length, [container]);
  updates.push(Y.encodeStateAsUpdate(page, before));
  globalThis.dispatchEvent?.(
    new CustomEvent(FAKE_OUTSIDE_CHANGE_EVENT, {
      detail: { kind: "written", ownCopy: null, message: null },
    }),
  );
}

/** Start-up report to show once (JSON of a StartupNotice), e.g. after a recovery. */
const STARTUP_NOTICE_KEY = "fake.startupNotice";

/**
 * The background integrity check reports (D-63). After "recovered" the real app has reopened the
 * workspace from a backup; the report the window asks for after reloading says so.
 */
function integrity(kind: "recovered" | "failed"): void {
  if (kind === "recovered") {
    globalThis.localStorage?.setItem(
      STARTUP_NOTICE_KEY,
      JSON.stringify({
        damagedFiles: "/Arbeitsbereich/recovered/2026-10-28T06-00-00-damaged",
        restoredBackupAt: Date.UTC(2026, 9, 28, 5, 0),
        databaseWasMissing: false,
        replayedChanges: 2,
        replayProblem: null,
        salvagedPages: 3,
        unreadablePages: 1,
        unreadableTitles: ["Reiseplan"],
        treeUnreadable: false,
        salvageProblem: null,
      }),
    );
  }
  globalThis.dispatchEvent?.(
    new CustomEvent(FAKE_INTEGRITY_EVENT, {
      detail: { kind, message: kind === "failed" ? "disk I/O error" : null },
    }),
  );
}

export function installFakeBackend(): void {
  if (typeof window !== "undefined")
    window.notizFake = {
      outsideWrite,
      integrity,
      canvasElements,
      canvasTexts,
      canvasBackground,
      savedChanges: (pageTitle) => storedPage(pageTitle).updates.length,
    };
  mockIPC((command, payload) => {
    const handler = handlers[command];
    if (!handler) fail("other", `Fake backend: unknown command "${command}"`);
    return handler(payload);
  });
}

export function uninstallFakeBackend(): void {
  clearMocks();
  fakeDocuments.clear();
  fakeAttachments.clear();
  fakeVersions.clear();
  fakeSettings = defaultSettings();
  fakeBackups = [];
  resetFakeEnigma();
  resetFakeMail();
  resetFakeLinks();
}
