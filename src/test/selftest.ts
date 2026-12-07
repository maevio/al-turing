// Self-test scenarios for the real desktop app (debug builds, NOTIZ_SELFTEST=<name>; docs/TESTING.md §1).
// The app runs the scenario against the real Rust core and prints one JSON line, then quits.
import * as Y from "yjs";
import {
  appendUpdate,
  appInfo,
  attachmentDetails,
  backupNow,
  createDoc,
  createRecords,
  createVersion,
  deleteUnusedAttachments,
  enigmaChangePassword,
  enigmaCreate,
  enigmaEntries,
  enigmaEntry,
  enigmaGenerate,
  enigmaLock,
  enigmaReveal,
  enigmaSaveEntry,
  enigmaSetSettings,
  enigmaStatus,
  enigmaTotp,
  enigmaUnlock,
  findRecords,
  getSettings,
  listBackups,
  listVersions,
  loadAttachment,
  loadDoc,
  loadVersion,
  type OutsideChangeEvent,
  onOutsideChange,
  openAttachment,
  putAttachment,
  putAttachmentInPieces,
  queryView,
  recordInfo,
  type SearchHit,
  scanAttachments,
  search,
  selftestMark,
  selftestReport,
  setRecordTitle,
  setRecordValue,
  trashedRecords,
  trashRecords,
  typeChangePreview,
  verifyBackup,
  versionPoint,
  workspaceInfo,
} from "../core/ipc";
import { startupTime } from "../core/startup";
import { documents } from "../core/ydoc";
import { CONTENT_FRAGMENT } from "../core/ydoc/pageFormat";
import { addOption, addProperty } from "../features/collections/schema";
import { applyTypeChange, syncSchema } from "../features/collections/typeChange";
import { createView, setManualPositions } from "../features/collections/view";
import { replaceContent, versionContent } from "../features/history/restore";
import { createPage } from "../features/workspace/tree";

type Scenario = () => Promise<Record<string, unknown>>;

/**
 * ENIGMA against the real core (M23): a vault is made, locked and unlocked, an entry with its
 * secrets comes back, a wrong master password is refused, and the master password is changed.
 * Nothing is copied to the clipboard: that is the user's. scripts/real-app-enigma.mjs then looks
 * at the files on the disk.
 */
const enigmaRoundtrip: Scenario = async () => {
  const master = "Korrekt-Pferd-Batterie-9";
  const next = "Ganz-anderes-Kennwort-7";
  const kindOf = (attempt: Promise<unknown>) =>
    attempt.then(
      () => "no error",
      (error) => String((error as { kind?: unknown })?.kind),
    );
  const before = await enigmaStatus();
  const started = performance.now();
  const created = await enigmaCreate(master);
  const createMs = Math.round(performance.now() - started);
  const id = await enigmaSaveEntry({
    id: null,
    title: "Selbsttest Hausbank",
    username: "ada.lovelace",
    password: "Zx9!streng-geheim-Selbsttest",
    url: "https://bank.example/login",
    notes: "Notiz im Selbsttest",
    totp: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    tags: ["Selbsttest"],
    favorite: true,
  });
  const detail = await enigmaEntry(id);
  const revealed = await enigmaReveal(id);
  const code = await enigmaTotp(id);
  const generated = await enigmaGenerate({
    length: 32,
    lower: true,
    upper: true,
    digits: true,
    symbols: false,
    avoidAmbiguous: true,
  });
  const settings = await enigmaSetSettings({
    autoLockMinutes: 10,
    lockOnLeave: false,
    clipboardSeconds: 20,
  });

  await enigmaLock();
  const whileLocked = await kindOf(enigmaEntries());
  const wrong = await kindOf(enigmaUnlock("Falsches-Kennwort-123"));
  await enigmaUnlock(master);
  const afterUnlock = await enigmaEntries();

  const wrongCurrent = await kindOf(enigmaChangePassword("Falsches-Kennwort-123", next, false));
  await enigmaChangePassword(master, next, false);
  await enigmaLock();
  const oldPassword = await kindOf(enigmaUnlock(master));
  const reopened = await enigmaUnlock(next);
  const kept = await enigmaReveal(id);
  await enigmaLock();

  const ok =
    !before.exists &&
    created.unlocked &&
    detail.notes === "Notiz im Selbsttest" &&
    detail.hasTotp &&
    revealed === "Zx9!streng-geheim-Selbsttest" &&
    /^\d{6}$/.test(code.code) &&
    /^[A-Za-z0-9]{32}$/.test(generated.password) &&
    settings.settings?.autoLockMinutes === 10 &&
    whileLocked === "vaultLocked" &&
    wrong === "wrongPassword" &&
    afterUnlock.length === 1 &&
    wrongCurrent === "wrongPassword" &&
    oldPassword === "wrongPassword" &&
    reopened.unlocked &&
    kept === revealed;
  return {
    ok,
    createMs,
    whileLocked,
    wrong,
    wrongCurrent,
    oldPassword,
    entries: afterUnlock.length,
    strength: afterUnlock[0]?.strength ?? null,
  };
};

/** Writes 50 single-character updates through IPC and loads the document back. */
const ipcRoundtrip: Scenario = async () => {
  const docId = await createDoc("page");
  const doc = new Y.Doc();
  const text = doc.getText("t");
  const pending: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => pending.push(update));
  const started = performance.now();
  let saved = 0;
  for (let index = 0; index < 50; index++) {
    text.insert(text.length, String(index % 10));
    const update = pending.shift();
    if (!update) throw new Error("no update produced");
    const result = await appendUpdate(docId, update);
    if (result.status === "saved") saved++;
  }
  const writeMs = performance.now() - started;
  const loaded = new Y.Doc();
  Y.applyUpdate(loaded, await loadDoc(docId));
  const roundTripEqual = loaded.getText("t").toString() === text.toString();
  return {
    ok: roundTripEqual && saved === 50,
    saved,
    roundTripEqual,
    msPerSave: +(writeMs / 50).toFixed(2),
  };
};

/** Stores 1 MB of bytes that any re-encoding would change and reads them back (MED-03). */
const attachmentRoundtrip: Scenario = async () => {
  const bytes = new Uint8Array(1024 * 1024);
  for (let index = 0; index < bytes.length; index++) bytes[index] = (index * 31 + 7) % 256;
  const started = performance.now();
  const stored = await putAttachment(bytes, { mime: "image/png", name: "Selbsttest.png" });
  const loaded = await loadAttachment(stored.hash);
  const ms = performance.now() - started;
  const bytesEqual =
    loaded.bytes.length === bytes.length &&
    loaded.bytes.every((byte, index) => byte === bytes[index]);
  return {
    ok: bytesEqual && loaded.mime === "image/png" && stored.size === bytes.length,
    hash: stored.hash,
    bytesEqual,
    mime: loaded.mime,
    msRoundTrip: +ms.toFixed(1),
  };
};

/**
 * Large pages (D-19, BH-BIG-05): stores pages with 2,000 and 10,000 blocks through the real IPC,
 * loads them back and measures what one keystroke writes. Rendering is measured in the E2E test.
 */
const largePage: Scenario = async () => {
  const { pageStateWithBlocks, typeIntoBlock } = await import("../features/editor/sampleContent");
  const results = [];
  for (const blocks of [2000, 10000]) {
    const state = pageStateWithBlocks(blocks);
    const docId = await createDoc("page");
    let started = performance.now();
    await appendUpdate(docId, state);
    const saveMs = performance.now() - started;
    started = performance.now();
    const loaded = new Y.Doc();
    Y.applyUpdate(loaded, await loadDoc(docId));
    const loadMs = performance.now() - started;
    const key = typeIntoBlock(loaded, Math.floor(blocks / 2));
    started = performance.now();
    const saved = await appendUpdate(docId, key);
    const keySaveMs = performance.now() - started;
    results.push({
      blocks,
      stateKb: Math.round(state.length / 1024),
      saveMs: +saveMs.toFixed(1),
      loadMs: +loadMs.toFixed(1),
      keyBytes: key.length,
      keySaveMs: +keySaveMs.toFixed(2),
      keySaved: saved.status === "saved",
    });
  }
  // BH-BIG-05: one keystroke writes the same small amount, whatever the page size.
  const keyBytes = results.map((result) => result.keyBytes);
  const ok =
    results.every((result) => result.keySaved) &&
    Math.max(...keyBytes) - Math.min(...keyBytes) < 16;
  return { ok, results };
};

/**
 * Search through the real core (M4): a new page, stored like the app does (content, then tree
 * entry), is found by another umlaut spelling within the indexer's delay, with the hit marked.
 */
const searchRoundtrip: Scenario = async () => {
  const info = await workspaceInfo();
  const tree = new Y.Doc();
  Y.applyUpdate(tree, await loadDoc(info.workspaceDocId));
  const pageId = await createDoc("page");
  const page = new Y.Doc();
  const paragraph = new Y.XmlElement("paragraph");
  paragraph.insert(0, [new Y.XmlText("Der neue Kühlschrank kommt am Dienstag")]);
  page.getXmlFragment(CONTENT_FRAGMENT).insert(0, [paragraph]);
  await appendUpdate(pageId, Y.encodeStateAsUpdate(page));
  const before = Y.encodeStateVector(tree);
  createPage(tree, { id: pageId, parentId: null, title: "Selbsttest Suche", now: Date.now() });
  await appendUpdate(info.workspaceDocId, Y.encodeStateAsUpdate(tree, before));

  const started = performance.now();
  let hit: SearchHit | undefined;
  while (!hit && performance.now() - started < 5000) {
    hit = (await search("kuehlschrank")).find((candidate) => candidate.pageId === pageId);
    if (!hit) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const foundAfterMs = performance.now() - started;
  const timed = performance.now();
  await search("kuehlschrank");
  const searchMs = performance.now() - timed;
  // Ranges count characters (Unicode scalar values), like Rust.
  const characters = Array.from(hit?.excerpt ?? "");
  const marked = (hit?.excerptHighlights ?? []).map(([start, end]) =>
    characters.slice(start, end).join(""),
  );
  return {
    // SR-01: results while typing; the index follows a change within about two seconds.
    ok: marked.includes("Kühlschrank") && foundAfterMs < 3000,
    foundAfterMs: Math.round(foundAfterMs),
    searchMs: +searchMs.toFixed(1),
    marked,
  };
};

/**
 * Version history through the real core (M5-1, DS-T17): a named version, a version point only
 * after a change, and a restore that keeps the state before as a version.
 */
const versionsRoundtrip: Scenario = async () => {
  const pageId = await createDoc("page");
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment(CONTENT_FRAGMENT);
  const store = async (change: () => void) => {
    const before = Y.encodeStateVector(doc);
    change();
    await appendUpdate(pageId, Y.encodeStateAsUpdate(doc, before));
  };
  const addLine = (text: string) =>
    store(() => {
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [new Y.XmlText(text)]);
      fragment.insert(fragment.length, [paragraph]);
    });
  const linesOf = (state: Uint8Array) => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, state);
    return copy.getXmlFragment(CONTENT_FRAGMENT).toString();
  };

  await addLine("Erster Stand");
  const named = await createVersion(pageId, "named", "Selbsttest");
  await addLine("Zweiter Stand");
  const pointAfterChange = await versionPoint(pageId);
  const pointWithoutChange = await versionPoint(pageId);
  const started = performance.now();
  const content = versionContent(await loadVersion(pageId, named.id));
  const before = await createVersion(pageId, "pre-restore");
  await store(() => replaceContent(doc, content));
  const restoreMs = performance.now() - started;

  const kinds = (await listVersions(pageId)).map((version) => version.kind);
  const restored = linesOf(await loadDoc(pageId));
  const kept = linesOf(await loadVersion(pageId, before.id));
  return {
    ok:
      pointAfterChange &&
      !pointWithoutChange &&
      kinds.join() === "pre-restore,auto,named" &&
      !restored.includes("Zweiter Stand") &&
      restored.includes("Erster Stand") &&
      kept.includes("Zweiter Stand"),
    kinds,
    pointAfterChange,
    pointWithoutChange,
    restoreMs: +restoreMs.toFixed(1),
  };
};

/**
 * Backups through the real core (M5-4, SET-06): a change, "back up now" (twice: the second time
 * nothing changed), the list and a test restore of the new backup; settings load with defaults.
 */
const backupsRoundtrip: Scenario = async () => {
  const settings = await getSettings();
  const docId = await createDoc("page");
  const doc = new Y.Doc();
  doc.getText("t").insert(0, `Backup-Selbsttest ${Date.now()}`);
  await appendUpdate(docId, Y.encodeStateAsUpdate(doc));
  const started = performance.now();
  const first = await backupNow();
  const backupMs = performance.now() - started;
  const second = await backupNow();
  const listed = await listBackups();
  const checked = first.created ? await verifyBackup(first.created.file) : null;
  return {
    ok:
      settings.available &&
      first.created !== null &&
      second.created === null &&
      listed[0]?.file === first.created.file &&
      checked?.file === first.created.file,
    location: settings.location?.kind,
    interval: settings.backupIntervalMinutes,
    backups: listed.length,
    backupMs: Math.round(backupMs),
  };
};

/** Waits up to `ms` for a start point; null if it does not come (e.g. no page to reopen). */
async function waitForStartup(point: "workspace-ready" | "page-ready", ms: number) {
  const started = performance.now();
  while (performance.now() - started < ms) {
    const time = startupTime(point);
    if (time !== null) return time;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return null;
}

/**
 * Start time (OFF-14, PF-01): from the process start to the workspace being usable and to the
 * last page being editable. Target: page editable within 1 s of a cold start, 300 ms warm.
 */
const startup: Scenario = async () => {
  const workspaceReady = await waitForStartup("workspace-ready", 10_000);
  const pageReady = await waitForStartup("page-ready", 3_000);
  const { startedAtMs } = await appInfo();
  const sinceProcess = (time: number | null) =>
    time === null || !startedAtMs ? null : Math.round(performance.timeOrigin + time - startedAtMs);
  const usableMs = sinceProcess(pageReady ?? workspaceReady);
  return {
    ok: workspaceReady !== null,
    workspaceReadyMs: sinceProcess(workspaceReady),
    pageReadyMs: sinceProcess(pageReady),
    webviewToPageMs: pageReady === null ? null : Math.round(pageReady),
    // Where the time goes: until the window starts loading, and from there to the workspace.
    webviewStartMs: startedAtMs ? Math.round(performance.timeOrigin - startedAtMs) : null,
    webviewToWorkspaceMs: workspaceReady === null ? null : Math.round(workspaceReady),
    meetsColdTarget: usableMs !== null && usableMs <= 1000,
  };
};

/**
 * Changes by another program (BH-SAVE-09) through the real app: reports "ready" with a mark, then
 * waits for the app to notice a write by another program (scripts/real-app-outside.mjs does it).
 */
const outsideChange: Scenario = async () => {
  let resolve: (event: OutsideChangeEvent) => void = () => undefined;
  const seen = new Promise<OutsideChangeEvent>((done) => {
    resolve = done;
  });
  const stop = await onOutsideChange((event) => resolve(event));
  await selftestMark(JSON.stringify({ ready: true }));
  const started = performance.now();
  const event = await Promise.race([
    seen,
    new Promise<null>((done) => setTimeout(() => done(null), 30_000)),
  ]);
  stop();
  return {
    ok: event?.kind === "written",
    kind: event?.kind ?? null,
    noticedAfterMs: event ? Math.round(performance.now() - started) : null,
  };
};

/**
 * DS-T06 with the check in the background (D-63): started on a damaged database
 * (scripts/real-app-integrity.mjs), the app must find the damage after the start, reopen from the
 * backup and reload; this scenario then runs again and sees the notice with the damaged files.
 */
const integrity: Scenario = async () => {
  const started = performance.now();
  while (performance.now() - started < 30_000) {
    // The notice names the folder the damaged files were moved to (in every language).
    if (document.body.textContent?.includes("-damaged")) {
      return { ok: true, noticeAfterReloadMs: Math.round(performance.now()) };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { ok: false, error: "no recovery notice within 30 s" };
};

/**
 * Opening attachments (MED-02, D-65) through the real app without starting another program: a
 * file that would run one is refused, but its read-only copy is written (the caller checks it in
 * <data folder>/cache/opened).
 */
const attachmentOpen: Scenario = async () => {
  const stored = await putAttachment(new TextEncoder().encode("echo hallo"), {
    mime: "application/octet-stream",
    name: "start.command",
  });
  const details = await attachmentDetails(stored.hash);
  const refused = await openAttachment(stored.hash, "start.command").then(
    () => null,
    (error: unknown) => (error as { kind?: unknown })?.kind,
  );
  return {
    ok: refused === "unsafeType" && details?.size === 10 && details.name === "start.command",
    refused,
    hash: stored.hash,
  };
};

/**
 * Unused attachments (M6-3, D-67) through the real app: an attachment no page uses is noted as
 * waiting after a scan, and nothing is deleted before its 90 days are over.
 */
const attachmentCleanup: Scenario = async () => {
  await putAttachment(new TextEncoder().encode(`unbenutzt ${Date.now()}`), {
    mime: "text/plain",
    name: "unbenutzt.txt",
  });
  await backupNow();
  const started = performance.now();
  const report = await scanAttachments();
  const scanMs = Math.round(performance.now() - started);
  const deleted = await deleteUnusedAttachments();
  return {
    ok: report.waiting >= 1 && report.due === 0 && report.scannedAt !== null && deleted.files === 0,
    report,
    scanMs,
  };
};

/**
 * Large attachments in pieces (M6-4, D-68) through the real app: a 256 MB file is stored whole,
 * one piece at a time; reports how long it took.
 */
const largeUpload: Scenario = async () => {
  const megabyte = new Uint8Array(1024 * 1024).map((_, index) => index % 253);
  const file = new Blob(
    Array.from({ length: 256 }, () => megabyte),
    { type: "video/mp4" },
  );
  const started = performance.now();
  let reports = 0;
  const stored = await putAttachmentInPieces(file, { mime: "video/mp4", name: "gross.mp4" }, () => {
    reports++;
  });
  const uploadMs = Math.round(performance.now() - started);
  const details = await attachmentDetails(stored.hash);
  return {
    ok: stored.size === file.size && details?.size === file.size && reports === 32,
    size: stored.size,
    pieces: reports,
    uploadMs,
    megabytesPerSecond: Math.round(file.size / 1024 / 1024 / (uploadMs / 1000)),
  };
};

/**
 * Collections (M7-2, M7-3, D-69, D-71) through the real core: records created, renamed, trashed,
 * listed; values of each type; a type change that keeps what cannot be converted.
 */
const collections: Scenario = async () => {
  const collectionId = await createDoc("database");
  const schema = await documents.acquire(collectionId);
  const price = addProperty(schema, "Preis", "text");
  const shop = addProperty(schema, "Laden", "select");
  const tags = addProperty(schema, "Listen", "multiSelect");
  const day = addProperty(schema, "Tag", "date");
  const done = addProperty(schema, "Erledigt", "checkbox");
  const market = addOption(schema, shop, "Markt");
  const weekly = addOption(schema, tags, "Woche");

  const created = await createRecords(collectionId, ["Milch", "Brot", "Eier"]);
  const [milk, bread, eggs] = created.map((row) => row.id) as [string, string, string];
  const previous = await setRecordTitle(milk, "Hafermilch");
  await trashRecords([bread], true);
  await setRecordValue(milk, price, { t: "text", v: "12,5" });
  await setRecordValue(eggs, price, { t: "text", v: "zwölf" });
  await setRecordValue(milk, shop, { t: "select", v: market });
  await setRecordValue(milk, tags, { t: "multiSelect", v: [weekly] });
  await setRecordValue(milk, day, { t: "date", start: "2026-10-28" });
  await setRecordValue(milk, done, { t: "checkbox", v: true });

  const preview = await typeChangePreview(collectionId, price, "number");
  await applyTypeChange(schema, collectionId, price, "number", [], "Vor Artwechsel");
  const versions = await listVersions(collectionId);
  const rows = (await queryView(collectionId, { sorts: [], filters: [], trashed: false }, 0, 500))
    .rows;
  const trashed = (
    await queryView(collectionId, { sorts: [], filters: [], trashed: true }, 0, 500)
  ).rows.map((row) => row.title);
  const byNumber = await queryView(
    collectionId,
    {
      sorts: [{ field: price, descending: true }],
      filters: [{ field: price, op: "notEmpty" }],
      trashed: false,
    },
    0,
    10,
  );
  // A record moved by hand on the board goes first there, and only there.
  const boardView = createView(schema, "board", "Board");
  setManualPositions(schema, boardView, { [eggs]: 1 });
  await syncSchema(collectionId);
  const onBoard = await queryView(
    collectionId,
    { sorts: [], filters: [], trashed: false, manualView: boardView },
    0,
    10,
  );
  await documents.release(collectionId);
  // A record opened by its id, found for a link, and listed in the trash (M7-7).
  const opened = await recordInfo(milk);
  const forLink = await findRecords("hafer", 5);
  const inTrash = await trashedRecords(5);
  const shown = rows.map((row) => row.title);
  const values = rows[0]?.values ?? {};
  return {
    ok:
      previous === "Milch" &&
      JSON.stringify(shown) === JSON.stringify(["Hafermilch", "Eier"]) &&
      JSON.stringify(trashed) === JSON.stringify(["Brot"]) &&
      preview.values === 2 &&
      preview.notConvertible === 1 &&
      versions.some((version) => version.label === "Vor Artwechsel") &&
      JSON.stringify(values[price]) === JSON.stringify({ t: "number", v: 12.5 }) &&
      JSON.stringify(rows[1]?.values[price]) === JSON.stringify({ t: "raw", text: "zwölf" }) &&
      JSON.stringify(values[shop]) === JSON.stringify({ t: "select", v: market }) &&
      JSON.stringify(values[tags]) === JSON.stringify({ t: "multiSelect", v: [weekly] }) &&
      JSON.stringify(values[day]) === JSON.stringify({ t: "date", start: "2026-10-28" }) &&
      JSON.stringify(values[done]) === JSON.stringify({ t: "checkbox", v: true }) &&
      byNumber.total === 2 &&
      byNumber.rows[0]?.title === "Hafermilch" &&
      onBoard.rows[0]?.title === "Eier" &&
      opened?.title === "Hafermilch" &&
      forLink[0]?.id === milk &&
      inTrash[0]?.id === bread,
    shown,
    trashed,
    preview,
    values,
  };
};

const scenarios: Record<string, Scenario> = {
  "crash-write": async () => (await import("./uiScenarios")).crashWrite(),
  "crash-verify": async () => (await import("./uiScenarios")).crashVerify(),
  "image-previews": async () => (await import("./uiScenarios")).imagePreviews(),
  "large-collection": async () => (await import("./uiScenarios")).largeCollection(),
  "collection-ui": async () => (await import("./uiScenarios")).collectionUi(),
  "large-page-ui": async () => (await import("./uiScenarios")).largePageUi(),
  "large-page-probe": async () => (await import("./uiScenarios")).largePageProbe(),
  "webview-bench": async () => (await import("./uiScenarios")).webviewBench(),
  "import-ui": async () => (await import("./uiScenarios")).importUi(),
  "canvas-ui": async () => (await import("./uiScenarios")).canvasUi(),
  "large-page": largePage,
  "ipc-roundtrip": ipcRoundtrip,
  "enigma-roundtrip": enigmaRoundtrip,
  "attachment-roundtrip": attachmentRoundtrip,
  search: searchRoundtrip,
  versions: versionsRoundtrip,
  backups: backupsRoundtrip,
  startup,
  "outside-change": outsideChange,
  integrity,
  "attachment-open": attachmentOpen,
  "attachment-cleanup": attachmentCleanup,
  "large-upload": largeUpload,
  collections,
};

export async function runSelftest(name: string): Promise<void> {
  const scenario = scenarios[name];
  let result: Record<string, unknown>;
  try {
    result = scenario ? await scenario() : { ok: false, error: `unknown scenario ${name}` };
  } catch (error) {
    result = { ok: false, error: String((error as { message?: unknown })?.message ?? error) };
  }
  await selftestReport(JSON.stringify({ scenario: name, ...result }));
}
