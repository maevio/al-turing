import { afterEach, describe, expect, it, vi } from "vitest";
import { clampTranslucency, resetAppearance, setAccent, setTranslucency } from "./appearance";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

// The snapshot is read through the hook in components; here through what the setters store.
describe("appearance of this device", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetAppearance();
  });

  it("stores a preset or a custom color, and ignores anything else", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    setAccent("teal");
    expect(storage.values.get("ui.accent")).toBe("teal");
    setAccent("#E91E63");
    expect(storage.values.get("ui.accent")).toBe("#e91e63");
    setAccent("javascript:alert(1)");
    expect(storage.values.get("ui.accent")).toBe("#e91e63");
  });

  it("keeps the translucency between 0 and 100", () => {
    expect(clampTranslucency(-5)).toBe(0);
    expect(clampTranslucency(140)).toBe(100);
    expect(clampTranslucency(Number.NaN)).toBe(0);
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    setTranslucency(42.4);
    expect(storage.values.get("ui.translucency")).toBe("42");
  });

  it("starts from cobalt and an opaque frame when the stored values are broken", () => {
    const storage = memoryStorage({ "ui.accent": "nonsense", "ui.translucency": "lots" });
    vi.stubGlobal("localStorage", storage);
    setTranslucency(0);
    setAccent("cobalt");
    // Nothing changed against the defaults, so nothing was written over the broken values.
    expect(storage.values.get("ui.accent")).toBe("nonsense");
    expect(storage.values.get("ui.translucency")).toBe("lots");
  });
});
