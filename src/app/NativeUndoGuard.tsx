// The webview's own undo must never act on the app's pages. It runs whenever Cmd/Ctrl+Z reaches it
// unhandled – for example in the moment after opening another page, before that page's editor took
// over the keys – and then reverts the last typing anywhere in the DOM, also in a hidden page (a
// text on a canvas was found shortened that way). Every part of the app handles its own undo, so
// what is still unhandled when the key arrives at the window is stopped here. Only plain input
// fields keep the webview's undo for their typing.
import { useEffect } from "react";
import { historyAction } from "../features/editor/historyKeys";

/** Whether the webview's own undo is right here: typing in a plain field. */
export function keepsNativeUndo(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

export function NativeUndoGuard() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !historyAction(event) || keepsNativeUndo(event.target)) return;
      event.preventDefault();
    };
    // On the window, after the bubbling phase: every handler of the app has had its turn.
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return null;
}
