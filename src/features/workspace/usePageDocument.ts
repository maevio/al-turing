// The document of an open page, whatever shows it: loaded on opening, released on closing. Switching
// pages releases the previous document only after its pending changes are written (DocumentRegistry).
import { useEffect, useState } from "react";
import type * as Y from "yjs";
import { versionPoint } from "../../core/ipc";
import { documents } from "../../core/ydoc";

export type PageDocument =
  | { kind: "loading" }
  | { kind: "ready"; doc: Y.Doc }
  | { kind: "error"; message: string };

/** Leaving a page stores a version of it if it changed (BH-SAVE-08). */
function leavePage(pageId: string): void {
  // Without it only this version point is missing; the next pause or closing the app makes it.
  documents
    .flush(pageId)
    .then(() => versionPoint(pageId))
    .catch(() => undefined);
}

/** `active`: the visible page; hidden pages stay mounted to keep their undo history (BH-UR-06). */
export function usePageDocument(pageId: string, active: boolean): PageDocument {
  const [state, setState] = useState<PageDocument>({ kind: "loading" });

  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    documents
      .acquire(pageId)
      .then((doc) => {
        if (current) setState({ kind: "ready", doc });
      })
      .catch((error: unknown) => {
        if (current)
          setState({
            kind: "error",
            message: String((error as { message?: unknown })?.message ?? error),
          });
      });
    return () => {
      current = false;
      void documents.release(pageId);
    };
  }, [pageId]);

  useEffect(() => {
    if (!active) return;
    return () => leavePage(pageId);
  }, [active, pageId]);

  return state;
}
