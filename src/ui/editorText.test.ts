import { DEFAULT_THEME, mergeMantineTheme } from "@mantine/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ACCENT } from "./accentColors";
import {
  DEFAULT_EDITOR_TEXT,
  isDefaultEditorText,
  pageWidthPx,
  resetEditorText,
  setEditorText,
} from "./editorText";
import { cssVariablesResolver, themeFor } from "./theme";
import { layout, pageWidths, textFonts, textSizes } from "./tokens";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    values,
    writes,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes.push(key);
      values.set(key, value);
    },
  };
}

/** What the store holds, read the way a component would after a fresh start. */
function storedLook(storage: ReturnType<typeof memoryStorage>) {
  return {
    font: storage.values.get("ui.textFont"),
    size: storage.values.get("ui.textSize"),
    width: storage.values.get("ui.pageWidth"),
    spellcheck: storage.values.get("ui.spellcheck"),
  };
}

describe("page text on this device (D-134)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetEditorText();
  });

  it("stores each choice and keeps the others", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    setEditorText({ font: "serif" });
    setEditorText({ size: "larger", width: "full" });
    setEditorText({ spellcheck: false });
    expect(storedLook(storage)).toEqual({
      font: "serif",
      size: "larger",
      width: "full",
      spellcheck: "off",
    });
  });

  it("ignores values that are no choice, also from an edited storage", () => {
    const storage = memoryStorage({
      "ui.textFont": "comic",
      "ui.textSize": "huge",
      "ui.pageWidth": "100vw",
      "ui.spellcheck": "maybe",
    });
    vi.stubGlobal("localStorage", storage);
    // Read from the storage: nothing valid there, so the usual look and spelling as before.
    setEditorText({ font: "wingdings" as never, size: 3 as never, spellcheck: "no" as never });
    expect(storage.writes).toEqual([]);
    setEditorText({ size: "small" });
    expect(storedLook(storage)).toEqual({
      font: "sans",
      size: "small",
      width: "normal",
      spellcheck: "on",
    });
  });

  it("writes nothing when a choice does not change", () => {
    const storage = memoryStorage({ "ui.textFont": "mono" });
    vi.stubGlobal("localStorage", storage);
    setEditorText({ font: "mono", spellcheck: true });
    expect(storage.writes).toEqual([]);
  });

  it("keeps working without a storage", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() => setEditorText({ size: "large" })).not.toThrow();
  });

  it("knows the usual look", () => {
    expect(isDefaultEditorText(DEFAULT_EDITOR_TEXT)).toBe(true);
    expect(isDefaultEditorText({ ...DEFAULT_EDITOR_TEXT, spellcheck: false })).toBe(false);
    expect(isDefaultEditorText({ ...DEFAULT_EDITOR_TEXT, width: "wide" })).toBe(false);
  });

  it("leaves the outline no room beside text across the full width", () => {
    expect(pageWidthPx("normal")).toBe(Number.parseInt(layout.readingWidth, 10));
    expect(pageWidthPx("wide")).toBe(Number.parseInt(layout.overviewWidth, 10));
    expect(pageWidthPx("full")).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("page text reaches the CSS variables", () => {
  const variables = (theme: ReturnType<typeof themeFor>) =>
    cssVariablesResolver(mergeMantineTheme(DEFAULT_THEME, theme)).variables;

  it("starts with the look pages always had", () => {
    const vars = variables(themeFor(DEFAULT_ACCENT));
    expect(vars["--bw-text-font"]).toBe(textFonts.sans);
    expect(vars["--bw-text-size"]).toBe("16px");
    expect(vars["--bw-reading-width"]).toBe(layout.readingWidth);
  });

  it("follows each choice", () => {
    const vars = variables(
      themeFor(DEFAULT_ACCENT, { font: "serif", size: "large", width: "full" }),
    );
    expect(vars["--bw-text-font"]).toBe(textFonts.serif);
    expect(vars["--bw-text-size"]).toBe(textSizes.large);
    expect(vars["--bw-reading-width"]).toBe(pageWidths.full);
  });
});
