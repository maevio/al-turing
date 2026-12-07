// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { beforeEach, describe, expect, it } from "vitest";
import { schema } from "./schema";
import { cursorOf, loadViewState, restoreCursor, saveViewState } from "./viewState";

describe("page view state", () => {
  beforeEach(() => localStorage.clear());

  it("remembers cursor and scroll position per page", () => {
    saveViewState("a", { blockId: "b1", offset: 3, scrollTop: 120 });
    expect(loadViewState("a")).toEqual({ blockId: "b1", offset: 3, scrollTop: 120 });
    expect(loadViewState("unknown")).toBeNull();
  });

  it("keeps the 200 pages used most recently", () => {
    for (let index = 0; index < 205; index++) {
      saveViewState(`p${index}`, { blockId: "b", offset: 0, scrollTop: index });
    }
    saveViewState("p2", { blockId: "b", offset: 0, scrollTop: 2 });
    expect(loadViewState("p0")).toBeNull();
    expect(loadViewState("p2")?.scrollTop).toBe(2);
    expect(loadViewState("p204")?.scrollTop).toBe(204);
    expect(loadViewState("p5")).toBeNull();
  });

  it("survives broken stored data", () => {
    localStorage.setItem("ui.pageViews", "{kaputt");
    expect(loadViewState("a")).toBeNull();
    saveViewState("a", { blockId: "b", offset: 1, scrollTop: 0 });
    expect(loadViewState("a")?.offset).toBe(1);
  });

  it("puts the cursor back into the same block and offset", () => {
    const editor = BlockNoteEditor.create({ schema });
    editor.replaceBlocks(editor.document, [
      { type: "paragraph", content: "Erste Zeile" },
      { type: "heading", content: "Zweite Zeile" },
    ]);
    const second = editor.document[1];
    if (!second) throw new Error("missing block");
    restoreCursor(editor, { blockId: second.id, offset: 6 });
    expect(cursorOf(editor)).toEqual({ blockId: second.id, offset: 6 });

    // Offsets beyond the text end at its end; unknown blocks change nothing.
    restoreCursor(editor, { blockId: second.id, offset: 999 });
    expect(cursorOf(editor)).toEqual({ blockId: second.id, offset: "Zweite Zeile".length });
    restoreCursor(editor, { blockId: "gone", offset: 1 });
    expect(cursorOf(editor)?.blockId).toBe(second.id);
  });
});
