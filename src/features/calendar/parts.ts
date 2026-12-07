// Small pieces the calendar views share.
import type { CSSProperties, ReactNode } from "react";
import { type ColorToken, cssVar } from "../../ui/tokens";
import type { CalendarEvent } from "./calendarModel";

/** Quiet colors for the collections, readable with normal text (contrast.test.ts). */
const COLORS: ColorToken[] = [
  "optionBlue",
  "optionPurple",
  "optionOrange",
  "optionRed",
  "optionYellow",
  "optionBrown",
  "optionGray",
  "optionGreen",
];

/**
 * A collection's color, the same in every view and on every device: own events in light ink, every
 * other collection by its id (two may share a color; the legend names them).
 */
export function collectionColor(collectionId: string, ownId: string | null): string {
  if (collectionId === ownId) return "var(--bw-accent-soft)";
  let hash = 0;
  for (const char of collectionId) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
  return `var(${cssVar(COLORS[Math.abs(hash) % COLORS.length] ?? "optionGray")})`;
}

/** Draws an event as a chip on a day (the day it is dragged from when it lasts several). */
export type Chip = (event: CalendarEvent, withTime: boolean, day: Date) => ReactNode;

/** A collection's color for the CSS (chips, dots and bars derive their shades from it). */
export const tinted = (color: string) => ({ "--dot": color }) as CSSProperties;

export const messageOf = (error: unknown) =>
  String((error as { message?: unknown })?.message ?? error);
