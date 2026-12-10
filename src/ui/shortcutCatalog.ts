// Every keyboard shortcut of the app in one list (SET-08, D-134). The overview in the settings shows
// it, and the keys the app registers for the whole window are taken from it, so the overview cannot
// promise a key that does nothing. Keys of the editor library and of single views are listed as they
// work; tests hold them against their handlers. The window's own keys and the commands can be changed
// (D-149); what is changed lives in shortcutBindings.ts, which every place reads its keys from.
import { isMac, type Shortcut } from "./shortcuts";

export const SHORTCUT_GROUPS = [
  "general",
  "tabs",
  "text",
  "blocks",
  "sidebar",
  "views",
  "canvas",
  "commands",
] as const;
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

interface Entry {
  group: ShortcutGroup;
  /** Any of these keys works; none for a command without a key of its own. */
  keys: readonly Shortcut[];
  /** The keys on macOS, where they differ from the other systems. */
  mac?: readonly Shortcut[];
  /** The window registers it itself, so its keys can be changed (D-149). */
  changeable?: true;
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
// A command of the palette without a key of its own; one can be given to it (D-149).
const command: Entry = { group: "commands", keys: [], changeable: true };

/** In the order the overview shows them; the label of each is `shortcuts.<id>`. */
export const SHORTCUTS = {
  palette: { group: "general", keys: [mod("K"), mod("O")], changeable: true },
  search: { group: "general", keys: [mod("F", shift)], changeable: true },
  newPage: { group: "general", keys: [mod("N")], changeable: true },
  today: { group: "general", keys: [mod("J", shift)], changeable: true },
  print: { group: "general", keys: [mod("P")], changeable: true },
  settings: { group: "general", keys: [mod(",")], changeable: true },
  sidebar: { group: "general", keys: [mod("M", shift)], changeable: true },
  theme: { group: "general", keys: [mod("L", shift)], changeable: true },
  zoomIn: { group: "general", keys: [mod("+")] },
  zoomOut: { group: "general", keys: [mod("-")] },
  zoomReset: { group: "general", keys: [mod("0")] },
  undo: { group: "general", keys: [mod("Z")] },
  redo: {
    group: "general",
    keys: [mod("Z", shift), { ctrl: true, key: "Y" }],
    mac: [mod("Z", shift)],
  },

  newTab: { group: "tabs", keys: [mod("T")], changeable: true },
  closeTab: { group: "tabs", keys: [mod("W")], changeable: true },
  nextTab: { group: "tabs", keys: [{ ctrl: true, key: "Tab" }], changeable: true },
  previousTab: {
    group: "tabs",
    keys: [{ ctrl: true, shift: true, key: "Tab" }],
    changeable: true,
  },
  back: { group: "tabs", keys: withAlt("ArrowLeft"), mac: [mod("[")], changeable: true },
  forward: { group: "tabs", keys: withAlt("ArrowRight"), mac: [mod("]")], changeable: true },
  favorite: { group: "tabs", keys: [mod("D", shift)], changeable: true },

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

  newCollection: command,
  newCanvas: command,
  newFromTemplate: command,
  newArea: command,
  openHome: command,
  openCalendar: command,
  openMarkers: command,
  openTags: command,
  openMail: command,
  openPasswords: command,
  openCalculator: command,
  openTemplates: command,
  openArchive: command,
  openTrash: command,
  protectPage: command,
  archivePage: command,
  unarchivePage: command,
  duplicatePage: command,
  duplicateWithSubpages: command,
  switchLanguage: command,
  showShortcuts: command,
} as const satisfies Record<string, Entry>;

export type ShortcutId = keyof typeof SHORTCUTS;
export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[];

export function isChangeable(id: ShortcutId): boolean {
  const entry: Entry = SHORTCUTS[id];
  return entry.changeable === true;
}

/** The keys a shortcut has on this system unless they were changed (shortcutBindings.ts). */
export function defaultKeys(id: ShortcutId, mac = isMac): readonly Shortcut[] {
  const entry: Entry = SHORTCUTS[id];
  return (mac && entry.mac) || entry.keys;
}

// Brackets sit elsewhere on many layouts (Option+5 on a German Mac); matched by their position, they
// are where Cmd+[ is on an English keyboard.
const BY_POSITION: Record<string, string> = { "[": "BracketLeft", "]": "BracketRight" };
export const isBracket = (key: string) => key in BY_POSITION;
const isDigit = (key: string) => /^[0-9]$/.test(key);

/**
 * Whether a shortcut is found by the key's place rather than the character it types: brackets,
 * digits (Shift+1 types "!" on one layout and "1" on another) and letters with ⌥ on macOS, where ⌥
 * changes the character.
 */
export function usesPhysicalKey(shortcut: Shortcut, mac = isMac): boolean {
  return (
    shortcut.key in BY_POSITION ||
    isDigit(shortcut.key) ||
    (mac && shortcut.alt === true && /^[A-Z]$/i.test(shortcut.key))
  );
}

/**
 * How Mantine's `useHotkeys` names a shortcut, e.g. "meta+shift+F". ⌘ and Ctrl are named exactly:
 * Mantine's `mod` would also take ⌃ on macOS and the Windows key elsewhere (D-149).
 */
export function hotkeyName(shortcut: Shortcut, mac = isMac): string {
  const key =
    BY_POSITION[shortcut.key] ??
    (isDigit(shortcut.key)
      ? `Digit${shortcut.key}`
      : shortcut.key === "+"
        ? "[plus]"
        : shortcut.key);
  return [
    mac && shortcut.mod ? "meta" : null,
    (mac ? shortcut.ctrl : shortcut.mod || shortcut.ctrl) ? "ctrl" : null,
    shortcut.alt ? "alt" : null,
    shortcut.shift ? "shift" : null,
    key,
  ]
    .filter(Boolean)
    .join("+");
}
