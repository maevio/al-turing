// Nesting by drag (BH-DND-03, ED-30): a block dropped on the lower half of another block, at least
// one indent to the right, becomes that block's last sub-block. An indented marker shows exactly
// that while dragging, and the library's sibling line is hidden meanwhile (BH-DND-02).
import { createExtension } from "@blocknote/core";
import { Plugin } from "prosemirror-state";
import { copyWithoutIds } from "./blockActions";
import classes from "./nestOnDrop.module.css";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;
type EditorView = Editor["prosemirrorView"];

/** How far right of a block's text the pointer has to be to mean "inside" (one indent). */
const INDENT_PX = 24;
const NESTING_CLASS = "bw-nesting";
/** Set while a block is dragged: the formatting toolbar would otherwise cover the blocks above. */
const DRAGGING_CLASS = "bw-block-drag";

interface NestTarget {
  blockId: string;
  content: DOMRect;
}

/** The block a drop at this point would nest into, or null. */
function nestTarget(view: EditorView, event: DragEvent): NestTarget | null {
  if (!event.dataTransfer?.types.includes("blocknote/html")) return null;
  const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!found) return null;
  const $pos = view.state.doc.resolve(found.pos);
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name !== "blockContainer") continue;
    const dom = view.nodeDOM($pos.before(depth));
    // Blocks drawn with React (the notice box) have their content one wrapper further down.
    const content =
      dom instanceof HTMLElement
        ? dom.querySelector(
            ":scope > .bn-block > .bn-block-content, :scope > .bn-block > .bn-react-node-view-renderer > .bn-block-content",
          )
        : null;
    if (!content) return null;
    const rect = content.getBoundingClientRect();
    const lowerHalf = event.clientY >= rect.top + rect.height / 2 && event.clientY <= rect.bottom;
    const indented = event.clientX >= rect.left + INDENT_PX;
    return lowerHalf && indented ? { blockId: String(node.attrs.id), content: rect } : null;
  }
  return null;
}

/** Ids of a block and all blocks below it. */
function subtreeIds(block: typeof schema.Block): string[] {
  return [block.id, ...block.children.flatMap(subtreeIds)];
}

export const NestOnDropExtension = createExtension(({ editor }: { editor: Editor }) => {
  let marker: HTMLDivElement | null = null;
  const hide = () => {
    marker?.remove();
    marker = null;
    document.body.classList.remove(NESTING_CLASS);
  };
  const show = (target: NestTarget) => {
    marker ??= document.body.appendChild(document.createElement("div"));
    marker.className = classes.marker ?? "";
    const left = target.content.left + INDENT_PX;
    marker.style.left = `${left}px`;
    marker.style.top = `${target.content.bottom - 2}px`;
    marker.style.width = `${Math.max(0, target.content.right - left)}px`;
    document.body.classList.add(NESTING_CLASS);
  };

  return {
    key: "nestOnDrop",
    mount({ dom, root, signal }) {
      // Bubble phase: by then the library's handle has put its data on the drag.
      root.addEventListener(
        "dragstart",
        (event) => {
          const drag = event as DragEvent;
          if (drag.dataTransfer?.types.includes("blocknote/html")) {
            document.body.classList.add(DRAGGING_CLASS);
          }
        },
        { signal },
      );
      for (const type of ["dragend", "drop"]) {
        root.addEventListener(type, () => document.body.classList.remove(DRAGGING_CLASS), {
          signal,
          capture: true,
        });
      }
      dom.addEventListener(
        "dragover",
        (event) => {
          const target = nestTarget(editor.prosemirrorView, event);
          if (target) show(target);
          else hide();
        },
        { signal },
      );
      // dragleave also bubbles up when the pointer only moves between elements inside the editor.
      dom.addEventListener(
        "dragleave",
        (event) => {
          const next = event.relatedTarget;
          if (!(next instanceof Node) || !dom.contains(next)) hide();
        },
        { signal },
      );
      for (const type of ["drop", "dragend"]) dom.addEventListener(type, hide, { signal });
      signal.addEventListener("abort", () => {
        hide();
        document.body.classList.remove(DRAGGING_CLASS);
      });
    },
    prosemirrorPlugins: [
      new Plugin({
        props: {
          handleDrop: (view, event, _slice, moved) => {
            const target = nestTarget(view, event);
            hide();
            if (!target) return false;
            const dragged = editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block];
            const draggedIds = new Set(dragged.flatMap(subtreeIds));
            // A block cannot become a sub-block of itself or of one of its own sub-blocks.
            if (draggedIds.has(target.blockId)) return true;
            // Moving keeps the ids; a copy (drag with the copy modifier) gets fresh ones.
            const inserted = moved ? dragged : dragged.map(copyWithoutIds);
            editor.transact(() => {
              if (moved) editor.removeBlocks(dragged);
              const parent = editor.getBlock(target.blockId);
              if (!parent) return;
              const last = parent.children.at(-1);
              if (last) editor.insertBlocks(inserted, last, "after");
              else editor.updateBlock(parent, { children: inserted });
            });
            return true;
          },
        },
      }),
    ],
  };
});
