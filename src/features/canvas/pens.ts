// The pens at hand (INK-03): a preference of this computer, like the language, not part of a page.
import { penColors } from "../../ui/tokens";

export interface Pen {
  id: string;
  color: string;
  /** In the units of the canvas: 1 thin, 2 bold, 4 very bold, anything between. */
  width: number;
}

const STORAGE_KEY = "ui.canvas.pens";
export const PEN_WIDTHS = { min: 0.5, max: 8, step: 0.5 } as const;

export const DEFAULT_PENS: readonly Pen[] = [
  { id: "pen-1", color: penColors.ink, width: 1 },
  { id: "pen-2", color: penColors.blue, width: 1 },
  { id: "pen-3", color: penColors.red, width: 1 },
  { id: "pen-4", color: penColors.green, width: 2 },
  { id: "pen-5", color: penColors.amber, width: 4 },
];

const isPen = (value: unknown): value is Pen => {
  const pen = value as Partial<Pen> | null;
  return (
    typeof pen?.id === "string" &&
    typeof pen.color === "string" &&
    /^#[0-9a-f]{6}$/i.test(pen.color) &&
    typeof pen.width === "number" &&
    pen.width >= PEN_WIDTHS.min &&
    pen.width <= PEN_WIDTHS.max
  );
};

/** The pens as last set up here; anything else in the store counts as never set up. */
export function loadPens(): Pen[] {
  try {
    const stored: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(stored) && stored.length === DEFAULT_PENS.length && stored.every(isPen)) {
      return stored;
    }
  } catch {
    // Unreadable or no storage at all: the prepared pens work just as well.
  }
  return [...DEFAULT_PENS];
}

export function savePens(pens: readonly Pen[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(pens));
  } catch {
    // Without storage the pens last until the page closes.
  }
}
