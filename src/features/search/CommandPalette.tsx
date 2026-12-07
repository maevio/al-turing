// The command palette (D-127; NAV-09, KB-02): Cmd/Ctrl+K or Cmd/Ctrl+O. One field for getting
// anywhere: part of a title finds a page (empty input shows the pages opened recently), a word finds
// a command, and the last row hands the words on to the search through all text. Arrows and Enter
// choose; a page opens with the cursor in its text.
import { useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import {
  Calculator,
  Copy,
  CornerDownLeft,
  Files,
  House,
  Keyboard,
  KeyRound,
  Languages,
  LayoutGrid,
  LayoutTemplate,
  type LucideIcon,
  Mail,
  Moon,
  NotebookPen,
  PanelLeft,
  PenLine,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SquarePen,
  Star,
  Sun,
  Table2,
  Tags,
  TextSearch,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { DEFAULT_ZOOM, setInterfaceZoom, stepInterfaceZoom } from "../../ui/interfaceZoom";
import { PaletteDialog } from "../../ui/PaletteDialog";
import { hotkeys, mainShortcut } from "../../ui/shortcutCatalog";
import type { Shortcut } from "../../ui/shortcuts";
import { useShortcutText } from "../../ui/useShortcutText";
import { openSettings } from "../settings/openSettings";
import { runSidebarCommand } from "../sidebar/sidebarCommands";
import { toggleSidebar, useSidebarLayout } from "../sidebar/sidebarLayout";
import { canDuplicate } from "../workspace/duplicate";
import { PageIcon } from "../workspace/PageIcon";
import { useRecentPages } from "../workspace/recentPages";
import { findNode, type TreeNode } from "../workspace/tree";
import { useDuplicatePage } from "../workspace/useDuplicatePage";
import {
  CALCULATOR_VIEW,
  CALENDAR_VIEW,
  ENIGMA_VIEW,
  HOME_VIEW,
  MAIL_VIEW,
  MARKERS_VIEW,
  TEMPLATES_VIEW,
} from "../workspace/views";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { fold } from "./fold";
import { openGlobalSearch } from "./GlobalSearch";
import { Marked } from "./Marked";
import classes from "./SearchDialog.module.css";
import { prepare, rank, type SwitcherHit, type SwitcherPage } from "./switcherRanking";

const RECENT = 8;
/** Commands offered before anything is typed; typing searches all of them. */
const SUGGESTED = 5;
const COMMAND_LIMIT = 8;

interface Command {
  id: string;
  label: string;
  icon: LucideIcon;
  keys?: Shortcut;
  run: () => void;
  /** Keeps the palette open for the next choice (a new tab asks what to show in it). */
  stays?: boolean;
}

type Entry =
  | { kind: "page"; key: string; hit: SwitcherHit }
  | { kind: "command"; key: string; command: Command }
  | { kind: "text"; key: string };

function flatten(nodes: TreeNode[], path: string[] = []): SwitcherPage[] {
  return nodes.flatMap((node) => [
    { id: node.page.id, title: node.page.title, path },
    ...flatten(node.children, [...path, node.page.title]),
  ]);
}

/** Asks the palette to open, e.g. from the sidebar's search field or for a new tab (M21-1). */
const openRequests = new EventTarget();
export function openCommandPalette(): void {
  openRequests.dispatchEvent(new Event("open"));
}

/**
 * Cmd/Ctrl+K also sets a link where one writes: in the editor while text is selected (its toolbar
 * owns the key then) and on a canvas. There the key stays theirs; Cmd/Ctrl+O always opens the palette.
 */
function keyBelongsToEditing(event: globalThis.KeyboardEvent): boolean {
  if (event.defaultPrevented) return true;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(".excalidraw")) return true;
  const selection = window.getSelection();
  const inEditor = target?.closest('[contenteditable="true"]') != null;
  return inEditor && selection !== null && !selection.isCollapsed;
}

export function CommandPalette() {
  const { t, language, setLanguage } = useI18n();
  const workspace = useWorkspace();
  const sidebar = useSidebarLayout();
  const { setColorScheme } = useMantineColorScheme();
  const dark = useComputedColorScheme("light") === "dark";
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Escape returns the focus to where it was (BH-FOC-10); choosing a page moves it into the page.
  const [returnFocus, setReturnFocus] = useState(true);
  const keyText = useShortcutText();

  const show = useCallback(() => {
    // Over another dialog the two would fight for the keyboard; that dialog is dealt with first.
    // Only one that shows counts: a dialog kept mounted while closed (the password manager's entry
    // form) stays in the page, hidden.
    const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
    if ([...dialogs].some((dialog) => dialog.getClientRects().length > 0)) return;
    setQuery("");
    setActive(0);
    setReturnFocus(true);
    setOpened(true);
  }, []);
  // Works everywhere, also while typing in the editor (like KB-01).
  useHotkeys(
    hotkeys(
      "palette",
      (event) => {
        // Cmd/Ctrl+O is the palette's alone; Cmd/Ctrl+K can belong to what one is writing.
        if (event.key.toLowerCase() === "k" && keyBelongsToEditing(event)) return;
        event.preventDefault();
        show();
      },
      { preventDefault: false },
    ),
    [],
    true,
  );
  useEffect(() => {
    openRequests.addEventListener("open", show);
    return () => openRequests.removeEventListener("open", show);
  }, [show]);

  const pages = useMemo(() => flatten(workspace.roots), [workspace.roots]);
  const prepared = useMemo(() => prepare(pages), [pages]);
  // Empty input: the pages visited last, then the ones changed last (NAV-07, M14-3).
  const recent = useRecentPages(RECENT);
  const recentIds = [...new Set([...recent.visited, ...recent.edited].map((page) => page.id))];
  const recentKey = recentIds.join(",");
  const typed = query.trim();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `recentKey` stands for the recent ids.
  const hits: SwitcherHit[] = useMemo(() => {
    if (typed) return rank(prepared, query, 12);
    const byId = new Map(pages.map((page) => [page.id, page]));
    return recentIds
      .flatMap((id) => {
        const page = byId.get(id);
        return page ? [{ page, marks: [] as [number, number][] }] : [];
      })
      .slice(0, RECENT);
  }, [query, prepared, pages, recentKey]);

  const openId = workspace.selectedId;
  const openPage = openId ? workspace.pages.get(openId) : undefined;
  const pinned = typeof openPage?.favoriteKey === "string";
  // The open page as it stands in the tree (templates and records are not there).
  const openNode = useMemo(
    () => (openId ? findNode(workspace.roots, openId) : null),
    [workspace.roots, openId],
  );
  const duplicate = useDuplicatePage();
  const duplicateCommand = (withSubpages: boolean): Command[] =>
    openNode && canDuplicate(openNode, withSubpages)
      ? [
          {
            id: withSubpages ? "duplicateWithSubpages" : "duplicate",
            label: t(withSubpages ? "palette.duplicateWithSubpages" : "palette.duplicate"),
            icon: withSubpages ? Files : Copy,
            run: () => duplicate(openNode.page, withSubpages),
          },
        ]
      : [];
  const view = (id: string, label: string, icon: LucideIcon): Command => ({
    id,
    label,
    icon,
    run: () => workspace.select(id),
  });
  const commands: Command[] = [
    {
      id: "newPage",
      label: t("sidebar.newPage"),
      icon: SquarePen,
      keys: mainShortcut("newPage"),
      run: () => runSidebarCommand("newPage"),
    },
    {
      id: "today",
      label: t("daily.today"),
      icon: NotebookPen,
      keys: mainShortcut("today"),
      run: () => runSidebarCommand("todayNote"),
    },
    {
      id: "search",
      label: t("globalSearch.open"),
      icon: TextSearch,
      keys: mainShortcut("search"),
      run: () => openGlobalSearch(),
    },
    {
      id: "newCollection",
      label: t("sidebar.newCollection"),
      icon: Table2,
      run: () => runSidebarCommand("newCollection"),
    },
    {
      id: "newCanvas",
      label: t("sidebar.newCanvas"),
      icon: PenLine,
      run: () => runSidebarCommand("newCanvas"),
    },
    {
      id: "newFromTemplate",
      label: t("templates.newPage"),
      icon: LayoutTemplate,
      run: () => runSidebarCommand("newFromTemplate"),
    },
    {
      id: "newArea",
      label: t("area.new"),
      icon: LayoutGrid,
      run: () => runSidebarCommand("newArea"),
    },
    view(HOME_VIEW, t("sidebar.home"), House),
    view(CALENDAR_VIEW, t("sidebar.calendar"), LayoutGrid),
    view(MARKERS_VIEW, t("sidebar.markers"), Tags),
    view(MAIL_VIEW, t("sidebar.mail"), Mail),
    view(ENIGMA_VIEW, t("sidebar.enigma"), KeyRound),
    view(CALCULATOR_VIEW, t("sidebar.calculator"), Calculator),
    view(TEMPLATES_VIEW, t("templates.title"), LayoutTemplate),
    ...(openPage && !openPage.template && openId && workspace.visibleIds.has(openId)
      ? [
          {
            id: "favorite",
            label: t(pinned ? "sidebar.removeFavorite" : "sidebar.addFavorite"),
            icon: Star,
            keys: mainShortcut("favorite"),
            run: () => workspace.setFavorite(openId, !pinned),
          } satisfies Command,
        ]
      : []),
    ...duplicateCommand(false),
    ...duplicateCommand(true),
    {
      id: "newTab",
      label: t("tabs.new"),
      icon: Plus,
      keys: mainShortcut("newTab"),
      run: () => workspace.openInNewTab(null),
      stays: true,
    },
    {
      id: "sidebar",
      label: t(sidebar.hidden ? "sidebar.show" : "sidebar.hide"),
      icon: PanelLeft,
      keys: mainShortcut("sidebar"),
      run: toggleSidebar,
    },
    {
      id: "theme",
      label: t(dark ? "theme.toLight" : "theme.toDark"),
      icon: dark ? Sun : Moon,
      keys: mainShortcut("theme"),
      run: () => setColorScheme(dark ? "light" : "dark"),
    },
    {
      id: "zoomIn",
      label: t("palette.zoomIn"),
      icon: ZoomIn,
      keys: mainShortcut("zoomIn"),
      run: () => stepInterfaceZoom(1),
    },
    {
      id: "zoomOut",
      label: t("palette.zoomOut"),
      icon: ZoomOut,
      keys: mainShortcut("zoomOut"),
      run: () => stepInterfaceZoom(-1),
    },
    {
      id: "zoomReset",
      label: t("palette.zoomReset"),
      icon: RotateCcw,
      keys: mainShortcut("zoomReset"),
      run: () => setInterfaceZoom(DEFAULT_ZOOM),
    },
    {
      id: "language",
      label: t("palette.language"),
      icon: Languages,
      run: () => setLanguage(language === "de" ? "en" : "de"),
    },
    {
      id: "settings",
      label: t("settings.open"),
      icon: Settings,
      keys: mainShortcut("settings"),
      run: () => openSettings("appearance"),
    },
    {
      id: "shortcuts",
      label: t("palette.shortcuts"),
      icon: Keyboard,
      run: () => openSettings("shortcuts"),
    },
    {
      id: "trash",
      label: t("palette.trash"),
      icon: Trash2,
      run: () => runSidebarCommand("trash"),
    },
  ];
  const words = fold(typed).split(/\s+/).filter(Boolean);
  const matching = typed
    ? commands
        .filter((command) => {
          const label = fold(command.label);
          return words.every((word) => label.includes(word));
        })
        .slice(0, COMMAND_LIMIT)
    : commands.slice(0, SUGGESTED);

  const entries: Entry[] = [
    ...hits.map((hit): Entry => ({ kind: "page", key: `page:${hit.page.id}`, hit })),
    ...matching.map(
      (command): Entry => ({ kind: "command", key: `command:${command.id}`, command }),
    ),
    ...(typed ? [{ kind: "text", key: "text" } satisfies Entry] : []),
  ];

  const choose = (entry: Entry | undefined) => {
    if (!entry) return;
    if (entry.kind === "page") {
      setReturnFocus(false);
      setOpened(false);
      workspace.select(entry.hit.page.id);
      workspace.requestEditorFocus(entry.hit.page.id, { arriving: true });
      return;
    }
    if (entry.kind === "text") {
      setReturnFocus(false);
      setOpened(false);
      openGlobalSearch(typed);
      return;
    }
    if (entry.command.stays) {
      entry.command.run();
      setQuery("");
      setActive(0);
      return;
    }
    // The command decides where the focus goes (a dialog, a name field, a view).
    setReturnFocus(false);
    setOpened(false);
    entry.command.run();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) =>
        entries.length ? (current + step + entries.length) % entries.length : 0,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(entries[active]);
    }
  };

  const optionId = (index: number) => `switcher-option-${index}`;
  const option = (entry: Entry, index: number) => {
    const shared = {
      id: optionId(index),
      role: "option" as const,
      tabIndex: -1,
      "aria-selected": index === active,
      className: classes.option,
      onMouseMove: () => setActive(index),
      onClick: () => choose(entry),
      onKeyDown,
    };
    if (entry.kind === "page") {
      const { page, marks } = entry.hit;
      return (
        <div key={entry.key} {...shared}>
          <PageIcon kind={workspace.pages.get(page.id)?.kind ?? "flow"} />
          <span className={classes.optionTitle}>
            {page.title ? <Marked text={page.title} marks={marks} /> : t("editor.titlePlaceholder")}
          </span>
          {page.path.length > 0 && <span className={classes.path}>{page.path.join(" › ")}</span>}
        </div>
      );
    }
    if (entry.kind === "command") {
      const Icon = entry.command.icon;
      return (
        <div key={entry.key} {...shared}>
          <Icon size={16} aria-hidden />
          <span className={classes.optionTitle}>{entry.command.label}</span>
          {entry.command.keys && <kbd className={classes.kbd}>{keyText(entry.command.keys)}</kbd>}
        </div>
      );
    }
    return (
      <div key={entry.key} {...shared}>
        <TextSearch size={16} aria-hidden />
        <span className={classes.optionTitle}>{t("palette.searchText", { query: typed })}</span>
        <kbd className={classes.kbd}>{keyText(mainShortcut("search"))}</kbd>
      </div>
    );
  };

  const pageCount = hits.length;
  const commandCount = matching.length;
  return (
    <PaletteDialog
      opened={opened}
      onClose={() => setOpened(false)}
      label={t("switcher.title")}
      width={620}
      returnFocus={returnFocus}
    >
      <div className={classes.field}>
        <Search size={18} aria-hidden />
        <input
          data-autofocus
          className={classes.input}
          aria-label={t("switcher.title")}
          placeholder={t("switcher.placeholder")}
          value={query}
          role="combobox"
          aria-expanded
          aria-controls="switcher-list"
          aria-activedescendant={entries.length ? optionId(active) : undefined}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div
        className={classes.results}
        role="listbox"
        id="switcher-list"
        aria-label={t("switcher.title")}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: groups of a listbox are ARIA groups; a fieldset is for form fields. */}
        <div role="group" aria-label={t("switcher.results")}>
          <div className={classes.heading} aria-hidden>
            {typed ? t("switcher.results") : t("switcher.recent")}
          </div>
          {entries.slice(0, pageCount).map(option)}
          {typed && pageCount === 0 && <p className={classes.none}>{t("switcher.empty")}</p>}
        </div>
        {commandCount > 0 && (
          // biome-ignore lint/a11y/useSemanticElements: groups of a listbox are ARIA groups; a fieldset is for form fields.
          <div role="group" aria-label={t("palette.commands")}>
            <div className={classes.heading} aria-hidden>
              {t("palette.commands")}
            </div>
            {entries
              .slice(pageCount, pageCount + commandCount)
              .map((entry, index) => option(entry, pageCount + index))}
          </div>
        )}
        {typed && (
          <div className={classes.textRow}>
            {entries
              .slice(pageCount + commandCount)
              .map((entry, index) => option(entry, pageCount + commandCount + index))}
          </div>
        )}
      </div>
      <div className={classes.foot} aria-hidden>
        <span>
          <kbd className={classes.kbd}>↑↓</kbd> {t("palette.hintMove")}
        </span>
        <span>
          <kbd className={classes.kbd}>
            <CornerDownLeft size={10} />
          </kbd>{" "}
          {t("palette.hintOpen")}
        </span>
        <span>
          <kbd className={classes.kbd}>esc</kbd> {t("palette.hintClose")}
        </span>
      </div>
    </PaletteDialog>
  );
}
