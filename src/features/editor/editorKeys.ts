// Keyboard rules of the editor that the library does not have: two-step "select all" (BH-SEL-04),
// the "paste as plain text" shortcut (KB-09), splitting a heading or quote without turning the
// second part into a paragraph (BH-FOC-05), strikethrough with Shift+Cmd/Ctrl+X (KB-12), text types
// with Alt+Shift outside macOS (KB-15) and ticking a task with Cmd/Ctrl+Enter (KB-17), on pages and on
// a canvas alike. The overview of all keys is src/ui/shortcutCatalog.ts.
import { type BlockNoteEditor, createExtension } from "@blocknote/core";
import { TextSelection } from "prosemirror-state";
import { isMac } from "../../ui/shortcuts";
import { syncSelectionFromDom } from "./markerTarget";
import { plainPaste } from "./paste";

type KeyEditor = Pick<BlockNoteEditor, "getTextCursorPosition" | "updateBlock" | "schema">;

/** What the library's Cmd/Ctrl+Alt+0–3 do: the text of the block becomes a paragraph or a heading. */
function setTextType(editor: KeyEditor, level: number): boolean {
  const { block } = editor.getTextCursorPosition();
  if (editor.schema.blockSchema[block.type]?.content !== "inline") return false;
  editor.updateBlock(
    block,
    level === 0 ? { type: "paragraph", props: {} } : { type: "heading", props: { level } },
  );
  return true;
}

function setQuote(editor: KeyEditor): boolean {
  const { block } = editor.getTextCursorPosition();
  if (editor.schema.blockSchema[block.type]?.content !== "inline") return false;
  editor.updateBlock(block, { type: "quote", props: {} });
  return true;
}

// Ctrl+Alt is AltGr on Windows: on a German keyboard Ctrl+Alt+2 types "²" and Ctrl+Alt+Q an "@"
// before the library's keys could act. Alt+Shift does the same there, on Linux as well (KB-15). On
// macOS Option+Shift types characters, and Option+Cmd works, so nothing is added.
const TEXT_TYPE_KEYS: Record<string, (props: { editor: KeyEditor }) => boolean> = isMac
  ? {}
  : {
      ...Object.fromEntries(
        [0, 1, 2, 3].map((level) => [
          `Alt-Shift-${level}`,
          ({ editor }: { editor: KeyEditor }) => setTextType(editor, level),
        ]),
      ),
      "Alt-Shift-q": ({ editor }) => setQuote(editor),
      "Alt-Shift-Q": ({ editor }) => setQuote(editor),
    };

type TickEditor = Pick<
  BlockNoteEditor,
  "prosemirrorView" | "getTextCursorPosition" | "updateBlock"
>;

/** Cmd/Ctrl+Enter, also with Shift, in a task ticks its box; other text is left to the markers. */
export function tickTask(editor: TickEditor): boolean {
  if (editor.prosemirrorView) syncSelectionFromDom(editor.prosemirrorView);
  const { block } = editor.getTextCursorPosition();
  if (block.type !== "checkListItem") return false;
  editor.updateBlock(block, { props: { checked: !block.props.checked } });
  return true;
}

// Block types whose second part the library would turn into a paragraph when split in the middle.
const KEEP_TYPE_ON_SPLIT = new Set(["heading", "quote"]);

/**
 * Enter in the middle of a heading or quote: both parts keep the type, and the sub-blocks stay
 * with the second part. At the start or end of the text the library's rules apply.
 */
function splitKeepingType({
  editor,
}: {
  editor: Pick<BlockNoteEditor, "prosemirrorState" | "transact">;
}): boolean {
  const { $from, empty } = editor.prosemirrorState.selection;
  const text = $from.parent;
  const inside = $from.parentOffset > 0 && $from.parentOffset < text.content.size;
  if (!empty || !text.isTextblock || !inside || !KEEP_TYPE_ON_SPLIT.has(text.type.name)) {
    return false;
  }
  const container = $from.node($from.depth - 1);
  editor.transact((tr) => {
    // The new block gets no id here; the editor assigns a fresh one.
    tr.split($from.pos, 2, [{ type: container.type, attrs: { ...container.attrs, id: null } }]);
    // Skip the closing and opening tokens of the text and its block container.
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + 4)).scrollIntoView();
  });
  return true;
}

export const EditorKeysExtension = createExtension(() => ({
  key: "editorKeys",
  keyboardShortcuts: {
    Enter: splitKeepingType,
    // First press: the text of the current block. Second press (or in an empty block): the page,
    // which is the library's default.
    "Mod-a": ({ editor }) => {
      const state = editor.prosemirrorState;
      const { $from, $to, from, to } = state.selection;
      if (!$from.parent.isTextblock || !$from.sameParent($to)) return false;
      const [start, end] = [$from.start(), $from.end()];
      if (start === end || (from === start && to === end)) return false;
      editor.transact((tr) => tr.setSelection(TextSelection.create(tr.doc, start, end)));
      return true;
    },
    // The library strikes through with Shift+Cmd/Ctrl+S; the usual key works too. With Shift held
    // the key arrives as "X", so both spellings are registered.
    ...Object.fromEntries(
      ["Mod-Shift-x", "Mod-Shift-X"].map((keys) => [
        keys,
        ({ editor }: { editor: Pick<BlockNoteEditor, "toggleStyles"> }) => {
          editor.toggleStyles({ strike: true });
          return true;
        },
      ]),
    ),
    ...TEXT_TYPE_KEYS,
    ...Object.fromEntries(
      ["Mod-Enter", "Mod-Shift-Enter"].map((keys) => [
        keys,
        ({ editor }: { editor: TickEditor }) => tickTask(editor),
      ]),
    ),
    // The browser performs the paste; the handler then inserts plain text only. With Shift held
    // the key arrives as "V", so both spellings are registered.
    ...Object.fromEntries(
      ["Mod-Shift-v", "Mod-Shift-V", "Mod-Alt-Shift-v", "Mod-Alt-Shift-V"].map((keys) => [
        keys,
        () => {
          plainPaste.requestedAt = Date.now();
          return false;
        },
      ]),
    ),
  },
}));
