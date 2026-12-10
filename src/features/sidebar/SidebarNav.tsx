// The top of the sidebar (D-127, D-131): the search field that opens the command palette (it stays in
// sight while the rest scrolls), the start page, and below it the entries one arranges oneself – the
// daily places (today's note TPL-05, calendar M19-2, markers M14-7), the things one makes, the tools
// (mail M26, password manager M23, internally "enigma", calculator M24) and the lists "Anstehend",
// favorites and saved searches (D-148). An entry is dragged to another place or moved with Alt+arrow
// up/down; its context menu moves or hides it, and the settings list all of them (sidebarItems.ts).
import { Menu } from "@mantine/core";
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  EyeOff,
  Highlighter,
  House,
  KeyRound,
  Mail,
  NotebookPen,
  PenLine,
  Search,
  SlidersHorizontal,
  SquarePen,
  Table2,
  Tag,
} from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
  useState,
} from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import { mainShortcut } from "../../ui/shortcutBindings";
import type { Shortcut } from "../../ui/shortcuts";
import { useShortcutText } from "../../ui/useShortcutText";
import { openCommandPalette } from "../search/CommandPalette";
import { dayKey } from "../templates/dailyNote";
import type { PageKind } from "../workspace/tree";
import {
  CALCULATOR_VIEW,
  CALENDAR_VIEW,
  ENIGMA_VIEW,
  HOME_VIEW,
  MAIL_VIEW,
  MARKERS_VIEW,
  TAGS_VIEW,
} from "../workspace/views";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { Favorites } from "./Favorites";
import { SavedSearches } from "./SavedSearches";
import classes from "./Sidebar.module.css";
import { revealSidebarItemsSetting } from "./SidebarItemsSetting";
import { SidebarSection } from "./SidebarSection";
import {
  groupOf,
  ITEM_LABELS,
  moveItem,
  type SidebarItemId,
  shiftItem,
  updateSidebarItems,
  useSidebarItems,
  visibleItems,
  withHidden,
} from "./sidebarItems";
import { UpcomingSection } from "./UpcomingSection";

/** Its own drag type: neither the page tree nor the favorites take an entry, and the other way round. */
const DRAG_TYPE = "application/x-notiz-sidebar-item";

type HandleProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function SidebarSearch() {
  const { t } = useI18n();
  const keys = useShortcutText()(mainShortcut("palette"));
  return (
    <div className={classes.searchBar}>
      <button type="button" className={classes.search} onClick={openCommandPalette}>
        <Search size={15} aria-hidden />
        <span className={classes.navLabel}>{t("sidebar.search")}</span>
        {keys && (
          <kbd className={classes.kbd} aria-hidden>
            {keys}
          </kbd>
        )}
      </button>
    </div>
  );
}

interface Props {
  onTodayNote: () => void;
  onCreate: (kind: PageKind) => void;
}

/** Room before an entry: none inside a block, a little between blocks, more around a list. */
function gapBefore(
  previous: SidebarItemId | null,
  id: SidebarItemId,
): "small" | "large" | undefined {
  const before = previous === null ? "daily" : groupOf(previous);
  if (groupOf(id) === "lists" || (previous !== null && before === "lists")) return "large";
  return before === groupOf(id) ? undefined : "small";
}

export function SidebarNav({ onTodayNote, onCreate }: Props) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const items = useSidebarItems();
  const [dragged, setDragged] = useState<SidebarItemId | null>(null);
  const [drop, setDrop] = useState<{ id: SidebarItemId; before: boolean } | null>(null);
  const [menu, setMenu] = useState<{ id: SidebarItemId; x: number; y: number } | null>(null);
  const keyText = useShortcutText();
  const open = workspace.selectedId;
  const todayOpen = open !== null && workspace.pages.get(open)?.dailyNote === dayKey(new Date());
  // With nothing open, the start page shows too.
  const homeOpen = open === HOME_VIEW || open === null;
  const shown = visibleItems(items);

  const endDrag = () => {
    setDragged(null);
    setDrop(null);
  };
  const dropOf = (event: DragEvent<HTMLElement>, id: SidebarItemId) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { id, before: event.clientY - bounds.top < bounds.height / 2 };
  };
  const openMenu = (event: MouseEvent<HTMLElement>, id: SidebarItemId) => {
    event.preventDefault();
    // The context-menu key gives no pointer position: the menu then opens below the entry.
    const bounds = event.currentTarget.getBoundingClientRect();
    const fromKeys = event.clientX === 0 && event.clientY === 0;
    setMenu({
      id,
      x: fromKeys ? bounds.left + bounds.width / 2 : event.clientX,
      y: fromKeys ? bounds.bottom : event.clientY,
    });
  };
  const hide = (id: SidebarItemId) => {
    updateSidebarItems((current) => withHidden(current, id, true));
    showNotice(t("sidebarItems.hiddenNotice", { name: t(ITEM_LABELS[id]) }));
  };

  /**
   * What makes an entry movable: dragging, Alt+arrow keys and the context menu. A drop lands on the
   * row or on the heading of a list; its upper or lower half says before or after.
   */
  const handle = (id: SidebarItemId): HandleProps => ({
    draggable: true,
    "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
    onKeyDown: (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      updateSidebarItems((current) =>
        shiftItem(current, id, event.key === "ArrowUp" ? -1 : 1, true),
      );
    },
    onDragStart: (event) => {
      event.dataTransfer.setData(DRAG_TYPE, id);
      event.dataTransfer.effectAllowed = "move";
      setDragged(id);
    },
    onDragEnd: endDrag,
    onDragOver: (event) => {
      if (!dragged || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
      event.preventDefault();
      setDrop(dropOf(event, id));
    },
    onDragLeave: () => setDrop(null),
    onDrop: (event) => {
      event.preventDefault();
      const moved = dragged;
      const target = dropOf(event, id);
      endDrag();
      if (!moved || moved === id) return;
      updateSidebarItems((current) => {
        const after = current.order[current.order.indexOf(id) + 1] ?? null;
        return moveItem(current, moved, target.before ? id : after);
      });
    },
    onContextMenu: (event) => openMenu(event, id),
  });

  const row = (
    id: SidebarItemId,
    icon: ReactNode,
    run: () => void,
    options: { current?: boolean; keys?: Shortcut } = {},
  ) => (
    <button
      type="button"
      className={classes.navRow}
      aria-current={options.current ? "page" : undefined}
      onClick={run}
      {...handle(id)}
    >
      {icon}
      <span className={classes.navLabel}>{t(ITEM_LABELS[id])}</span>
      {options.keys && (
        <kbd className={classes.kbd} aria-hidden>
          {keyText(options.keys)}
        </kbd>
      )}
    </button>
  );

  const view = (id: SidebarItemId, target: string, icon: ReactNode) =>
    row(id, icon, () => workspace.select(target), { current: open === target });

  const render = (id: SidebarItemId): ReactNode => {
    switch (id) {
      case "today":
        return row(id, <NotebookPen size={16} aria-hidden />, onTodayNote, {
          current: todayOpen,
          keys: mainShortcut("today"),
        });
      case "calendar":
        // A square of the tape with today's day in it, instead of a picture of a calendar.
        return view(
          id,
          CALENDAR_VIEW,
          <span className={classes.dayCell} aria-hidden>
            {new Date().getDate()}
          </span>,
        );
      case "markers":
        return view(id, MARKERS_VIEW, <Highlighter size={16} aria-hidden />);
      case "tags":
        return view(id, TAGS_VIEW, <Tag size={16} aria-hidden />);
      case "newPage":
        return row(id, <SquarePen size={16} aria-hidden />, () => onCreate("flow"), {
          keys: mainShortcut("newPage"),
        });
      case "newCollection":
        return row(id, <Table2 size={16} aria-hidden />, () => onCreate("database"));
      case "newCanvas":
        return row(id, <PenLine size={16} aria-hidden />, () => onCreate("canvas"));
      case "mail":
        return view(id, MAIL_VIEW, <Mail size={16} aria-hidden />);
      case "enigma":
        return view(id, ENIGMA_VIEW, <KeyRound size={16} aria-hidden />);
      case "calculator":
        return view(id, CALCULATOR_VIEW, <Calculator size={16} aria-hidden />);
      case "upcoming":
        return <UpcomingSection headingProps={handle(id)} />;
      case "favorites":
        return workspace.favorites.length > 0 ? (
          <SidebarSection
            id="favorites"
            title={t("sidebar.favorites")}
            count={workspace.favorites.length}
            headingProps={handle(id)}
          >
            <Favorites />
          </SidebarSection>
        ) : null;
      case "savedSearches":
        return workspace.savedSearches.length > 0 ? (
          <SidebarSection
            id="savedSearches"
            title={t("savedSearches.title")}
            count={workspace.savedSearches.length}
            headingProps={handle(id)}
          >
            <SavedSearches />
          </SidebarSection>
        ) : null;
    }
  };

  const menuAt = menu ? shown.indexOf(menu.id) : -1;
  return (
    <div className={classes.nav}>
      <button
        type="button"
        className={classes.navRow}
        aria-current={homeOpen ? "page" : undefined}
        onClick={() => workspace.select(HOME_VIEW)}
      >
        <House size={16} aria-hidden />
        <span className={classes.navLabel}>{t("sidebar.home")}</span>
      </button>
      {shown.map((id, at) => {
        const zone =
          drop?.id === id && dragged !== id
            ? drop.before
              ? classes.dropBefore
              : classes.dropAfter
            : "";
        return (
          <div
            key={id}
            className={`${classes.item} ${zone}`}
            data-gap={gapBefore(shown[at - 1] ?? null, id)}
            data-dragging={dragged === id || undefined}
          >
            {render(id)}
          </div>
        );
      })}
      <Menu
        opened={menu !== null}
        onChange={(opened) => !opened && setMenu(null)}
        position="bottom-start"
        withinPortal
        transitionProps={{ duration: 0 }}
      >
        <Menu.Target>
          <span
            className={classes.menuAnchor}
            style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
            aria-hidden
          />
        </Menu.Target>
        <Menu.Dropdown>
          {menu && (
            <>
              <Menu.Label>{t(ITEM_LABELS[menu.id])}</Menu.Label>
              <Menu.Item
                leftSection={<ArrowUp size={14} />}
                disabled={menuAt <= 0}
                onClick={() => updateSidebarItems((c) => shiftItem(c, menu.id, -1, true))}
              >
                {t("sidebarItems.moveUp")}
              </Menu.Item>
              <Menu.Item
                leftSection={<ArrowDown size={14} />}
                disabled={menuAt < 0 || menuAt >= shown.length - 1}
                onClick={() => updateSidebarItems((c) => shiftItem(c, menu.id, 1, true))}
              >
                {t("sidebarItems.moveDown")}
              </Menu.Item>
              <Menu.Item leftSection={<EyeOff size={14} />} onClick={() => hide(menu.id)}>
                {t("sidebarItems.hide")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                leftSection={<SlidersHorizontal size={14} />}
                onClick={revealSidebarItemsSetting}
              >
                {t("sidebarItems.customize")}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
