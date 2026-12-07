// @vitest-environment happy-dom
import { getHotkeyHandler } from "@mantine/hooks";
import { describe, expect, it, vi } from "vitest";
import { findAction } from "../features/editor/findKeys";
import { historyAction } from "../features/editor/historyKeys";
import de from "../i18n/de.json";
import { zoomKey } from "./interfaceZoom";
import {
  hotkeyName,
  hotkeys,
  mainShortcut,
  SHORTCUT_GROUPS,
  SHORTCUT_IDS,
  SHORTCUTS,
  type ShortcutId,
  shortcutKeys,
} from "./shortcutCatalog";
import type { Shortcut } from "./shortcuts";

const CODES: Record<string, string> = { "[": "BracketLeft", "]": "BracketRight" };

/** The keydown a person sends with the shortcut, on macOS or elsewhere. */
function pressed(shortcut: Shortcut, mac: boolean) {
  const key = shortcut.key === "Space" ? " " : shortcut.key;
  return new KeyboardEvent("keydown", {
    key,
    code: CODES[key] ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key),
    metaKey: mac && shortcut.mod === true,
    ctrlKey: (!mac && shortcut.mod === true) || shortcut.ctrl === true,
    altKey: shortcut.alt === true,
    shiftKey: shortcut.shift === true,
  });
}

const both = [true, false] as const;
const keysOf = (id: ShortcutId) =>
  both.flatMap((mac) => shortcutKeys(id, mac).map((s) => ({ s, mac })));

// The keys the window registers itself with `useHotkeys`, taken from the list.
const REGISTERED: ShortcutId[] = [
  "palette",
  "search",
  "newPage",
  "today",
  "settings",
  "sidebar",
  "theme",
  "newTab",
  "closeTab",
  "nextTab",
  "previousTab",
  "back",
  "forward",
  "favorite",
];

describe("the list of keyboard shortcuts (D-134, SET-08)", () => {
  it("names every shortcut and every group in the translations, with keys on each system", () => {
    const keys = new Set(Object.keys(de));
    for (const id of SHORTCUT_IDS) {
      expect(keys.has(`shortcut.${id}`), id).toBe(true);
      expect(shortcutKeys(id, true).length, id).toBeGreaterThan(0);
      expect(shortcutKeys(id, false).length, id).toBeGreaterThan(0);
      expect(SHORTCUT_GROUPS).toContain(SHORTCUTS[id].group);
    }
    for (const group of SHORTCUT_GROUPS) expect(keys.has(`shortcuts.group.${group}`)).toBe(true);
  });

  it("gives no key two meanings where both work at the same time", () => {
    // The window's own keys work everywhere, so none of them may be taken twice.
    const seen = new Map<string, ShortcutId>();
    for (const id of REGISTERED) {
      for (const { s, mac } of keysOf(id)) {
        const name = `${mac}:${hotkeyName(s)}`;
        expect(seen.get(name), `${id} and ${seen.get(name)}`).toBeUndefined();
        seen.set(name, id);
      }
    }
  });

  it("registers exactly the listed keys for the whole window", () => {
    for (const id of REGISTERED) {
      for (const { s, mac } of keysOf(id)) {
        const run = vi.fn();
        getHotkeyHandler(hotkeys(id, run, undefined, mac))(pressed(s, mac));
        expect(run, `${id} ${hotkeyName(s)} (mac: ${mac})`).toHaveBeenCalledOnce();
      }
    }
    // Back and forward on macOS are found by the key's place, wherever a layout puts the bracket.
    const back = vi.fn();
    const onGermanMac = new KeyboardEvent("keydown", {
      key: "ü",
      code: "BracketLeft",
      metaKey: true,
    });
    getHotkeyHandler(hotkeys("back", back, undefined, true))(onGermanMac);
    expect(back).toHaveBeenCalledOnce();
  });

  it("agrees with the keys of the search in the page and of undo", () => {
    const actions = {
      find: "open",
      findNext: "next",
      findPrevious: "previous",
      viewSearch: "open",
    } as const;
    for (const [id, action] of Object.entries(actions) as [ShortcutId, string][]) {
      for (const { s, mac } of keysOf(id)) expect(findAction(pressed(s, mac)), id).toBe(action);
    }
    for (const { s, mac } of keysOf("undo")) expect(historyAction(pressed(s, mac))).toBe("undo");
    for (const { s, mac } of keysOf("redo")) expect(historyAction(pressed(s, mac))).toBe("redo");
  });

  it("agrees with the keys for the size of the interface", () => {
    const actions = { zoomIn: "in", zoomOut: "out", zoomReset: "reset" } as const;
    for (const [id, action] of Object.entries(actions) as [ShortcutId, string][]) {
      for (const { s, mac } of keysOf(id)) expect(zoomKey(pressed(s, mac), mac), id).toBe(action);
    }
  });

  it("shows the first key next to a command, and the system's own where they differ", () => {
    expect(mainShortcut("back", true)).toEqual({ mod: true, key: "[" });
    expect(mainShortcut("back", false)).toEqual({ alt: true, key: "ArrowLeft" });
    expect(mainShortcut("heading2", true)).toEqual({ mod: true, alt: true, key: "2" });
    // Elsewhere Alt+Shift: Ctrl+Alt is AltGr on Windows and would type "²".
    expect(mainShortcut("heading2", false)).toEqual({ alt: true, shift: true, key: "2" });
    expect(shortcutKeys("redo", false)).toHaveLength(2);
    expect(shortcutKeys("redo", true)).toHaveLength(1);
  });
});
