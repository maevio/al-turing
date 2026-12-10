// A page: title (stored in the page tree) and content (its own Yjs document).
import { ActionIcon, Loader, Stack, Text, Tooltip } from "@mantine/core";
import { History } from "lucide-react";
import { lazy, type ReactNode, Suspense, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { ViewActions } from "../../ui/ViewActions";
import { VersionHistory } from "../history/VersionHistory";
import { ImportRootBar } from "../import/ImportRootBar";
import { Backlinks } from "../links/Backlinks";
import { PageTags } from "../tags/PageTags";
import { TagButton } from "../tags/TagPicker";
import { FavoriteButton } from "../workspace/FavoriteButton";
import { PageTitle } from "../workspace/PageTitle";
import type { PageRecord } from "../workspace/tree";
import { usePageDocument } from "../workspace/usePageDocument";
import { useProtection } from "../workspace/useProtection";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { useCover } from "./PageCover";
import { OutlineButton, OutlinePanel, standsBeside, usePageOutline } from "./PageOutline";

// The editor (BlockNote, ~1 MB) loads on first use so the app starts fast (OFF-14).
const PageContent = lazy(() =>
  import("./PageContent").then((module) => ({ default: module.PageContent })),
);
const VersionPreview = lazy(() =>
  import("./VersionPreview").then((module) => ({ default: module.VersionPreview })),
);

import classes from "./PageView.module.css";

interface PageBodyProps {
  pageId: string;
  /** The visible page; hidden pages stay mounted to keep their undo history (BH-UR-06). */
  active: boolean;
  /**
   * What stands above the blocks; gets the buttons for the blocks (outline NAV-17, versions), and a
   * function that puts the focus into the blocks at once (Enter in a title: keys typed right after it
   * belong there).
   */
  header: (versions: ReactNode, focusBlocks: () => void) => ReactNode;
  /** The band with the page's cover (ED-35), above everything. */
  cover?: ReactNode;
  /** A protected page (ED-40): its blocks can be read, searched and copied, not changed. */
  locked?: boolean;
}

/**
 * The blocks of a page with their versions and outline, below a header of the caller's (a record has
 * its own). The text stays in the middle; the outline takes the margin to its right when there is room.
 */
export function PageBody({ pageId, active, header, cover = null, locked = false }: PageBodyProps) {
  const { t } = useI18n();
  const state = usePageDocument(pageId, active);
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const outline = usePageOutline(state.kind === "ready" ? state.doc : null, active, frame, root);
  const focusBlocks = () =>
    root.current?.querySelector<HTMLElement>('.bn-editor[contenteditable="true"]')?.focus();
  const [historyOpen, setHistoryOpen] = useState(false);

  return (
    <>
      {cover}
      <div className={classes.frame} ref={frame} data-outline={standsBeside(outline) || undefined}>
        <Stack gap="md" className={classes.page} ref={root}>
          {header(
            <>
              <OutlineButton outline={outline} />
              <Tooltip label={t("versions.open")}>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={t("versions.open")}
                  disabled={state.kind !== "ready"}
                  onClick={() => setHistoryOpen(true)}
                >
                  <History size={16} />
                </ActionIcon>
              </Tooltip>
            </>,
            focusBlocks,
          )}
          {state.kind === "ready" && (
            <VersionHistory
              pageId={pageId}
              doc={state.doc}
              opened={historyOpen}
              onClose={() => setHistoryOpen(false)}
              locked={locked}
              renderPreview={(versionState) => (
                <Suspense fallback={<Loader size="sm" aria-label={t("editor.loading")} />}>
                  <VersionPreview state={versionState} />
                </Suspense>
              )}
            />
          )}
          {state.kind === "loading" && (
            <Stack align="flex-start">
              <Loader size="sm" aria-label={t("editor.loading")} />
            </Stack>
          )}
          {state.kind === "error" && (
            <Text c="var(--bw-danger)" role="alert">
              {t("editor.loadError", { message: state.message })}
            </Text>
          )}
          {state.kind === "ready" && (
            <Suspense fallback={<Loader size="sm" aria-label={t("editor.loading")} />}>
              <PageContent
                key={pageId}
                doc={state.doc}
                pageId={pageId}
                active={active}
                locked={locked}
              />
            </Suspense>
          )}
          {state.kind === "ready" && <Backlinks pageId={pageId} active={active} />}
        </Stack>
        <OutlinePanel outline={outline} />
      </div>
    </>
  );
}

interface PageViewProps {
  page: PageRecord;
  /** The visible page; hidden pages stay mounted to keep their undo history (BH-UR-06). */
  active?: boolean;
  /** A band below the title, from the caller (the one of a template, D-108). */
  banner?: ReactNode;
}

export function PageView({ page, active = true, banner = null }: PageViewProps) {
  const workspace = useWorkspace();
  const protection = useProtection(page, active);
  // In the page tree: undo there takes a cover change back like any other change of the tree.
  const cover = useCover({
    cover: page.cover ?? null,
    save: (next) => workspace.setCover(page.id, next),
    onHistory: (action) => (action === "undo" ? workspace.undo() : workspace.redo()),
    locked: protection.locked,
  });
  return (
    <PageBody
      pageId={page.id}
      active={active}
      cover={cover.band}
      locked={protection.locked}
      header={(versions, focusBlocks) => (
        <>
          <div className={classes.header}>
            <PageTitle
              page={page}
              readOnly={protection.locked}
              onEnter={() => {
                // The editor's element first, so nothing typed meanwhile lands in the title; the
                // request then puts the cursor in place (BH-FOC-01). A read view has no editor yet.
                focusBlocks();
                workspace.requestEditorFocus(page.id);
              }}
            />
            <PageTags pageId={page.id} />
          </div>
          {/* What one does with the page as a whole stands in the bar above it (D-127). */}
          <ViewActions active={active}>
            {protection.badge}
            <FavoriteButton pageId={page.id} />
            <TagButton pageId={page.id} />
            {versions}
            {cover.add}
          </ViewActions>
          <ImportRootBar page={page} />
          {banner}
        </>
      )}
    />
  );
}
