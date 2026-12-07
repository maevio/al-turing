// Areas in the sidebar (M20-1, NAV-03, D-95): a page at the top of the tree that carries a color and a
// symbol and so groups what lies below it (Personal, Work, Projects …). An area stays a page: trash,
// export, import, search and moving work as for every page, and "Dissolve area" makes it a plain
// page again. Hiding an area is a choice of this device.
import { useEffect, useState } from "react";
import type { PageRecord } from "./tree";

export const AREA_COLORS = [
  "green",
  "blue",
  "purple",
  "orange",
  "red",
  "yellow",
  "brown",
  "gray",
] as const;
export type AreaColor = (typeof AREA_COLORS)[number];

export const AREA_SYMBOLS = [
  "home",
  "briefcase",
  "user",
  "heart",
  "book",
  "folder",
  "graduation",
  "plane",
  "cart",
  "music",
  "leaf",
  "star",
] as const;
export type AreaSymbol = (typeof AREA_SYMBOLS)[number];

export interface Area {
  color: AreaColor;
  symbol: AreaSymbol;
}

export const isAreaColor = (value: unknown): value is AreaColor =>
  (AREA_COLORS as readonly unknown[]).includes(value);
export const isAreaSymbol = (value: unknown): value is AreaSymbol =>
  (AREA_SYMBOLS as readonly unknown[]).includes(value);

/** Only a page at the top of the tree shows as an area (moved below another page, it is a page). */
export function areaOf(page: PageRecord): Area | null {
  return page.parentId === null && page.area ? page.area : null;
}

const HIDDEN_KEY = "ui.sidebar.hiddenAreas";
const changed = new EventTarget();

function hiddenAreas(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
  } catch {
    return [];
  }
}

/** The areas hidden on this device, and a way to change that. */
export function useHiddenAreas(): [string[], (ids: string[]) => void] {
  const [hidden, setHidden] = useState(hiddenAreas);
  useEffect(() => {
    const follow = () => setHidden(hiddenAreas());
    changed.addEventListener("changed", follow);
    return () => changed.removeEventListener("changed", follow);
  }, []);
  const update = (ids: string[]) => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(ids));
    } catch {
      // Without storage the choice lasts until the app closes.
    }
    setHidden(ids);
    changed.dispatchEvent(new Event("changed"));
  };
  return [hidden, update];
}
