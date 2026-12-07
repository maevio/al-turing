import { afterEach, describe, expect, it, vi } from "vitest";
import {
  resetInterfaceZoom,
  setInterfaceZoom,
  stepInterfaceZoom,
  ZOOM_STEPS,
  zoomKey,
  zoomPercent,
} from "./interfaceZoom";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const press = (key: string, modifiers: Partial<KeyboardEvent> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

describe("size of the window's content (D-134)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetInterfaceZoom();
  });

  it("goes step by step and stays at either end", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    stepInterfaceZoom(1);
    expect(storage.values.get("ui.zoom")).toBe("1.1");
    for (let i = 0; i < 20; i++) stepInterfaceZoom(1);
    expect(storage.values.get("ui.zoom")).toBe(String(ZOOM_STEPS.at(-1)));
    for (let i = 0; i < 20; i++) stepInterfaceZoom(-1);
    expect(storage.values.get("ui.zoom")).toBe(String(ZOOM_STEPS[0]));
  });

  it("takes only steps of the scale, also from an edited storage", () => {
    const storage = memoryStorage({ "ui.zoom": "7" });
    vi.stubGlobal("localStorage", storage);
    setInterfaceZoom(1.33);
    expect(storage.values.get("ui.zoom")).toBe("7");
    // The edited value counts as the usual size: one step up is the first step above it.
    stepInterfaceZoom(1);
    expect(storage.values.get("ui.zoom")).toBe("1.1");
  });

  it("writes percentages without fractions", () => {
    expect(ZOOM_STEPS.map(zoomPercent)).toEqual([80, 90, 100, 110, 125, 150, 175, 200]);
  });

  it("reads the keys on the Mac and elsewhere, on any keyboard layout", () => {
    expect(zoomKey(press("+", { metaKey: true }), true)).toBe("in");
    expect(zoomKey(press("+", { metaKey: true, shiftKey: true }), true)).toBe("in");
    expect(zoomKey(press("=", { metaKey: true }), true)).toBe("in");
    expect(zoomKey(press("-", { metaKey: true }), true)).toBe("out");
    expect(zoomKey(press("0", { metaKey: true }), true)).toBe("reset");
    expect(zoomKey(press("+", { ctrlKey: true }), false)).toBe("in");
    expect(zoomKey(press("0", { ctrlKey: true }), false)).toBe("reset");
    // Shift turns 0 into = on German keyboards and - into _: neither is meant.
    expect(zoomKey(press("=", { metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(zoomKey(press("_", { metaKey: true, shiftKey: true }), true)).toBeNull();
    // Without the right modifier, or with others, the keys are left alone.
    expect(zoomKey(press("+"), true)).toBeNull();
    expect(zoomKey(press("+", { ctrlKey: true }), true)).toBeNull();
    expect(zoomKey(press("+", { metaKey: true }), false)).toBeNull();
    expect(zoomKey(press("0", { metaKey: true, altKey: true }), true)).toBeNull();
    expect(zoomKey(press("1", { metaKey: true }), true)).toBeNull();
  });
});
