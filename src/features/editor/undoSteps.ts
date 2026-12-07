// Undo steps (BH-UR-02, BH-UR-08, BH-UR-09). Yjs' undo manager merges every change within 0.5 s
// into one step. That is right for typing, but a shortcut that turns "# " into a heading, a format
// change, a paste or a block action must each be a step of their own, and so must typing after a
// cursor jump or after switching between inserting and deleting.
import { createExtension } from "@blocknote/core";
import { Plugin, type Transaction } from "prosemirror-state";
import { ReplaceStep } from "prosemirror-transform";
import { ySyncPluginKey, yUndoPluginKey } from "y-prosemirror";

export type ChangeKind = "insert" | "delete" | "other";

/** True if a typing transaction starts at the caret where the previous change left it. */
function continuesAt(tr: Transaction, caret: number | null): boolean {
  const step = tr.steps[0];
  if (caret === null || !(step instanceof ReplaceStep)) return true;
  const { from, to } = step as ReplaceStep & { from: number; to: number };
  return from === caret || to === caret;
}

/**
 * "insert"/"delete" for plain typing inside one text block, "other" for every other document
 * change (structure, formatting, paste, drop, cut), null if the document did not change.
 */
export function changeKind(tr: Transaction): ChangeKind | null {
  if (!tr.docChanged) return null;
  const uiEvent = tr.getMeta("uiEvent");
  if (uiEvent === "paste" || uiEvent === "drop" || uiEvent === "cut") return "other";
  let kind: ChangeKind | null = null;
  for (const [index, step] of tr.steps.entries()) {
    if (!(step instanceof ReplaceStep)) return "other";
    const { from, to, slice } = step as ReplaceStep & { from: number; to: number };
    if (slice.openStart > 0 || slice.openEnd > 0) return "other";
    let textOnly = true;
    slice.content.forEach((node) => {
      if (!node.isText) textOnly = false;
    });
    const doc = tr.docs[index];
    if (!textOnly || !doc) return "other";
    const start = doc.resolve(from);
    if (!start.parent.isTextblock || !start.sameParent(doc.resolve(to))) return "other";
    const stepKind = slice.size > 0 ? "insert" : "delete";
    if (kind !== null && kind !== stepKind) return "other";
    kind = stepKind;
  }
  return kind;
}

export const UndoStepsExtension = createExtension(() => {
  let previous: ChangeKind | null = null;
  let caret: number | null = null;
  return {
    key: "undoSteps",
    prosemirrorPlugins: [
      new Plugin({
        // Runs before the sync plugin turns the change into a Yjs transaction, so stopping the
        // capture here makes that transaction start a new undo step.
        filterTransaction: (tr, state) => {
          const sync = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined;
          if (sync?.isChangeOrigin) return true; // undo/redo or changes from elsewhere
          const kind = changeKind(tr);
          // Chromium may report a click only together with the next key press, so a typing change
          // away from the last caret position counts as a cursor jump as well.
          const cursorJump =
            (kind === null && tr.selectionSet) ||
            ((kind === "insert" || kind === "delete") && !continuesAt(tr, caret));
          const newStep =
            cursorJump ||
            kind === "other" ||
            previous === "other" ||
            (kind !== null && kind !== previous);
          if (newStep) yUndoPluginKey.getState(state)?.undoManager?.stopCapturing();
          if (kind !== null) previous = kind;
          else if (cursorJump) previous = null;
          caret = tr.selection.head;
          return true;
        },
      }),
    ],
  };
});
