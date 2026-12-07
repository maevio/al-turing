// Tabs above the page (M21-1, NAV-18): each tab shows one page (or the start page) and has its own
// back/forward history. There is always at least one tab. Which pages the tabs show is remembered on
// this device (view state, no user data); the histories last for the session.
import { emptyHistory, type History, step, visit } from "./history";

export interface Tab {
  id: string;
  /** The open page, an app view, or null for the start page. */
  pageId: string | null;
  history: History;
}

export interface Tabs {
  list: Tab[];
  active: string;
}

/** What is kept across restarts. */
export interface StoredTabs {
  tabs: { id: string; pageId: string | null }[];
  active: string;
}

type MakeId = () => string;

const emptyTab = (id: string, pageId: string | null = null): Tab => ({
  id,
  pageId,
  history: pageId ? visit(emptyHistory, pageId) : emptyHistory,
});

export function initialTabs(makeId: MakeId): Tabs {
  const tab = emptyTab(makeId());
  return { list: [tab], active: tab.id };
}

export function activeTab(tabs: Tabs): Tab {
  return tabs.list.find((tab) => tab.id === tabs.active) ?? (tabs.list[0] as Tab);
}

function replace(tabs: Tabs, changed: Tab): Tabs {
  return { ...tabs, list: tabs.list.map((tab) => (tab.id === changed.id ? changed : tab)) };
}

/** Opens a page in the active tab, as one step of its history. */
export function openInActive(tabs: Tabs, pageId: string | null): Tabs {
  const tab = activeTab(tabs);
  return replace(tabs, {
    ...tab,
    pageId,
    history: pageId ? visit(tab.history, pageId) : tab.history,
  });
}

/** A new tab right after the active one, showing `pageId` (null: the start page); it becomes active. */
export function openInNew(tabs: Tabs, pageId: string | null, makeId: MakeId): Tabs {
  const tab = emptyTab(makeId(), pageId);
  const at = tabs.list.findIndex((one) => one.id === tabs.active);
  const list = [...tabs.list];
  list.splice(at + 1, 0, tab);
  return { list, active: tab.id };
}

/** Closes a tab; its right neighbour (else the left one) becomes active. The last tab is emptied. */
export function closeTab(tabs: Tabs, id: string, makeId: MakeId): Tabs {
  const at = tabs.list.findIndex((tab) => tab.id === id);
  if (at < 0) return tabs;
  if (tabs.list.length === 1) return initialTabs(makeId);
  const list = tabs.list.filter((tab) => tab.id !== id);
  const active = tabs.active === id ? (list[Math.min(at, list.length - 1)] as Tab).id : tabs.active;
  return { list, active };
}

export function selectTab(tabs: Tabs, id: string): Tabs {
  return tabs.list.some((tab) => tab.id === id) ? { ...tabs, active: id } : tabs;
}

/** The next (1) or previous (-1) tab, around the ends. */
export function cycleTab(tabs: Tabs, direction: 1 | -1): Tabs {
  const at = tabs.list.findIndex((tab) => tab.id === tabs.active);
  const next = tabs.list[(at + direction + tabs.list.length) % tabs.list.length] as Tab;
  return { ...tabs, active: next.id };
}

/** Moves a tab to another place among the tabs. */
export function moveTab(tabs: Tabs, id: string, index: number): Tabs {
  const tab = tabs.list.find((one) => one.id === id);
  if (!tab) return tabs;
  const list = tabs.list.filter((one) => one.id !== id);
  list.splice(Math.max(0, Math.min(index, list.length)), 0, tab);
  return { ...tabs, list };
}

/** Back or forward in the active tab; null if there is nowhere to go. */
export function stepActive(
  tabs: Tabs,
  direction: -1 | 1,
  isAvailable: (pageId: string) => boolean,
): { tabs: Tabs; pageId: string } | null {
  const tab = activeTab(tabs);
  const next = step(tab.history, direction, isAvailable);
  if (!next) return null;
  return {
    tabs: replace(tabs, { ...tab, history: next.history, pageId: next.pageId }),
    pageId: next.pageId,
  };
}

/** A page that went away (trash) leaves every tab that shows it; the histories stay. */
export function clearPage(tabs: Tabs, pageId: string): Tabs {
  return {
    ...tabs,
    list: tabs.list.map((tab) => (tab.pageId === pageId ? { ...tab, pageId: null } : tab)),
  };
}

export function toStored(tabs: Tabs): StoredTabs {
  return {
    tabs: tabs.list.map((tab) => ({ id: tab.id, pageId: tab.pageId })),
    active: tabs.active,
  };
}

/** Tabs as remembered; pages that cannot be opened any more become start pages. */
export function fromStored(stored: unknown, canOpen: (pageId: string) => boolean): Tabs | null {
  const value = stored as Partial<StoredTabs> | null;
  if (!value || !Array.isArray(value.tabs) || value.tabs.length === 0) return null;
  const list = value.tabs.flatMap((tab): Tab[] => {
    const entry = tab as Partial<Tab> | null;
    if (typeof entry?.id !== "string") return [];
    const pageId = typeof entry.pageId === "string" && canOpen(entry.pageId) ? entry.pageId : null;
    return [emptyTab(entry.id, pageId)];
  });
  if (list.length === 0) return null;
  const active = list.some((tab) => tab.id === value.active)
    ? (value.active as string)
    : list[0]?.id;
  return active ? { list, active } : null;
}
