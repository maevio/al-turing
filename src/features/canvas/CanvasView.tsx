// A canvas page (CV-01): title, versions and the surface. Excalidraw stays in its own chunk until the
// first canvas page opens (D-05).
import { ActionIcon, Loader, Text, Tooltip } from "@mantine/core";
import { History } from "lucide-react";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { ViewActions } from "../../ui/ViewActions";
import { VersionHistory } from "../history/VersionHistory";
import { PageTags } from "../tags/PageTags";
import { TagButton } from "../tags/TagPicker";
import { FavoriteButton } from "../workspace/FavoriteButton";
import { PageTitle } from "../workspace/PageTitle";
import type { PageRecord } from "../workspace/tree";
import { usePageDocument } from "../workspace/usePageDocument";
import { useProtection } from "../workspace/useProtection";
import classes from "./canvas.module.css";
import { restoringCanvas } from "./canvasDoc";

function loadExcalidrawPart<T>(load: () => Promise<T>): Promise<T> {
  // Excalidraw reads this when it loads its fonts: they come from the app, never from a CDN.
  (window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH =
    "/excalidraw-assets/";
  return load();
}

const CanvasSurface = lazy(() =>
  loadExcalidrawPart(() =>
    import("./CanvasSurface").then((module) => ({ default: module.CanvasSurface })),
  ),
);
const CanvasPreview = lazy(() =>
  loadExcalidrawPart(() =>
    import("./CanvasPreview").then((module) => ({ default: module.CanvasPreview })),
  ),
);

interface Props {
  page: PageRecord;
  /** The visible page; hidden pages stay mounted to keep their undo history (BH-UR-06). */
  active: boolean;
  /** A band below the title, from the caller (the one of a template, D-108). */
  banner?: ReactNode;
}

export function CanvasView({ page, active, banner = null }: Props) {
  const { t } = useI18n();
  const state = usePageDocument(page.id, active);
  const [historyOpen, setHistoryOpen] = useState(false);
  const protection = useProtection(page, active);

  const loader = <Loader size="sm" aria-label={t("editor.loading")} />;
  return (
    <div className={classes.page}>
      {/* In a row of its own: the title must not share the page's height with the surface. */}
      <div>
        <PageTitle page={page} readOnly={protection.locked} />
        <PageTags pageId={page.id} />
      </div>
      <ViewActions active={active}>
        {protection.badge}
        <FavoriteButton pageId={page.id} />
        <TagButton pageId={page.id} />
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
      </ViewActions>
      {banner}
      {state.kind === "ready" && (
        <VersionHistory
          pageId={page.id}
          doc={state.doc}
          opened={historyOpen}
          onClose={() => setHistoryOpen(false)}
          prepareRestore={restoringCanvas}
          locked={protection.locked}
          renderPreview={(versionState) => (
            <div className={classes.preview}>
              <Suspense fallback={loader}>
                <CanvasPreview state={versionState} />
              </Suspense>
            </div>
          )}
        />
      )}
      <section className={classes.surface} aria-label={t("canvas.label")}>
        {state.kind === "loading" && loader}
        {state.kind === "error" && (
          <Text c="var(--bw-danger)" role="alert">
            {t("editor.loadError", { message: state.message })}
          </Text>
        )}
        {state.kind === "ready" && (
          <Suspense fallback={loader}>
            <CanvasSurface
              key={page.id}
              doc={state.doc}
              pageId={page.id}
              active={active}
              locked={protection.locked}
            />
          </Suspense>
        )}
      </section>
    </div>
  );
}
