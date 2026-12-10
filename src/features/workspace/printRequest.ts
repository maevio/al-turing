// Printing a page (IO-14, D-144): the sidebar, the command palette and the keyboard ask for it; the
// editor's print sheet answers, because only the editor can draw a page's blocks.
import type { PageRecord } from "./tree";

type Listener = (pageId: string) => void;

const listeners = new Set<Listener>();

/** Block pages can be printed; canvases and collections not yet. */
export const canPrint = (page: PageRecord): boolean => page.kind === "flow";

export function requestPrint(pageId: string): void {
  for (const listener of listeners) listener(pageId);
}

/** Calls `listener` for every request until the returned function is called. */
export function onPrintRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
