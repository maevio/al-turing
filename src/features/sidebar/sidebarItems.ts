// What stands in the sidebar between the start page and the page tree, and in which order (D-131): the
// daily places, the things one makes, the tools and the lists (with the saved searches since D-148).
// A view preference of this device, like the width of the sidebar – no user data – so it lives in the
// storage of this device.
import { useSyncExternalStore } from "react";
import type { MessageKey } from "../../i18n/messages";

/**
 * Every entry with the group it belongs to. Entries of one group that stand next to each other form a
 * block; between blocks the sidebar leaves a little room, so any order still reads as an order.
 */
export const SIDEBAR_ITEMS = [
  { id: "today", group: "daily" },
  { id: "calendar", group: "daily" },
  { id: "markers", group: "daily" },
  { id: "tags", group: "daily" },
  { id: "newPage", group: "create" },
  { id: "newCollection", group: "create" },
  { id: "newCanvas", group: "create" },
  { id: "mail", group: "tools" },
  { id: "enigma", group: "tools" },
  { id: "calculator", group: "tools" },
  { id: "upcoming", group: "lists" },
  { id: "favorites", group: "lists" },
  { id: "savedSearches", group: "lists" },
] as const;

export type SidebarItemId = (typeof SIDEBAR_ITEMS)[number]["id"];
export type SidebarItemGroup = (typeof SIDEBAR_ITEMS)[number]["group"];

/** The name of each entry, as the sidebar and the settings show it. */
export const ITEM_LABELS: Record<SidebarItemId, MessageKey> = {
  today: "daily.today",
  calendar: "sidebar.calendar",
  markers: "sidebar.markers",
  tags: "sidebar.tags",
  newPage: "sidebar.newPage",
  newCollection: "sidebar.newCollection",
  newCanvas: "sidebar.newCanvas",
  mail: "sidebar.mail",
  enigma: "sidebar.enigma",
  calculator: "sidebar.calculator",
  upcoming: "sidebar.upcoming",
  favorites: "sidebar.favorites",
  savedSearches: "sidebar.savedSearches",
};

export interface SidebarItems {
  /** Every entry, in the order the sidebar shows them. */
  order: SidebarItemId[];
  /** Entries left out of the sidebar; they keep their place for when they come back. */
  hidden: SidebarItemId[];
}

const STORAGE_KEY = "ui.sidebar.items";
const DEFAULT_ORDER: SidebarItemId[] = SIDEBAR_ITEMS.map((item) => item.id);

export const DEFAULT_SIDEBAR_ITEMS: SidebarItems = { order: DEFAULT_ORDER, hidden: [] };

const isItemId = (value: unknown): value is SidebarItemId =>
  SIDEBAR_ITEMS.some((item) => item.id === value);

export function groupOf(id: SidebarItemId): SidebarItemGroup {
  return SIDEBAR_ITEMS.find((item) => item.id === id)?.group ?? "daily";
}

/**
 * Reads a stored value back into a complete order: unknown or doubled entries are dropped, and an
 * entry the stored order does not know (one a later version added) takes the place after the entry
 * it follows by default.
 */
export function normalizeItems(raw: unknown): SidebarItems {
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const stored = Array.isArray(record.order) ? record.order.filter(isItemId) : [];
  const order: SidebarItemId[] = [];
  for (const id of stored) if (!order.includes(id)) order.push(id);
  DEFAULT_ORDER.forEach((id, at) => {
    if (order.includes(id)) return;
    const before = DEFAULT_ORDER.slice(0, at)
      .reverse()
      .find((other) => order.includes(other));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, id);
  });
  const hidden = Array.isArray(record.hidden) ? record.hidden.filter(isItemId) : [];
  return { order, hidden: [...new Set(hidden)] };
}

/** Puts `id` before `beforeId`, or at the end for null. */
export function moveItem(
  items: SidebarItems,
  id: SidebarItemId,
  beforeId: SidebarItemId | null,
): SidebarItems {
  if (id === beforeId) return items;
  const order = items.order.filter((other) => other !== id);
  const at = beforeId === null ? order.length : order.indexOf(beforeId);
  order.splice(at < 0 ? order.length : at, 0, id);
  return { ...items, order };
}

/**
 * Moves `id` one step up (-1) or down (+1). In the sidebar a step passes the next entry one can see;
 * in the settings, where the hidden entries are listed too, it passes the next entry of all.
 */
export function shiftItem(
  items: SidebarItems,
  id: SidebarItemId,
  step: -1 | 1,
  skipHidden: boolean,
): SidebarItems {
  const candidates = skipHidden
    ? items.order.filter((other) => other === id || !items.hidden.includes(other))
    : items.order;
  const at = candidates.indexOf(id);
  const neighbour = candidates[at + step];
  if (at < 0 || neighbour === undefined) return items;
  if (step < 0) return moveItem(items, id, neighbour);
  const after = items.order[items.order.indexOf(neighbour) + 1];
  return moveItem(items, id, after ?? null);
}

export function withHidden(items: SidebarItems, id: SidebarItemId, hidden: boolean): SidebarItems {
  const others = items.hidden.filter((other) => other !== id);
  return { ...items, hidden: hidden ? [...others, id] : others };
}

/** The entries the sidebar shows, in order. */
export function visibleItems(items: SidebarItems): SidebarItemId[] {
  return items.order.filter((id) => !items.hidden.includes(id));
}

function load(): SidebarItems {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    return stored ? normalizeItems(JSON.parse(stored)) : DEFAULT_SIDEBAR_ITEMS;
  } catch {
    return DEFAULT_SIDEBAR_ITEMS;
  }
}

let current: SidebarItems | null = null;
const listeners = new Set<() => void>();

function snapshot(): SidebarItems {
  current ??= load();
  return current;
}

export function setSidebarItems(next: SidebarItems): void {
  current = normalizeItems(next);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Without storage the sidebar simply starts in its usual order next time.
  }
  for (const listener of listeners) listener();
}

/** Applies a change to the current order, e.g. `updateSidebarItems((items) => withHidden(…))`. */
export function updateSidebarItems(change: (items: SidebarItems) => SidebarItems): void {
  const next = change(snapshot());
  if (next !== snapshot()) setSidebarItems(next);
}

export function useSidebarItems(): SidebarItems {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    snapshot,
  );
}

/** For tests: forget what was read, so the next reader starts from the storage again. */
export function resetSidebarItems(): void {
  current = null;
}
