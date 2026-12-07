// How the window looks on this device (D-129): the accent color and how much of the desktop shows
// through the frame. A view preference like light or dark – no user data, nothing in the
// workspace – so it lives in the storage of this device and every window of the app reads it here.
import { useSyncExternalStore } from "react";
import { DEFAULT_ACCENT, isAccentChoice } from "./accentColors";

const ACCENT_KEY = "ui.accent";
const TRANSLUCENCY_KEY = "ui.translucency";

export interface Appearance {
  /** A preset id (accentColors.ts) or a custom #rrggbb color. */
  accent: string;
  /** 0 = an opaque frame, 100 = as much of the desktop as stays readable. */
  translucency: number;
}

const DEFAULTS: Appearance = { accent: DEFAULT_ACCENT, translucency: 0 };

export function clampTranslucency(value: number): number {
  return Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : 0;
}

function load(): Appearance {
  try {
    const accent = globalThis.localStorage?.getItem(ACCENT_KEY) ?? "";
    const translucency = Number(globalThis.localStorage?.getItem(TRANSLUCENCY_KEY) ?? 0);
    return {
      accent: isAccentChoice(accent) ? accent : DEFAULTS.accent,
      translucency: clampTranslucency(translucency),
    };
  } catch {
    return DEFAULTS;
  }
}

let current: Appearance | null = null;
const listeners = new Set<() => void>();

function snapshot(): Appearance {
  current ??= load();
  return current;
}

function change(next: Appearance): void {
  current = next;
  try {
    globalThis.localStorage?.setItem(ACCENT_KEY, next.accent);
    globalThis.localStorage?.setItem(TRANSLUCENCY_KEY, String(next.translucency));
  } catch {
    // Without storage the window simply starts in its usual look next time.
  }
  for (const listener of listeners) listener();
}

export function setAccent(accent: string): void {
  const value = accent.toLowerCase();
  if (isAccentChoice(value) && snapshot().accent !== value)
    change({ ...snapshot(), accent: value });
}

export function setTranslucency(value: number): void {
  const clamped = clampTranslucency(value);
  if (snapshot().translucency !== clamped) change({ ...snapshot(), translucency: clamped });
}

export function useAppearance(): Appearance {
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
export function resetAppearance(): void {
  current = null;
}
