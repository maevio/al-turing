// A collection document for a view: loaded once while the view is shown, re-rendered on every
// change (also from elsewhere, e.g. another window or an outside change).
import { useEffect, useState } from "react";
import type * as Y from "yjs";
import { documents } from "../../core/ydoc";

export type Loaded =
  | { kind: "loading" }
  | { kind: "ready"; doc: Y.Doc; version: number }
  | { kind: "error"; message: string };

export function useDocument(docId: string): Loaded {
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  useEffect(() => {
    let active = true;
    let detach: (() => void) | null = null;
    setState({ kind: "loading" });
    documents.acquire(docId).then(
      (doc) => {
        if (!active) return;
        let version = 0;
        const changed = () => setState({ kind: "ready", doc, version: ++version });
        doc.on("update", changed);
        detach = () => doc.off("update", changed);
        setState({ kind: "ready", doc, version });
      },
      (error: unknown) => {
        if (active) {
          setState({
            kind: "error",
            message: String((error as { message?: unknown })?.message ?? error),
          });
        }
      },
    );
    return () => {
      active = false;
      detach?.();
      void documents.release(docId);
    };
  }, [docId]);
  return state;
}
