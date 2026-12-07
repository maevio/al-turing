// What the page does to Excalidraw's scene beyond what Excalidraw does itself (D-81).
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  mutateElement,
  newElementWith,
  reconcileElements,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type * as Y from "yjs";
import { resolveFileUrl, uploadFile } from "../editor/attachments";
import {
  containerFragment,
  copyContainer,
  fillWithFile,
  fillWithText,
  isEmptyContainer,
} from "./containerContent";
import { containerLink, isContainerLink, linkedElement } from "./containerLink";
import { lassoSelection, type Selectable } from "./lasso";

type Api = ExcalidrawImperativeAPI;
type Element = ReturnType<Api["getSceneElementsIncludingDeleted"]>[number];
export interface Point {
  x: number;
  y: number;
}

const CONTAINER_WIDTH = 360;
const CONTAINER_HEIGHT = 48;
const IMAGE_MAX = 480;
/** Several files dropped at once: each a little further, so that none covers another (BH-DND-10). */
const FILE_OFFSET = 40;

export const sceneCoords = (api: Api, event: { clientX: number; clientY: number }): Point =>
  viewportCoordsToSceneCoords(event, api.getAppState());

/** The middle of what is on screen: where things go when no place was pointed at. */
export function viewCenter(api: Api): Point {
  const state = api.getAppState();
  return viewportCoordsToSceneCoords(
    {
      clientX: state.offsetLeft + state.width / 2,
      clientY: state.offsetTop + state.height / 2,
    },
    state,
  );
}

/** The topmost element at a point, by its box; `null` for free space. */
export function elementAt(api: Api, at: Point): Element | null {
  const elements = api.getSceneElements();
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index];
    if (!element) continue;
    const inside =
      at.x >= element.x &&
      at.x <= element.x + element.width &&
      at.y >= element.y &&
      at.y <= element.y + element.height;
    if (inside) return element;
  }
  return null;
}

function addToScene(api: Api, added: Element[], appState?: object): void {
  api.updateScene({
    // With nothing to compare against, this only gives the new ones their place on top.
    elements: reconcileElements(
      [],
      [...api.getSceneElementsIncludingDeleted(), ...added] as never,
      api.getAppState(),
    ),
    ...(appState ? { appState: appState as never } : {}),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

function containerElement(at: Point): Element {
  const [shape] = convertToExcalidrawElements([
    { type: "rectangle", x: at.x, y: at.y, width: CONTAINER_WIDTH, height: CONTAINER_HEIGHT },
  ]);
  if (!shape) throw new Error("no element");
  // A complete element from a rectangle: the short form for this type leaves out most fields (S5).
  return {
    ...shape,
    type: "embeddable",
    link: containerLink(shape.id),
    validated: true,
    strokeColor: "transparent",
    backgroundColor: "transparent",
    roundness: null,
    index: null,
  } as unknown as Element;
}

/** Works in a container from now on. */
export function activate(api: Api, element: Element): void {
  api.updateScene({
    appState: {
      activeEmbeddable: { element, state: "active" },
      selectedElementIds: { [element.id]: true },
    } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

/** A new container at a place, opened for typing, with the text it starts with (BH-CV-01). */
export function addContainer(api: Api, doc: Y.Doc, at: Point, text?: string): void {
  const element = containerElement(at);
  if (text !== undefined) fillWithText(doc, element.id, text);
  addToScene(api, [element], {
    activeEmbeddable: { element, state: "active" },
    selectedElementIds: { [element.id]: true },
  });
}

/** Ends working in a container and gives the keys back to the canvas. */
export function leaveContainer(api: Api, surface: HTMLElement | null): void {
  api.updateScene({
    appState: { activeEmbeddable: null } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
  surface?.querySelector<HTMLElement>(".excalidraw")?.focus();
}

/** A container left empty goes away, without a step of its own in the undo history (BH-CV-03). */
export function removeIfEmpty(api: Api, doc: Y.Doc, elementId: string): void {
  if (!isEmptyContainer(containerFragment(doc, elementId))) return;
  api.updateScene({
    elements: api
      .getSceneElementsIncludingDeleted()
      .map((element) =>
        element.id === elementId ? newElementWith(element, { isDeleted: true }) : element,
      ),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

/** Keeps the element as high as what is in it. In place: Excalidraw knows the active one by identity. */
export function setHeight(api: Api, elementId: string, height: number): void {
  const element = api.getSceneElementsIncludingDeleted().find((one) => one.id === elementId);
  if (element && Math.abs(element.height - height) >= 1) mutateElement(element, { height });
}

/** A copied container gets its own blocks. A copy from another canvas starts empty. */
export function adoptCopies(doc: Y.Doc, elements: readonly Element[]): void {
  for (const element of elements) {
    if (element.type !== "embeddable" || !element.link || !isContainerLink(element.link)) continue;
    const source = linkedElement(element.link);
    if (source === element.id) continue;
    copyContainer(doc, source, doc, element.id);
    mutateElement(element, { link: containerLink(element.id) });
  }
}

/**
 * The eraser is for strokes and shapes (INK-05). A text container or a picture holds more than a
 * line, and its outline is quickly crossed by accident: what was erased of these in a gesture comes back.
 */
export function keepFromEraser(api: Api, since: number): void {
  const elements = api.getSceneElementsIncludingDeleted();
  const protect = (element: Element) =>
    element.isDeleted &&
    (element.type === "embeddable" || element.type === "image") &&
    element.updated >= since;
  if (!elements.some(protect)) return;
  api.updateScene({
    elements: elements.map((element) =>
      protect(element) ? newElementWith(element, { isDeleted: false }) : element,
    ),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

/** Selects what a lasso caught (BH-SEL-09). */
export function selectByOutline(api: Api, outline: Point[]): void {
  const inScene = outline.map((point) => sceneCoords(api, { clientX: point.x, clientY: point.y }));
  const caught = lassoSelection(api.getSceneElements() as unknown as Selectable[], inScene);
  api.setActiveTool({ type: "selection" });
  api.updateScene({
    appState: { selectedElementIds: Object.fromEntries(caught.map((id) => [id, true])) } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

const isImage = (file: File) => /^image\/(png|jpeg|gif|webp|bmp|avif)$/.test(file.type);

async function imageElement(api: Api, file: File, at: Point): Promise<Element> {
  const fileId = await uploadFile(file);
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, IMAGE_MAX / Math.max(bitmap.width, bitmap.height));
  const [width, height] = [bitmap.width * scale, bitmap.height * scale];
  bitmap.close();
  await showFile(api, fileId, file.type);
  const [element] = convertToExcalidrawElements([
    { type: "image", x: at.x, y: at.y, width, height, fileId: fileId as never, status: "saved" },
  ]);
  if (!element) throw new Error("no element");
  return { ...element, index: null } as unknown as Element;
}

async function fileContainer(doc: Y.Doc, file: File, at: Point): Promise<Element> {
  const url = await uploadFile(file);
  const element = containerElement(at);
  fillWithFile(doc, element.id, url, file.name);
  return element;
}

/** Puts dropped or pasted files on the canvas: pictures as themselves, others as a file block (CV-04). */
export async function insertFiles(api: Api, doc: Y.Doc, files: File[], at: Point): Promise<void> {
  const results = await Promise.allSettled(
    files.map((file, position) => {
      const place = { x: at.x + position * FILE_OFFSET, y: at.y + position * FILE_OFFSET };
      return isImage(file) ? imageElement(api, file, place) : fileContainer(doc, file, place);
    }),
  );
  const added = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (added.length > 0) addToScene(api, added);
  // One bad file does not stop the others, but it does not go unnoticed either.
  const failed = files.filter((_, at) => results[at]?.status === "rejected");
  if (failed.length > 0) throw new Error(failed.map((file) => file.name).join(", "));
}

const shown = new WeakMap<Api, Set<string>>();

async function showFile(api: Api, fileId: string, mimeType: string): Promise<void> {
  let known = shown.get(api);
  if (!known) {
    known = new Set();
    shown.set(api, known);
  }
  if (known.has(fileId)) return;
  known.add(fileId);
  const dataURL = await resolveFileUrl(fileId);
  api.addFiles([
    {
      id: fileId as never,
      mimeType: mimeType as never,
      dataURL: dataURL as never,
      created: Date.now(),
    },
  ]);
}

/** Excalidraw keeps pictures apart from its elements; ours are in the attachment store (D-81). */
export function showFiles(api: Api, elements: readonly Element[]): void {
  for (const element of elements) {
    if (element.type === "image" && element.fileId && !element.isDeleted) {
      showFile(api, element.fileId, "image/png").catch(() => undefined);
    }
  }
}
