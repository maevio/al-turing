// The component library dressed in our tokens (D-127, docs/DESIGN.md): its colors, type, sizes and
// movement come from tokens.ts, and every kind of control gets its defaults here once, so a button
// or a menu looks the same wherever it appears. Components then only say what differs.
import {
  ActionIcon,
  Button,
  type CSSVariablesResolver,
  createTheme,
  Input,
  Loader,
  type MantineColorsTuple,
  type MantineThemeOverride,
  Menu,
  Modal,
  mergeThemeOverrides,
  Popover,
  SegmentedControl,
  Tabs,
  Tooltip,
  virtualColor,
} from "@mantine/core";
import { type AccentColors, accentColors, DEFAULT_ACCENT } from "./accentColors";
import controls from "./controls.module.css";
import { DEFAULT_EDITOR_TEXT, type EditorText } from "./editorText";
import {
  type ColorToken,
  calendarHourPx,
  codeInks,
  coolGray,
  cssVar,
  emojiFontFamily,
  fontFamily,
  fontSize,
  layout,
  monoFontFamily,
  motion,
  motionBaseMs,
  nightInk,
  overlay,
  pageWidths,
  palette,
  radius,
  shadows,
  space,
  tableRowHeightPx,
  textFonts,
  textSizes,
  titleFontFamily,
  titleFontSettings,
} from "./tokens";

/** Menus, dialogs and tooltips appear with one short movement, not each with its own. */
const appear = { transition: "pop", duration: motionBaseMs - 60 } as const;

/** The colour variables of a quiet button in ink, for Button ("button") and ActionIcon ("ai"). */
function inkSubtle(prefix: "button" | "ai"): Record<string, string> {
  return {
    [`--${prefix}-color`]: "var(--bw-text)",
    [`--${prefix}-hover`]: "var(--bw-hover)",
    [`--${prefix}-hover-color`]: "var(--bw-text)",
  };
}

const baseTheme = createTheme({
  // The accent of each mode (accent scale: [6] light, [3] dark; accentColors.ts). "ink" is a virtual
  // color so the library picks the text on filled buttons per mode: white on the deep accent, black
  // on the light one.
  primaryColor: "ink",
  primaryShade: { light: 6, dark: 3 },
  autoContrast: true,
  // Menus, dialogs and inputs draw from these: cool greys and blue-black tones (D-105).
  colors: {
    ink: virtualColor({ name: "ink", light: "accent", dark: "accent" }),
    gray: coolGray,
    dark: nightInk,
  },
  fontFamily,
  fontFamilyMonospace: monoFontFamily,
  // The interface in `ui`, what one presses or types into in `control` (tokens.ts: fontSize).
  fontSizes: {
    xs: fontSize.micro,
    sm: fontSize.control,
    md: fontSize.ui,
    lg: fontSize.body,
    xl: fontSize.h3,
  },
  lineHeights: { xs: "1.35", sm: "1.4", md: "1.5", lg: "1.6", xl: "1.6" },
  headings: {
    fontFamily: titleFontFamily,
    fontWeight: "600",
    sizes: {
      h1: { fontSize: fontSize.h1, lineHeight: "1.2" },
      h2: { fontSize: fontSize.h2, lineHeight: "1.25" },
      h3: { fontSize: fontSize.h3, lineHeight: "1.3" },
      h4: { fontSize: fontSize.body, lineHeight: "1.4" },
      h5: { fontSize: fontSize.ui, lineHeight: "1.4" },
      h6: { fontSize: fontSize.small, lineHeight: "1.4" },
    },
  },
  radius: { xs: radius.sm, sm: radius.sm, md: radius.md, lg: radius.lg, xl: radius.xl },
  defaultRadius: "md",
  shadows: {
    xs: shadows.light.sheet,
    sm: shadows.light.sheet,
    md: shadows.light.pop,
    lg: shadows.light.pop,
    xl: shadows.light.pop,
  },
  cursorType: "pointer",
  respectReducedMotion: true,
  components: {
    // One height for everything one presses or types into, so rows of controls line up.
    // A quiet button without a colour of its own is written in ink, like the rows of the sidebar:
    // cobalt is kept for what is chosen or what leads on (D-127).
    Button: Button.extend({
      vars: (_theme, props) => ({
        root: {
          ...(props.size === undefined || props.size === "sm"
            ? { "--button-height": layout.controlHeight, "--button-padding-x": space.md }
            : {}),
          ...(props.variant === "subtle" && props.color === undefined ? inkSubtle("button") : {}),
        },
      }),
      styles: { label: { fontWeight: 500 } },
    }),
    Input: Input.extend({
      vars: (_theme, props) =>
        props.size === undefined || props.size === "sm"
          ? { wrapper: { "--input-height": layout.controlHeight } }
          : { wrapper: {} },
    }),
    ActionIcon: ActionIcon.extend({
      defaultProps: { radius: "md" },
      vars: (_theme, props) => ({
        root: props.variant === "subtle" && props.color === undefined ? inkSubtle("ai") : {},
      }),
      classNames: { root: controls.actionIcon },
    }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { radius: "md" } }),
    Tabs: Tabs.extend({ defaultProps: { radius: "md" } }),
    Loader: Loader.extend({ defaultProps: { type: "dots" } }),
    Tooltip: Tooltip.extend({
      defaultProps: {
        openDelay: 350,
        transitionProps: { transition: "fade", duration: motionBaseMs - 60 },
      },
      styles: { tooltip: { fontSize: fontSize.small, padding: `${space.xs} ${space.sm}` } },
    }),
    Menu: Menu.extend({
      defaultProps: { shadow: "md", offset: 4, transitionProps: appear },
    }),
    Popover: Popover.extend({
      defaultProps: { shadow: "md", offset: 6, transitionProps: appear },
    }),
    Modal: Modal.extend({
      defaultProps: {
        radius: "lg",
        shadow: "lg",
        yOffset: "12vh",
        overlayProps: { backgroundOpacity: 0.4 },
        transitionProps: appear,
      },
      styles: {
        title: { fontFamily: titleFontFamily, fontSize: fontSize.body, fontWeight: 600 },
      },
    }),
  },
});

/** How page text looks on this device (D-134); spelling is no matter of the theme. */
export type TextLook = Pick<EditorText, "font" | "size" | "width">;

/**
 * The theme with the accent the user chose (a preset id or a #rrggbb color, D-129) and the look of
 * page text on this device (D-134).
 */
export function themeFor(
  choice: string,
  text: TextLook = DEFAULT_EDITOR_TEXT,
): MantineThemeOverride {
  const accent = accentColors(choice);
  const scale = accent.scale as MantineColorsTuple;
  const look: TextLook = { font: text.font, size: text.size, width: text.width };
  return mergeThemeOverrides(baseTheme, {
    colors: { accent: scale },
    other: { accent, text: look },
  });
}

/** The default look (cobalt), for tests and places without a choice. */
export const theme = themeFor(DEFAULT_ACCENT);

function accentOf(other: Record<string, unknown> | undefined): AccentColors {
  return (other?.accent as AccentColors | undefined) ?? accentColors(DEFAULT_ACCENT);
}

function textOf(other: Record<string, unknown> | undefined): TextLook {
  return (other?.text as TextLook | undefined) ?? DEFAULT_EDITOR_TEXT;
}

function colorVariables(scheme: "light" | "dark", accent: AccentColors): Record<string, string> {
  const colors = { ...palette[scheme], ...accent[scheme] };
  return {
    ...Object.fromEntries(
      (Object.keys(colors) as ColorToken[]).map((token) => [cssVar(token), colors[token]]),
    ),
    "--bw-hover": overlay[scheme].hover,
    "--bw-active": overlay[scheme].active,
    "--bw-shadow-sheet": shadows[scheme].sheet,
    "--bw-shadow-pop": shadows[scheme].pop,
    "--bw-shadow-card": shadows[scheme].card,
    // The library's menus and dialogs take the shadow of the mode they are in.
    "--mantine-shadow-xs": shadows[scheme].sheet,
    "--mantine-shadow-sm": shadows[scheme].sheet,
    "--mantine-shadow-md": shadows[scheme].pop,
    "--mantine-shadow-lg": shadows[scheme].pop,
    "--mantine-shadow-xl": shadows[scheme].pop,
    // The library's own page color and text color are ours, so nothing of it stands out.
    "--mantine-color-body": colors.paper,
    "--mantine-color-text": colors.text,
  };
}

/** Page text as chosen on this device: typeface, size and how wide it runs (D-134). */
function textVariables(text: TextLook): Record<string, string> {
  return {
    "--bw-text-font": textFonts[text.font],
    "--bw-text-size": textSizes[text.size],
    "--bw-reading-width": pageWidths[text.width],
  };
}

/** Exposes our tokens as CSS variables (--bw-*) that switch with the color scheme. */
export const cssVariablesResolver: CSSVariablesResolver = (current) => ({
  variables: {
    ...textVariables(textOf(current.other)),
    "--bw-top-bar-height": layout.topBarHeight,
    "--bw-status-bar-height": layout.statusBarHeight,
    "--bw-content-inset": layout.contentInset,
    "--bw-content-inset-narrow": layout.contentInsetNarrow,
    "--bw-overview-width": layout.overviewWidth,
    "--bw-outline-width": layout.outlineWidth,
    "--bw-cover-height": layout.coverHeight,
    "--bw-editor-gutter": layout.editorGutter,
    "--bw-row-height": layout.rowHeight,
    "--bw-control-height": layout.controlHeight,
    "--bw-table-row-height": `${tableRowHeightPx}px`,
    "--bw-calendar-hour": `${calendarHourPx}px`,
    "--bw-radius-sm": radius.sm,
    "--bw-radius-md": radius.md,
    "--bw-radius-lg": radius.lg,
    "--bw-radius-xl": radius.xl,
    "--bw-font": fontFamily,
    "--bw-title-font": titleFontFamily,
    "--bw-title-font-settings": titleFontSettings,
    "--bw-mono-font": monoFontFamily,
    "--bw-emoji-font": emojiFontFamily,
    // Code stands on a dark plate in both modes (tokens.ts), so its ink does not switch.
    "--bw-code-text": codeInks.text,
    "--bw-motion-fast": motion.fast,
    "--bw-motion-base": motion.base,
    "--bw-motion-easing": motion.easing,
    ...Object.fromEntries(
      Object.entries(fontSize).map(([name, value]) => [`--bw-font-size-${name}`, value]),
    ),
    ...Object.fromEntries(
      Object.entries(space).map(([name, value]) => [`--bw-space-${name}`, value]),
    ),
  },
  light: colorVariables("light", accentOf(current.other)),
  dark: colorVariables("dark", accentOf(current.other)),
});
