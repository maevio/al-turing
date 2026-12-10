// The window frame (D-127, docs/DESIGN.md §4): the sidebar on the left – it can be hidden and
// dragged wider or narrower –, beside it a bar that stays in place (sidebar switch, back and forward,
// the path, the actions of the open view), the tabs when there are several, the view itself, and
// the status bar with the save state (M3-8), the version and the design (D-114).
import { ActionIcon, Tooltip } from "@mantine/core";
import { PanelLeft } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useState } from "react";
import { ImportStatus } from "../features/import/ImportStatus";
import { DeepLinkHost } from "../features/links/DeepLinkHost";
import { CommandPalette } from "../features/search/CommandPalette";
import { GlobalSearch } from "../features/search/GlobalSearch";
import { Sidebar } from "../features/sidebar/Sidebar";
import {
  setSidebarWidth,
  toggleSidebar,
  useSidebarLayout,
} from "../features/sidebar/sidebarLayout";
import { useI18n } from "../i18n/I18nProvider";
import { NoticeHost } from "../ui/NoticeHost";
import { hotkeys, mainShortcut } from "../ui/shortcutBindings";
import { sidebarWidthPx } from "../ui/tokens";
import { useShortcutText } from "../ui/useShortcutText";
import { useWindowShortcuts } from "../ui/useWindowShortcuts";
import { ViewActionsProvider, ViewActionsSlot } from "../ui/ViewActions";
import { Breadcrumb } from "./Breadcrumb";
import { HistoryButtons } from "./HistoryButtons";
import classes from "./Layout.module.css";
import { OutsideChangeBanner } from "./OutsideChangeBanner";
import { PageStack } from "./PageStack";
import { SaveProblemBanner } from "./SaveProblemBanner";
import { SaveStatusIndicator } from "./SaveStatusIndicator";
import { StartupNoticeBanner } from "./StartupNoticeBanner";
import { TabBar } from "./TabBar";
import { ThemeToggle } from "./ThemeToggle";
import { VersionBadge } from "./VersionBadge";

/** One step of the arrow keys on the sidebar's edge. */
const RESIZE_STEP_PX = 16;

export function Layout() {
  const { t } = useI18n();
  const sidebar = useSidebarLayout();
  const keyText = useShortcutText();
  const [resizing, setResizing] = useState(false);
  // Works everywhere, also while typing in the editor (like KB-01).
  useWindowShortcuts(hotkeys("sidebar", toggleSidebar));

  const dragTo = (event: PointerEvent<HTMLDivElement>) => {
    if (resizing) setSidebarWidth(event.clientX);
  };
  const onEdgeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setSidebarWidth(
      sidebar.width + (event.key === "ArrowRight" ? RESIZE_STEP_PX : -RESIZE_STEP_PX),
    );
  };
  const toggleLabel = t(sidebar.hidden ? "sidebar.show" : "sidebar.hide");
  const toggleKeys = keyText(mainShortcut("sidebar"));

  return (
    <ViewActionsProvider>
      <div
        className={classes.root}
        data-sidebar={sidebar.hidden ? "hidden" : "shown"}
        data-resizing={resizing || undefined}
        // The one value that follows the pointer; everything else about the width is in the styles.
        style={{ "--bw-sidebar-width": `${sidebar.width}px` } as CSSProperties}
      >
        {/* Hidden, the sidebar stays mounted: it owns dialogs and keys that work without it. */}
        <nav className={classes.sidebar} aria-label={t("sidebar.label")} hidden={sidebar.hidden}>
          <Sidebar />
          {/* biome-ignore lint/a11y/useSemanticElements: a draggable edge is a separator with a value (ARIA window splitter), which <hr> cannot be. */}
          <div
            className={classes.edge}
            role="separator"
            aria-orientation="vertical"
            aria-label={t("sidebar.resize")}
            aria-valuenow={sidebar.width}
            aria-valuemin={sidebarWidthPx.min}
            aria-valuemax={sidebarWidthPx.max}
            tabIndex={0}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setResizing(true);
            }}
            onPointerMove={dragTo}
            onPointerUp={() => setResizing(false)}
            onPointerCancel={() => setResizing(false)}
            onDoubleClick={() => setSidebarWidth(sidebarWidthPx.initial)}
            onKeyDown={onEdgeKey}
          />
        </nav>
        <div className={classes.main}>
          <SaveProblemBanner />
          <OutsideChangeBanner />
          <StartupNoticeBanner />
          <header className={classes.topBar}>
            <Tooltip label={toggleKeys ? `${toggleLabel} (${toggleKeys})` : toggleLabel}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={toggleLabel}
                aria-pressed={!sidebar.hidden}
                onClick={toggleSidebar}
              >
                <PanelLeft size={16} />
              </ActionIcon>
            </Tooltip>
            <HistoryButtons />
            <Breadcrumb />
            <ViewActionsSlot className={classes.actions} />
          </header>
          <TabBar />
          <main className={classes.content} aria-label={t("content.label")} data-scroll-container>
            <PageStack />
          </main>
          <footer className={classes.statusBar}>
            <div className={classes.statusStart}>
              <SaveStatusIndicator />
              <ImportStatus />
            </div>
            <div className={classes.statusEnd}>
              <VersionBadge />
              <ThemeToggle />
            </div>
          </footer>
        </div>
        <CommandPalette />
        <GlobalSearch />
        <DeepLinkHost />
        <NoticeHost />
      </div>
    </ViewActionsProvider>
  );
}
