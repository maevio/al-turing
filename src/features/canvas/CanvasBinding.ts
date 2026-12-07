// Keeps a canvas scene and its document together (D-79). The document decides: what it holds is what
// every device shows. Only an element with changes not stored yet stays as it is here, because storing
// them comes next and wins.
import type * as Y from "yjs";
import {
  type CanvasElement,
  changedIds,
  readElement,
  readElements,
  sameElement,
  writeElement,
} from "./canvasDoc";

/** The scene as far as a binding touches it; Excalidraw's in the app, a plain list in the tests. */
export interface Scene<E extends CanvasElement = CanvasElement> {
  elements(): readonly E[];
  /** Replaces all elements; must not count as a change of the user's (no undo step). */
  replace(elements: E[]): void;
}

// A number, not a string: this runs for every element whenever anything was drawn.
const stampOf = (element: CanvasElement) => element.version * 2 ** 31 + element.versionNonce;

/** Changes when any element does; a cheap test for the many calls where nothing happened. */
function fingerprint(elements: readonly CanvasElement[]): number {
  let sum = elements.length;
  for (const element of elements) sum += element.version + element.versionNonce;
  return sum;
}

export class CanvasBinding<E extends CanvasElement = CanvasElement> {
  /** Stored state per element, as far as this scene has taken it over. */
  private readonly known = new Map<string, number>();
  private readonly pending = new Set<string>();
  private latest: readonly E[] = [];
  private printed = 0;
  private scene: Scene<E> | null = null;

  constructor(private readonly doc: Y.Doc) {
    doc.on("afterTransaction", this.documentChanged);
  }

  /** What the scene starts with. What it takes over from these stays unwritten: opening changes nothing. */
  initialElements(): CanvasElement[] {
    return readElements(this.doc).filter((element) => !element.isDeleted);
  }

  /** Connects the scene, which holds `elements` by now. Elements stored since are brought in. */
  attach(scene: Scene<E>, elements: readonly E[]): void {
    for (const element of elements) this.known.set(element.id, stampOf(element));
    this.latest = elements;
    this.printed = fingerprint(elements);
    this.scene = scene;
    this.applyPending();
  }

  /**
   * The scene changed. While a gesture runs nothing is stored: a stroke grows with every movement of
   * the pen and would write all its points each time. It is stored as a whole when the gesture ends.
   */
  sceneChanged(elements: readonly E[], gestureRunning: boolean): void {
    this.latest = elements;
    if (!gestureRunning) this.store();
  }

  /** Stores what is not stored yet, also in the middle of a gesture (the page closes). */
  store(): void {
    const print = fingerprint(this.latest);
    if (print === this.printed) return;
    this.printed = print;
    const changed = this.latest.filter(
      (element) => this.known.get(element.id) !== stampOf(element),
    );
    if (changed.length === 0) return;
    this.doc.transact(() => {
      for (const element of changed) {
        writeElement(this.doc, element);
        this.known.set(element.id, stampOf(element));
      }
    }, this);
  }

  /** Ends the binding; anything not stored yet is stored first. */
  stop(): void {
    this.store();
    this.doc.off("afterTransaction", this.documentChanged);
    this.scene = null;
  }

  private readonly documentChanged = (transaction: Y.Transaction) => {
    if (transaction.origin === this) return;
    for (const id of changedIds(this.doc, transaction)) this.pending.add(id);
    this.applyPending();
  };

  private applyPending(): void {
    const scene = this.scene;
    if (!scene || this.pending.size === 0) return;
    const elements = new Map(scene.elements().map((element) => [element.id, element]));
    let changed = false;
    for (const id of this.pending) {
      const stored = readElement(this.doc, id);
      const here = elements.get(id);
      const unstored = here && this.known.get(id) !== stampOf(here);
      if (!stored || unstored || (here && sameElement(here, stored))) continue;
      // The scene recognizes changes by a rising version, whichever device's value won here.
      const next = { ...stored, version: Math.max(stored.version, (here?.version ?? 0) + 1) } as E;
      elements.set(id, next);
      this.known.set(id, stampOf(next));
      changed = true;
    }
    this.pending.clear();
    if (changed) scene.replace([...elements.values()]);
  }
}
