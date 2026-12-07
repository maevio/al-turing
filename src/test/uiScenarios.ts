// Self-test scenarios that drive the real interface of the desktop app (DS-T15). They avoid
// translated texts: the app runs in the system's language.
import * as Y from "yjs";
import {
  appendUpdate,
  createDoc,
  createRecords,
  loadDoc,
  putAttachment,
  recordInfo,
  refreshCollection,
  search,
  selftestMark,
  startImport,
  workspaceInfo,
} from "../core/ipc";
import { CONTENT_FRAGMENT, documents } from "../core/ydoc";
import { elementsOfState } from "../features/canvas/canvasDoc";
import { addProperty } from "../features/collections/schema";
import { createPage } from "../features/workspace/tree";

export const CRASH_TEST_TITLE = "Absturztest";
const TYPED_TEXT = "Tippen bis zum harten Abbruch 123";
const KEY_INTERVAL_MS = 20;

const isMac = /Mac/.test(navigator.platform);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(
  what: string,
  find: () => T | null | undefined,
  timeoutMs = 15_000,
): Promise<T> {
  const started = performance.now();
  for (;;) {
    const found = find();
    if (found) return found;
    if (performance.now() - started > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

/** Sets a React-controlled input the way typing does. */
function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const editorElement = () => document.querySelector<HTMLElement>(".bn-editor");
const titleInput = () => document.querySelector<HTMLTextAreaElement>("main textarea");

/**
 * Phase 1: creates a page with Cmd/Ctrl+N, names it, types into it through the real editor and
 * marks the moment after the last key – the harness then kills the app hard.
 */
export async function crashWrite(): Promise<Record<string, unknown>> {
  // The tree is ready once the "new page" shortcut can create pages.
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));
  // The shortcut listener sits on the document element, so the event has to start below it.
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: "n", metaKey: isMac, ctrlKey: !isMac, bubbles: true }),
  );
  const rename = await waitFor("the name field of the new page", () => {
    const active = document.activeElement;
    return active instanceof HTMLInputElement && active.closest('[role="tree"]') ? active : null;
  });
  setInputValue(rename, CRASH_TEST_TITLE);
  rename.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  const editor = await waitFor("the focused editor", () =>
    document.activeElement === editorElement() ? editorElement() : null,
  );
  for (const character of TYPED_TEXT) {
    // execCommand produces the same input events as the keyboard.
    document.execCommand("insertText", false, character);
    await sleep(KEY_INTERVAL_MS);
  }
  await selftestMark(
    JSON.stringify({ phase: "typed", title: CRASH_TEST_TITLE, text: editor.textContent ?? "" }),
  );
  // Keep running until the harness kills the app.
  await new Promise(() => {});
  return {};
}

/** Phase 2: after the restart, reads the page (BH-FOC-08: it should already be open). */
export async function crashVerify(): Promise<Record<string, unknown>> {
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));
  // Give the app the chance to reopen the last page by itself.
  await sleep(1500);
  const reopened = titleInput()?.value === CRASH_TEST_TITLE;
  if (!reopened) {
    const item = await waitFor("the test page in the tree", () =>
      document.querySelector<HTMLElement>(`[role="treeitem"][aria-label="${CRASH_TEST_TITLE}"]`),
    );
    item.click();
  }
  await waitFor("the open test page", () =>
    titleInput()?.value === CRASH_TEST_TITLE ? true : null,
  );
  const editor = await waitFor("the editor", editorElement);
  // The page content is loaded together with the editor; wait until it settles.
  await sleep(500);
  return { ok: true, title: titleInput()?.value ?? null, text: editor.textContent ?? "", reopened };
}

/**
 * BH-BIG-09 / D-66 in the real app: a page with many large photos. Reports what the window has
 * loaded – only images near the visible part, as previews – first at the top, then at the end.
 */
export async function imagePreviews(): Promise<Record<string, unknown>> {
  const COUNT = 12;
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));

  // Photos as a camera makes them: 3000 × 2000 pixels.
  const hashes: string[] = [];
  for (let index = 0; index < COUNT; index++) {
    const canvas = new OffscreenCanvas(3000, 2000);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    const gradient = context.createLinearGradient(0, 0, 3000, 2000);
    gradient.addColorStop(0, `hsl(${index * 30}, 70%, 50%)`);
    gradient.addColorStop(1, `hsl(${index * 30 + 120}, 70%, 40%)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 3000, 2000);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    const stored = await putAttachment(new Uint8Array(await blob.arrayBuffer()), {
      mime: "image/jpeg",
      name: `foto-${index}.jpg`,
    });
    hashes.push(stored.hash);
  }

  // The page: each photo followed by enough lines to fill several screens.
  const pageId = await createDoc("page");
  const page = new Y.Doc();
  const group = new Y.XmlElement("blockGroup");
  let block = 0;
  const container = (content: Y.XmlElement) => {
    const element = new Y.XmlElement("blockContainer");
    element.setAttribute("id", `bild-${block++}`);
    element.insert(0, [content]);
    return element;
  };
  for (const [index, hash] of hashes.entries()) {
    const image = new Y.XmlElement("image");
    image.setAttribute("url", `attachment:${hash}`);
    image.setAttribute("name", `foto-${index}.jpg`);
    group.insert(group.length, [container(image)]);
    for (let line = 0; line < 60; line++) {
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [new Y.XmlText(`Bild ${index}, Zeile ${line}`)]);
      group.insert(group.length, [container(paragraph)]);
    }
  }
  page.getXmlFragment(CONTENT_FRAGMENT).insert(0, [group]);
  await appendUpdate(pageId, Y.encodeStateAsUpdate(page));
  const tree = await documents.acquire((await workspaceInfo()).workspaceDocId);
  createPage(tree, { id: pageId, parentId: null, title: "Bilder-Selbsttest", now: Date.now() });

  const item = await waitFor("the new page in the tree", () =>
    [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((element) =>
      element.textContent?.includes("Bilder-Selbsttest"),
    ),
  );
  item.click();
  const images = () => [...document.querySelectorAll<HTMLImageElement>(".bn-editor img")];
  await waitFor("the images", () => images().length === COUNT || null);
  const look = async () => {
    await sleep(2000);
    const shown = images().filter((image) => image.complete && image.naturalWidth > 0);
    return {
      withAddress: images().filter((image) => image.getAttribute("src")).length,
      loaded: shown.length,
      widths: [...new Set(shown.map((image) => `${image.naturalWidth}x${image.naturalHeight}`))],
      addresses: [...new Set(shown.map((image) => image.src.split("/")[0]))],
    };
  };
  const atTop = await look();
  const area = images()[0]?.closest("main");
  area?.scrollTo({ top: area.scrollHeight });
  const atEnd = await look();
  const lastLoaded = images().at(-1)?.naturalWidth ?? 0;
  return {
    ok:
      atTop.loaded > 0 &&
      atTop.loaded < COUNT &&
      atEnd.loaded > 0 &&
      atEnd.loaded < COUNT &&
      lastLoaded > 0 &&
      atTop.widths.every((size) => size === "1600x1067"),
    atTop,
    atEnd,
  };
}

/**
 * BH-BIG-07 in the real app, on the large collection test set (generate_testdata sammlung): how long
 * until the table can be used, sorted and scrolled, measured in the window.
 */
export async function largeCollection(): Promise<Record<string, unknown>> {
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));
  const item = await waitFor("the collection in the tree", () =>
    document.querySelector<HTMLElement>('[role="treeitem"][aria-label="Große Sammlung"]'),
  );
  const titles = () =>
    [
      ...document.querySelectorAll<HTMLInputElement>('input[aria-label="Titel des Datensatzes"]'),
    ].map((input) => input.value);
  const header = (name: string) =>
    document.querySelector<HTMLElement>(`th[aria-label="${name}"] button`);
  const timed = async (name: string, action: () => void, done: () => unknown) => {
    const started = performance.now();
    action();
    await waitFor(name, () => done() || null);
    // Until the browser has painted the result.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    return Math.round(performance.now() - started);
  };

  const openMs = await timed(
    "the first rows",
    () => item.click(),
    () => titles().length > 0 && header("Eigenschaft 2"),
  );
  const rowsInWindow = titles().length;
  const rowCount = document.querySelector("table")?.getAttribute("aria-rowcount");
  const first = titles()[0];
  // The integrity check of a just opened workspace reads the whole file in the background; what
  // BH-BIG-07 measures is the table afterwards.
  await sleep(8000);

  const sort = (name: string) =>
    timed(
      `sorted by ${name}`,
      () => header(name)?.click(),
      () => titles().length > 0 && titles()[0] !== first,
    );
  const sortNumberMs = await sort("Eigenschaft 2");
  const sortTextMs = await sort("Eigenschaft 1");
  const sortedFirst = titles()[0];
  // Back to no order: two more clicks on the last header.
  header("Eigenschaft 1")?.click();
  await sleep(600);
  header("Eigenschaft 1")?.click();
  await waitFor("the original order", () => (titles()[0] === first ? true : null));

  const area = document.querySelector("table")?.parentElement;
  const scrollMs = await timed(
    "the rows far down",
    () => area?.scrollTo({ top: (area?.scrollHeight ?? 0) * 0.9 }),
    () => document.querySelectorAll('tr[aria-busy="true"]').length === 0 && titles()[0] !== first,
  );
  return {
    ok: rowCount === "100001" && openMs <= 1000 && sortNumberMs <= 500 && sortTextMs <= 500,
    rowCount,
    rowsInWindow,
    openMs,
    sortNumberMs,
    sortTextMs,
    sortedFirst,
    scrollMs,
  };
}

async function waitUntil(what: string, check: () => Promise<boolean>): Promise<void> {
  const started = performance.now();
  while (!(await check())) {
    if (performance.now() - started > 15_000) throw new Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

/**
 * M7 in the real app (WebKit and the real core): a collection is opened, a value is typed into the
 * table, a record opens beside it with an editor that takes text, and the search finds that text.
 */
export async function collectionUi(): Promise<Record<string, unknown>> {
  const tree = await documents.acquire((await workspaceInfo()).workspaceDocId);
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));
  const collectionId = await createDoc("database");
  createPage(tree, {
    id: collectionId,
    parentId: null,
    title: "Oberfläche",
    kind: "database",
    now: Date.now(),
  });
  const schema = await documents.acquire(collectionId);
  const note = addProperty(schema, "Notiz", "text");
  await documents.flush(collectionId);
  await refreshCollection(collectionId);
  const [record] = await createRecords(collectionId, ["Milch"]);
  if (!record) throw new Error("no record");

  const item = await waitFor("the collection in the tree", () =>
    document.querySelector<HTMLElement>('[role="treeitem"][aria-label="Oberfläche"]'),
  );
  item.click();
  const cell = await waitFor("the cell", () =>
    document.querySelector<HTMLInputElement>("tbody td:nth-child(2) input"),
  );
  cell.focus();
  setInputValue(cell, "ungesüßt");
  cell.blur();
  await waitUntil("the saved value", async () => {
    const value = (await recordInfo(record.id))?.values[note];
    return value?.t === "text" && value.v === "ungesüßt";
  });

  const open = await waitFor("the open button", () =>
    document.querySelector<HTMLElement>("tbody td:first-child button"),
  );
  open.click();
  const editor = await waitFor("the editor beside the view", () =>
    document.querySelector<HTMLElement>('[role="dialog"] .bn-editor'),
  );
  editor.focus();
  document.execCommand("insertText", false, "Steht im Kühlregal");
  await waitUntil("the saved blocks", async () => {
    await documents.flushAll();
    const found = await search("Kühlregal", 5);
    return found.some((hit) => hit.pageId === record.id);
  });
  await waitUntil("the value in the search", async () =>
    (await search("ungesüßt", 5)).some((hit) => hit.pageId === record.id),
  );
  const hits = await search("ungesüßt", 5);
  const inEditor = document.activeElement?.closest(".bn-editor") !== null;
  return {
    ok: inEditor && hits.some((hit) => hit.path.includes("Oberfläche")),
    editorHasFocus: inEditor,
    path: hits[0]?.path,
  };
}

/**
 * The canvas in the real app (D-78, D-79): it opens from the tree under the app's content rules, a
 * stroke drawn with the pointer lands in the database, its fonts come from the app, nothing goes out.
 */
export async function canvasUi(): Promise<Record<string, unknown>> {
  const blocked: string[] = [];
  document.addEventListener("securitypolicyviolation", (event) => {
    blocked.push(`${event.violatedDirective} ${event.blockedURI}`);
  });
  const tree = await documents.acquire((await workspaceInfo()).workspaceDocId);
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));
  const canvasId = await createDoc("canvas");
  createPage(tree, {
    id: canvasId,
    parentId: null,
    title: "Fläche",
    kind: "canvas",
    now: Date.now(),
  });
  const item = await waitFor("the canvas in the tree", () =>
    document.querySelector<HTMLElement>('[role="treeitem"][aria-label="Fläche"]'),
  );
  item.click();
  const surface = await waitFor(
    "the canvas",
    () => document.querySelector<HTMLCanvasElement>("canvas.interactive"),
    30_000,
  );
  await waitFor("the toolbar", () =>
    document.querySelector<HTMLElement>('[data-testid="toolbar-freedraw"]'),
  ).then((tool) => tool.click());
  await sleep(200);

  const box = surface.getBoundingClientRect();
  const at = (step: number) => ({
    clientX: box.left + box.width / 2 + step * 10,
    clientY: box.top + box.height / 2 + step * 5,
    pointerId: 1,
    pointerType: "mouse",
    button: 0,
    buttons: 1,
    bubbles: true,
  });
  // There is no real pointer to capture: the browser would refuse this made-up one.
  surface.setPointerCapture = () => undefined;
  surface.dispatchEvent(new PointerEvent("pointerdown", at(0)));
  for (let step = 1; step <= 12; step++) {
    surface.dispatchEvent(new PointerEvent("pointermove", at(step)));
    await sleep(20);
  }
  surface.dispatchEvent(new PointerEvent("pointerup", { ...at(12), buttons: 0 }));

  let points = 0;
  await waitUntil("the stroke in the database", async () => {
    points = elementsOfState(await loadDoc(canvasId))[0]?.points?.length ?? 0;
    return points > 3;
  });
  const fonts = await document.fonts.load("20px Excalifont", "A");

  // A text container: the editor loads into it, its text is stored and found (D-81).
  const free = { clientX: box.left + 120, clientY: box.bottom - 120, bubbles: true };
  (
    await waitFor("the selection tool", () =>
      document.querySelector<HTMLElement>('[data-testid="toolbar-selection"]'),
    )
  ).click();
  await sleep(200);
  surface.dispatchEvent(new MouseEvent("dblclick", free));
  const editor = await waitFor("the editor in the container", () => {
    const found = document.querySelector<HTMLElement>("[data-text-container] .bn-editor");
    return found === document.activeElement ? found : null;
  });
  document.execCommand("insertText", false, "Rotkehlchen");
  await waitUntil("the text in the search", async () => {
    await documents.flushAll();
    return (await search("Rotkehlchen", 5)).some((hit) => hit.pageId === canvasId);
  });

  // A picture dropped on the canvas: stored as an attachment, shown through the app's own address.
  const pixel = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
    ),
    (char) => char.charCodeAt(0),
  );
  const transfer = new DataTransfer();
  transfer.items.add(new File([pixel], "punkt.png", { type: "image/png" }));
  surface.dispatchEvent(
    new DragEvent("drop", { dataTransfer: transfer, ...free, cancelable: true }),
  );
  let picture = "";
  await waitUntil("the picture in the database", async () => {
    await documents.flushAll();
    const found = elementsOfState(await loadDoc(canvasId)).find(
      (element) => (element as { fileId?: string }).fileId,
    );
    picture = (found as { fileId?: string } | undefined)?.fileId ?? "";
    return picture.startsWith("attachment:");
  });
  await sleep(500);

  const outside = performance
    .getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter(
      (name) =>
        new URL(name).origin !== location.origin &&
        !name.includes("ipc") &&
        !name.includes("bwfile"),
    );
  const ok =
    points > 3 &&
    fonts.length > 0 &&
    editor !== null &&
    blocked.length === 0 &&
    outside.length === 0;
  return { ok, points, fontFaces: fonts.length, picture: picture.slice(0, 20), blocked, outside };
}

/**
 * An import in the real app (D-84): the core's blocks have to mean something to the real editor,
 * which would throw away what it does not understand. Given the archive by NOTIZ_SELFTEST_IMPORT.
 */
export async function importUi(): Promise<Record<string, unknown>> {
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));
  const outcome = await startImport({
    title: "Import: {name}",
    summary: "{pages} Seiten, {attachments} Anhänge",
    complete: "Alles übernommen.",
    problems: "Nicht übernommen",
    findings: {},
  });
  if (outcome?.status !== "done") throw new Error("the import did not finish");
  await documents.refresh((await workspaceInfo()).workspaceDocId);
  const open = async (title: string) => {
    const row = await waitFor(`${title} in the tree`, () =>
      document.querySelector<HTMLElement>(`[role="treeitem"][aria-label="${title}"]`),
    );
    row.click();
  };
  // What landed stands below the import's page, which starts closed.
  const root = await waitFor("the import in the tree", () =>
    document.querySelector<HTMLElement>(
      '[role="treeitem"][aria-label="Import: import-synthetic.zip"]',
    ),
  );
  root.querySelector("button")?.click();
  await open("Alle Blockarten");
  const editor = await waitFor("the imported page", () => {
    const found = [...document.querySelectorAll<HTMLElement>(".bn-editor")].find(
      (one) => one.offsetParent !== null && one.textContent?.includes("Ein Absatz"),
    );
    return found ?? null;
  });
  await sleep(500);
  const count = (selector: string) => editor.querySelectorAll(selector).length;
  const shown = {
    headings: count('[data-content-type="heading"]'),
    bullets: count('[data-content-type="bulletListItem"]'),
    numbered: count('[data-content-type="numberedListItem"]'),
    checks: count('[data-content-type="checkListItem"]'),
    quotes: count('[data-content-type="quote"]'),
    code: count('[data-content-type="codeBlock"]'),
    dividers: count('[data-content-type="divider"]'),
    tableCells: count("td, th"),
    images: count('[data-content-type="image"]'),
    files: count('[data-content-type="file"]'),
    bold: count("strong"),
    links: count("a[href]"),
  };
  const text = editor.textContent ?? "";
  // Still there after the editor had it: nothing it did not understand was dropped from the document.
  await documents.flushAll();
  await waitUntil("the text in the search", async () => (await search("Rotdrossel", 5)).length > 0);

  await open("Einkauf");
  const rows = await waitFor("the rows of the table", () => {
    const found = document.querySelectorAll("tbody tr");
    return found.length >= 4 ? found : null;
  });
  const ok =
    shown.headings === 3 &&
    shown.bullets === 3 &&
    shown.numbered === 2 &&
    shown.checks === 2 &&
    shown.quotes === 1 &&
    shown.code === 1 &&
    shown.dividers === 1 &&
    shown.tableCells === 6 &&
    shown.images === 1 &&
    shown.files === 1 &&
    shown.bold >= 1 &&
    text.includes("Unterpunkt Rotdrossel") &&
    text.includes("Zweite Seite") &&
    text.includes("Ein Hinweis aus HTML");
  return { ok, ...shown, rows: rows.length, findings: outcome.findings.map((one) => one.code) };
}

const nextFrame = () =>
  new Promise<number>((resolve) => requestAnimationFrame(() => resolve(performance.now())));

const percentile = (values: number[], share: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return +(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0).toFixed(1);
};

/**
 * Large pages in the real app (M13-1, BH-BIG-01…03): how long until the first screen of a page with
 * 2,000 and 10,000 blocks can be used, how long a typed character takes until the next frame, and how
 * smoothly the page scrolls. Measures only; the numbers go to docs/TESTING.md §5.
 */
/** Scrolls the page down for two seconds, a screen's third per frame; `covered` checks each frame. */
async function measureScrolling(covered?: () => boolean) {
  const area = document.querySelector<HTMLElement>("[data-scroll-container]");
  const frames: number[] = [];
  let blankFrames = 0;
  let last = await nextFrame();
  const until = last + 2000;
  while (last < until && area) {
    area.scrollTop += Math.round(area.clientHeight / 3);
    const now = await nextFrame();
    frames.push(now - last);
    if (covered && !covered()) blankFrames++;
    last = now;
  }
  const seconds = frames.reduce((sum, frame) => sum + frame, 0) / 1000;
  return {
    fps: +(frames.length / seconds).toFixed(0),
    worstFrameMs: percentile(frames, 1),
    blankFrames,
  };
}

/** Whether the rows of a read view fill the visible part of the page (BH-BIG-03: no gaps). */
function rowsCover(rows: HTMLElement): boolean {
  const area = rows.closest("[data-scroll-container]")?.getBoundingClientRect();
  const shown = [...rows.querySelectorAll<HTMLElement>(":scope > [data-index]")].map((row) =>
    row.getBoundingClientRect(),
  );
  if (!area || shown.length === 0) return false;
  const top = Math.min(...shown.map((box) => box.top));
  const bottom = Math.max(...shown.map((box) => box.bottom));
  const end = rows.getBoundingClientRect().bottom;
  return (
    top <= Math.max(area.top, rows.getBoundingClientRect().top) &&
    bottom >= Math.min(area.bottom, end) - 1
  );
}

export async function largePageUi(): Promise<Record<string, unknown>> {
  const { pageStateWithBlocks } = await import("../features/editor/sampleContent");
  const tree = await documents.acquire((await workspaceInfo()).workspaceDocId);
  await waitFor("the page tree", () => document.querySelector('[role="tree"]'));
  const results = [];
  // Marks show in the log how far a run came: a page this large may take minutes, or hang.
  const mark = (step: string, blocks: number) => selftestMark(JSON.stringify({ step, blocks }));
  for (const blocks of [2000, 10000]) {
    await mark("creating", blocks);
    const id = await createDoc("page");
    await appendUpdate(id, pageStateWithBlocks(blocks));
    const title = `Groß ${blocks}`;
    createPage(tree, { id, parentId: null, title, now: Date.now() });
    const item = await waitFor("the page in the tree", () =>
      document.querySelector<HTMLElement>(`[role="treeitem"][aria-label="${title}"]`),
    );
    await mark("opening", blocks);
    // Pages opened before stay mounted and may still be visible for a moment: only new content counts.
    const earlier = new Set(document.querySelectorAll(".bn-editor"));
    const fresh = () =>
      [...document.querySelectorAll<HTMLElement>(".bn-editor")].filter(
        (one) => !earlier.has(one) && one.offsetParent !== null,
      );
    const blockCount = (one: HTMLElement) => one.querySelectorAll(".bn-block-content").length;
    const started = performance.now();
    item.click();
    // A very large page shows its read view first (D-88), which builds only what is on screen.
    const first = await waitFor(
      "the first screen of the page",
      () =>
        fresh().find((one) =>
          one.closest("[data-read-view]") ? blockCount(one) > 10 : blockCount(one) > 50,
        ) ?? null,
      120_000,
    );
    const firstScreenMs = +((await nextFrame()) - started).toFixed(0);
    const mode = first.closest("[data-read-view]") ? "read" : "edit";
    const result: Record<string, unknown> = { blocks, mode, firstScreenMs };
    await mark("shown", blocks);
    await sleep(1000);

    let editor = first;
    if (mode === "read") {
      const reading = await measureScrolling(() => rowsCover(first));
      result.readScrollFps = reading.fps;
      result.readScrollWorstFrameMs = reading.worstFrameMs;
      result.readBlankFrames = reading.blankFrames;
      // Back at the top, a click into a line on screen starts editing there.
      const area = document.querySelector<HTMLElement>("[data-scroll-container]");
      if (area) area.scrollTop = 0;
      await sleep(500);
      const line = first.querySelectorAll<HTMLElement>(".bn-inline-content")[5];
      if (!line) throw new Error("no line to click in the read view");
      const asked = performance.now();
      line.click();
      editor = await waitFor(
        "the editor after the click",
        () => fresh().find((one) => one.isContentEditable && blockCount(one) > 50) ?? null,
        120_000,
      );
      result.editReadyMs = +((await nextFrame()) - asked).toFixed(0);
      await mark("editing", blocks);
      await sleep(1000);
    }

    // Typing in the middle of what is on screen.
    const target = editor.querySelectorAll<HTMLElement>(".bn-inline-content")[10];
    if (!target) throw new Error("no block to type in");
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    await sleep(200);
    const typing: number[] = [];
    for (let at = 0; at < 60; at++) {
      const before = performance.now();
      document.execCommand("insertText", false, "x");
      typing.push((await nextFrame()) - before);
      await sleep(40);
    }
    if (!target.textContent?.endsWith("x".repeat(typing.length))) {
      throw new Error(`typing did not reach the page with ${blocks} blocks`);
    }
    const scrolling = await measureScrolling();

    // What of the first screen is loading, and what is the editor: the same steps once more by hand.
    const loading = performance.now();
    const state = await loadDoc(id);
    const loadMs = performance.now() - loading;
    const applying = performance.now();
    const probe = new Y.Doc();
    Y.applyUpdate(probe, state);
    const applyMs = performance.now() - applying;
    probe.destroy();
    results.push({
      ...result,
      loadMs: +loadMs.toFixed(0),
      applyMs: +applyMs.toFixed(0),
      typingP50: percentile(typing, 0.5),
      typingP95: percentile(typing, 0.95),
      typingMax: percentile(typing, 1),
      scrollFps: scrolling.fps,
      scrollWorstFrameMs: scrolling.worstFrameMs,
      shownBlocks: blockCount(editor),
    });
    await documents.flushAll();
  }
  return { ok: true, results };
}

/**
 * Where getting the editor of a very large page ready spends its time in the real app (M13-2, spike
 * S6): when it stands in the page, when it is shown, and the longest stretches the main thread was
 * blocked.
 */
export async function largePageProbe(): Promise<Record<string, unknown>> {
  const { pageStateWithBlocks } = await import("../features/editor/sampleContent");
  const blocks = 10000;
  const tree = await documents.acquire((await workspaceInfo()).workspaceDocId);
  const id = await createDoc("page");
  await appendUpdate(id, pageStateWithBlocks(blocks));
  const title = `Groß ${blocks}`;
  createPage(tree, { id, parentId: null, title, now: Date.now() });
  const item = await waitFor("the page in the tree", () =>
    document.querySelector<HTMLElement>(`[role="treeitem"][aria-label="${title}"]`),
  );
  // Since D-88 the page opens for reading; the editor is built when a click asks for it.
  item.click();
  const line = await waitFor(
    "the read view",
    () => document.querySelectorAll<HTMLElement>("[data-read-view] .bn-inline-content")[5],
  );
  await sleep(500);

  const started = performance.now();
  const gaps: { at: number; ms: number }[] = [];
  let beat = performance.now();
  const heartbeat = setInterval(() => {
    const now = performance.now();
    if (now - beat > 100) {
      gaps.push({ at: +(beat - started).toFixed(0), ms: +(now - beat).toFixed(0) });
    }
    beat = now;
  }, 10);
  let inDomMs: number | null = null;
  line.click();
  const editor = await waitFor(
    "the editor",
    () => {
      const found = [...document.querySelectorAll<HTMLElement>(".bn-editor")].find(
        (one) => one.isContentEditable && one.querySelectorAll(".bn-block-content").length > 50,
      );
      if (found && inDomMs === null) inDomMs = performance.now() - started;
      return found && found.offsetParent !== null ? found : null;
    },
    120_000,
  );
  const shownMs = (await nextFrame()) - started;
  await sleep(3000);
  clearInterval(heartbeat);
  return {
    ok: true,
    shownMs: +shownMs.toFixed(0),
    inDomMs: inDomMs === null ? null : +(inDomMs as number).toFixed(0),
    shownBlocks: editor.querySelectorAll(".bn-block-content").length,
    blockedMs: gaps.reduce((sum, gap) => sum + gap.ms, 0),
    longestBlocks: [...gaps].sort((a, b) => b.ms - a.ms).slice(0, 4),
  };
}

/**
 * The same small jobs in every webview (M13-2): pure computing, building 10,000 paragraphs and putting
 * them into the page, plain and editable. Compares the app's webview with the test browsers.
 */
export async function webviewBench(): Promise<Record<string, unknown>> {
  const time = (run: () => void) => {
    const before = performance.now();
    run();
    return +(performance.now() - before).toFixed(0);
  };
  const compute = time(() => {
    const items = Array.from({ length: 300_000 }, (_, at) => ({
      at,
      key: `k${(at * 7919) % 300_000}`,
    }));
    items.sort((a, b) => (a.key < b.key ? -1 : 1));
  });
  // How long the main thread stays busy after a change, e.g. with the system's text or
  // accessibility services looking at the new content.
  const busyAfter = async (ms: number) => {
    let blocked = 0;
    let beat = performance.now();
    const until = beat + ms;
    while (beat < until) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      const now = performance.now();
      if (now - beat > 50) blocked += now - beat;
      beat = now;
    }
    return +blocked.toFixed(0);
  };
  const build = async (editable: boolean) => {
    const host = document.createElement("div");
    if (editable) host.contentEditable = "true";
    const results: Record<string, number> = {};
    results.create = time(() => {
      for (let at = 0; at < 10_000; at++) {
        const block = document.createElement("div");
        block.className = "probe-block";
        block.setAttribute("data-id", `b${at}`);
        const text = document.createElement("p");
        text.textContent = `Absatz ${at + 1} mit etwas Text, damit die Seite realistisch groß ist.`;
        block.append(text);
        host.append(block);
      }
    });
    results.attach = time(() => {
      document.body.append(host);
      void host.offsetHeight;
    });
    results.busyAfterAttach = await busyAfter(3000);
    results.change = time(() => {
      for (const text of host.querySelectorAll("p")) text.textContent = `${text.textContent}!`;
      void host.offsetHeight;
    });
    results.remove = time(() => host.remove());
    return results;
  };
  const plain = await build(false);
  const editable = await build(true);
  return { ok: true, compute, plain, editable };
}
