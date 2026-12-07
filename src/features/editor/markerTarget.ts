// The editor takes a cursor move (a click, the End key) over only with the next selection event of
// the browser, which a quick Cmd+J can overtake (M14-6). The marker would then land on the paragraph
// the cursor just left, and closing the menu would even put the cursor back there. So before the menu
// opens, the editor's selection is brought up to date with the browser's.
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

export function syncSelectionFromDom(view: EditorView): void {
  const selection = document.getSelection();
  const { anchorNode, focusNode } = selection ?? {};
  if (!selection || !anchorNode || !focusNode) return;
  if (!view.dom.contains(anchorNode) || !view.dom.contains(focusNode)) return;
  // Node and table cell selections are the editor's own; the browser has no say there.
  if (!(view.state.selection instanceof TextSelection)) return;
  let anchor: number;
  let head: number;
  try {
    anchor = view.posAtDOM(anchorNode, selection.anchorOffset);
    head = view.posAtDOM(focusNode, selection.focusOffset);
  } catch {
    return;
  }
  const current = view.state.selection;
  if (current.anchor === anchor && current.head === head) return;
  const { doc } = view.state;
  view.dispatch(
    view.state.tr.setSelection(TextSelection.between(doc.resolve(anchor), doc.resolve(head))),
  );
}
