// Every text color meets WCAG AA (4.5:1) on every surface it stands on, in light and dark (D-105,
// docs/DESIGN.md); symbols in the signal color and those of notice boxes reach 3:1, the rule for
// graphics.
import { describe, expect, it } from "vitest";
import { ACCENT_PRESETS, accentColors, contrast, generateAccent, luminance } from "./accentColors";
import { type ColorToken, codeInks, palette } from "./tokens";

const surfaces: ColorToken[] = [
  "backdrop",
  "sidebar",
  "paper",
  "surface",
  // Cards of overviews such as the start page (D-141).
  "card",
  "accentSoft",
  // Text, links and markers stand in notice boxes like anywhere else on a page.
  "calloutNote",
  "calloutTip",
  "calloutImportant",
  "calloutWarning",
  "calloutCaution",
];
/** The symbol of each kind of notice box on its box, and on the menu that picks the kind. */
const calloutInks = [
  ["calloutNoteInk", "calloutNote"],
  ["calloutTipInk", "calloutTip"],
  ["calloutImportantInk", "calloutImportant"],
  ["calloutWarningInk", "calloutWarning"],
  ["calloutCautionInk", "calloutCaution"],
] as const satisfies readonly (readonly [ColorToken, ColorToken])[];
const texts: ColorToken[] = ["text", "textMuted", "accent", "danger", "warning"];
const textOnly: ColorToken[] = [
  "signalSoft",
  "findHit",
  "findCurrent",
  "diffRemoved",
  "diffAdded",
  "optionGray",
  "optionBrown",
  "optionOrange",
  "optionYellow",
  "optionGreen",
  "optionBlue",
  "optionPurple",
  "optionRed",
];

describe.each(["light", "dark"] as const)("contrast in %s mode (WCAG AA)", (scheme) => {
  const colors = palette[scheme];

  it.each(texts.flatMap((text) => surfaces.map((surface) => [text, surface] as const)))(
    "%s on %s",
    (text, surface) => {
      expect(contrast(colors[text], colors[surface])).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(textOnly)("text on %s", (surface) => {
    expect(contrast(colors.text, colors[surface])).toBeGreaterThanOrEqual(4.5);
  });

  it("text on the accent", () => {
    expect(contrast(colors.accentText, colors.accent)).toBeGreaterThanOrEqual(4.5);
  });

  // Filled buttons of the component library pick black or white text on the accent (autoContrast).
  it("black or white text on filled buttons", () => {
    const best = Math.max(contrast("#000000", colors.accent), contrast("#ffffff", colors.accent));
    expect(best).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["paper", "sidebar", "surface"] as const)("signal symbols on %s", (surface) => {
    expect(contrast(colors.signal, colors[surface])).toBeGreaterThanOrEqual(3);
  });

  it.each(calloutInks)("%s on its box and on menus", (ink, box) => {
    expect(contrast(colors[ink], colors[box])).toBeGreaterThanOrEqual(3);
    expect(contrast(colors[ink], colors.surface)).toBeGreaterThanOrEqual(3);
  });

  // Code is read in every one of its colors, so each ink is held to the rule for text (ED-12).
  it.each(Object.entries(codeInks))("code ink %s on the code plate", (_name, ink) => {
    expect(contrast(ink, colors.codePlate)).toBeGreaterThanOrEqual(4.5);
  });
});

// Every accent one can choose (D-129) keeps the same rules: the presets, and a sweep around the whole
// ring of hues at the strengths a custom color can bring (up to the most a screen shows).
const sweep = Array.from({ length: 36 }, (_, step) => step * 10).flatMap((hue) =>
  [0, 0.08, 0.16, 0.22].map((chroma) => [`hue ${hue} chroma ${chroma}`, hue, chroma] as const),
);
const choices = [
  ...ACCENT_PRESETS.map((preset) => [preset.id, accentColors(preset.id)] as const),
  ...sweep.map(([name, hue, chroma]) => [name, generateAccent(hue, chroma)] as const),
];

describe.each(["light", "dark"] as const)("every accent in %s mode", (scheme) => {
  it.each(choices)("%s", (_name, accent) => {
    const colors = { ...palette[scheme], ...accent[scheme] };
    for (const surface of surfaces) {
      for (const text of texts) {
        expect(
          contrast(colors[text], colors[surface]),
          `${text} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(colors.accentText, colors.accent)).toBeGreaterThanOrEqual(4.5);
    const best = Math.max(contrast("#000000", colors.accent), contrast("#ffffff", colors.accent));
    expect(best).toBeGreaterThanOrEqual(4.5);
    // Filled buttons use the accent itself (theme.ts primaryShade), and the library picks their text
    // by luminance (autoContrast, threshold 0.3): white in light mode, dark at night.
    expect(accent.scale[scheme === "light" ? 6 : 3]).toBe(colors.accent);
    if (scheme === "light") expect(luminance(colors.accent)).toBeLessThan(0.3);
    else expect(luminance(colors.accent)).toBeGreaterThan(0.3);
  });
});
