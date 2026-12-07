// How page text looks on this device (D-134): the typeface, its size, how wide a page runs and whether
// spelling is checked. A view preference like the accent color (D-129) – no user data, nothing in the
// workspace – so it lives in the storage of this device and every window of the app reads it here.
import { useSyncExternalStore } from "react";
import { pageWidths } from "./tokens";

export const TEXT_FONTS = ["sans", "serif", "mono"] as const;
export const TEXT_SIZES = ["small", "normal", "large", "larger"] as const;
export const PAGE_WIDTHS = ["normal", "wide", "full"] as const;

export type TextFont = (typeof TEXT_FONTS)[number];
export type TextSize = (typeof TEXT_SIZES)[number];
export type PageWidth = (typeof PAGE_WIDTHS)[number];

export interface EditorText {
  font: TextFont;
  size: TextSize;
  width: PageWidth;
  /** Off: no word in the window is checked. On: the system decides, as before (ED-36). */
  spellcheck: boolean;
}

export const DEFAULT_EDITOR_TEXT: EditorText = {
  font: "sans",
  size: "normal",
  width: "normal",
  spellcheck: true,
};

const KEYS: Record<keyof EditorText, string> = {
  font: "ui.textFont",
  size: "ui.textSize",
  width: "ui.pageWidth",
  spellcheck: "ui.spellcheck",
};

const isOneOf = <T extends string>(choices: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (choices as readonly string[]).includes(value);

function load(): EditorText {
  try {
    const read = (key: keyof EditorText) => globalThis.localStorage?.getItem(KEYS[key]) ?? null;
    const font = read("font");
    const size = read("size");
    const width = read("width");
    return {
      font: isOneOf(TEXT_FONTS, font) ? font : DEFAULT_EDITOR_TEXT.font,
      size: isOneOf(TEXT_SIZES, size) ? size : DEFAULT_EDITOR_TEXT.size,
      width: isOneOf(PAGE_WIDTHS, width) ? width : DEFAULT_EDITOR_TEXT.width,
      spellcheck: read("spellcheck") !== "off",
    };
  } catch {
    return DEFAULT_EDITOR_TEXT;
  }
}

let current: EditorText | null = null;
const listeners = new Set<() => void>();

function snapshot(): EditorText {
  current ??= load();
  return current;
}

function change(next: EditorText): void {
  current = next;
  try {
    const storage = globalThis.localStorage;
    storage?.setItem(KEYS.font, next.font);
    storage?.setItem(KEYS.size, next.size);
    storage?.setItem(KEYS.width, next.width);
    storage?.setItem(KEYS.spellcheck, next.spellcheck ? "on" : "off");
  } catch {
    // Without storage the text simply starts in its usual look next time.
  }
  for (const listener of listeners) listener();
}

export function setEditorText(patch: Partial<EditorText>): void {
  const before = snapshot();
  const next: EditorText = {
    font: isOneOf(TEXT_FONTS, patch.font) ? patch.font : before.font,
    size: isOneOf(TEXT_SIZES, patch.size) ? patch.size : before.size,
    width: isOneOf(PAGE_WIDTHS, patch.width) ? patch.width : before.width,
    spellcheck: typeof patch.spellcheck === "boolean" ? patch.spellcheck : before.spellcheck,
  };
  const same = (Object.keys(next) as (keyof EditorText)[]).every(
    (key) => next[key] === before[key],
  );
  if (!same) change(next);
}

export function isDefaultEditorText(text: EditorText): boolean {
  return (Object.keys(DEFAULT_EDITOR_TEXT) as (keyof EditorText)[]).every(
    (key) => text[key] === DEFAULT_EDITOR_TEXT[key],
  );
}

export function useEditorText(): EditorText {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    snapshot,
  );
}

/**
 * How wide page text runs in pixels, for the outline that needs room beside it (NAV-17). Text across
 * the full width leaves none: the outline then waits behind its button, as in a narrow window.
 */
export function pageWidthPx(width: PageWidth): number {
  return width === "full" ? Number.POSITIVE_INFINITY : Number.parseInt(pageWidths[width], 10);
}

/** For tests: forget what was read, so the next reader starts from the storage again. */
export function resetEditorText(): void {
  current = null;
}
