import { describe, expect, it } from "vitest";
import { cobalt, cssVar, palette } from "./tokens";

describe("tokens", () => {
  it("defines the same color tokens for light and dark", () => {
    expect(Object.keys(palette.dark).sort()).toEqual(Object.keys(palette.light).sort());
  });

  it("gives the component library the accent of each mode (theme.ts primaryShade)", () => {
    expect(cobalt[6]).toBe(palette.light.accent);
    expect(cobalt[3]).toBe(palette.dark.accent);
  });

  it("builds CSS variable names", () => {
    expect(cssVar("sidebar")).toBe("--bw-sidebar");
    expect(cssVar("textMuted")).toBe("--bw-text-muted");
  });
});
