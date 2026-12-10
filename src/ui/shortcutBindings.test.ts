// @vitest-environment happy-dom
import { getHotkeyHandler } from "@mantine/hooks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assignShortcut,
  conflictOf,
  currentShortcutBindings,
  hotkeys,
  isShortcutPress,
  mainShortcut,
  readShortcutBindings,
  readShortcutsFile,
  removeShortcut,
  resetAllShortcuts,
  resetShortcut,
  resetShortcutStore,
  shortcutKeys,
  shortcutsFile,
} from "./shortcutBindings";
import type { Shortcut } from "./shortcuts";

const cmd = (key: string, more: Omit<Shortcut, "key" | "mod"> = {}): Shortcut => ({
  mod: true,
  key,
  ...more,
});

beforeEach(() => {
  localStorage.clear();
  resetShortcutStore();
});

describe("changed keyboard shortcuts (SET-08, D-149)", () => {
  it("gives a shortcut a new key that the window registers instead of the old one", () => {
    expect(assignShortcut("newPage", cmd("N", { shift: true }), true)).toBeNull();
    expect(shortcutKeys("newPage", true)).toEqual([cmd("N", { shift: true })]);
    const run = vi.fn();
    const handler = getHotkeyHandler(hotkeys("newPage", run, undefined, true));
    handler(new KeyboardEvent("keydown", { key: "n", code: "KeyN", metaKey: true }));
    expect(run).not.toHaveBeenCalled();
    handler(
      new KeyboardEvent("keydown", { key: "N", code: "KeyN", metaKey: true, shiftKey: true }),
    );
    expect(run).toHaveBeenCalledOnce();
  });

  it("keeps the keys of fixed shortcuts and names them", () => {
    expect(conflictOf("newPage", cmd("B"), true)).toEqual({ id: "bold", fixed: true });
    expect(assignShortcut("newPage", cmd("B"), true)).toBeNull();
    expect(currentShortcutBindings()).toEqual({});
    // ⌘= enlarges the interface as ⌘+ does.
    expect(conflictOf("newPage", cmd("="), true)).toEqual({ id: "zoomIn", fixed: true });
    expect(readShortcutBindings({ keys: { newPage: [cmd("=")] } }, true)).toMatchObject({
      taken: 0,
      skipped: 1,
    });
    // A default of its own may share its key with a fixed one: the palette leaves ⌘K to links.
    expect(conflictOf("palette", cmd("K"), true)).toBeNull();
  });

  it("takes a key from another changeable shortcut, which loses it", () => {
    expect(conflictOf("newPage", cmd("F", { shift: true }), true)).toEqual({
      id: "search",
      fixed: false,
    });
    expect(assignShortcut("newPage", cmd("F", { shift: true }), true)).toBe("search");
    expect(shortcutKeys("search", true)).toEqual([]);
    expect(mainShortcut("search", true)).toBeUndefined();
    expect(hotkeys("search", () => undefined, undefined, true)).toEqual([]);
  });

  it("gives the default back; a shortcut that took a default key meanwhile loses it", () => {
    assignShortcut("newPage", cmd("F", { shift: true }), true);
    expect(resetShortcut("search", true)).toEqual(["newPage"]);
    expect(shortcutKeys("search", true)).toEqual([cmd("F", { shift: true })]);
    expect(shortcutKeys("newPage", true)).toEqual([]);
    expect(resetShortcut("newPage", true)).toEqual([]);
    expect(currentShortcutBindings()).toEqual({});
  });

  it("removes a key, and calls the default keys no change", () => {
    removeShortcut("print");
    expect(shortcutKeys("print", true)).toEqual([]);
    assignShortcut("newPage", cmd("M", { shift: true, alt: true }), true);
    assignShortcut("newPage", cmd("N"), true);
    expect(currentShortcutBindings()).toEqual({ print: [] });
    resetAllShortcuts();
    expect(currentShortcutBindings()).toEqual({});
  });

  it("gives a command of the palette a key", () => {
    expect(shortcutKeys("openTrash", true)).toEqual([]);
    assignShortcut("openTrash", cmd("Y", { shift: true }), true);
    expect(mainShortcut("openTrash", true)).toEqual(cmd("Y", { shift: true }));
    // Without its key again, the command is as it was.
    removeShortcut("openTrash", true);
    expect(currentShortcutBindings()).toEqual({});
  });

  it("keeps the changes on this device", () => {
    assignShortcut("openTrash", cmd("Y", { shift: true }), true);
    resetShortcutStore();
    expect(currentShortcutBindings()).toEqual({ openTrash: [cmd("Y", { shift: true })] });
    localStorage.setItem("ui.shortcuts", "{ kaputt");
    resetShortcutStore();
    expect(currentShortcutBindings()).toEqual({});
  });

  it("checks what it reads: unknown, fixed, not allowed and taken keys are left out", () => {
    const read = readShortcutBindings(
      {
        keys: {
          gone: [cmd("1")],
          bold: [cmd("Y")],
          newPage: [{ key: "N" }, cmd("B"), { mod: "yes", key: "N" }, cmd("Y", { shift: true })],
          openTrash: [cmd("Y", { shift: true })],
          openHome: [cmd("F", { shift: true })],
          print: [],
          palette: [cmd("K")],
        },
      },
      true,
    );
    // ⇧⌘Y is asked twice: the later shortcut in the list gets it. ⇧⌘F stays the search's.
    expect(read.bindings).toEqual({
      palette: [cmd("K")],
      print: [],
      newPage: [],
      openTrash: [cmd("Y", { shift: true })],
      openHome: [],
    });
    expect(read.taken).toBe(2);
    expect(read.skipped).toBe(7);
    expect(readShortcutBindings("nonsense", true)).toEqual({ bindings: {}, taken: 0, skipped: 0 });
  });

  it("writes the changes to a file and reads them back", () => {
    assignShortcut("openTrash", cmd("Y", { shift: true }), true);
    removeShortcut("print");
    const text = shortcutsFile();
    expect(JSON.parse(text)).toMatchObject({ format: "notiz-shortcuts", version: 1 });
    expect(readShortcutsFile(text, true)).toEqual({
      bindings: { openTrash: [cmd("Y", { shift: true })], print: [] },
      taken: 1,
      skipped: 0,
    });
    // Some editors start the file with a byte order mark.
    expect(readShortcutsFile(`\uFEFF${text}`, true)).toMatchObject({ taken: 1, skipped: 0 });
    expect(readShortcutsFile("{ kaputt", true)).toEqual({ problem: "format" });
    expect(readShortcutsFile('{"format": "other", "version": 1}', true)).toEqual({
      problem: "format",
    });
    expect(readShortcutsFile('{"format": "notiz-shortcuts", "version": 2}', true)).toEqual({
      problem: "newer",
    });
  });

  it("tells whether a key press is a shortcut, as the window matches it", () => {
    const press = new KeyboardEvent("keydown", { key: "k", code: "KeyK", metaKey: true });
    expect(isShortcutPress(press, mainShortcut("link", true), true)).toBe(true);
    expect(isShortcutPress(press, mainShortcut("link", false), false)).toBe(false);
    expect(isShortcutPress(press, undefined, true)).toBe(false);
    // A digit counts on the number pad too.
    for (const code of ["Digit1", "Numpad1"]) {
      const digit = new KeyboardEvent("keydown", { key: "1", code, metaKey: true });
      expect(isShortcutPress(digit, cmd("1"), true), code).toBe(true);
    }
    // Without NumLock the same place is End, which stays with moving the cursor.
    const end = new KeyboardEvent("keydown", {
      key: "End",
      code: "Numpad1",
      ctrlKey: true,
      cancelable: true,
    });
    expect(isShortcutPress(end, cmd("1"), false)).toBe(false);
    const [, padEntry] = hotkeys("openCalendar", () => {}, undefined, false, {
      openCalendar: [cmd("1")],
    });
    expect(padEntry?.[0]).toBe("ctrl+Numpad1");
    getHotkeyHandler(padEntry ? [padEntry] : [])(end);
    expect(end.defaultPrevented).toBe(false);
  });
});
