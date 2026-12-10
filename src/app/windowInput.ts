// What the webview would do on its own as a browser, held back in the desktop app (D-146). On
// Windows its keys reload the window (F5, Ctrl+R) and drop what is still on its way to the core, open
// a find bar, print the whole window or save it as a web page; its own menu offers "Back", "Refresh"
// and "Save as". The app answers these keys itself where it has a command for them; a key nobody
// answered does nothing. Text fields and selected text keep the system's menu with cut, copy, paste
// and spelling.
import { isMac } from "../ui/shortcuts";

type KeyPress = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** Keys a browser acts on whatever the modifiers: find next, reload, caret browsing, media keys. */
const BROWSER_KEYS = new Set([
  "F3",
  "F5",
  "F7",
  "BrowserBack",
  "BrowserForward",
  "BrowserRefresh",
  "BrowserSearch",
  "BrowserHome",
  "BrowserFavorites",
  "BrowserStop",
]);

/** Letters a browser acts on with Ctrl: reload, find, print, save, source, open, downloads, history. */
const BROWSER_LETTERS = new Set(["r", "f", "g", "p", "s", "u", "o", "j", "h"]);

/**
 * Whether the webview would answer a key press as a browser does (Windows and Linux). Ctrl+Alt is
 * left alone: on Windows it is AltGr, which types characters.
 */
export function isBrowserKey(event: KeyPress): boolean {
  if (BROWSER_KEYS.has(event.key)) return true;
  if (event.ctrlKey && !event.altKey && !event.metaKey) {
    return BROWSER_LETTERS.has(event.key.toLowerCase());
  }
  // Back and forward through the window's own history.
  return (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    (event.key === "ArrowLeft" || event.key === "ArrowRight")
  );
}

/** Text fields whose system menu cuts, copies, pastes and corrects spelling. */
const TEXT_INPUTS = new Set(["text", "search", "url", "email", "tel", "password", "number"]);

/**
 * Whether a right click keeps the system's menu: on a text field, in editable text or on selected
 * text. Elsewhere the menu would only offer what a browser does with its page.
 */
export function keepsSystemMenu(target: EventTarget | null, selection: Selection | null): boolean {
  if (selection && !selection.isCollapsed && selection.toString().trim() !== "") return true;
  if (!(target instanceof Element)) return false;
  const field = target.closest("input, textarea, [contenteditable]");
  if (field instanceof HTMLInputElement) return TEXT_INPUTS.has(field.type);
  if (field instanceof HTMLTextAreaElement) return true;
  return field !== null && field.getAttribute("contenteditable") !== "false";
}

/** Which way the side buttons of a mouse go through the opened pages; null for other buttons. */
export function mouseHistoryStep(button: number): "back" | "forward" | null {
  if (button === 3) return "back";
  if (button === 4) return "forward";
  return null;
}

/**
 * Holds back the browser's keys (not on macOS, where the webview has none and Cmd+H hides the app)
 * and its menu. Listens last, on the window, and only acts on what no part of the app has handled.
 * Returns how to stop.
 */
export function installWindowGuards(target: Window = window, mac = isMac): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (!event.defaultPrevented && isBrowserKey(event)) event.preventDefault();
  };
  const onMenu = (event: MouseEvent) => {
    if (!event.defaultPrevented && !keepsSystemMenu(event.target, target.getSelection())) {
      event.preventDefault();
    }
  };
  if (!mac) target.addEventListener("keydown", onKey);
  target.addEventListener("contextmenu", onMenu);
  return () => {
    target.removeEventListener("keydown", onKey);
    target.removeEventListener("contextmenu", onMenu);
  };
}
