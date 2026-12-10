// One row of the page tree (NAV-01, NAV-11, NAV-12): open, rename, drag, and its menu. A page at the
// top that is an area (M20-1) shows its tile and name in bold, and its menu changes or dissolves it.
import { ActionIcon, Menu, TextInput } from "@mantine/core";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyPlus,
  Ellipsis,
  EyeOff,
  FileCode,
  FilePlus2,
  Files,
  FileText,
  LayoutGrid,
  LayoutTemplate,
  Link2,
  Lock,
  LockOpen,
  Printer,
  Star,
  StarOff,
  TextCursor,
  Trash2,
  Undo2,
} from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { wantsNewTab } from "../../ui/shortcuts";
import { treeIndentPx, treeRowHeightPx, treeRowInsetPx } from "../../ui/tokens";
import { useArchivePage } from "../archive/useArchivePage";
import { copyLinkTo } from "../links/copyLink";
import { areaOf } from "../workspace/areas";
import { canDuplicate } from "../workspace/duplicate";
import { PageIcon } from "../workspace/PageIcon";
import { canPrint, requestPrint } from "../workspace/printRequest";
import { useDuplicatePage } from "../workspace/useDuplicatePage";
import { canProtect } from "../workspace/useProtection";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { AreaTile } from "./AreaTile";
import { type DropZone, zoneFor } from "./dropTarget";
import type { Row } from "./flatten";
import classes from "./Sidebar.module.css";

export interface TreeRowProps {
  row: Row;
  index: number;
  focused: boolean;
  renaming: boolean;
  onFocus: () => void;
  onToggle: () => void;
  onRename: (title: string, confirmed: boolean) => void;
  onCancelRename: () => void;
  onStartRename: () => void;
  onAddSubpage: () => void;
  /** Picks a template for a new subpage (D-108). */
  onAddFromTemplate: () => void;
  /** Saves a copy of the page as a template; null where the page cannot be one (a collection). */
  onSaveAsTemplate: (() => void) | null;
  onExportMarkdown: () => void;
  onExportHtml: () => void;
  dropZone: DropZone | null;
  onDragStart: () => void;
  onDragEnd: () => void;
  /** Returns whether dropping in this zone is allowed. */
  onDragOverZone: (zone: DropZone) => boolean;
  onDropZone: (zone: DropZone) => void;
  /** Opens the area dialog for this page (to make it an area or to change it). */
  onEditArea: () => void;
  /** Hidden on this device; shown dimmed while hidden areas are shown. */
  hidden: boolean;
  onHide: (hidden: boolean) => void;
}

export function TreeRow(props: TreeRowProps) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const archivePage = useArchivePage();
  const duplicate = useDuplicatePage();
  const { node } = props.row;
  const { page } = node;
  const [draft, setDraft] = useState(page.title);
  // Enter, Escape and blur can all end an edit; only the first one counts.
  const editFinished = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const selected = workspace.selectedId === page.id;
  const pinned = typeof page.favoriteKey === "string";
  const area = areaOf(page);
  const label = page.title || t("sidebar.untitled");

  useEffect(() => {
    if (props.renaming) {
      setDraft(page.title);
      editFinished.current = false;
    }
  }, [props.renaming, page.title]);

  /** `confirmed`: ended with Enter (not by leaving the field). */
  const finishEdit = (save: boolean, confirmed = false) => {
    if (editFinished.current) return;
    editFinished.current = true;
    if (save) props.onRename(draft.trim(), confirmed);
    else props.onCancelRename();
  };

  const zoneOf = (event: DragEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return zoneFor(event.clientY - bounds.top, bounds.height);
  };
  const dropClass =
    props.dropZone === "before"
      ? classes.dropBefore
      : props.dropZone === "after"
        ? classes.dropAfter
        : props.dropZone === "inside"
          ? classes.dropInside
          : "";

  return (
    <div
      className={`${classes.row} ${area ? classes.areaRow : ""} ${dropClass}`}
      data-hidden={props.hidden || undefined}
      draggable={!props.renaming}
      onDragStart={(event) => {
        event.dataTransfer.setData("application/x-notiz-page", page.id);
        event.dataTransfer.effectAllowed = "move";
        props.onDragStart();
      }}
      onDragEnd={props.onDragEnd}
      onDragOver={(event) => {
        // Only allowed targets cancel the default, which is what permits the drop.
        if (props.onDragOverZone(zoneOf(event))) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        props.onDropZone(zoneOf(event));
      }}
      role="treeitem"
      aria-label={label}
      aria-level={props.row.depth + 1}
      aria-selected={selected}
      aria-expanded={props.row.hasChildren ? props.row.expanded : undefined}
      tabIndex={props.focused ? 0 : -1}
      data-index={props.index}
      style={{
        height: treeRowHeightPx,
        paddingLeft: treeRowInsetPx + props.row.depth * treeIndentPx,
      }}
      onFocus={props.onFocus}
      onClick={(event) =>
        wantsNewTab(event) ? workspace.openInNewTab(page.id) : workspace.select(page.id)
      }
      onAuxClick={(event) => {
        // The middle button opens it in a new tab, as in a browser.
        if (event.button === 1) workspace.openInNewTab(page.id);
      }}
      onKeyDown={(event) => {
        // Space selects (ARIA tree pattern); arrows, Enter and F2 are handled by the tree.
        if (event.key === " " && !props.renaming) {
          event.preventDefault();
          workspace.select(page.id);
        }
      }}
      onDoubleClick={props.onStartRename}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
    >
      <span className={classes.chevron}>
        {props.row.hasChildren && (
          <ActionIcon
            size="xs"
            variant="transparent"
            color="currentColor"
            aria-label={props.row.expanded ? t("sidebar.collapse") : t("sidebar.expand")}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation();
              props.onToggle();
            }}
          >
            {props.row.expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </ActionIcon>
        )}
      </span>
      {area ? <AreaTile color={area.color} symbol={area.symbol} /> : <PageIcon kind={page.kind} />}
      {props.renaming ? (
        <TextInput
          size="xs"
          autoFocus
          aria-label={t("sidebar.renameLabel")}
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") finishEdit(true, true);
            if (event.key === "Escape") finishEdit(false);
          }}
          onBlur={() => finishEdit(true)}
          styles={{ root: { flex: 1 } }}
        />
      ) : (
        <span className={`${classes.title} ${page.title ? "" : classes.untitled}`}>{label}</span>
      )}
      <Menu
        opened={menuOpen}
        onChange={setMenuOpen}
        position="bottom-end"
        withinPortal
        transitionProps={{ duration: 0 }}
        // Focus must stay in the rename field that "Rename" opens; returning it to the button
        // would end the rename at once.
        returnFocus={false}
      >
        <Menu.Target>
          <ActionIcon
            className={classes.actions}
            size="xs"
            variant="transparent"
            color="currentColor"
            aria-label={t("sidebar.pageActions", { title: label })}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation();
              setMenuOpen((open) => !open);
            }}
          >
            <Ellipsis size={14} />
          </ActionIcon>
        </Menu.Target>
        {/* React passes clicks from the portal up to the row, which would open the page. */}
        <Menu.Dropdown onClick={(event) => event.stopPropagation()}>
          <Menu.Item leftSection={<FilePlus2 size={14} />} onClick={props.onAddSubpage}>
            {t("sidebar.addSubpage")}
          </Menu.Item>
          <Menu.Item leftSection={<CopyPlus size={14} />} onClick={props.onAddFromTemplate}>
            {t("templates.addSubpage")}
          </Menu.Item>
          <Menu.Item
            leftSection={<TextCursor size={14} />}
            // A protected page keeps its title (ED-40).
            disabled={page.readOnly}
            onClick={props.onStartRename}
          >
            {t("sidebar.rename")}
          </Menu.Item>
          {canDuplicate(node, false) && (
            <Menu.Item leftSection={<Copy size={14} />} onClick={() => duplicate(page, false)}>
              {t("sidebar.duplicate")}
            </Menu.Item>
          )}
          {canDuplicate(node, true) && (
            <Menu.Item leftSection={<Files size={14} />} onClick={() => duplicate(page, true)}>
              {t("sidebar.duplicateWithSubpages")}
            </Menu.Item>
          )}
          <Menu.Item leftSection={<Link2 size={14} />} onClick={() => copyLinkTo(page.id, null, t)}>
            {t("links.copy")}
          </Menu.Item>
          <Menu.Item leftSection={<FileText size={14} />} onClick={props.onExportMarkdown}>
            {t("sidebar.exportMarkdown")}
          </Menu.Item>
          <Menu.Item leftSection={<FileCode size={14} />} onClick={props.onExportHtml}>
            {t("sidebar.exportHtml")}
          </Menu.Item>
          {canPrint(page) && (
            <Menu.Item leftSection={<Printer size={14} />} onClick={() => requestPrint(page.id)}>
              {t("print.page")}
            </Menu.Item>
          )}
          {props.onSaveAsTemplate && (
            <Menu.Item leftSection={<LayoutTemplate size={14} />} onClick={props.onSaveAsTemplate}>
              {t("templates.saveAs")}
            </Menu.Item>
          )}
          <Menu.Item
            leftSection={pinned ? <StarOff size={14} /> : <Star size={14} />}
            onClick={() => workspace.setFavorite(page.id, !pinned)}
          >
            {pinned ? t("sidebar.removeFavorite") : t("sidebar.addFavorite")}
          </Menu.Item>
          {canProtect(page) && (
            <Menu.Item
              leftSection={page.readOnly ? <LockOpen size={14} /> : <Lock size={14} />}
              onClick={() => workspace.setReadOnly(page.id, !page.readOnly)}
            >
              {page.readOnly ? t("readOnly.lift") : t("readOnly.protect")}
            </Menu.Item>
          )}
          {page.parentId === null && (
            <Menu.Item leftSection={<LayoutGrid size={14} />} onClick={props.onEditArea}>
              {area ? t("area.edit") : t("area.makeArea")}
            </Menu.Item>
          )}
          {area && (
            <Menu.Item
              leftSection={<EyeOff size={14} />}
              onClick={() => props.onHide(!props.hidden)}
            >
              {props.hidden ? t("area.unhide") : t("area.hide")}
            </Menu.Item>
          )}
          {area && (
            <Menu.Item
              leftSection={<Undo2 size={14} />}
              onClick={() => workspace.setArea(page.id, null)}
            >
              {t("area.dissolve")}
            </Menu.Item>
          )}
          <Menu.Item leftSection={<Archive size={14} />} onClick={() => archivePage(page)}>
            {t("archive.page")}
          </Menu.Item>
          <Menu.Item
            leftSection={<Trash2 size={14} />}
            onClick={() => workspace.moveToTrash(page.id)}
          >
            {t("sidebar.moveToTrash")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
