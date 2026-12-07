import { useSyncExternalStore } from "react";
import type { SaveState } from "../core/persistence";
import { documents } from "../core/ydoc";

/** The most serious save state of all open documents (OFF-12). */
export function useSaveState(): SaveState {
  return useSyncExternalStore(
    documents.status.subscribe,
    documents.status.get,
    documents.status.get,
  );
}
