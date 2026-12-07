import { describe, expect, it } from "vitest";
import {
  ACCENT_PRESETS,
  accentColors,
  hueAndChroma,
  isAccentChoice,
  luminance,
} from "./accentColors";
import { cobalt, palette } from "./tokens";

describe("accent colors", () => {
  it("keeps the original cobalt exactly", () => {
    const colors = accentColors("cobalt");
    expect(colors.light.accent).toBe(palette.light.accent);
    expect(colors.dark.accentSoft).toBe(palette.dark.accentSoft);
    expect(colors.scale).toEqual(cobalt);
  });

  it("gives every preset its own colors and a scale from light to dark", () => {
    const accents = new Set(ACCENT_PRESETS.map((preset) => accentColors(preset.id).light.accent));
    expect(accents.size).toBe(ACCENT_PRESETS.length);
    for (const preset of ACCENT_PRESETS) {
      const { scale } = accentColors(preset.id);
      expect(scale).toHaveLength(10);
      const levels = scale.map(luminance);
      for (let at = 1; at < levels.length; at++) {
        expect(levels[at]).toBeLessThan(levels[at - 1] ?? 1);
      }
    }
  });

  it("turns a custom color into an accent of the same hue", () => {
    const colors = accentColors("#e91e63");
    const { hue } = hueAndChroma("#e91e63");
    expect(Math.abs(hueAndChroma(colors.light.accent).hue - hue)).toBeLessThan(8);
    expect(accentColors("#E91E63")).toBe(colors);
  });

  it("falls back to cobalt for anything it does not know", () => {
    expect(accentColors("nonsense")).toBe(accentColors("cobalt"));
    expect(isAccentChoice("teal")).toBe(true);
    expect(isAccentChoice("#12ab9f")).toBe(true);
    expect(isAccentChoice("#12ab9")).toBe(false);
    expect(isAccentChoice("red")).toBe(false);
  });
});
