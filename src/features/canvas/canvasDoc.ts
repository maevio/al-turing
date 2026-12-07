// How a canvas document holds its elements (D-79); the Rust core reads the same names (canvas.rs).
// Every element is one value in a map, so strokes of two devices simply add up (SY-02) and a change
// is one small update. The points of a stroke stand apart: moving a thousand strokes then costs a
// few bytes each instead of all their points.
import * as Y from "yjs";
import { copyBackground } from "./canvasBackground";
import { copyContainer } from "./containerContent";

const ELEMENTS = "elements";
const POINTS = "points";

/** What this file needs to know of an element; the rest is stored as it is. */
export interface CanvasElement {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  index: string | null;
  points?: readonly (readonly number[])[];
  pressures?: readonly number[];
}

type Fields = Record<string, unknown>;
interface Line {
  points?: readonly (readonly number[])[];
  pressures?: readonly number[];
}

const elementsOf = (doc: Y.Doc) => doc.getMap<Fields>(ELEMENTS);
const linesOf = (doc: Y.Doc) => doc.getMap<Line>(POINTS);

/** The elements a transaction touched. */
export function changedIds(doc: Y.Doc, transaction: Y.Transaction): string[] {
  const maps: unknown[] = [elementsOf(doc), linesOf(doc)];
  const ids: string[] = [];
  transaction.changed.forEach((keys, type) => {
    if (!maps.includes(type)) return;
    for (const key of keys) if (key !== null) ids.push(key);
  });
  return ids;
}

// The scene and the stored value never share these lists: a list changed in place by the scene
// would otherwise look stored while its change is not.
const copyPoints = (points: readonly (readonly number[])[]) => points.map((point) => [...point]);

function sameNumbers(a: readonly number[] = [], b: readonly number[] = []): boolean {
  return a.length === b.length && a.every((value, at) => value === b[at]);
}

function sameLine(a: Line | CanvasElement, b: Line | CanvasElement): boolean {
  const [first, second] = [a.points ?? [], b.points ?? []];
  return (
    first.length === second.length &&
    sameNumbers(a.pressures, b.pressures) &&
    first.every((point, at) => sameNumbers(point, second[at]))
  );
}

/** Whether two elements are the same state: their stamp and, as points are stored apart, their points. */
export function sameElement(a: CanvasElement, b: CanvasElement): boolean {
  return a.version === b.version && a.versionNonce === b.versionNonce && sameLine(a, b);
}

function readOne(fields: Fields, line: Line | undefined): CanvasElement {
  const element = { ...fields } as unknown as CanvasElement;
  if (!line?.points) return element;
  return {
    ...element,
    points: copyPoints(line.points),
    ...(line.pressures ? { pressures: [...line.pressures] } : {}),
  };
}

/** One stored element, or nothing if there is none under this id (or it is damaged). */
export function readElement(doc: Y.Doc, id: string): CanvasElement | null {
  const fields = elementsOf(doc).get(id);
  return fields ? readOne(fields, linesOf(doc).get(id)) : null;
}

/** The drawing order: by fractional index (compared by bytes), the same on every device. */
export function byDrawingOrder(a: CanvasElement, b: CanvasElement): number {
  const [first, second] = [a.index ?? "", b.index ?? ""];
  if (first !== second) return first < second ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

/** All stored elements, deleted ones too, in the order they are drawn. */
export function readElements(doc: Y.Doc): CanvasElement[] {
  const lines = linesOf(doc);
  const found: CanvasElement[] = [];
  elementsOf(doc).forEach((fields, id) => {
    found.push(readOne(fields, lines.get(id)));
  });
  return found.sort(byDrawingOrder);
}

/** Stores an element; its points only if they changed. To be called inside a transaction. */
export function writeElement(doc: Y.Doc, element: CanvasElement): void {
  const { points, pressures, ...rest } = element;
  // `undefined` has no place in the stored form (and would come back from an export as null).
  const fields = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== undefined),
  );
  elementsOf(doc).set(element.id, fields);
  const lines = linesOf(doc);
  const line = lines.get(element.id);
  if (points && (!line || !sameLine(line, element))) {
    lines.set(element.id, {
      points: copyPoints(points),
      ...(pressures ? { pressures: [...pressures] } : {}),
    });
  }
}

/** The elements on a stored state of the document (a version), without the deleted ones. */
export function elementsOfState(state: Uint8Array): CanvasElement[] {
  const version = new Y.Doc();
  Y.applyUpdate(version, state);
  const elements = readElements(version).filter((element) => !element.isDeleted);
  version.destroy();
  return elements;
}

/**
 * Brings back a version as one new change (D-21): what it held is written again, what came later is
 * marked as deleted. History is never rewritten, so this works the same once devices sync.
 */
export function restoringCanvas(versionState: Uint8Array): (doc: Y.Doc) => void {
  const version = new Y.Doc();
  Y.applyUpdate(version, versionState);
  const old = readElements(version);
  version.destroy();
  const inVersion = new Set(old.map((element) => element.id));
  return (doc) => {
    doc.transact(() => {
      // Texts in containers come back with their elements, and the background with the page.
      const version = new Y.Doc();
      Y.applyUpdate(version, versionState);
      for (const element of old) {
        if ((element as { type?: string }).type === "embeddable") {
          copyContainer(version, element.id, doc, element.id);
        }
      }
      copyBackground(version, doc);
      version.destroy();
      for (const element of readElements(doc)) {
        if (inVersion.has(element.id) || element.isDeleted) continue;
        writeElement(doc, {
          ...element,
          isDeleted: true,
          version: element.version + 1,
          versionNonce: Math.floor(Math.random() * 2 ** 31),
        });
      }
      for (const element of old) {
        const now = readElement(doc, element.id);
        if (!now || !sameElement(now, element)) writeElement(doc, element);
      }
    });
  };
}
