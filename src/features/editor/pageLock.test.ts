// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { CollaborationExtension } from "@blocknote/core/yjs";
import { EditorState } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { ySyncPluginKey } from "y-prosemirror";
import * as Y from "yjs";
import { PageLockExtension, passesLock, setPageLock } from "./pageLock";
import { CONTENT_FRAGMENT, schema } from "./schema";

/** An editor on screen: without a view the editor keeps no plugins, the protection included. */
function mounted(doc?: Y.Doc) {
  const sync = doc
    ? [CollaborationExtension({ fragment: doc.getXmlFragment(CONTENT_FRAGMENT), user: USER })]
    : [];
  const editor = BlockNoteEditor.create({ schema, extensions: [...sync, PageLockExtension()] });
  const element = document.createElement("div");
  document.body.append(element);
  editor.mount(element);
  return editor;
}

const USER = { name: "Test", color: "#000000" };

function editorWith(markdown: string, doc?: Y.Doc) {
  const editor = mounted(doc);
  editor.replaceBlocks(editor.document, editor.tryParseMarkdownToBlocks(markdown));
  return editor;
}

const texts = (editor: ReturnType<typeof editorWith>) =>
  editor.document.map((block) =>
    Array.isArray(block.content)
      ? block.content.map((part) => ("text" in part ? part.text : "")).join("")
      : "",
  );

describe("protected pages (ED-40)", () => {
  it("lets only changes from the page's document through", () => {
    const editor = editorWith("Hallo");
    const state = EditorState.create({ doc: editor.prosemirrorState.doc, schema: editor.pmSchema });
    expect(passesLock(state.tr.insertText("x", 3))).toBe(false);
    expect(passesLock(state.tr.insertText("x", 3).setMeta(ySyncPluginKey, {}))).toBe(true);
    expect(passesLock(state.tr.setMeta("editable", true))).toBe(true);
  });

  it("keeps the blocks while protected and lets them change again afterwards", () => {
    const editor = editorWith("Erster\n\nZweiter");
    const [first] = editor.document;
    if (!first) throw new Error("no block");
    setPageLock(editor, true);
    editor.updateBlock(first.id, { content: "Geändert" });
    editor.removeBlocks([first.id]);
    expect(texts(editor)).toEqual(["Erster", "Zweiter"]);
    expect(editor.isEditable).toBe(false);

    setPageLock(editor, false);
    editor.updateBlock(first.id, { content: "Geändert" });
    expect(texts(editor)).toEqual(["Geändert", "Zweiter"]);
    expect(editor.isEditable).toBe(true);
  });

  it("still shows what arrives through the page's document", () => {
    const here = new Y.Doc();
    const elsewhere = new Y.Doc();
    here.on("update", (update: Uint8Array) => Y.applyUpdate(elsewhere, update));
    elsewhere.on("update", (update: Uint8Array) => Y.applyUpdate(here, update));
    const protectedEditor = editorWith("Erster", here);
    const other = mounted(elsewhere);
    expect(texts(other)).toEqual(["Erster"]);

    setPageLock(protectedEditor, true);
    const [first] = other.document;
    if (!first) throw new Error("no block");
    other.updateBlock(first.id, { content: "Von anderswo" });
    expect(texts(protectedEditor)).toEqual(["Von anderswo"]);
    expect(here.getXmlFragment(CONTENT_FRAGMENT).toString()).toContain("Von anderswo");
  });
});
