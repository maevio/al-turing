// How a keyboard shortcut is written next to a command: with symbols on macOS (⇧⌘F), with key names
// elsewhere (Strg+Umschalt+F). The key names come from the translations.

export const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

export interface Shortcut {
  /** Cmd on macOS, Ctrl elsewhere. */
  mod?: boolean;
  /** The Control key on every system, as in Ctrl+Tab. */
  ctrl?: boolean;
  /** Option on macOS. */
  alt?: boolean;
  shift?: boolean;
  /** What `KeyboardEvent.key` says for the key, or "Space". */
  key: string;
}

export interface KeyNames {
  mod: string;
  alt: string;
  shift: string;
  space: string;
}

// Keys whose name would be longer than their symbol. The minus of a key reads as a dash otherwise.
const SYMBOLS: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Escape: "Esc",
  "-": "−",
};

function keyText(key: string, names: KeyNames, mac: boolean): string {
  if (key === "Enter") return mac ? "↩" : "Enter";
  if (key === "Space") return names.space;
  return SYMBOLS[key] ?? key;
}

export function shortcutText(shortcut: Shortcut, names: KeyNames, mac = isMac): string {
  const key = keyText(shortcut.key, names, mac);
  if (mac) {
    // Apple's order of the modifier symbols.
    return [
      shortcut.ctrl ? "⌃" : "",
      shortcut.alt ? "⌥" : "",
      shortcut.shift ? "⇧" : "",
      shortcut.mod ? "⌘" : "",
      key,
    ].join("");
  }
  return [
    shortcut.mod || shortcut.ctrl ? names.mod : null,
    shortcut.alt ? names.alt : null,
    shortcut.shift ? names.shift : null,
    key,
  ]
    .filter(Boolean)
    .join("+");
}

/** The value of `aria-keyshortcuts` for a shortcut, e.g. "Meta+Shift+L"; none without a key. */
export function ariaKeys(shortcut: Shortcut | undefined, mac = isMac): string | undefined {
  if (!shortcut) return undefined;
  return [
    mac && shortcut.mod ? "Meta" : null,
    (mac ? shortcut.ctrl : shortcut.mod || shortcut.ctrl) ? "Control" : null,
    shortcut.alt ? "Alt" : null,
    shortcut.shift ? "Shift" : null,
    shortcut.key,
  ]
    .filter(Boolean)
    .join("+");
}

/** Whether a click asks for a new tab (M21-1): Cmd+click on the Mac, Ctrl+click elsewhere. */
export function wantsNewTab(event: { metaKey: boolean; ctrlKey: boolean }, mac = isMac): boolean {
  return mac ? event.metaKey : event.ctrlKey;
}
