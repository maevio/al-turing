// The day a week begins with on this device (D-134, SET-12): Monday, as in most of Europe, or Sunday.
// The calendar starts its weeks and months there, the filter "this week" counts from it and the days
// of a schedule are listed from it. Week numbers stay ISO weeks, which begin on Monday. A view
// preference like the language, so it lives in the storage of this device.
import { useSyncExternalStore } from "react";

export const WEEK_STARTS = ["monday", "sunday"] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];
export const DEFAULT_WEEK_START: WeekStart = "monday";

const KEY = "ui.weekStart";

export const isWeekStart = (value: unknown): value is WeekStart =>
  (WEEK_STARTS as readonly unknown[]).includes(value);

function load(): WeekStart {
  try {
    const value = globalThis.localStorage?.getItem(KEY);
    return isWeekStart(value) ? value : DEFAULT_WEEK_START;
  } catch {
    return DEFAULT_WEEK_START;
  }
}

let current: WeekStart | null = null;
const listeners = new Set<() => void>();

/** The choice as it stands, for code outside of components. */
export function weekStartNow(): WeekStart {
  current ??= load();
  return current;
}

export function setWeekStart(value: WeekStart): void {
  if (!isWeekStart(value) || value === weekStartNow()) return;
  current = value;
  try {
    globalThis.localStorage?.setItem(KEY, value);
  } catch {
    // Without storage the next start begins the week on Monday again.
  }
  for (const listener of listeners) listener();
}

/** How many days `date` lies after the first day of its week: 0 to 6. */
export function daysIntoWeek(date: Date, start: WeekStart): number {
  // getDay(): 0 = Sunday … 6 = Saturday.
  const first = start === "sunday" ? 0 : 1;
  return (date.getDay() - first + 7) % 7;
}

// One function for all components, so that React keeps their subscription between renders.
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The days of a week as ISO numbers (1 = Monday … 7 = Sunday), in the order a week shows them. */
export function isoWeekOrder(start: WeekStart): number[] {
  return start === "sunday" ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];
}

export function useWeekStart(): WeekStart {
  return useSyncExternalStore(subscribe, weekStartNow, weekStartNow);
}

/** For tests: forget what was read, so the next reader starts from the storage again. */
export function resetWeekStart(): void {
  current = null;
}
