// How large the whole window shows its content on this device (D-134, SET-03): one step of a fixed
// scale, as zooming does in a browser. The webview zooms (src/core/ipc), so text, symbols, menus and
// the canvas grow alike. A view preference – nothing in the workspace – so it lives in the storage
// of this device.
import { useSyncExternalStore } from "react";

/** From a little smaller to twice the size: text stays readable at 200 % (WCAG 1.4.4). */
export const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
export const DEFAULT_ZOOM = 1;

const KEY = "ui.zoom";

const isStep = (value: number): boolean => (ZOOM_STEPS as readonly number[]).includes(value);

function load(): number {
  try {
    const value = Number(globalThis.localStorage?.getItem(KEY) ?? DEFAULT_ZOOM);
    return isStep(value) ? value : DEFAULT_ZOOM;
  } catch {
    return DEFAULT_ZOOM;
  }
}

let current: number | null = null;
const listeners = new Set<() => void>();

function snapshot(): number {
  current ??= load();
  return current;
}

export function setInterfaceZoom(value: number): void {
  if (!isStep(value) || value === snapshot()) return;
  current = value;
  try {
    globalThis.localStorage?.setItem(KEY, String(value));
  } catch {
    // Without storage the window simply starts at its usual size next time.
  }
  for (const listener of listeners) listener();
}

/** One step larger (1) or smaller (-1); at either end of the scale it stays where it is. */
export function stepInterfaceZoom(direction: 1 | -1): void {
  const index = (ZOOM_STEPS as readonly number[]).indexOf(snapshot());
  const next = ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, index + direction))];
  if (next !== undefined) setInterfaceZoom(next);
}

export function zoomPercent(value: number): number {
  return Math.round(value * 100);
}

export type ZoomKey = "in" | "out" | "reset";

/**
 * What a key press asks of the size: Cmd (Ctrl on Windows and Linux) with + or = is larger, with −
 * smaller, with 0 back to normal. Plus comes with or without Shift depending on the keyboard
 * layout; the others only count without Shift, which turns them into other characters.
 */
export function zoomKey(
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  mac: boolean,
): ZoomKey | null {
  const mod = mac ? event.metaKey : event.ctrlKey;
  const other = mac ? event.ctrlKey : event.metaKey;
  if (!mod || other || event.altKey) return null;
  if (event.key === "+" || (event.key === "=" && !event.shiftKey)) return "in";
  if (event.shiftKey) return null;
  if (event.key === "-") return "out";
  if (event.key === "0") return "reset";
  return null;
}

export function useInterfaceZoom(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    snapshot,
  );
}

/** For tests: forget what was read, so the next reader starts from the storage again. */
export function resetInterfaceZoom(): void {
  current = null;
}
