import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PENS, loadPens, savePens } from "./pens";

describe("the pens at hand (INK-03)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts with the prepared pens and remembers changes", () => {
    expect(loadPens()).toEqual(DEFAULT_PENS);
    const changed = loadPens().map((pen, at) => (at === 0 ? { ...pen, width: 3 } : pen));
    savePens(changed);
    expect(loadPens()[0]?.width).toBe(3);
  });

  it("does not trust what is in the store", () => {
    for (const bad of [
      "kein JSON",
      "[]",
      JSON.stringify([{ id: "x" }]),
      JSON.stringify(DEFAULT_PENS.map((pen) => ({ ...pen, width: 1000 }))),
      JSON.stringify(DEFAULT_PENS.map((pen) => ({ ...pen, color: "url(x)" }))),
    ]) {
      localStorage.setItem("ui.canvas.pens", bad);
      expect(loadPens()).toEqual(DEFAULT_PENS);
    }
  });
});
