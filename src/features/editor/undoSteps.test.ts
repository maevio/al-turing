// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { EditorState, TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { schema } from "./schema";
import { changeKind } from "./undoSteps";

function stateWith(markdown: string) {
  const editor = BlockNoteEditor.create({ schema });
  editor.replaceBlocks(editor.document, editor.tryParseMarkdownToBlocks(markdown));
  return EditorState.create({ doc: editor.prosemirrorState.doc, schema: editor.pmSchema });
}

/** Position right after the given text in the document. */
function positionAfter(state: EditorState, text: string): number {
  let found = -1;
  state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text?.includes(text)) {
      found = pos + (node.text?.indexOf(text) ?? 0) + text.length;
    }
  });
  return found;
}

describe("undo step kinds", () => {
  it("typing and deleting inside one block are plain typing", () => {
    const state = stateWith("Hallo Welt");
    const at = positionAfter(state, "Hallo");
    expect(changeKind(state.tr.insertText("!", at))).toBe("insert");
    expect(changeKind(state.tr.delete(at - 1, at))).toBe("delete");
    expect(changeKind(state.tr.setSelection(TextSelection.create(state.doc, at)))).toBeNull();
  });

  it("formatting, block changes and pastes are steps of their own", () => {
    const state = stateWith("Hallo Welt\n\nZweiter");
    const at = positionAfter(state, "Hallo");
    const bold = state.schema.marks.bold;
    if (!bold) throw new Error("schema without bold");
    expect(changeKind(state.tr.addMark(at - 5, at, bold.create()))).toBe("other");
    const heading = state.schema.nodes.heading;
    if (!heading) throw new Error("schema without heading");
    const textblock = state.doc.resolve(at).before();
    expect(changeKind(state.tr.setNodeMarkup(textblock, heading, { level: 1 }))).toBe("other");
    expect(changeKind(state.tr.delete(at, positionAfter(state, "Zwei")))).toBe("other");
    const pasted = state.tr.insertText("x", at).setMeta("uiEvent", "paste");
    expect(changeKind(pasted)).toBe("other");
    const mixed = state.tr.insertText("x", at).delete(at - 2, at - 1);
    expect(changeKind(mixed)).toBe("other");
  });
});
