// Choosing paragraph markers (M14-6, D-99): Cmd/Ctrl+J at the cursor, or "Markierung …" in the block
// menu. The digits 1–9 switch the first nine markers on or off, as do clicks; each change is a step of
// the page's undo. The base set is created the first time the menu opens.
import { Menu } from "@mantine/core";
import { Check, Settings2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { ySyncPluginKey, yUndoPluginKey } from "y-prosemirror";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import { MarkerIcon } from "../markers/MarkerIcon";
import { BASE_MARKERS, blockMarkers, ensureBaseMarkers, toggleMarker } from "../markers/markers";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./markers.module.css";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;

export interface MarkerRequest {
  blockIds: string[];
  /** Where the menu opens, in window coordinates. */
  x: number;
  y: number;
}

const BASE_NAME_KEYS = {
  todo: "markers.base.todo",
  important: "markers.base.important",
  question: "markers.base.question",
  idea: "markers.base.idea",
  remember: "markers.base.remember",
  later: "markers.base.later",
  critical: "markers.base.critical",
  quote: "markers.base.quote",
} as const;

interface Props {
  editor: Editor;
  doc: Y.Doc;
  request: MarkerRequest | null;
  onClose: () => void;
  onManage: () => void;
}

export function MarkerMenu({ editor, doc, request, onClose, onManage }: Props) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const defs = workspace.markerDefs;
  const missingBase = defs.length === 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the menu opens.
  useEffect(() => {
    if (!request || !missingBase) return;
    const names = Object.fromEntries(
      BASE_MARKERS.map((base) => [
        base.id,
        t(BASE_NAME_KEYS[base.id as keyof typeof BASE_NAME_KEYS]),
      ]),
    );
    workspace.changeMarkers((workspaceDoc) => ensureBaseMarkers(workspaceDoc, names));
  }, [request]);

  const toggle = (markerId: string) => {
    if (!request) return;
    // A step of its own in the page's undo, tracked like the editor's own changes (D-99).
    const undo = yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager;
    undo?.stopCapturing();
    toggleMarker(doc, request.blockIds, markerId, ySyncPluginKey);
    undo?.stopCapturing();
    onClose();
    editor.focus();
  };
  // Set while rendering: whatever the menu shows, the keys below already know.
  const latest = useRef({ defs, toggle });
  latest.current = { defs, toggle };

  // The digits work from the moment the menu is open – also while the focus is still on its way from
  // the text to the menu, so a quick "Cmd+J, 2" never types the 2 into the paragraph.
  useEffect(() => {
    if (!request) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      const digit = Number(event.key);
      const def =
        Number.isInteger(digit) && digit >= 1 ? latest.current.defs[digit - 1] : undefined;
      if (!def) return;
      event.preventDefault();
      event.stopPropagation();
      latest.current.toggle(def.id);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [request]);

  if (!request) return null;
  const assigned = blockMarkers(doc);
  const isOn = (markerId: string) =>
    request.blockIds.every((id) => assigned.get(id)?.some((one) => one.markerId === markerId));

  return (
    <Menu
      opened
      onChange={(opened) => {
        if (!opened) {
          onClose();
          editor.focus();
        }
      }}
      position="bottom-start"
      withinPortal
      trapFocus
    >
      <Menu.Target>
        <div
          className={classes.menuAnchor}
          style={{ left: request.x, top: request.y }}
          aria-hidden
        />
      </Menu.Target>
      <Menu.Dropdown aria-label={t("markers.menuTitle")}>
        <Menu.Label>{t("markers.menuTitle")}</Menu.Label>
        {defs.map((def, index) => (
          <Menu.Item
            key={def.id}
            // The menu's items are always "menuitem"s, so the state is part of the name.
            aria-label={isOn(def.id) ? t("markers.isSet", { name: def.name }) : def.name}
            aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
            leftSection={<MarkerIcon symbol={def.symbol} checkable={def.checkable} />}
            rightSection={
              <span className={classes.menuKeys}>
                {isOn(def.id) && <Check size={14} aria-hidden />}
                {index < 9 && <kbd>{index + 1}</kbd>}
              </span>
            }
            onClick={() => toggle(def.id)}
          >
            {def.name}
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Item leftSection={<Settings2 size={14} />} onClick={onManage}>
          {t("markers.manage")}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
