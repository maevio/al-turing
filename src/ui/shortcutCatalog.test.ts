// @vitest-environment happy-dom
import { getHotkeyHandler } from "@mantine/hooks";
import { describe, expect, it, vi } from "vitest";
import { findAction } from "../features/editor/findKeys";
import { historyAction } from "../features/editor/historyKeys";
import de from "../i18n/de.json";
import { zoomKey } from "./interfaceZoom";
import { hotkeys, mainShortcut, shortcutKeys } from "./shortcutBindings";
import {
  hotkeyName,
  isChangeable,
  SHORTCUT_GROUPS,
  SHORTCUT_IDS,
  SHORTCUTS,
  type ShortcutId,
  usesPhysicalKey,
} from "./shortcutCatalog";
import type { Shortcut } from "./shortcuts";

const CODES: Record<string, string> = { "[": "BracketLeft", "]": "BracketRight" };

/** The code of the key that types `key` on an English keyboard. */
function codeOf(key: string): string {
  if (CODES[key]) return CODES[key];
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  return key.length === 1 ? `Key${key.toUpperCase()}` : key;
}

/** The keydown a person sends with the shortcut, on macOS or elsewhere. */
function pressed(shortcut: Shortcut, mac: boolean) {
  const key = shortcut.key === "Space" ? " " : shortcut.key;
  return new KeyboardEvent("keydown", {
    key,
    code: codeOf(key),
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
  "print",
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
      expect(SHORTCUT_GROUPS).toContain(SHORTCUTS[id].group);
      // A command of the palette has no key until one is given to it (D-149).
      const command = SHORTCUTS[id].group === "commands";
      expect(shortcutKeys(id, true).length > 0, id).toBe(!command);
      expect(shortcutKeys(id, false).length > 0, id).toBe(!command);
    }
    for (const group of SHORTCUT_GROUPS) expect(keys.has(`shortcuts.group.${group}`)).toBe(true);
  });

  it("lets exactly the window's own keys and the commands be changed (D-149)", () => {
    const changeable = SHORTCUT_IDS.filter(isChangeable);
    const commands = SHORTCUT_IDS.filter((id) => SHORTCUTS[id].group === "commands");
    expect(changeable).toEqual([...REGISTERED, ...commands]);
  });

  it("names keys for the window exactly: ⌘ is not ⌃, and digits and brackets count by place", () => {
    expect(hotkeyName({ mod: true, key: "N" }, true)).toBe("meta+N");
    expect(hotkeyName({ mod: true, key: "N" }, false)).toBe("ctrl+N");
    expect(hotkeyName({ ctrl: true, key: "Tab" }, true)).toBe("ctrl+Tab");
    expect(hotkeyName({ mod: true, ctrl: true, alt: true, shift: true, key: "K" }, true)).toBe(
      "meta+ctrl+alt+shift+K",
    );
    expect(hotkeyName({ mod: true, shift: true, key: "1" }, false)).toBe("ctrl+shift+Digit1");
    expect(hotkeyName({ mod: true, key: "+" }, false)).toBe("ctrl+[plus]");
    expect(hotkeyName({ mod: true, key: "[" }, true)).toBe("meta+BracketLeft");
    expect(usesPhysicalKey({ mod: true, alt: true, key: "P" }, true)).toBe(true);
    expect(usesPhysicalKey({ mod: true, alt: true, key: "P" }, false)).toBe(false);
    expect(usesPhysicalKey({ mod: true, key: "P" }, true)).toBe(false);

    // ⌃N on macOS and the Windows key with N elsewhere are not ⌘N and Ctrl+N.
    const run = vi.fn();
    const control = new KeyboardEvent("keydown", { key: "n", code: "KeyN", ctrlKey: true });
    getHotkeyHandler(hotkeys("newPage", run, undefined, true))(control);
    const windowsKey = new KeyboardEvent("keydown", { key: "n", code: "KeyN", metaKey: true });
    getHotkeyHandler(hotkeys("newPage", run, undefined, false))(windowsKey);
    expect(run).not.toHaveBeenCalled();
  });

  it("gives no key two meanings where both work at the same time", () => {
    // The window's own keys work everywhere, so none of them may be taken twice.
    const seen = new Map<string, ShortcutId>();
    for (const id of REGISTERED) {
      for (const { s, mac } of keysOf(id)) {
        const name = `${mac}:${hotkeyName(s, mac)}`;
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
        expect(run, `${id} ${hotkeyName(s, mac)} (mac: ${mac})`).toHaveBeenCalledOnce();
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
    // There the place of "]" types "+": that is the zoom key, left to the zoom.
    const forward = vi.fn();
    const zoomIn = new KeyboardEvent("keydown", {
      key: "+",
      code: "BracketRight",
      metaKey: true,
      cancelable: true,
    });
    getHotkeyHandler(hotkeys("forward", forward, undefined, true))(zoomIn);
    expect(forward).not.toHaveBeenCalled();
    expect(zoomIn.defaultPrevented).toBe(false);
    expect(zoomKey(zoomIn, true)).toBe("in");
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
