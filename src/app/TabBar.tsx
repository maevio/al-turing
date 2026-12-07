// Tabs above the page (M21-1, NAV-18, KB-25): with two or more tabs they show as a row of their own
// above the bar with the path; each has its own back/forward history. Cmd/Ctrl+T opens a new tab with
// the command palette, Cmd/Ctrl+W closes the tab, Ctrl+Tab and Ctrl+Shift+Tab switch; a tab can be
// dragged to another place, and a middle click closes it.
import { ActionIcon, Tooltip } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import { Plus, X } from "lucide-react";
import { type DragEvent, useState } from "react";
import { openCommandPalette } from "../features/search/CommandPalette";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import { hotkeys, mainShortcut } from "../ui/shortcutCatalog";
import { useShortcutText } from "../ui/useShortcutText";
import classes from "./Layout.module.css";
import { useViewName } from "./useViewName";

const TAB_TYPE = "application/x-notiz-tab";

/** Opens a new tab and asks what to show in it. */
export function openNewTab(workspace: { openInNewTab: (id: string | null) => void }): void {
  workspace.openInNewTab(null);
  openCommandPalette();
}

export function TabBar() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [dragged, setDragged] = useState<string | null>(null);
  const keyText = useShortcutText();
  const newTab = () => openNewTab(workspace);
  // The keys work with a single tab too, when the row itself is not shown.
  useHotkeys(
    [
      ...hotkeys("newTab", newTab),
      ...hotkeys("closeTab", () => workspace.closeTab(workspace.activeTabId)),
      ...hotkeys("nextTab", () => workspace.cycleTab(1)),
      ...hotkeys("previousTab", () => workspace.cycleTab(-1)),
    ],
    [],
    true,
  );
  const label = useViewName(workspace.tabs.map((tab) => tab.pageId));
  if (workspace.tabs.length < 2) return null;

  const dropOn = (event: DragEvent<HTMLElement>, index: number) => {
    event.preventDefault();
    if (dragged) workspace.moveTab(dragged, index);
    setDragged(null);
  };

  return (
    <div className={classes.tabRow}>
      <div role="tablist" aria-label={t("tabs.label")} className={classes.tabs}>
        {workspace.tabs.map((tab, index) => {
          const name = label(tab.pageId);
          const active = tab.id === workspace.activeTabId;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: dragging only reorders; the buttons and keys do everything else.
            <div
              key={tab.id}
              className={classes.tab}
              data-active={active || undefined}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(TAB_TYPE, tab.id);
                event.dataTransfer.effectAllowed = "move";
                setDragged(tab.id);
              }}
              onDragEnd={() => setDragged(null)}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes(TAB_TYPE)) event.preventDefault();
              }}
              onDrop={(event) => dropOn(event, index)}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className={classes.tabButton}
                title={name}
                onClick={() => workspace.selectTab(tab.id)}
                onAuxClick={(event) => {
                  if (event.button === 1) workspace.closeTab(tab.id);
                }}
              >
                {name}
              </button>
              <button
                type="button"
                className={classes.tabClose}
                aria-label={t("tabs.close", { name })}
                onClick={() => workspace.closeTab(tab.id)}
              >
                <X size={12} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
      <Tooltip label={`${t("tabs.new")} (${keyText(mainShortcut("newTab"))})`}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("tabs.new")}
          onClick={newTab}
        >
          <Plus size={14} />
        </ActionIcon>
      </Tooltip>
    </div>
  );
}
