// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { historyAction, inEditorText } from "./historyKeys";

const keys = (
  key: string,
  mods: Partial<Record<"meta" | "ctrl" | "shift" | "alt", boolean>> = {},
) => ({
  key,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
});

describe("historyAction", () => {
  it("maps the macOS shortcuts", () => {
    expect(historyAction(keys("z", { meta: true }))).toBe("undo");
    expect(historyAction(keys("Z", { meta: true, shift: true }))).toBe("redo");
  });

  it("maps the Windows and Linux shortcuts", () => {
    expect(historyAction(keys("z", { ctrl: true }))).toBe("undo");
    expect(historyAction(keys("y", { ctrl: true }))).toBe("redo");
    expect(historyAction(keys("Z", { ctrl: true, shift: true }))).toBe("redo");
  });

  it("ignores everything else", () => {
    expect(historyAction(keys("z"))).toBeNull();
    expect(historyAction(keys("z", { meta: true, alt: true }))).toBeNull();
    expect(historyAction(keys("y", { meta: true }))).toBeNull();
    expect(historyAction(keys("b", { meta: true }))).toBeNull();
  });
});

describe("inEditorText", () => {
  it("counts the text, but not a button inside a block, as the editor's own (TPL-06)", () => {
    document.body.innerHTML = `
      <div class="bn-editor" contenteditable="true">
        <p id="text">Hallo</p>
        <div contenteditable="false"><button id="button">Los</button><input id="field" /></div>
        <div contenteditable="false"><input id="box" type="checkbox" /></div>
      </div>
      <button id="outside">Seite</button>`;
    const editor = document.querySelector<HTMLElement>(".bn-editor") ?? undefined;
    const at = (id: string) => document.getElementById(id) as HTMLElement;
    expect(inEditorText(at("text"), editor)).toBe(true);
    expect(inEditorText(at("text").firstChild as Node, editor)).toBe(true);
    expect(inEditorText(at("button"), editor)).toBe(false);
    expect(inEditorText(at("box"), editor)).toBe(false);
    // A text field keeps its own undo.
    expect(inEditorText(at("field"), editor)).toBe(true);
    expect(inEditorText(at("outside"), editor)).toBe(false);
    expect(inEditorText(at("text"), undefined)).toBe(false);
  });
});
