// Undo/redo pressed outside the text – on the block handle, in its menu, on a button inside a block
// or with nothing focused (the library blurs the editor after a drag; WebKit does not focus clicked
// buttons) – belongs to this editor. Otherwise the webview's own undo would act on the page's DOM.
import { type RefObject, useEffect } from "react";
import { historyAction, inEditorText } from "./historyKeys";

interface UndoableEditor {
  domElement: HTMLElement | undefined;
  undo: () => unknown;
  redo: () => unknown;
}

export function useHistoryKeys(
  editor: UndoableEditor,
  area: RefObject<HTMLElement | null>,
  active: boolean,
): void {
  useEffect(() => {
    // Hidden pages stay mounted (BH-UR-06); only the visible one may react.
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Already handled, e.g. by the editor itself for a checkbox in a block: never undo twice.
      if (event.defaultPrevented) return;
      const target = event.target as Node;
      const inText = inEditorText(target, editor.domElement);
      const nearEditor = target === document.body || (area.current?.contains(target) ?? false);
      if (inText || !nearEditor) return;
      const action = historyAction(event);
      if (!action) return;
      event.preventDefault();
      if (action === "undo") editor.undo();
      else editor.redo();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [editor, area, active]);
}
