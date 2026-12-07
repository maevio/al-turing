// Whether the sidebar shows and how wide it is (D-127): a view preference of this device, like the
// expanded rows of the page tree – no user data. The window frame reads it, the bar above the page
// and the command palette switch it, and the edge of the sidebar drags the width.
import { useSyncExternalStore } from "react";
import { sidebarWidthPx } from "../../ui/tokens";

const HIDDEN_KEY = "ui.sidebar.hidden";
const WIDTH_KEY = "ui.sidebar.width";

export interface SidebarLayout {
  hidden: boolean;
  width: number;
}

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(sidebarWidthPx.max, Math.max(sidebarWidthPx.min, width)));
}

function load(): SidebarLayout {
  try {
    const width = Number(globalThis.localStorage?.getItem(WIDTH_KEY));
    return {
      hidden: globalThis.localStorage?.getItem(HIDDEN_KEY) === "1",
      width:
        Number.isFinite(width) && width > 0 ? clampSidebarWidth(width) : sidebarWidthPx.initial,
    };
  } catch {
    return { hidden: false, width: sidebarWidthPx.initial };
  }
}

let current: SidebarLayout | null = null;
const listeners = new Set<() => void>();

function snapshot(): SidebarLayout {
  current ??= load();
  return current;
}

function change(next: SidebarLayout): void {
  current = next;
  try {
    globalThis.localStorage?.setItem(HIDDEN_KEY, next.hidden ? "1" : "0");
    globalThis.localStorage?.setItem(WIDTH_KEY, String(next.width));
  } catch {
    // Without storage the sidebar simply starts in its usual place next time.
  }
  for (const listener of listeners) listener();
}

export function setSidebarHidden(hidden: boolean): void {
  if (snapshot().hidden !== hidden) change({ ...snapshot(), hidden });
}

export function toggleSidebar(): void {
  setSidebarHidden(!snapshot().hidden);
}

export function setSidebarWidth(width: number): void {
  const clamped = clampSidebarWidth(width);
  if (snapshot().width !== clamped) change({ ...snapshot(), width: clamped });
}

export function useSidebarLayout(): SidebarLayout {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    // Rendered to a string (tests), the sidebar is read the same way.
    snapshot,
  );
}

/** For tests: forget what was read, so the next reader starts from the storage again. */
export function resetSidebarLayout(): void {
  current = null;
}
