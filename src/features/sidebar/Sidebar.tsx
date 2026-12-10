// The sidebar (D-127, D-131, docs/DESIGN.md §5): the workspace at the top, the start page and the
// entries one arranges oneself (SidebarNav: places, making pages, tools, what is coming up, the
// favorites), the page tree (NAV-01, NAV-02, NAV-11, NAV-13, KB-01; BH-BIG-12 via virtualization),
// trash and settings at the bottom. Lists that also stand elsewhere – the pages used last – are not
// repeated here.
import { ActionIcon, Text, Tooltip } from "@mantine/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Archive, LayoutGrid, LayoutTemplate, Settings, Trash2 } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import { hotkeys } from "../../ui/shortcutBindings";
import { treeRowHeightPx } from "../../ui/tokens";
import { useShortcutLabel } from "../../ui/useShortcutText";
import { useWindowShortcuts } from "../../ui/useWindowShortcuts";
import { openArchive } from "../archive/archiveRequest";
import { TrashDialog } from "../history/TrashDialog";
import { useDataActions } from "../settings/dataActions";
import { onOpenSettings, type SettingsTab } from "../settings/openSettings";
import { SettingsDialog } from "../settings/SettingsDialog";
import { WorkspaceSwitcher } from "../settings/WorkspaceSwitcher";
import { useTodayNote } from "../templates/dailyNote";
import { TemplatePicker } from "../templates/TemplatePicker";
import { canBeTemplate, saveAsTemplate } from "../templates/templateActions";
import { AREA_COLORS, type Area, areaOf, useHiddenAreas } from "../workspace/areas";
import type { PageKind, PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { AreaDialog } from "./AreaDialog";
import { type DropZone, dropTarget } from "./dropTarget";
import { flattenVisible } from "./flatten";
import classes from "./Sidebar.module.css";
import { SidebarNav, SidebarSearch } from "./SidebarNav";
import { SidebarSection } from "./SidebarSection";
import { onSidebarCommand, type SidebarCommand } from "./sidebarCommands";
import { setSidebarHidden } from "./sidebarLayout";
import { TreeRow } from "./TreeRow";

const EXPANDED_KEY = "ui.sidebar.expanded";

// Expanded pages are a per-device view preference; storage may be unavailable.
function loadExpanded(): Set<string> {
  try {
    const stored = JSON.parse(globalThis.localStorage?.getItem(EXPANDED_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function saveExpanded(expanded: Set<string>): void {
  try {
    globalThis.localStorage?.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
  } catch {
    // Not critical: the tree simply opens collapsed next time.
  }
}

export function Sidebar() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [expanded, setExpanded] = useState<Set<string>>(loadExpanded);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ index: number; zone: DropZone } | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const data = useDataActions();
  const withKeys = useShortcutLabel();
  // The tab the settings are open at; null while they are closed.
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  // Cmd/Ctrl+, opens the settings, as on every desktop system; also while typing.
  useWindowShortcuts(hotkeys("settings", () => setSettingsTab("appearance")));
  useEffect(() => onOpenSettings(setSettingsTab), []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hiddenAreas, setHiddenAreas] = useHiddenAreas();
  const [showHidden, setShowHidden] = useState(false);
  const [areaEditing, setAreaEditing] = useState<{
    id: string | null;
    name: string;
    area: Area;
  } | null>(null);

  // Areas hidden on this device leave the tree, unless they are shown for the moment (M20-1).
  const isHiddenArea = (node: (typeof workspace.roots)[number]) =>
    areaOf(node.page) !== null && hiddenAreas.includes(node.page.id);
  const hiddenCount = workspace.roots.filter(isHiddenArea).length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: isHiddenArea depends on hiddenAreas only.
  const rows = useMemo(
    () =>
      flattenVisible(
        showHidden ? workspace.roots : workspace.roots.filter((node) => !isHiddenArea(node)),
        expanded,
      ),
    [workspace.roots, expanded, hiddenAreas, showHidden],
  );
  /** A new area takes the next color in turn. */
  const nextArea = (): Area => {
    const areas = workspace.roots.filter((node) => areaOf(node.page) !== null).length;
    return { color: AREA_COLORS[areas % AREA_COLORS.length] ?? "green", symbol: "folder" };
  };
  const saveArea = (id: string | null, name: string, area: Area) => {
    setAreaEditing(null);
    if (id === null) {
      void workspace.createPage(null, { title: name, area });
      return;
    }
    if (workspace.pages.get(id)?.title !== name) workspace.rename(id, name);
    workspace.setArea(id, area);
  };
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => treeRowHeightPx,
    overscan: 12,
  });

  useEffect(() => saveExpanded(expanded), [expanded]);

  const setOpen = (id: string, open: boolean) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  // A page created here that is still being named; Enter then continues in its text (BH-FOC-01).
  const namingNewPage = useRef<string | null>(null);

  const create = async (parentId: string | null, kind: PageKind = "flow") => {
    // A new page is named in the tree, so the tree has to be on screen.
    setSidebarHidden(false);
    const id = await workspace.createPage(parentId, { kind });
    if (parentId) setOpen(parentId, true);
    namingNewPage.current = id;
    setRenamingId(id);
  };

  // Where a page from a template goes while the picker is open (D-108).
  const [picking, setPicking] = useState<{ parentId: string | null } | null>(null);
  const saveTemplate = (page: PageRecord) =>
    saveAsTemplate(workspace, page).then(
      () => showNotice(t("templates.saved", { name: page.title || t("sidebar.untitled") })),
      (error: unknown) => showNotice(t("templates.saveFailed", { message: String(error) })),
    );

  // Today's note (TPL-05, KB-29), shown in the tree with every page above it opened.
  const openToday = useTodayNote();
  const today = () =>
    void openToday().then((note) => {
      const seen = new Set<string>();
      for (let id = note?.parentId ?? null; id !== null && !seen.has(id); ) {
        seen.add(id);
        setOpen(id, true);
        id = workspace.pages.get(id)?.parentId ?? null;
      }
    });

  // What the command palette and the start page ask for (sidebarCommands.ts). The listener is set
  // once; it calls the handler of the latest render, whose `create` sees the loaded workspace.
  const runCommand = (command: SidebarCommand) => {
    if (command === "newPage") void create(null);
    else if (command === "newCollection") void create(null, "database");
    else if (command === "newCanvas") void create(null, "canvas");
    else if (command === "newFromTemplate") setPicking({ parentId: null });
    else if (command === "newArea") setAreaEditing({ id: null, name: "", area: nextArea() });
    else if (command === "todayNote") today();
    else if (command === "trash") setTrashOpen(true);
  };
  const runCommandRef = useRef(runCommand);
  runCommandRef.current = runCommand;
  useEffect(() => onSidebarCommand((command) => runCommandRef.current(command)), []);

  // KB-01 and KB-29 work everywhere, also while typing in the editor or a text field.
  useWindowShortcuts([...hotkeys("newPage", () => void create(null)), ...hotkeys("today", today)]);
  // Pins or unpins the open page (NAV-06), like a bookmark.
  useWindowShortcuts(
    hotkeys("favorite", () => {
      const id = workspace.selectedId;
      if (!id || !workspace.treeIds.has(id)) return;
      const pinned = workspace.favorites.some((page) => page.id === id);
      workspace.setFavorite(id, !pinned);
    }),
  );

  const focusRow = (index: number) => {
    const clamped = Math.max(0, Math.min(index, rows.length - 1));
    setFocusedIndex(clamped);
    virtualizer.scrollToIndex(clamped);
    requestAnimationFrame(() =>
      scrollRef.current?.querySelector<HTMLElement>(`[data-index="${clamped}"]`)?.focus(),
    );
  };

  const endDrag = () => {
    setDraggedId(null);
    setDropHint(null);
  };

  const drop = (index: number, zone: DropZone) => {
    if (!draggedId) return;
    const target = dropTarget(rows, draggedId, index, zone);
    if (target) {
      workspace.move(draggedId, target.parentId, target.index);
      if (target.parentId) setOpen(target.parentId, true);
    }
    endDrag();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (renamingId) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) workspace.redo();
      else workspace.undo();
      return;
    }
    const row = rows[focusedIndex];
    if (!row) return;
    const id = row.node.page.id;
    const handled = () => event.preventDefault();
    switch (event.key) {
      case "ArrowDown":
        handled();
        focusRow(focusedIndex + 1);
        break;
      case "ArrowUp":
        handled();
        focusRow(focusedIndex - 1);
        break;
      case "ArrowRight":
        handled();
        if (row.hasChildren && !row.expanded) setOpen(id, true);
        else if (row.expanded) focusRow(focusedIndex + 1);
        break;
      case "ArrowLeft":
        handled();
        if (row.expanded) setOpen(id, false);
        else if (row.parentId)
          focusRow(rows.findIndex((other) => other.node.page.id === row.parentId));
        break;
      case "Enter":
        handled();
        workspace.select(id);
        break;
      case "F2":
        handled();
        // A protected page keeps its title (ED-40).
        if (!row.node.page.readOnly) setRenamingId(id);
        break;
    }
  };

  return (
    <>
      <div className={classes.header}>
        <WorkspaceSwitcher />
      </div>
      <SidebarSearch />
      <div className={classes.scroller}>
        <SidebarNav onTodayNote={today} onCreate={(kind) => void create(null, kind)} />
        {workspace.status.kind === "loading" && (
          <Text size="sm" c="var(--bw-text-muted)">
            {t("workspace.loading")}
          </Text>
        )}
        {workspace.status.kind === "error" && (
          <Text size="sm" c="var(--bw-danger)">
            {t("workspace.loadError", { message: workspace.status.message })}
          </Text>
        )}
        <SidebarSection
          id="pages"
          title={t("sidebar.pages")}
          grow
          action={
            // Making from a template or a new area; they show with the pointer over the section or the
            // focus in it. New pages, collections and canvases are entries above (SidebarNav).
            <div className={classes.sectionActions}>
              {(
                [
                  ["templates.newPage", LayoutTemplate, () => setPicking({ parentId: null })],
                  [
                    "area.new",
                    LayoutGrid,
                    () => setAreaEditing({ id: null, name: "", area: nextArea() }),
                  ],
                ] as const
              ).map(([label, Icon, run]) => (
                <Tooltip key={label} label={t(label)}>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    aria-label={t(label)}
                    onClick={run}
                  >
                    <Icon size={14} />
                  </ActionIcon>
                </Tooltip>
              ))}
            </div>
          }
        >
          {workspace.status.kind === "ready" && rows.length === 0 && (
            <Text size="sm" c="var(--bw-text-muted)" className={classes.empty}>
              {workspace.archived.length > 0 && workspace.roots.length === 0
                ? t("sidebar.allArchived")
                : t("sidebar.empty")}
            </Text>
          )}
          <div
            ref={scrollRef}
            className={classes.tree}
            role="tree"
            aria-label={t("sidebar.tree")}
            onKeyDown={onKeyDown}
          >
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((item) => {
                const row = rows[item.index];
                if (!row) return null;
                return (
                  <div
                    key={row.node.page.id}
                    style={{
                      position: "absolute",
                      top: item.start,
                      left: 0,
                      right: 0,
                      height: item.size,
                    }}
                  >
                    <TreeRow
                      row={row}
                      index={item.index}
                      focused={item.index === focusedIndex}
                      renaming={renamingId === row.node.page.id}
                      onExportMarkdown={() => void data.exportMarkdown(row.node.page.id)}
                      onExportHtml={() => void data.exportHtml(row.node.page.id)}
                      onFocus={() => setFocusedIndex(item.index)}
                      onToggle={() => setOpen(row.node.page.id, !row.expanded)}
                      onRename={(title, confirmed) => {
                        const id = row.node.page.id;
                        workspace.rename(id, title);
                        setRenamingId(null);
                        if (confirmed && namingNewPage.current === id)
                          workspace.requestEditorFocus(id);
                        namingNewPage.current = null;
                      }}
                      onCancelRename={() => {
                        setRenamingId(null);
                        namingNewPage.current = null;
                      }}
                      onStartRename={() => {
                        if (!row.node.page.readOnly) setRenamingId(row.node.page.id);
                      }}
                      onAddSubpage={() => void create(row.node.page.id)}
                      onAddFromTemplate={() => setPicking({ parentId: row.node.page.id })}
                      onSaveAsTemplate={
                        canBeTemplate(row.node.page) ? () => void saveTemplate(row.node.page) : null
                      }
                      dropZone={dropHint?.index === item.index ? dropHint.zone : null}
                      onDragStart={() => setDraggedId(row.node.page.id)}
                      onDragEnd={endDrag}
                      onDragOverZone={(zone) => {
                        const allowed =
                          draggedId !== null &&
                          dropTarget(rows, draggedId, item.index, zone) !== null;
                        setDropHint(allowed ? { index: item.index, zone } : null);
                        return allowed;
                      }}
                      onDropZone={(zone) => drop(item.index, zone)}
                      hidden={hiddenAreas.includes(row.node.page.id)}
                      onHide={(hide) =>
                        setHiddenAreas(
                          hide
                            ? [...hiddenAreas, row.node.page.id]
                            : hiddenAreas.filter((id) => id !== row.node.page.id),
                        )
                      }
                      onEditArea={() => {
                        const page = row.node.page;
                        setAreaEditing({
                          id: page.id,
                          name: page.title,
                          area: areaOf(page) ?? nextArea(),
                        });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          {hiddenCount > 0 && (
            <button
              type="button"
              className={classes.hiddenAreas}
              aria-pressed={showHidden}
              onClick={() => setShowHidden(!showHidden)}
            >
              {showHidden ? t("area.hideHidden") : t("area.showHidden", { count: hiddenCount })}
            </button>
          )}
        </SidebarSection>
      </div>
      <AreaDialog editing={areaEditing} onClose={() => setAreaEditing(null)} onSave={saveArea} />
      <div className={classes.footer}>
        <div className={classes.footerRows}>
          {/* Only once there is something in it: the archive is rarely needed (NAV-27). */}
          {workspace.archived.length > 0 && (
            <button type="button" className={classes.navRow} onClick={openArchive}>
              <Archive size={16} aria-hidden />
              <span className={classes.navLabel}>
                {t("archive.open", { count: workspace.archived.length })}
              </span>
            </button>
          )}
          <button type="button" className={classes.navRow} onClick={() => setTrashOpen(true)}>
            <Trash2 size={16} aria-hidden />
            <span className={classes.navLabel}>
              {t("trash.open", { count: workspace.trash.length })}
            </span>
          </button>
        </div>
        <Tooltip label={withKeys(t("settings.open"), "settings")}>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={t("settings.open")}
            onClick={() => setSettingsTab("appearance")}
          >
            <Settings size={16} />
          </ActionIcon>
        </Tooltip>
      </div>
      {data.dialog}
      <SettingsDialog
        opened={settingsTab !== null}
        tab={settingsTab ?? "appearance"}
        onClose={() => setSettingsTab(null)}
      />
      <TrashDialog opened={trashOpen} onClose={() => setTrashOpen(false)} />
      <TemplatePicker
        target={picking}
        onClose={() => setPicking(null)}
        onCreated={(_id, parentId) => {
          if (parentId) setOpen(parentId, true);
        }}
      />
    </>
  );
}
