import { describe, expect, it, vi } from "vitest";
import { tickTask } from "./editorKeys";

/** Just enough of an editor for the key: where the caret is, and the block it changes. */
function editorAt(block: { type: string; props: Record<string, unknown> }) {
  const updateBlock = vi.fn();
  const editor = {
    prosemirrorView: undefined,
    getTextCursorPosition: () => ({ block }),
    updateBlock,
  } as unknown as Parameters<typeof tickTask>[0];
  return { editor, updateBlock };
}

describe("Cmd/Ctrl+Enter ticks a task (KB-17)", () => {
  it("ticks and unticks the box of a task, on a page and on a canvas alike", () => {
    const open = { type: "checkListItem", props: { checked: false } };
    const { editor, updateBlock } = editorAt(open);
    expect(tickTask(editor)).toBe(true);
    expect(updateBlock).toHaveBeenCalledWith(open, { props: { checked: true } });

    const done = { type: "checkListItem", props: { checked: true } };
    const second = editorAt(done);
    expect(tickTask(second.editor)).toBe(true);
    expect(second.updateBlock).toHaveBeenCalledWith(done, { props: { checked: false } });
  });

  it("leaves other text to the markers and code to the editor", () => {
    for (const type of ["paragraph", "codeBlock", "heading"]) {
      const { editor, updateBlock } = editorAt({ type, props: {} });
      expect(tickTask(editor)).toBe(false);
      expect(updateBlock).not.toHaveBeenCalled();
    }
  });
});
