// Every keyboard shortcut of the app in one list (SET-08, D-134). The overview in the settings shows
// it, and the keys the app registers for the whole window are taken from it, so the overview cannot
// promise a key that does nothing. Keys of the editor library and of single views are listed as they
// work; tests hold them against their handlers.
import type { HotkeyItem, HotkeyItemOptions } from "@mantine/hooks";
import { isMac, type Shortcut } from "./shortcuts";

export const SHORTCUT_GROUPS = [
  "general",
  "tabs",
  "text",
  "blocks",
  "sidebar",
  "views",
  "canvas",
] as const;
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

interface Entry {
  group: ShortcutGroup;
  /** Any of these keys works. */
  keys: readonly Shortcut[];
  /** The keys on macOS, where they differ from the other systems. */
  mac?: readonly Shortcut[];
}

const mod = (key: string, more: Omit<Shortcut, "key" | "mod"> = {}): Shortcut => ({
  mod: true,
  key,
  ...more,
});
const shift = { shift: true };
const alt = { alt: true };
const plain = (...keys: string[]): Shortcut[] => keys.map((key) => ({ key }));
const withAlt = (...keys: string[]): Shortcut[] => keys.map((key) => ({ alt: true, key }));
// Text types: Option+Cmd on macOS. Elsewhere Alt+Shift, because Ctrl+Alt is AltGr on Windows and
// types a character on many layouts (Ctrl+Alt+2 is "²" on a German keyboard), see editorKeys.ts.
const textType = (key: string): Entry => ({
  group: "blocks",
  keys: [{ alt: true, shift: true, key }],
  mac: [mod(key, alt)],
});

/** In the order the overview shows them; the label of each is `shortcuts.<id>`. */
export const SHORTCUTS = {
  palette: { group: "general", keys: [mod("K"), mod("O")] },
  search: { group: "general", keys: [mod("F", shift)] },
  newPage: { group: "general", keys: [mod("N")] },
  today: { group: "general", keys: [mod("J", shift)] },
  settings: { group: "general", keys: [mod(",")] },
  sidebar: { group: "general", keys: [mod("M", shift)] },
  theme: { group: "general", keys: [mod("L", shift)] },
  zoomIn: { group: "general", keys: [mod("+")] },
  zoomOut: { group: "general", keys: [mod("-")] },
  zoomReset: { group: "general", keys: [mod("0")] },
  undo: { group: "general", keys: [mod("Z")] },
  redo: {
    group: "general",
    keys: [mod("Z", shift), { ctrl: true, key: "Y" }],
    mac: [mod("Z", shift)],
  },

  newTab: { group: "tabs", keys: [mod("T")] },
  closeTab: { group: "tabs", keys: [mod("W")] },
  nextTab: { group: "tabs", keys: [{ ctrl: true, key: "Tab" }] },
  previousTab: { group: "tabs", keys: [{ ctrl: true, shift: true, key: "Tab" }] },
  back: { group: "tabs", keys: withAlt("ArrowLeft"), mac: [mod("[")] },
  forward: { group: "tabs", keys: withAlt("ArrowRight"), mac: [mod("]")] },
  favorite: { group: "tabs", keys: [mod("D", shift)] },

  bold: { group: "text", keys: [mod("B")] },
  italic: { group: "text", keys: [mod("I")] },
  underline: { group: "text", keys: [mod("U")] },
  strike: { group: "text", keys: [mod("X", shift), mod("S", shift)] },
  code: { group: "text", keys: [mod("E")] },
  link: { group: "text", keys: [mod("K")] },
  // Option+Shift+Cmd+V is the usual key for it on macOS (KB-09); the editor takes both.
  plainPaste: {
    group: "text",
    keys: [mod("V", shift)],
    mac: [mod("V", shift), mod("V", { alt: true, shift: true })],
  },
  selectAll: { group: "text", keys: [mod("A")] },
  find: { group: "text", keys: [mod("F")] },
  findNext: { group: "text", keys: [mod("G"), { key: "F3" }] },
  findPrevious: { group: "text", keys: [mod("G", shift), { shift: true, key: "F3" }] },
  markers: { group: "text", keys: [mod("J")] },
  tick: { group: "text", keys: [mod("Enter"), mod("Enter", shift)] },

  paragraph: textType("0"),
  heading1: textType("1"),
  heading2: textType("2"),
  heading3: textType("3"),
  quote: textType("Q"),
  toggleList: { group: "blocks", keys: [mod("6", shift)] },
  numberedList: { group: "blocks", keys: [mod("7", shift)] },
  bulletList: { group: "blocks", keys: [mod("8", shift)] },
  checkList: { group: "blocks", keys: [mod("9", shift)] },
  indent: { group: "blocks", keys: plain("Tab") },
  outdent: { group: "blocks", keys: [{ shift: true, key: "Tab" }] },
  moveBlock: { group: "blocks", keys: [mod("ArrowUp", shift), mod("ArrowDown", shift)] },
  insertBlock: { group: "blocks", keys: plain("/") },

  treeMove: { group: "sidebar", keys: plain("ArrowUp", "ArrowDown") },
  treeExpand: { group: "sidebar", keys: plain("ArrowRight") },
  treeCollapse: { group: "sidebar", keys: plain("ArrowLeft") },
  treeOpen: { group: "sidebar", keys: plain("Enter", "Space") },
  rename: { group: "sidebar", keys: plain("F2") },
  moveItem: { group: "sidebar", keys: withAlt("ArrowUp", "ArrowDown") },

  viewSearch: { group: "views", keys: [mod("F")] },
  moveRow: { group: "views", keys: withAlt("ArrowUp", "ArrowDown") },
  moveCard: { group: "views", keys: withAlt("ArrowLeft", "ArrowRight") },
  moveEventDay: { group: "views", keys: withAlt("ArrowLeft", "ArrowRight") },
  moveEventWeek: { group: "views", keys: withAlt("ArrowUp", "ArrowDown") },
  mailList: { group: "views", keys: plain("ArrowUp", "ArrowDown") },
  mailSend: { group: "views", keys: [mod("Enter")] },

  canvasText: { group: "canvas", keys: plain("T") },
  canvasEdit: { group: "canvas", keys: plain("Enter") },
  canvasLeave: { group: "canvas", keys: plain("Escape") },
} as const satisfies Record<string, Entry>;

export type ShortcutId = keyof typeof SHORTCUTS;
export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[];

/** The keys of a shortcut on this system; the first is the one shown next to a command. */
export function shortcutKeys(id: ShortcutId, mac = isMac): readonly Shortcut[] {
  const entry: Entry = SHORTCUTS[id];
  return (mac && entry.mac) || entry.keys;
}

export function mainShortcut(id: ShortcutId, mac = isMac): Shortcut {
  const [first] = shortcutKeys(id, mac);
  if (!first) throw new Error(`The shortcut "${id}" has no keys.`);
  return first;
}

// Brackets sit elsewhere on many layouts (Option+5 on a German Mac); matched by their position, they
// are where Cmd+[ is on an English keyboard.
const BY_POSITION: Record<string, string> = { "[": "BracketLeft", "]": "BracketRight" };

/** How Mantine's `useHotkeys` names a shortcut, e.g. "mod+shift+F". */
export function hotkeyName(shortcut: Shortcut): string {
  return [
    shortcut.mod ? "mod" : null,
    shortcut.ctrl ? "ctrl" : null,
    shortcut.alt ? "alt" : null,
    shortcut.shift ? "shift" : null,
    BY_POSITION[shortcut.key] ?? shortcut.key,
  ]
    .filter(Boolean)
    .join("+");
}

/** Entries for `useHotkeys`: each key of the shortcut runs `handler`. */
export function hotkeys(
  id: ShortcutId,
  handler: (event: KeyboardEvent) => void,
  options?: HotkeyItemOptions,
  mac = isMac,
): HotkeyItem[] {
  return shortcutKeys(id, mac).map((shortcut) => [
    hotkeyName(shortcut),
    handler,
    shortcut.key in BY_POSITION ? { ...options, usePhysicalKeys: true } : options,
  ]);
}
