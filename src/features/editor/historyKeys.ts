// Undo/redo shortcuts pressed while the focus is outside the editor's text (block handle, its menu,
// nothing at all). Without routing them to the editor, the webview's own undo would act on the
// page's DOM (WebKit then reverts more than the last action).

export type HistoryAction = "undo" | "redo";

type Keys = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/** Cmd/Ctrl+Z undoes; Cmd/Ctrl+Shift+Z and Ctrl+Y redo (KB-07). */
export function historyAction(event: Keys): HistoryAction | null {
  if (event.altKey || !(event.metaKey || event.ctrlKey)) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && event.ctrlKey && !event.shiftKey) return "redo";
  return null;
}

// Fields where Cmd/Ctrl+Z belongs to what was typed into them.
const TEXT_INPUTS = new Set(["text", "search", "url", "email", "number", "tel", "password"]);

/**
 * Whether a key pressed on `target` goes to the editor's own undo. A control of the app inside a
 * block (the button of a content button, TPL-06) sits in a part that is not editable: the editor
 * ignores keys from there, so they count as pressed outside the text. A text field there keeps its
 * own undo.
 */
export function inEditorText(target: Node, editorDom: HTMLElement | undefined): boolean {
  if (!editorDom?.contains(target)) return false;
  const element = target instanceof Element ? target : target.parentElement;
  const island = element?.closest('[contenteditable="false"]');
  if (!island || !editorDom.contains(island)) return true;
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && TEXT_INPUTS.has(element.type))
  );
}
