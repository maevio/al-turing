// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import {
  installWindowGuards,
  isBrowserKey,
  keepsSystemMenu,
  mouseHistoryStep,
} from "./windowInput";

const press = (key: string, modifiers: Partial<KeyboardEventInit> = {}) =>
  isBrowserKey({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  });

describe("D-146 keys the webview would answer as a browser", () => {
  it("reloading, finding, printing and saving the window", () => {
    expect(press("F5")).toBe(true);
    expect(press("F5", { ctrlKey: true })).toBe(true);
    expect(press("r", { ctrlKey: true })).toBe(true);
    expect(press("R", { ctrlKey: true, shiftKey: true })).toBe(true);
    for (const letter of ["f", "g", "p", "s", "u", "o", "j", "h"]) {
      expect(press(letter, { ctrlKey: true })).toBe(true);
    }
    expect(press("F3")).toBe(true);
    expect(press("F7")).toBe(true);
    expect(press("BrowserBack")).toBe(true);
    expect(press("ArrowLeft", { altKey: true })).toBe(true);
    expect(press("ArrowRight", { altKey: true })).toBe(true);
  });

  it("leaves typing, the app's own keys and AltGr alone", () => {
    expect(press("r")).toBe(false);
    expect(press("k", { ctrlKey: true })).toBe(false);
    expect(press("z", { ctrlKey: true })).toBe(false);
    expect(press("ArrowLeft")).toBe(false);
    expect(press("ArrowLeft", { ctrlKey: true })).toBe(false);
    // Ctrl+Alt is AltGr on Windows: on a German keyboard AltGr+Q types "@", AltGr+E "€".
    expect(press("@", { ctrlKey: true, altKey: true })).toBe(false);
    expect(press("e", { ctrlKey: true, altKey: true })).toBe(false);
    expect(press("F2")).toBe(false);
    expect(press("F12")).toBe(false);
  });
});

describe("D-146 the system's menu on a right click", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.getSelection()?.removeAllRanges();
  });

  it("stays in text fields and editable text", () => {
    document.body.innerHTML = `
      <input id="text" type="text"><input id="box" type="checkbox"><textarea id="area"></textarea>
      <div contenteditable="true"><p id="para">Text</p><span contenteditable="false" id="island">x</span></div>
      <button id="button">Knopf</button>`;
    const at = (id: string) => document.getElementById(id);
    expect(keepsSystemMenu(at("text"), null)).toBe(true);
    expect(keepsSystemMenu(at("area"), null)).toBe(true);
    expect(keepsSystemMenu(at("para"), null)).toBe(true);
    expect(keepsSystemMenu(at("box"), null)).toBe(false);
    expect(keepsSystemMenu(at("island"), null)).toBe(false);
    expect(keepsSystemMenu(at("button"), null)).toBe(false);
    expect(keepsSystemMenu(null, null)).toBe(false);
  });

  it("stays on selected text", () => {
    document.body.innerHTML = `<p id="para">Ein Satz zum Kopieren</p>`;
    const para = document.getElementById("para") as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(para);
    window.getSelection()?.addRange(range);
    expect(keepsSystemMenu(para, window.getSelection())).toBe(true);
  });
});

describe("D-146 the side buttons of a mouse", () => {
  it("go back and forward", () => {
    expect(mouseHistoryStep(3)).toBe("back");
    expect(mouseHistoryStep(4)).toBe("forward");
    expect(mouseHistoryStep(0)).toBe(null);
    expect(mouseHistoryStep(2)).toBe(null);
  });
});

describe("D-146 the guards on the window", () => {
  const key = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", { cancelable: true, bubbles: true, ...init });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const rightClick = (target: EventTarget) => {
    const event = new MouseEvent("contextmenu", { cancelable: true, bubbles: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it("hold back the browser's keys and menu, but not text fields", () => {
    const stop = installWindowGuards(window, false);
    document.body.innerHTML = `<input id="field"><div id="plain">Fläche</div>`;
    expect(key({ key: "F5" })).toBe(true);
    expect(key({ key: "r", ctrlKey: true })).toBe(true);
    expect(key({ key: "a" })).toBe(false);
    expect(rightClick(document.getElementById("plain") as HTMLElement)).toBe(true);
    expect(rightClick(document.getElementById("field") as HTMLElement)).toBe(false);
    stop();
    expect(key({ key: "F5" })).toBe(false);
    expect(rightClick(document.getElementById("plain") as HTMLElement)).toBe(false);
  });

  it("leave the keys alone on macOS, where Cmd+H hides the app", () => {
    const stop = installWindowGuards(window, true);
    expect(key({ key: "F5" })).toBe(false);
    expect(key({ key: "h", metaKey: true })).toBe(false);
    stop();
  });
});
