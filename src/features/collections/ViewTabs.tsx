// The views of a collection as tabs (DB-25): choose one, add a table, a board, a calendar, a list or
// a gallery, rename, move and delete. Deleting is soft and can be undone like every other change on
// the page.
import { ActionIcon, Menu, TextInput } from "@mantine/core";
import { CalendarDays, ChevronDown, Columns3, LayoutGrid, List, Plus, Table2 } from "lucide-react";
import { useState } from "react";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./collections.module.css";
import {
  createView,
  deleteView,
  moveView,
  renameView,
  type ViewInfo,
  type ViewLayout,
} from "./view";

interface Props {
  doc: Y.Doc | null;
  views: ViewInfo[];
  activeId: string;
  onSelect: (id: string) => void;
}

const LAYOUT_NAMES = {
  table: "collection.view.table",
  board: "collection.view.board",
  calendar: "collection.view.calendar",
  list: "collection.view.list",
  gallery: "collection.view.gallery",
} as const;

const LAYOUT_ICONS = {
  table: Table2,
  board: Columns3,
  calendar: CalendarDays,
  list: List,
  gallery: LayoutGrid,
} as const;

/** What the menu offers to add, in this order. */
const NEW_VIEWS = [
  ["table", "collection.viewAddTable"],
  ["board", "collection.viewAddBoard"],
  ["calendar", "collection.viewAddCalendar"],
  ["list", "collection.viewAddList"],
  ["gallery", "collection.viewAddGallery"],
] as const;

function LayoutIcon({ layout }: { layout: ViewLayout }) {
  const Icon = LAYOUT_ICONS[layout];
  return <Icon size={14} />;
}

export function ViewTabs({ doc, views, activeId, onSelect }: Props) {
  const { t } = useI18n();
  const [renaming, setRenaming] = useState(false);
  const nameOf = (view: ViewInfo) => view.name ?? t(LAYOUT_NAMES[view.layout]);
  const add = (layout: ViewLayout) => {
    if (!doc) return;
    const label = t(LAYOUT_NAMES[layout]);
    const taken = views.filter((view) => nameOf(view).startsWith(label)).length;
    onSelect(createView(doc, layout, taken === 0 ? label : `${label} ${taken + 1}`));
  };
  const at = views.findIndex((view) => view.id === activeId);
  return (
    <div className={classes.viewTabs}>
      <div role="tablist" aria-label={t("collection.views")} className={classes.viewTabList}>
        {views.map((view) => {
          const active = view.id === activeId;
          if (active && renaming && doc) {
            return (
              <TextInput
                key={view.id}
                size="xs"
                aria-label={t("collection.viewName")}
                defaultValue={nameOf(view)}
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                onBlur={(event) => {
                  const name = event.currentTarget.value.trim();
                  if (name && name !== nameOf(view)) renameView(doc, view.id, name);
                  setRenaming(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
            );
          }
          return (
            <button
              key={view.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={classes.viewTab}
              onClick={() => onSelect(view.id)}
            >
              <LayoutIcon layout={view.layout} />
              {nameOf(view)}
            </button>
          );
        })}
      </div>
      {doc && (
        <Menu position="bottom-start" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" size="sm" aria-label={t("collection.viewMenu")}>
              <ChevronDown size={14} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {/* After the menu has given the focus back; it would otherwise end the renaming at once. */}
            <Menu.Item onClick={() => setTimeout(() => setRenaming(true), 50)}>
              {t("collection.viewRename")}
            </Menu.Item>
            <Menu.Item disabled={at <= 0} onClick={() => moveView(doc, activeId, -1)}>
              {t("collection.viewLeft")}
            </Menu.Item>
            <Menu.Item
              disabled={at === views.length - 1}
              onClick={() => moveView(doc, activeId, 1)}
            >
              {t("collection.viewRight")}
            </Menu.Item>
            <Menu.Item
              disabled={views.length <= 1}
              onClick={() => deleteView(doc, activeId, Date.now())}
            >
              {t("collection.viewDelete")}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )}
      {doc && (
        <Menu position="bottom-start" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" size="sm" aria-label={t("collection.viewAdd")}>
              <Plus size={14} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {NEW_VIEWS.map(([layout, label]) => (
              <Menu.Item
                key={layout}
                leftSection={<LayoutIcon layout={layout} />}
                onClick={() => add(layout)}
              >
                {t(label)}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
    </div>
  );
}
