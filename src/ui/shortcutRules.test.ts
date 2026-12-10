import { describe, expect, it } from "vitest";
import { type KeyPress, problemOf, recordShortcut, sameShortcut } from "./shortcutRules";

const press = (key: string, code: string, more: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...more,
});

describe("recording a keyboard shortcut (SET-08, D-149)", () => {
  it("takes letters as the layout names them and digits and brackets by their place", () => {
    // A German keyboard has Z where an English one has Y.
    expect(recordShortcut(press("z", "KeyY", { metaKey: true }), true)).toEqual({
      shortcut: { mod: true, key: "Z" },
    });
    // ⌥ changes the character on macOS; the key's place says which letter it is.
    expect(recordShortcut(press("π", "KeyP", { metaKey: true, altKey: true }), true)).toEqual({
      shortcut: { mod: true, alt: true, key: "P" },
    });
    // Shift+1 types "!" on one layout and "1" on another.
    expect(recordShortcut(press("!", "Digit1", { ctrlKey: true, shiftKey: true }), false)).toEqual({
      shortcut: { mod: true, shift: true, key: "1" },
    });
    expect(recordShortcut(press("ü", "BracketLeft", { metaKey: true }), true)).toEqual({
      shortcut: { mod: true, key: "[" },
    });
    // The German "+" sits at the place of "]": the zoom key, as the window sees it.
    expect(recordShortcut(press("+", "BracketRight", { metaKey: true }), true)).toEqual({
      shortcut: { mod: true, key: "+" },
    });
    expect(recordShortcut(press("ß", "Minus", { metaKey: true }), true)).toEqual({
      shortcut: { mod: true, key: "ß" },
    });
    expect(recordShortcut(press("n", "KeyN", { metaKey: true, ctrlKey: true }), true)).toEqual({
      shortcut: { mod: true, ctrl: true, key: "N" },
    });
  });

  it("waits while only modifiers are held", () => {
    expect(recordShortcut(press("Meta", "MetaLeft", { metaKey: true }), true)).toBeNull();
    expect(recordShortcut(press("Shift", "ShiftLeft", { shiftKey: true }), false)).toBeNull();
    expect(recordShortcut(press("AltGraph", "AltRight"), false)).toBeNull();
  });

  it("refuses keys that would fire while typing or belong to moving and dialogs", () => {
    expect(recordShortcut(press("n", "KeyN"), true)).toEqual({ problem: "modifier" });
    expect(recordShortcut(press("N", "KeyN", { shiftKey: true }), false)).toEqual({
      problem: "modifier",
    });
    // ⌥ alone types characters on macOS; elsewhere Alt+letter is a shortcut.
    expect(recordShortcut(press("π", "KeyP", { altKey: true }), true)).toEqual({
      problem: "modifier",
    });
    expect(recordShortcut(press("p", "KeyP", { altKey: true }), false)).toEqual({
      shortcut: { alt: true, key: "P" },
    });
    const keys: [string, string][] = [
      ["ArrowLeft", "ArrowLeft"],
      ["Enter", "Enter"],
      ["Tab", "Tab"],
      [" ", "Space"],
      ["Escape", "Escape"],
      ["Backspace", "Backspace"],
      ["Dead", "Equal"],
    ];
    for (const [key, code] of keys) {
      expect(recordShortcut(press(key, code, { metaKey: true }), true), key).toEqual({
        problem: "key",
      });
    }
  });

  it("takes a default of the shortcut being changed, even one the rules refuse", () => {
    const tab = press("Tab", "Tab", { ctrlKey: true });
    expect(recordShortcut(tab, false, [{ ctrl: true, key: "Tab" }])).toEqual({
      shortcut: { mod: true, key: "Tab" },
    });
    expect(recordShortcut(tab, true, [{ ctrl: true, key: "Tab" }])).toEqual({
      shortcut: { ctrl: true, key: "Tab" },
    });
    const left = press("ArrowLeft", "ArrowLeft", { altKey: true });
    expect(recordShortcut(left, false, [{ alt: true, key: "ArrowLeft" }])).toEqual({
      shortcut: { alt: true, key: "ArrowLeft" },
    });
    // Without being its own default, the key stays refused.
    expect(recordShortcut(tab, false)).toEqual({ problem: "key" });
  });

  it("takes function keys alone", () => {
    expect(recordShortcut(press("F6", "F6"), true)).toEqual({ shortcut: { key: "F6" } });
    expect(recordShortcut(press("F12", "F12", { shiftKey: true }), false)).toEqual({
      shortcut: { shift: true, key: "F12" },
    });
  });

  it("refuses AltGr, the Windows key and the system's own keys", () => {
    expect(recordShortcut(press("@", "KeyQ", { ctrlKey: true, altKey: true }), false)).toEqual({
      problem: "altGr",
    });
    expect(recordShortcut(press("e", "KeyE", { metaKey: true }), false)).toEqual({
      problem: "system",
    });
    for (const mac of [true, false]) {
      for (const key of ["c", "v", "x", "q"]) {
        const modifier = mac ? { metaKey: true } : { ctrlKey: true };
        expect(recordShortcut(press(key, `Key${key.toUpperCase()}`, modifier), mac)).toEqual({
          problem: "system",
        });
      }
    }
    expect(problemOf({ mod: true, key: "H" }, true)).toBe("system");
    expect(problemOf({ mod: true, key: "H" }, false)).toBeNull();
    expect(problemOf({ mod: true, shift: true, key: "4" }, true)).toBe("system");
    expect(problemOf({ alt: true, key: "F4" }, false)).toBe("system");
    expect(problemOf({ alt: true, key: "F4" }, true)).toBeNull();
    // Shift+F10 opens the context menu on Windows and Linux.
    expect(problemOf({ shift: true, key: "F10" }, false)).toBe("system");
    expect(problemOf({ shift: true, key: "F10" }, true)).toBeNull();
  });

  it("counts what the window takes as zoom as the zoom key", () => {
    // ⌘= and, on an English keyboard, ⌘+ with Shift enlarge the interface like ⌘+.
    expect(sameShortcut({ mod: true, key: "=" }, { mod: true, key: "+" }, true)).toBe(true);
    expect(sameShortcut({ mod: true, shift: true, key: "+" }, { mod: true, key: "+" }, false)).toBe(
      true,
    );
    expect(sameShortcut({ mod: true, shift: true, key: "=" }, { mod: true, key: "+" }, true)).toBe(
      false,
    );
    expect(sameShortcut({ mod: true, alt: true, key: "=" }, { mod: true, key: "+" }, true)).toBe(
      false,
    );
    expect(sameShortcut({ ctrl: true, key: "=" }, { mod: true, key: "+" }, true)).toBe(false);
  });

  it("compares combinations as the system sees them", () => {
    // Ctrl is the command key on Windows and Linux, ⌃ is its own key on macOS.
    expect(sameShortcut({ ctrl: true, key: "n" }, { mod: true, key: "N" }, false)).toBe(true);
    expect(sameShortcut({ ctrl: true, key: "N" }, { mod: true, key: "N" }, true)).toBe(false);
    expect(sameShortcut({ mod: true, key: "N" }, { mod: true, shift: true, key: "N" }, true)).toBe(
      false,
    );
  });
});
