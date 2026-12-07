// Paragraph markers in the text (M14-6, D-99): small symbols at the start of each marked paragraph,
// drawn as decorations (like the hits of the find bar), so the document and its history stay as they
// are. The markers live in the page's own map beside the content; a change there redraws them.
import { type BlockNoteEditor, createExtension, type ExtensionOptions } from "@blocknote/core";
import { type EditorState, Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { createRoot, type Root } from "react-dom/client";
import type * as Y from "yjs";
import { MarkerIcon } from "../markers/MarkerIcon";
import { type Assigned, assignedMap, blockMarkers, type MarkerDef } from "../markers/markers";
import classes from "./markers.module.css";
import { syncSelectionFromDom } from "./markerTarget";

/** What the decorations need from the page and the workspace; read anew on every redraw. */
export interface MarkerSource {
  doc: Y.Doc;
  defs: () => MarkerDef[];
  /** "Wichtig", or for a checkable marker e.g. "Aufgabe (erledigt)". */
  label: (def: MarkerDef, done: boolean) => string;
  onToggleDone: (blockId: string, markerId: string) => void;
}

const markerKey = new PluginKey<DecorationSet>("bwMarkers");
const roots = new WeakMap<HTMLElement, Root>();

function MarkerRow({
  blockId,
  shown,
  source,
}: {
  blockId: string;
  shown: { def: MarkerDef; doneAt: number | null }[];
  source: MarkerSource;
}) {
  return (
    <>
      {shown.map(({ def, doneAt }) =>
        def.checkable ? (
          // biome-ignore lint/a11y/useSemanticElements: inside the editor's text a native input would take the editor's focus and cursor.
          <span
            key={def.id}
            role="checkbox"
            tabIndex={-1}
            aria-checked={doneAt !== null}
            aria-label={source.label(def, doneAt !== null)}
            title={source.label(def, doneAt !== null)}
            className={classes.marker}
            data-checkable
            data-done={doneAt !== null || undefined}
            // Keeps the cursor where it is.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => source.onToggleDone(blockId, def.id)}
            onKeyDown={() => undefined}
          >
            <MarkerIcon symbol={def.symbol} checkable done={doneAt !== null} />
          </span>
        ) : (
          <span
            key={def.id}
            role="img"
            aria-label={source.label(def, false)}
            title={source.label(def, false)}
            className={classes.marker}
          >
            <MarkerIcon symbol={def.symbol} />
          </span>
        ),
      )}
    </>
  );
}

function decorations(state: EditorState, source: MarkerSource): DecorationSet {
  const assigned = blockMarkers(source.doc);
  if (assigned.size === 0) return DecorationSet.empty;
  const defs = new Map(source.defs().map((def) => [def.id, def]));
  const found: Decoration[] = [];
  state.doc.descendants((node, position) => {
    // Only the block levels: the text inside the blocks is never visited (every change redraws).
    if (node.type.name === "blockGroup") return true;
    if (node.type.name !== "blockContainer") return false;
    const markers: Assigned[] | undefined = assigned.get(String(node.attrs.id));
    const content = node.firstChild;
    // Only paragraphs with text get symbols (headings, lists, quotes …); a table or an image not.
    if (!markers || !content?.isTextblock) return true;
    const shown = markers.flatMap(({ markerId, doneAt }) => {
      const def = defs.get(markerId);
      return def ? [{ def, doneAt }] : [];
    });
    if (shown.length === 0) return true;
    const blockId = String(node.attrs.id);
    // A key that changes with what is shown: unchanged symbols keep their DOM.
    const key = `${blockId}:${shown.map(({ def, doneAt }) => `${def.id}.${def.symbol}.${def.name}.${def.checkable}.${doneAt}`).join("|")}`;
    found.push(
      Decoration.widget(
        position + 2,
        () => {
          const box = document.createElement("span");
          box.className = classes.markers ?? "";
          box.contentEditable = "false";
          box.dataset.markers = blockId;
          const root = createRoot(box);
          roots.set(box, root);
          root.render(<MarkerRow blockId={blockId} shown={shown} source={source} />);
          return box;
        },
        {
          side: -1,
          key,
          ignoreSelection: true,
          destroy: (box) => {
            const root = roots.get(box as HTMLElement);
            // Not while the editor may be inside React's rendering.
            if (root) setTimeout(() => root.unmount(), 0);
          },
        },
      ),
    );
    return true;
  });
  return DecorationSet.create(state.doc, found);
}

/** Redraws the symbols, e.g. after a marker was renamed. */
export const REDRAW_MARKERS = markerKey;

type TickEditor = Pick<
  BlockNoteEditor,
  "prosemirrorView" | "getTextCursorPosition" | "updateBlock"
>;

/**
 * Cmd/Ctrl+Enter, also with Shift: the first checkable marker of the text. A task ticks its own box
 * instead (editorKeys.ts, also on a canvas, where markers are not shown).
 */
function tick(editor: TickEditor, source: MarkerSource): boolean {
  if (editor.prosemirrorView) syncSelectionFromDom(editor.prosemirrorView);
  const { block } = editor.getTextCursorPosition();
  // In code the key leaves the block, as the editor has it.
  if (block.type === "codeBlock" || block.type === "checkListItem") return false;
  const checkable = new Set(
    source
      .defs()
      .filter((def) => def.checkable)
      .map((def) => def.id),
  );
  const first = blockMarkers(source.doc)
    .get(block.id)
    ?.find((one) => checkable.has(one.markerId));
  if (!first) return false;
  source.onToggleDone(block.id, first.markerId);
  return true;
}

export const MarkerExtension = createExtension(
  ({ options: source }: ExtensionOptions<MarkerSource>) => ({
    key: "paragraphMarkers",
    keyboardShortcuts: {
      // Ticks off a task (KB-17), otherwise the first checkable marker of the paragraph; without one
      // the key stays the editor's (leaving a code block).
      ...Object.fromEntries(
        ["Mod-Enter", "Mod-Shift-Enter"].map((keys) => [
          keys,
          ({ editor }: { editor: TickEditor }) => tick(editor, source),
        ]),
      ),
    },
    prosemirrorPlugins: [
      new Plugin<DecorationSet>({
        key: markerKey,
        state: {
          init: (_config, state) => decorations(state, source),
          apply: (tr, previous, _old, state) =>
            tr.docChanged || tr.getMeta(markerKey) ? decorations(state, source) : previous,
        },
        props: {
          decorations: (state) => markerKey.getState(state) ?? DecorationSet.empty,
        },
        view: (view) => {
          // A change of the markers (here, by undo, or from another device) redraws them – after the
          // Yjs transaction, not inside it.
          const map = assignedMap(source.doc);
          const redraw = () =>
            queueMicrotask(() => {
              if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(markerKey, true));
            });
          map.observeDeep(redraw);
          return { destroy: () => map.unobserveDeep(redraw) };
        },
      }),
    ],
  }),
);
