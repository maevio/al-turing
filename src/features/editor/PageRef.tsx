// Page link (ED-23): an inline element that stores only the target's id and always shows the
// target's current title, so renaming or moving the page never breaks it.
import { createReactInlineContentSpec } from "@blocknote/react";
import { FileText } from "lucide-react";
import { type MouseEvent, useEffect, useState } from "react";
import { type RecordRow, recordInfo } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { wantsNewTab } from "../../ui/shortcuts";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./PageRef.module.css";

// Titles seen on screen, for copies and exports: those render outside the app's React tree, where
// the workspace (and so the live title) is not available.
const shownTitles = new Map<string, string>();

/** The link as it shows in a page (also in the read view, D-88). */
export function PageRefView({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const { pages, visibleIds, select, selectedId, openInNewTab } = useWorkspace();
  const page = pages.get(pageId);
  // A link can point to a record (DB-32): those are not in the tree, the core knows them. Asked
  // again when another page opens, so that a new title shows when coming back.
  const [record, setRecord] = useState<RecordRow | null>(null);
  const inTree = page !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `selectedId` is the moment to ask again.
  useEffect(() => {
    if (inTree) return;
    let current = true;
    recordInfo(pageId).then(
      (found) => {
        if (current) setRecord(found);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [pageId, inTree, selectedId]);
  const title = (page ? page.title : record?.title) || t("editor.titlePlaceholder");
  const state = page
    ? visibleIds.has(pageId)
      ? "ok"
      : "trashed"
    : !record
      ? "missing"
      : record.trashedAt === null
        ? "ok"
        : "trashed";
  const label =
    state === "missing"
      ? t("pageRef.missing")
      : state === "trashed"
        ? t("pageRef.trashed", { title })
        : title;
  if (state === "ok") shownTitles.set(pageId, title);
  const open = (event: MouseEvent) => {
    event.preventDefault();
    if (state !== "ok") return;
    if (wantsNewTab(event)) openInNewTab(pageId);
    else select(pageId);
  };
  return (
    <button
      type="button"
      className={classes.pageRef}
      data-state={state}
      data-page-ref={pageId}
      aria-disabled={state !== "ok"}
      onClick={open}
      onAuxClick={(event) => {
        if (event.button === 1 && state === "ok") openInNewTab(pageId);
      }}
    >
      <FileText size={14} aria-hidden />
      {label}
    </button>
  );
}

export const pageRef = createReactInlineContentSpec(
  {
    type: "pageRef",
    propSchema: { pageId: { default: "" } },
    content: "none",
  },
  {
    render: ({ inlineContent }) => <PageRefView pageId={inlineContent.props.pageId} />,
    toExternalHTML: ({ inlineContent }) => {
      const { pageId } = inlineContent.props;
      return <span data-page-ref={pageId}>{shownTitles.get(pageId) ?? pageId}</span>;
    },
  },
);
