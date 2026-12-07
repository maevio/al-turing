import { describe, expect, it } from "vitest";
import { findAction } from "./findKeys";

const press = (
  key: string,
  modifiers: Partial<Record<"meta" | "ctrl" | "shift" | "alt", boolean>> = {},
) =>
  findAction({
    key,
    metaKey: modifiers.meta ?? false,
    ctrlKey: modifiers.ctrl ?? false,
    shiftKey: modifiers.shift ?? false,
    altKey: modifiers.alt ?? false,
  });

describe("keys of the search in the page", () => {
  it("opens with Cmd/Ctrl+F but leaves Shift+Cmd/Ctrl+F to the global search", () => {
    expect(press("f", { meta: true })).toBe("open");
    expect(press("f", { ctrl: true })).toBe("open");
    expect(press("F", { meta: true, shift: true })).toBeNull();
    expect(press("f")).toBeNull();
  });

  it("steps with Cmd/Ctrl+G and F3, backwards with Shift", () => {
    expect(press("g", { meta: true })).toBe("next");
    expect(press("G", { meta: true, shift: true })).toBe("previous");
    expect(press("F3")).toBe("next");
    expect(press("F3", { shift: true })).toBe("previous");
    expect(press("g", { meta: true, alt: true })).toBeNull();
  });
});
