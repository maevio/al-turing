import { describe, expect, it } from "vitest";
import { shortcutText, wantsNewTab } from "./shortcuts";

const names = { mod: "Strg", alt: "Alt", shift: "Umschalt", space: "Leertaste" };

describe("shortcut text", () => {
  it("uses symbols on macOS and key names elsewhere", () => {
    expect(shortcutText({ mod: true, shift: true, key: "F" }, names, true)).toBe("⇧⌘F");
    expect(shortcutText({ mod: true, key: "N" }, names, true)).toBe("⌘N");
    expect(shortcutText({ mod: true, shift: true, key: "F" }, names, false)).toBe(
      "Strg+Umschalt+F",
    );
    expect(shortcutText({ key: "F3" }, names, false)).toBe("F3");
  });

  it("writes the modifiers in the order of each system (D-134)", () => {
    const all = { ctrl: true, alt: true, shift: true, key: "1" };
    expect(shortcutText(all, names, true)).toBe("⌃⌥⇧1");
    expect(shortcutText({ mod: true, alt: true, key: "1" }, names, true)).toBe("⌥⌘1");
    expect(shortcutText(all, names, false)).toBe("Strg+Alt+Umschalt+1");
    // Ctrl+Tab is Ctrl on every system.
    expect(shortcutText({ ctrl: true, key: "Tab" }, names, true)).toBe("⌃Tab");
    expect(shortcutText({ ctrl: true, key: "Tab" }, names, false)).toBe("Strg+Tab");
  });

  it("shows arrows, Enter, Escape, Space and minus as one reads them", () => {
    expect(shortcutText({ alt: true, key: "ArrowLeft" }, names, false)).toBe("Alt+←");
    expect(shortcutText({ mod: true, key: "Enter" }, names, true)).toBe("⌘↩");
    expect(shortcutText({ mod: true, key: "Enter" }, names, false)).toBe("Strg+Enter");
    expect(shortcutText({ key: "Escape" }, names, true)).toBe("Esc");
    expect(shortcutText({ key: "Space" }, names, false)).toBe("Leertaste");
    expect(shortcutText({ mod: true, key: "-" }, names, true)).toBe("⌘−");
  });

  it("asks for a new tab with Cmd on the Mac and Ctrl elsewhere (M21-1)", () => {
    expect(wantsNewTab({ metaKey: true, ctrlKey: false }, true)).toBe(true);
    // Ctrl+click on the Mac is the context menu, not a new tab.
    expect(wantsNewTab({ metaKey: false, ctrlKey: true }, true)).toBe(false);
    expect(wantsNewTab({ metaKey: false, ctrlKey: true }, false)).toBe(true);
    expect(wantsNewTab({ metaKey: true, ctrlKey: false }, false)).toBe(false);
  });
});
