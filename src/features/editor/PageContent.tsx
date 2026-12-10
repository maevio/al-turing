// The content of a page: the editor, or for a very large page first the read view, which is there at
// once (D-88). Editing starts from the read view on a click, Cmd/Ctrl+F, or when something asks for
// the editor's focus (Enter in the title, a hit of the search, back/forward to a found word).
import { useCallback, useEffect, useState } from "react";
import type * as Y from "yjs";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { BlockEditor } from "./BlockEditor";
import { focusMovedOn, isNewFocusRequest, markFocusHandled } from "./focusRequests";
import { countFragmentBlocks, READ_VIEW_BLOCKS } from "./largePage";
import { type EditRequest, ReadView } from "./ReadView";
import { CONTENT_FRAGMENT } from "./schema";

type Mode =
  | { kind: "read"; count: number }
  | { kind: "preparing"; count: number; request: EditRequest }
  | { kind: "edit"; request?: EditRequest };

interface Props {
  doc: Y.Doc;
  pageId: string;
  /** The visible page; hidden pages stay mounted to keep their undo history (BH-UR-06). */
  active: boolean;
  /** A protected page (ED-40). */
  locked: boolean;
}

export function PageContent({ doc, pageId, active, locked }: Props) {
  const { focusRequest } = useWorkspace();
  // Decided once, when the page opens: a page that grows while being edited keeps its editor.
  const [mode, setMode] = useState<Mode>(() => {
    const count = countFragmentBlocks(doc.getXmlFragment(CONTENT_FRAGMENT));
    return count > READ_VIEW_BLOCKS ? { kind: "read", count } : { kind: "edit" };
  });
  const edit = useCallback(
    (request: EditRequest) =>
      setMode((current) =>
        current.kind === "read" ? { kind: "preparing", count: current.count, request } : current,
      ),
    [],
  );

  // A wish to type or to find something builds the editor, which then handles the request. Only
  // arriving at the page (back/forward, quick switcher) keeps the read view, as does a request whose
  // moment has passed: building the editor freezes the window for seconds.
  const request = active && mode.kind === "read" ? focusRequest : null;
  useEffect(() => {
    if (!isNewFocusRequest(request, pageId)) return;
    if (request.arriving || focusMovedOn(request)) markFocusHandled(request);
    else edit({});
  }, [request, pageId, edit]);

  // Building the editor blocks the window for a while: the notice saying so is painted first.
  useEffect(() => {
    if (mode.kind !== "preparing") return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setMode({ kind: "edit", request: mode.request }));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [mode]);

  if (mode.kind === "edit") {
    return (
      <BlockEditor
        doc={doc}
        pageId={pageId}
        active={active}
        locked={locked}
        startAt={mode.request?.target}
        openFind={mode.request?.find}
      />
    );
  }
  return (
    <ReadView
      doc={doc}
      active={active}
      count={mode.count}
      preparing={mode.kind === "preparing"}
      onEdit={edit}
      locked={locked}
    />
  );
}
