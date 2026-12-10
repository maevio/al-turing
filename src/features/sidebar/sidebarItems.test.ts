import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SIDEBAR_ITEMS,
  moveItem,
  normalizeItems,
  resetSidebarItems,
  type SidebarItems,
  setSidebarItems,
  shiftItem,
  updateSidebarItems,
  visibleItems,
  withHidden,
} from "./sidebarItems";

const order = (items: SidebarItems) => items.order.join(" ");

describe("D-131 entries of the sidebar", () => {
  // The tests run without a browser: a plain map stands in for the storage of the device.
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    resetSidebarItems();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts with the places, the things one makes, the tools and the lists", () => {
    expect(order(DEFAULT_SIDEBAR_ITEMS)).toBe(
      "today calendar markers tags newPage newCollection newCanvas mail enigma calculator upcoming favorites savedSearches",
    );
  });

  it("reads a stored order back complete, without unknown or doubled entries", () => {
    const items = normalizeItems({
      order: ["mail", "gone", "today", "mail", 7],
      hidden: ["enigma", "enigma", "nothing"],
    });
    expect(items.order).toHaveLength(DEFAULT_SIDEBAR_ITEMS.order.length);
    expect(items.order.slice(0, 2)).toEqual(["mail", "enigma"]);
    // An entry the stored order lacks follows the entry it follows by default.
    expect(items.order.indexOf("calendar")).toBe(items.order.indexOf("today") + 1);
    expect(items.hidden).toEqual(["enigma"]);
    expect(normalizeItems("broken")).toEqual(DEFAULT_SIDEBAR_ITEMS);
  });

  it("moves an entry before another or to the end", () => {
    const moved = moveItem(DEFAULT_SIDEBAR_ITEMS, "favorites", "today");
    expect(moved.order[0]).toBe("favorites");
    expect(moveItem(moved, "favorites", null).order.at(-1)).toBe("favorites");
    expect(moveItem(moved, "today", "today")).toBe(moved);
  });

  it("steps past hidden entries in the sidebar, past every entry in the settings", () => {
    const items = withHidden(DEFAULT_SIDEBAR_ITEMS, "calendar", true);
    expect(shiftItem(items, "markers", -1, true).order.slice(0, 3)).toEqual([
      "markers",
      "today",
      "calendar",
    ]);
    expect(shiftItem(items, "markers", -1, false).order.slice(0, 3)).toEqual([
      "today",
      "markers",
      "calendar",
    ]);
    expect(shiftItem(items, "today", 1, true).order.slice(0, 3)).toEqual([
      "calendar",
      "markers",
      "today",
    ]);
    expect(shiftItem(items, "today", -1, true)).toBe(items);
    expect(shiftItem(items, "savedSearches", 1, true)).toBe(items);
  });

  it("hides and shows an entry, keeping its place", () => {
    const hidden = withHidden(DEFAULT_SIDEBAR_ITEMS, "mail", true);
    expect(visibleItems(hidden)).not.toContain("mail");
    expect(hidden.order).toEqual(DEFAULT_SIDEBAR_ITEMS.order);
    expect(visibleItems(withHidden(hidden, "mail", false))).toContain("mail");
  });

  it("keeps the choice on this device", () => {
    updateSidebarItems((items) => withHidden(moveItem(items, "mail", "today"), "enigma", true));
    const items = normalizeItems(JSON.parse(stored.get("ui.sidebar.items") ?? "{}"));
    expect(items.order[0]).toBe("mail");
    expect(items.hidden).toEqual(["enigma"]);
    setSidebarItems(DEFAULT_SIDEBAR_ITEMS);
    resetSidebarItems();
    expect(JSON.parse(stored.get("ui.sidebar.items") ?? "{}")).toEqual(DEFAULT_SIDEBAR_ITEMS);
  });
});
