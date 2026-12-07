// Menu of the block handle (ED-28): our turn-into, duplicate and delete actions plus the library's
// colors and table items. Copying a link to the block follows with block links (M3-5).
import { SideMenuExtension } from "@blocknote/core/extensions";
import {
  BlockColorsItem,
  blockTypeSelectItems,
  DragHandleMenu,
  TableColumnHeaderItem,
  TableRowHeaderItem,
  useBlockNoteEditor,
  useComponentsContext,
  useDictionary,
  useExtensionState,
  usePortalElement,
} from "@blocknote/react";
import { type ReactNode, useContext } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { deleteBlocks, duplicateBlocks, turnInto } from "./blockActions";
import { CALLOUT_SYMBOLS } from "./CalloutBlock";
import { EditorActionsContext } from "./editorActions";
import type { schema } from "./schema";
import { canSplitAt } from "./splitPage";

type Editor = typeof schema.BlockNoteEditor;
type Block = typeof schema.Block;

/** The editor and the block whose handle opened the menu; no block while the menu is closing. */
function useHandleTarget() {
  const editor = useBlockNoteEditor() as Editor;
  const block = useExtensionState(SideMenuExtension, {
    editor,
    selector: (state) => state?.block,
  }) as Block | undefined;
  return { editor, block };
}

function ActionItem(props: {
  action: (editor: Editor, block: Block) => void;
  children: ReactNode;
}) {
  const Components = useComponentsContext();
  const { editor, block } = useHandleTarget();
  if (!Components || !block) return null;
  return (
    <Components.Generic.Menu.Item
      className="bn-menu-item"
      onClick={() => props.action(editor, block)}
    >
      {props.children}
    </Components.Generic.Menu.Item>
  );
}

/** What a block can turn into: the library's text types, then the notice box (ED-09). */
function turnIntoItems(editor: Editor, calloutName: string) {
  return [
    ...blockTypeSelectItems(editor),
    { name: calloutName, type: "callout", props: undefined, icon: CALLOUT_SYMBOLS.note },
  ];
}

function TurnIntoItem() {
  const { t } = useI18n();
  const Components = useComponentsContext();
  const { editor, block } = useHandleTarget();
  const portalElement = usePortalElement();
  if (!Components || !block) return null;
  // Tables, dividers and other blocks without inline text cannot change into a text block.
  if (editor.schema.blockSchema[block.type]?.content !== "inline") return null;
  return (
    <Components.Generic.Menu.Root position="right" sub portalElement={portalElement}>
      <Components.Generic.Menu.Trigger sub>
        <Components.Generic.Menu.Item className="bn-menu-item" subTrigger>
          {t("editor.turnInto")}
        </Components.Generic.Menu.Item>
      </Components.Generic.Menu.Trigger>
      <Components.Generic.Menu.Dropdown sub className="bn-menu-dropdown">
        {turnIntoItems(editor, t("callout.menuTitle")).map((item) => {
          const Icon = item.icon;
          return (
            <Components.Generic.Menu.Item
              key={item.name}
              className="bn-menu-item"
              icon={<Icon size={16} />}
              onClick={() => turnInto(editor, block, item.type, item.props)}
            >
              {item.name}
            </Components.Generic.Menu.Item>
          );
        })}
      </Components.Generic.Menu.Dropdown>
    </Components.Generic.Menu.Root>
  );
}

function SplitPageItem() {
  const { t } = useI18n();
  const Components = useComponentsContext();
  const { editor, block } = useHandleTarget();
  const actions = useContext(EditorActionsContext);
  if (!Components || !block || !actions || !canSplitAt(editor, block)) return null;
  return (
    <Components.Generic.Menu.Item
      className="bn-menu-item"
      onClick={() => actions.splitPageAt(block)}
    >
      {t("editor.splitPage")}
    </Components.Generic.Menu.Item>
  );
}

function MarkersItem() {
  const { t } = useI18n();
  const Components = useComponentsContext();
  const { block } = useHandleTarget();
  const actions = useContext(EditorActionsContext);
  if (!Components || !block || !actions) return null;
  return (
    <Components.Generic.Menu.Item
      className="bn-menu-item"
      onClick={() => actions.openMarkers(block)}
    >
      {t("markers.blockMenu")}
    </Components.Generic.Menu.Item>
  );
}

function CopyLinkItem() {
  const { t } = useI18n();
  const Components = useComponentsContext();
  const { block } = useHandleTarget();
  const actions = useContext(EditorActionsContext);
  if (!Components || !block || !actions?.copyBlockLink) return null;
  const copy = actions.copyBlockLink;
  return (
    <Components.Generic.Menu.Item className="bn-menu-item" onClick={() => copy(block)}>
      {t("links.copyBlock")}
    </Components.Generic.Menu.Item>
  );
}

export function BlockHandleMenu() {
  const { t } = useI18n();
  const dict = useDictionary();
  return (
    <DragHandleMenu>
      <TurnIntoItem />
      <MarkersItem />
      <CopyLinkItem />
      <ActionItem action={duplicateBlocks}>{t("editor.duplicateBlock")}</ActionItem>
      <ActionItem action={deleteBlocks}>{dict.drag_handle.delete_menuitem}</ActionItem>
      <BlockColorsItem>{dict.drag_handle.colors_menuitem}</BlockColorsItem>
      <TableRowHeaderItem>{dict.drag_handle.header_row_menuitem}</TableRowHeaderItem>
      <TableColumnHeaderItem>{dict.drag_handle.header_column_menuitem}</TableColumnHeaderItem>
      <SplitPageItem />
    </DragHandleMenu>
  );
}
