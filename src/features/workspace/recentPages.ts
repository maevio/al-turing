// The pages used last (NAV-07, M14-3): visited on this device (navigation) and changed in their
// content (from the core). For the sidebar, the start page and the quick switcher.
import { useEffect, useMemo, useState } from "react";
import { type RecentEdit, recentlyEdited } from "../../core/ipc";
import type { PageRecord } from "./tree";
import { useWorkspace } from "./WorkspaceProvider";

const EDITED_LIMIT = 20;

export interface RecentPages {
  visited: PageRecord[];
  edited: PageRecord[];
  /** When the content of each page in `edited` changed last, in milliseconds since 1970. */
  editedAt: ReadonlyMap<string, number>;
}

export function useRecentPages(limit: number): RecentPages {
  const workspace = useWorkspace();
  const [edits, setEdits] = useState<RecentEdit[]>([]);
  const [asked, setAsked] = useState(0);
  const ready = workspace.status.kind === "ready";

  useEffect(() => {
    const again = () => setAsked((count) => count + 1);
    window.addEventListener("focus", again);
    const minute = setInterval(again, 60_000);
    return () => {
      window.removeEventListener("focus", again);
      clearInterval(minute);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new open page or tree change is the moment to ask again (the core indexes a second later).
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const timer = setTimeout(() => {
      recentlyEdited(EDITED_LIMIT).then(
        (rows) => live && setEdits(rows),
        () => undefined,
      );
    }, 1200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready, asked, workspace.selectedId, workspace.pages]);

  const pagesOf = (ids: string[]) =>
    ids
      .flatMap((id) => {
        const page = workspace.pages.get(id);
        // Pages in the trash or the archive stay out (NAV-27).
        return page && workspace.treeIds.has(id) ? [page] : [];
      })
      .slice(0, limit);
  const editedAt = useMemo(() => new Map(edits.map((row) => [row.pageId, row.editedAt])), [edits]);
  return {
    visited: pagesOf(workspace.recentIds),
    edited: pagesOf(edits.map((row) => row.pageId)),
    editedAt,
  };
}
