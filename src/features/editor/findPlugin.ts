// Search in the page (SR-02, BH-BIG-04): marks every hit of the query and the current one. The find
// bar sets query and current hit through transaction metadata; the marks are decorations only, so
// the document and its undo history stay untouched.
import { createExtension } from "@blocknote/core";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { findMatches, type Range } from "./findInPage";
import classes from "./findInPage.module.css";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;
type EditorView = NonNullable<Editor["prosemirrorView"]>;

export interface FindState {
  /** The folded query. */
  query: string;
  matches: Range[];
  /** Index of the current hit, -1 without hits. */
  current: number;
}

interface FindMeta {
  query?: string;
  current?: number;
}

const EMPTY: FindState = { query: "", matches: [], current: -1 };
const findKey = new PluginKey<FindState & { decorations: DecorationSet }>("bwFind");

/** Index of the first hit at or after the position (the first hit if there is none). */
const firstFrom = (matches: Range[], position: number) =>
  Math.max(
    matches.findIndex((match) => match.from >= position),
    0,
  );

function nextState(
  previous: FindState,
  meta: FindMeta | undefined,
  tr: Transaction,
  state: EditorState,
): FindState {
  const query = meta?.query ?? previous.query;
  const newQuery = query !== previous.query;
  const matches = newQuery || tr.docChanged ? findMatches(state.doc, query) : previous.matches;
  let current = meta?.current ?? previous.current;
  const before = previous.matches[previous.current];
  if (newQuery && meta?.current === undefined) {
    // Like a browser's search: start at the first hit at or after the cursor.
    current = firstFrom(matches, state.selection.from);
  } else if (tr.docChanged && meta?.current === undefined && before) {
    // Typing elsewhere in the page keeps the current hit where it is.
    current = firstFrom(matches, tr.mapping.map(before.from));
  }
  if (matches.length === 0) return { query, matches, current: -1 };
  // Next after the last hit is the first again, and the other way round.
  return {
    query,
    matches,
    current: ((current % matches.length) + matches.length) % matches.length,
  };
}

function decorations(doc: EditorState["doc"], find: FindState): DecorationSet {
  return DecorationSet.create(
    doc,
    find.matches.map((match, index) =>
      index === find.current
        ? Decoration.inline(match.from, match.to, {
            class: `${classes.hit} ${classes.current}`,
            "data-find": "current",
          })
        : Decoration.inline(match.from, match.to, { class: classes.hit, "data-find": "hit" }),
    ),
  );
}

export const FindInPageExtension = createExtension(() => ({
  key: "findInPage",
  prosemirrorPlugins: [
    new Plugin({
      key: findKey,
      state: {
        init: () => ({ ...EMPTY, decorations: DecorationSet.empty }),
        apply(tr, previous, _old, state) {
          const meta = tr.getMeta(findKey) as FindMeta | undefined;
          if (!meta && (!tr.docChanged || !previous.query)) return previous;
          const find = nextState(previous, meta, tr, state);
          return { ...find, decorations: decorations(state.doc, find) };
        },
      },
      props: {
        decorations: (state) => findKey.getState(state)?.decorations ?? DecorationSet.empty,
      },
    }),
  ],
}));

export function findState(editor: Editor): FindState {
  const state = findKey.getState(editor.prosemirrorState);
  return state ? { query: state.query, matches: state.matches, current: state.current } : EMPTY;
}

/** Sets the (folded) query and/or the current hit. */
export function setFind(editor: Editor, meta: FindMeta): void {
  editor.transact((tr) => tr.setMeta(findKey, meta));
}

/**
 * Opens the collapsed toggle blocks the position lies in (BH-BIG-04). Whether a toggle is open is
 * view state of the library's toggle frame; its own button is the only way to change it.
 */
function openTogglesAround(view: EditorView, position: number): void {
  const $pos = view.state.doc.resolve(position);
  let holder = true;
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).type.name !== "blockContainer") continue;
    // The block holding the hit shows its own text anyway; only blocks around it matter.
    if (holder) {
      holder = false;
      continue;
    }
    const dom = view.nodeDOM($pos.before(depth));
    if (!(dom instanceof HTMLElement)) continue;
    const button = Array.from(dom.querySelectorAll<HTMLElement>(".bn-toggle-button")).find(
      (candidate) => candidate.closest(".bn-block-outer") === dom,
    );
    if (button?.getAttribute("aria-expanded") === "false") button.click();
  }
}

/** Makes the current hit visible: opens collapsed blocks around it and scrolls it to the middle. */
export function revealCurrent(editor: Editor): void {
  const view = editor.prosemirrorView;
  const { matches, current } = findState(editor);
  const hit = matches[current];
  if (!view || !hit) return;
  openTogglesAround(view, hit.from);
  requestAnimationFrame(() =>
    view.dom.querySelector('[data-find="current"]')?.scrollIntoView({ block: "center" }),
  );
}

/** Selects the current hit in the text; false if there is none. */
export function selectCurrent(editor: Editor): boolean {
  const { matches, current } = findState(editor);
  const hit = matches[current];
  if (!hit) return false;
  editor.transact((tr) => tr.setSelection(TextSelection.create(tr.doc, hit.from, hit.to)));
  return true;
}
