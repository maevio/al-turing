import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  BLANK,
  copyBackground,
  patternStyle,
  readBackground,
  SPACINGS,
  screenStep,
  setBackground,
  watchBackground,
} from "./canvasBackground";
import { readElements, restoringCanvas } from "./canvasDoc";

describe("canvas background (CV-07, TPL-08)", () => {
  it("is blank on a new canvas and keeps what was chosen", () => {
    const doc = new Y.Doc();
    expect(readBackground(doc)).toEqual(BLANK);
    setBackground(doc, { pattern: "dots" });
    setBackground(doc, { spacing: SPACINGS.wide });
    expect(readBackground(doc)).toEqual({ pattern: "dots", spacing: 40 });

    // Stored in the document: another device (or a reload) sees the same.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    expect(readBackground(other)).toEqual({ pattern: "dots", spacing: 40 });
    // And it is no element of the scene.
    expect(readElements(other)).toEqual([]);
  });

  it("reads what it does not know as blank and keeps the spacing within bounds", () => {
    const doc = new Y.Doc();
    const stored = doc.getMap<unknown>("background");
    stored.set("pattern", "hexagons");
    stored.set("spacing", 0);
    expect(readBackground(doc)).toEqual({ pattern: "blank", spacing: 8 });
    stored.set("spacing", "wide");
    expect(readBackground(doc).spacing).toBe(BLANK.spacing);
    stored.set("spacing", 10_000);
    expect(readBackground(doc).spacing).toBe(200);
  });

  it("keeps both changes made on two devices at once", () => {
    const [first, second] = [new Y.Doc(), new Y.Doc()];
    setBackground(first, { pattern: "grid" });
    setBackground(second, { spacing: SPACINGS.narrow });
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    expect(readBackground(first)).toEqual({ pattern: "grid", spacing: 16 });
    expect(readBackground(second)).toEqual(readBackground(first));
  });

  it("is handed on by a copy and writes nothing when there is nothing to change", () => {
    const [template, page] = [new Y.Doc(), new Y.Doc()];
    let updates = 0;
    page.on("update", () => {
      updates += 1;
    });
    copyBackground(template, page);
    expect(updates).toBe(0);
    setBackground(template, { pattern: "lines", spacing: SPACINGS.narrow });
    copyBackground(template, page);
    expect(readBackground(page)).toEqual({ pattern: "lines", spacing: 16 });
    copyBackground(template, page);
    expect(updates).toBe(1);
  });

  it("comes back with a version of the canvas", () => {
    const doc = new Y.Doc();
    setBackground(doc, { pattern: "lines", spacing: SPACINGS.narrow });
    const version = Y.encodeStateAsUpdate(doc);
    setBackground(doc, { pattern: "grid", spacing: SPACINGS.wide });
    restoringCanvas(version)(doc);
    expect(readBackground(doc)).toEqual({ pattern: "lines", spacing: 16 });
  });

  it("tells about changes until it is stopped", () => {
    const doc = new Y.Doc();
    const seen: string[] = [];
    const stop = watchBackground(doc, (background) => seen.push(background.pattern));
    setBackground(doc, { pattern: "grid" });
    stop();
    setBackground(doc, { pattern: "dots" });
    expect(seen).toEqual(["blank", "grid"]);
  });

  it("draws the pattern from the scene's origin and thins it out when zoomed far out", () => {
    expect(screenStep(24, 1)).toBe(24);
    expect(screenStep(24, 2)).toBe(48);
    expect(screenStep(16, 0.1)).toBeCloseTo(12.8);
    expect(patternStyle(BLANK, { scrollX: 0, scrollY: 0, zoom: 1 }).backgroundImage).toBe("none");
    const grid = patternStyle(
      { pattern: "grid", spacing: 24 },
      { scrollX: 10, scrollY: -5, zoom: 2 },
    );
    expect(grid.backgroundSize).toBe("48px 48px");
    expect(grid.backgroundPosition).toBe("20px -10px");
    expect(grid.backgroundImage?.match(/linear-gradient/g)).toHaveLength(2);
    const view = { scrollX: 0, scrollY: 0, zoom: 1 };
    const lines = patternStyle({ pattern: "lines", spacing: 24 }, view);
    expect(lines.backgroundImage?.match(/linear-gradient/g)).toHaveLength(1);
    expect(patternStyle({ pattern: "dots", spacing: 24 }, view).backgroundImage).toContain(
      "radial-gradient",
    );
  });
});
