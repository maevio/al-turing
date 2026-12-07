// The background of a canvas (CV-07, TPL-08, D-110): blank, grid, lines or dots with a chosen
// spacing. It is stored in the canvas document, so a template hands it on and devices share it,
// but it is no element: the app draws it behind the scene, where nothing can select, erase or move
// it (BH-CV-13), and a new spacing moves no element.
import type * as Y from "yjs";

const BACKGROUND = "background";

export const PATTERNS = ["blank", "grid", "lines", "dots"] as const;
export type Pattern = (typeof PATTERNS)[number];

/** Spacings offered, in units of the canvas (at 100 % one unit is one point). */
export const SPACINGS = { narrow: 16, medium: 24, wide: 40 } as const;
export type SpacingName = keyof typeof SPACINGS;

export interface Background {
  pattern: Pattern;
  spacing: number;
}

export const BLANK: Background = { pattern: "blank", spacing: SPACINGS.medium };

// What another device or a damaged file wrote is read with care: an unknown pattern is blank.
const MIN_SPACING = 8;
const MAX_SPACING = 200;

const backgroundOf = (doc: Y.Doc) => doc.getMap<unknown>(BACKGROUND);

function asPattern(value: unknown): Pattern {
  return PATTERNS.find((pattern) => pattern === value) ?? "blank";
}

function asSpacing(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return BLANK.spacing;
  return Math.min(MAX_SPACING, Math.max(MIN_SPACING, value));
}

export function readBackground(doc: Y.Doc): Background {
  const stored = backgroundOf(doc);
  return { pattern: asPattern(stored.get("pattern")), spacing: asSpacing(stored.get("spacing")) };
}

/** Changes pattern or spacing; each is its own key, so two devices may change one each. */
export function setBackground(doc: Y.Doc, change: Partial<Background>): void {
  const stored = backgroundOf(doc);
  doc.transact(() => {
    if (change.pattern !== undefined) stored.set("pattern", change.pattern);
    if (change.spacing !== undefined) stored.set("spacing", change.spacing);
  });
}

/** Hands the background of one canvas to another (a template, a version brought back). */
export function copyBackground(from: Y.Doc, to: Y.Doc): void {
  const wanted = readBackground(from);
  const now = readBackground(to);
  if (wanted.pattern !== now.pattern || wanted.spacing !== now.spacing) setBackground(to, wanted);
}

/** Calls back with the background now and after every change (also one from another device). */
export function watchBackground(
  doc: Y.Doc,
  onChange: (background: Background) => void,
): () => void {
  const stored = backgroundOf(doc);
  const notify = () => onChange(readBackground(doc));
  stored.observe(notify);
  notify();
  return () => stored.unobserve(notify);
}

/** Where the scene stands on screen: Excalidraw's scroll and zoom. */
export interface View {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

// Lines closer than this on screen turn into a grey area: then only every second one is drawn.
const MIN_ON_SCREEN = 8;

/** The step on screen in points: the spacing times the zoom, doubled until it is wide enough. */
export function screenStep(spacing: number, zoom: number): number {
  let step = spacing * zoom;
  while (step < MIN_ON_SCREEN) step *= 2;
  return step;
}

const LINE = "var(--bw-border)";

/**
 * The CSS background for a pattern. The scene's origin lies at (scrollX, scrollY) × zoom on
 * screen; the pattern starts there, so it moves and zooms with the elements.
 */
export function patternStyle(background: Background, view: View): Record<string, string> {
  if (background.pattern === "blank") {
    return { backgroundImage: "none", backgroundSize: "", backgroundPosition: "" };
  }
  const step = screenStep(background.spacing, view.zoom);
  const across = `linear-gradient(to bottom, ${LINE} 1px, transparent 1px)`;
  const down = `linear-gradient(to right, ${LINE} 1px, transparent 1px)`;
  const image = {
    grid: `${across}, ${down}`,
    lines: across,
    dots: `radial-gradient(circle at 1px 1px, ${LINE} 1.25px, transparent 1.5px)`,
  }[background.pattern];
  return {
    backgroundImage: image,
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: `${view.scrollX * view.zoom}px ${view.scrollY * view.zoom}px`,
  };
}
