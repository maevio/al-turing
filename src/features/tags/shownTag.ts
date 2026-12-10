// Which tag the tag overview shows (NAV-22): set by a click on a tag, read by the overview. A state of
// this window that is not stored, like the open menus.
import { useSyncExternalStore } from "react";

let shown: string | null = null;
const listeners = new Set<() => void>();

export function showTag(id: string | null): void {
  shown = id;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useShownTag(): string | null {
  return useSyncExternalStore(subscribe, () => shown);
}
