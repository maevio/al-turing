// What a pressed key combination becomes as a shortcut, and which ones may serve as one (SET-08,
// D-149): a key that would fire while typing, belongs to moving or to dialogs, is AltGr on Windows
// and Linux or belongs to the system is refused.
import { type ZoomKey, zoomKey } from "./interfaceZoom";
import { isMac, type Shortcut } from "./shortcuts";

/** What a keydown event says, as far as recording needs it. */
export interface KeyPress {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export type ShortcutProblem = "modifier" | "key" | "altGr" | "system";

/** What a key press records: a shortcut, a problem, or nothing while only modifiers are held. */
export type Recorded = { shortcut: Shortcut } | { problem: ShortcutProblem } | null;

const MODIFIERS = new Set([
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "OS",
  "Super",
  "Hyper",
  "Fn",
  "FnLock",
  "CapsLock",
  "NumLock",
  "ScrollLock",
  "Symbol",
  "SymbolLock",
]);

const FUNCTION_KEY = /^F([1-9]|1[0-9]|2[0-4])$/;

// Brackets sit elsewhere on many layouts; they count by their place, as back and forward do.
const BRACKETS: Record<string, string> = { BracketLeft: "[", BracketRight: "]" };

const isCharacter = (key: string) => [...key].length === 1;
// Upper case, as keys are labelled; "ß" stays, its upper case being two letters.
const upper = (key: string) => (isCharacter(key.toUpperCase()) ? key.toUpperCase() : key);

/** The key of a press as a shortcut names it (`hotkeyName` says how each kind is matched). */
function keyOf(press: KeyPress, mac: boolean): string {
  const letter = /^Key([A-Z])$/.exec(press.code)?.[1];
  // The letter as the layout names it; ⌥ on macOS changes the character, then the key's place.
  if (letter) return /^[a-z]$/i.test(press.key) ? press.key.toUpperCase() : letter;
  // Shift+1 types "!" on one layout and "1" on another: the digit is meant.
  const digit = /^Digit([0-9])$/.exec(press.code)?.[1];
  if (digit) return digit;
  // Where the bracket's place types "+" (German), the press is the zoom key, as the window sees it.
  const bracket = BRACKETS[press.code];
  if (bracket && !zoomKey(press, mac)) return bracket;
  if (press.key === " ") return "Space";
  return isCharacter(press.key) ? upper(press.key) : press.key;
}

/**
 * The shortcut a press records, or why it cannot be one. `own` are the defaults of the shortcut being
 * changed: they stay possible even where the rules refuse them (Ctrl+Tab, Alt+←).
 */
export function recordShortcut(
  press: KeyPress,
  mac = isMac,
  own: readonly Shortcut[] = [],
): Recorded {
  if (MODIFIERS.has(press.key)) return null;
  // The Windows key belongs to the system.
  if (!mac && press.metaKey) return { problem: "system" };
  const shortcut: Shortcut = { key: keyOf(press, mac) };
  if (mac ? press.metaKey : press.ctrlKey) shortcut.mod = true;
  if (mac && press.ctrlKey) shortcut.ctrl = true;
  if (press.altKey) shortcut.alt = true;
  if (press.shiftKey) shortcut.shift = true;
  if (own.some((key) => sameShortcut(key, shortcut, mac))) return { shortcut };
  const problem = problemOf(shortcut, mac);
  return problem ? { problem } : { shortcut };
}

// The keys the window takes as zoom, whatever the layout typed: ⌘= and ⇧⌘+ are ⌘+ (D-149).
const ZOOM: Record<ZoomKey, Shortcut> = {
  in: { mod: true, key: "+" },
  out: { mod: true, key: "-" },
  reset: { mod: true, key: "0" },
};

/**
 * One spelling per combination: Ctrl is the command key on Windows and Linux, letters upper case,
 * and what the window takes as zoom is the zoom key.
 */
export function normalized(shortcut: Shortcut, mac = isMac): Shortcut {
  const zoom = zoomKey(
    {
      key: shortcut.key,
      metaKey: mac && shortcut.mod === true,
      ctrlKey: mac ? shortcut.ctrl === true : shortcut.mod === true || shortcut.ctrl === true,
      altKey: shortcut.alt === true,
      shiftKey: shortcut.shift === true,
    },
    mac,
  );
  if (zoom) return { ...ZOOM[zoom] };
  const result: Shortcut = {
    key: isCharacter(shortcut.key) ? upper(shortcut.key) : shortcut.key,
  };
  if (shortcut.mod || (!mac && shortcut.ctrl)) result.mod = true;
  if (mac && shortcut.ctrl) result.ctrl = true;
  if (shortcut.alt) result.alt = true;
  if (shortcut.shift) result.shift = true;
  return result;
}

export function sameShortcut(a: Shortcut, b: Shortcut, mac = isMac): boolean {
  const x = normalized(a, mac);
  const y = normalized(b, mac);
  return (
    x.key === y.key &&
    x.mod === y.mod &&
    x.ctrl === y.ctrl &&
    x.alt === y.alt &&
    x.shift === y.shift
  );
}

const cmd = (key: string, more: Omit<Shortcut, "key" | "mod"> = {}): Shortcut => ({
  mod: true,
  key,
  ...more,
});

// Copy, paste, cut and quit everywhere; hiding, minimising, cycling windows, screenshots, locking
// and full screen on macOS; closing a window or a document and the context menu elsewhere.
const SYSTEM: readonly Shortcut[] = [cmd("C"), cmd("V"), cmd("X"), cmd("Q")];
const SYSTEM_MAC: readonly Shortcut[] = [
  cmd("H"),
  cmd("H", { alt: true }),
  cmd("M"),
  cmd("`"),
  cmd("3", { shift: true }),
  cmd("4", { shift: true }),
  cmd("5", { shift: true }),
  cmd("Q", { ctrl: true }),
  cmd("F", { ctrl: true }),
];
const SYSTEM_ELSEWHERE: readonly Shortcut[] = [
  { alt: true, key: "F4" },
  cmd("F4"),
  { shift: true, key: "F10" },
];

/** Why a combination cannot be a shortcut on this system, or null if it can. */
export function problemOf(shortcut: Shortcut, mac = isMac): ShortcutProblem | null {
  const s = normalized(shortcut, mac);
  const functionKey = FUNCTION_KEY.test(s.key);
  // Arrows, Enter, Tab, Space, Escape, Backspace and the like stay with moving, typing and dialogs.
  if (!functionKey && !isCharacter(s.key)) return "key";
  // Without ⌘ or ⌃ (Ctrl or Alt elsewhere) a character key would fire while typing.
  if (!functionKey && !(s.mod || s.ctrl || (!mac && s.alt))) return "modifier";
  // Ctrl+Alt is AltGr on Windows and Linux and types a character on many layouts.
  if (!mac && !functionKey && s.mod && s.alt) return "altGr";
  const system = [...SYSTEM, ...(mac ? SYSTEM_MAC : SYSTEM_ELSEWHERE)];
  if (system.some((reserved) => sameShortcut(reserved, s, mac))) return "system";
  return null;
}
