import fc from "fast-check";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CanvasBinding, type Scene } from "./CanvasBinding";
import { byDrawingOrder, type CanvasElement, readElements, writeElement } from "./canvasDoc";

let nonce = 1;

function element(id: string, fields: Partial<CanvasElement> & Record<string, unknown> = {}) {
  return {
    id,
    version: 1,
    versionNonce: nonce++,
    isDeleted: false,
    index: `a${id}`,
    x: 0,
    ...fields,
  } as CanvasElement;
}

const edited = (before: CanvasElement, fields: Record<string, unknown>) =>
  ({ ...before, ...fields, version: before.version + 1, versionNonce: nonce++ }) as CanvasElement;

/** A device: a document, a scene as plain list, and the binding between them. */
function device(doc = new Y.Doc()) {
  const binding = new CanvasBinding(doc);
  let list: CanvasElement[] = binding.initialElements();
  const scene: Scene = {
    elements: () => list,
    replace: (next) => {
      list = next;
      binding.sceneChanged(list, false);
    },
  };
  binding.attach(scene, list);
  const draw = (next: CanvasElement[], gesture = false) => {
    list = next;
    binding.sceneChanged(list, gesture);
  };
  const shown = () => [...list].sort(byDrawingOrder);
  return { doc, binding, draw, shown, list: () => list };
}

function sizeOfUpdates(doc: Y.Doc, change: () => void): number {
  let size = 0;
  const count = (update: Uint8Array) => {
    size += update.length;
  };
  doc.on("update", count);
  change();
  doc.off("update", count);
  return size;
}

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
}

describe("a canvas in its document (D-79)", () => {
  it("brings back what was drawn, with points and pressures", () => {
    const first = device();
    const stroke = element("1", {
      points: [
        [0, 0],
        [1.5, 2.25],
      ],
      pressures: [0.25, 0.75],
      link: undefined,
    });
    first.draw([stroke, element("2", { text: "Hallo" })]);

    const stored = Y.encodeStateAsUpdate(first.doc);
    const reopened = new Y.Doc();
    Y.applyUpdate(reopened, stored);
    const [line, text] = readElements(reopened);
    expect(line).toMatchObject({
      id: "1",
      points: [
        [0, 0],
        [1.5, 2.25],
      ],
      pressures: [0.25, 0.75],
    });
    expect(line && "link" in line).toBe(false);
    expect(text).toMatchObject({ id: "2", text: "Hallo" });
  });

  it("opening writes nothing", () => {
    const doc = new Y.Doc();
    doc.transact(() => writeElement(doc, element("1")));
    const size = sizeOfUpdates(doc, () => {
      const opened = device(doc);
      opened.draw([...opened.list()]);
    });
    expect(size).toBe(0);
  });

  it("stores only what changed, and moving a stroke does not store its points again", () => {
    const { doc, draw } = device();
    const points = Array.from({ length: 2000 }, (_, at) => [at, at * 0.5]);
    const stroke = element("1", { points });
    const other = element("2");
    const drawing = sizeOfUpdates(doc, () => draw([stroke, other]));
    const moving = sizeOfUpdates(doc, () => draw([edited(stroke, { x: 50 }), other]));
    expect(drawing).toBeGreaterThan(10_000);
    expect(moving).toBeLessThan(300);
    expect(readElements(doc)[0]?.points).toEqual(points);
    expect(readElements(doc)[0]).toMatchObject({ x: 50 });
  });

  it("stores changed points, also when the scene changed its list in place", () => {
    const { doc, draw } = device();
    const stroke = element("1", {
      points: [
        [0, 0],
        [1, 1],
      ],
    });
    draw([stroke]);
    const again = edited(stroke, {});
    (again.points as number[][])[1] = [9, 9];
    draw([again]);
    expect(readElements(doc)[0]?.points?.[1]).toEqual([9, 9]);
  });

  it("stores a stroke when the gesture ends, as one change", () => {
    const { doc, draw } = device();
    let updates = 0;
    doc.on("update", () => {
      updates++;
    });
    let stroke = element("1", { points: [[0, 0]] });
    draw([stroke], true);
    for (let at = 1; at < 50; at++) {
      stroke = edited(stroke, { points: [...(stroke.points ?? []), [at, at]] });
      draw([stroke], true);
    }
    expect(updates).toBe(0);
    draw([stroke], false);
    expect(updates).toBe(1);
    expect(readElements(doc)[0]?.points).toHaveLength(50);
  });

  it("closing in the middle of a gesture stores what is there", () => {
    const { doc, draw, binding } = device();
    draw([element("1", { points: [[0, 0]] })], true);
    binding.stop();
    expect(readElements(doc)).toHaveLength(1);
  });

  it("a deleted element stays in the document, and is not in the next scene", () => {
    const first = device();
    const stroke = element("1", { points: [[0, 0]] });
    first.draw([stroke]);
    first.draw([edited(stroke, { isDeleted: true })]);
    first.binding.stop();
    expect(readElements(first.doc)[0]).toMatchObject({ isDeleted: true, points: [[0, 0]] });
    expect(device(first.doc).list()).toEqual([]);
  });

  it("shows what is stored from elsewhere, with a version that rises", () => {
    const here = device();
    const stroke = { ...element("1"), version: 7 };
    here.draw([stroke]);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(here.doc));
    other.transact(() => writeElement(other, { ...stroke, version: 2, x: 99 } as CanvasElement));
    Y.applyUpdate(here.doc, Y.encodeStateAsUpdate(other));
    expect(here.list()[0]).toMatchObject({ x: 99, version: 8 });
    // Taking it over is not a change of its own.
    expect(readElements(here.doc)[0]).toMatchObject({ version: 2 });
  });

  it("does not throw away changes not stored yet: storing them comes next and wins", () => {
    const here = device();
    const stroke = element("1");
    here.draw([stroke]);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(here.doc));
    other.transact(() => writeElement(other, edited(stroke, { x: 1 })));

    const moving = edited(stroke, { x: 2 });
    here.draw([moving], true);
    Y.applyUpdate(here.doc, Y.encodeStateAsUpdate(other));
    expect(here.list()[0]).toMatchObject({ x: 2 });

    here.draw([moving], false);
    sync(here.doc, other);
    expect(readElements(other)[0]).toMatchObject({ x: 2 });
    expect(here.list()[0]).toMatchObject({ x: 2 });
  });

  it("strokes of two devices add up (SY-02), and a change made before attaching is shown", () => {
    const a = device();
    const b = device();
    a.draw([element("a")]);
    b.draw([element("b")]);
    sync(a.doc, b.doc);
    expect(a.shown().map((one) => one.id)).toEqual(["a", "b"]);
    expect(b.shown().map((one) => one.id)).toEqual(["a", "b"]);

    const doc = new Y.Doc();
    const late = new CanvasBinding(doc);
    let list: CanvasElement[] = [];
    doc.transact(() => writeElement(doc, element("x")));
    const replace = (next: CanvasElement[]) => {
      list = next;
    };
    late.attach({ elements: () => list, replace }, list);
    expect(list.map((one) => one.id)).toEqual(["x"]);
  });

  it("any changes on two devices end up the same on both", () => {
    const step = fc.record({
      device: fc.integer({ min: 0, max: 1 }),
      id: fc.constantFrom("a", "b", "c"),
      x: fc.integer({ min: 0, max: 1000 }),
      deleted: fc.boolean(),
      points: fc.boolean(),
      sync: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
        const devices = [device(), device()] as const;
        for (const change of steps) {
          const one = devices[change.device] ?? devices[0];
          const before = one.list().find((element) => element.id === change.id);
          const fields = {
            x: change.x,
            isDeleted: change.deleted,
            ...(change.points ? { points: [[change.x, change.x]] } : {}),
          };
          const after = before ? edited(before, fields) : element(change.id, fields);
          one.draw([...one.list().filter((element) => element.id !== change.id), after]);
          if (change.sync) sync(devices[0].doc, devices[1].doc);
        }
        sync(devices[0].doc, devices[1].doc);
        const content = (of: (typeof devices)[number]) =>
          of.shown().map(({ version: _version, ...rest }) => rest);
        expect(content(devices[0])).toEqual(content(devices[1]));
        expect(readElements(devices[0].doc)).toEqual(readElements(devices[1].doc));
      }),
    );
  });
});
