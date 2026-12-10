// Design tokens: the only place where colors, spacing and sizes are defined (docs/DEVELOPMENT.md, D-16, D-127,
// D-141).
// Components use the CSS variables generated from these values (see theme.ts), never raw values.
// What the surfaces and colors mean: docs/DESIGN.md. Text colors meet WCAG AA on every surface they
// stand on (contrast.test.ts).
import type { PageWidth, TextFont, TextSize } from "./editorText";

export const palette = {
  light: {
    // Planes that differ by a step (D-127), in the cool lavender tones of the brand image (D-141): the
    // window behind everything, the control panel (sidebar), the page, what lies above them, and the
    // cards of overviews such as the start page.
    backdrop: "#eceef5",
    sidebar: "#f4f5fa",
    paper: "#fcfcfe",
    surface: "#ffffff",
    card: "#ffffff",
    text: "#131729",
    textMuted: "#565e78",
    // Hairlines between planes, and the firmer line around things one can type in or press.
    border: "#e2e5ef",
    borderStrong: "#cdd2e1",
    // Cobalt ink: selection, links, buttons, the head that marks where one is; its tint for what is chosen.
    accent: "#2145c4",
    accentText: "#ffffff",
    accentSoft: "#e3e9fb",
    // Signal: what is special right now (today, a favorite, a marker); symbols and fills, not text.
    signal: "#0b7a84",
    signalSoft: "#d4eef0",
    danger: "#b3261e",
    warning: "#8a5200",
    // Search hits in the page: every hit, and the current one (text stays readable on both).
    findHit: "#d6ecfb",
    findCurrent: "#8fcdf2",
    // Comparing versions: what only the older state has, and what only the newer one has.
    diffRemoved: "#f6d9d5",
    diffAdded: "#d6ecdc",
    // Options of select properties: quiet backgrounds that keep the text readable.
    optionGray: "#e6e9ee",
    optionBrown: "#eadfd2",
    optionOrange: "#f7e0c6",
    optionYellow: "#f3edc4",
    optionGreen: "#d6ecdc",
    optionBlue: "#d5e3f6",
    optionPurple: "#e5dcf2",
    optionRed: "#f6d9d5",
    // Notice boxes (ED-09): a quiet tint for each kind, and the ink of its symbol.
    calloutNote: "#eaf0fc",
    calloutNoteInk: "#1f5fa8",
    calloutTip: "#e6f4ec",
    calloutTipInk: "#2f6b4f",
    calloutImportant: "#f2eefa",
    calloutImportantInk: "#6b4fa0",
    calloutWarning: "#fbf0e0",
    calloutWarningInk: "#8a5200",
    calloutCaution: "#fcedeb",
    calloutCautionInk: "#b3261e",
    // Code blocks (ED-12): a dark plate in light mode too, so one set of inks serves both (codeInks).
    codePlate: "#141820",
  },
  dark: {
    // A valve store at night (D-105): blue-black glass instead of plain grey, in even steps. Cards of
    // overviews (D-141) stand half a step above the page.
    backdrop: "#0b0d11",
    sidebar: "#0e1015",
    paper: "#12141a",
    surface: "#181b22",
    card: "#15181f",
    text: "#e8eaef",
    textMuted: "#9ba2b1",
    border: "#22262f",
    borderStrong: "#2e3440",
    accent: "#8eadff",
    accentText: "#0a1430",
    accentSoft: "#1b2542",
    signal: "#4cc9c0",
    signalSoft: "#12363a",
    danger: "#f2a29b",
    warning: "#eba45c",
    findHit: "#1f3b52",
    findCurrent: "#2d6283",
    diffRemoved: "#4d2623",
    diffAdded: "#1f4231",
    optionGray: "#30363f",
    optionBrown: "#4a3d31",
    optionOrange: "#5a3f23",
    optionYellow: "#4d4523",
    optionGreen: "#1f4231",
    optionBlue: "#23405a",
    optionPurple: "#3f3158",
    optionRed: "#4d2623",
    calloutNote: "#152036",
    calloutNoteInk: "#8fb4f0",
    calloutTip: "#11261d",
    calloutTipInk: "#7fcf9f",
    calloutImportant: "#1f1934",
    calloutImportantInk: "#c3a9f2",
    calloutWarning: "#2a1f0f",
    calloutWarningInk: "#eba45c",
    calloutCaution: "#2c1616",
    calloutCautionInk: "#f2a29b",
    // Set a step into the page rather than lifted from it.
    codePlate: "#0b0d11",
  },
} as const;

export type ColorToken = keyof typeof palette.light;

/**
 * What a row or button shows under the pointer and while it is the chosen one: a veil of the text
 * color, so it works on every plane and stays quiet. Color is kept for the head and for selection.
 */
export const overlay = {
  light: { hover: "rgba(19, 23, 41, 0.05)", active: "rgba(19, 23, 41, 0.08)" },
  dark: { hover: "rgba(232, 234, 239, 0.06)", active: "rgba(232, 234, 239, 0.1)" },
} as const;

/**
 * The inks of code in code blocks (ED-12): the plate is dark in light and dark mode (`codePlate`), so
 * they are the same in both, quiet tones of the night palette. Every ink meets WCAG AA on both plates
 * (contrast.test.ts).
 */
export const codeInks = {
  text: "#e8eaef",
  comment: "#9ba2b1",
  keyword: "#c3a9f2",
  string: "#7fcf9f",
  constant: "#eba45c",
  function: "#8eadff",
  type: "#4cc9c0",
  // Tags of markup and the keys of settings files.
  tag: "#8fb4f0",
  // What a diff takes away, and what a grammar marks as wrong.
  removed: "#f2a29b",
} as const;

/** The inks of the pens on a canvas: stored with a stroke, the same in light and dark. */
export const penColors = {
  ink: "#24302a",
  blue: "#1f5fa8",
  red: "#b3261e",
  green: "#2f6b4f",
  amber: "#c77700",
  violet: "#6b4fa0",
} as const;

/**
 * Cobalt scale for the component library's primary color: index 6 is the accent in light mode,
 * index 3 the accent in dark mode, so buttons and switches match links and selection.
 */
export const cobalt = [
  "#eef2fd",
  "#d9e1fa",
  "#b3c3f4",
  "#8eadff",
  "#6283e3",
  "#3e64d6",
  "#2145c4",
  "#1b3aa6",
  "#162f86",
  "#102466",
] as const;

/**
 * The scales the component library draws its own surfaces from (menus, dialogs, inputs): cool
 * lavender greys for light and blue-black tones for dark, so they match the planes instead of
 * neutral grey. The library reads fixed places of a scale (4 = lines, 5 = hover in dark, 6 = fields
 * in dark, 7 = the page in dark), which is why these follow the palette above.
 */
export const coolGray = [
  "#f6f7fb",
  "#eef0f6",
  "#e5e8f0",
  "#d8dce8",
  "#cdd2e1",
  "#8a91a8",
  "#5e667e",
  "#4a5168",
  "#353a4d",
  "#232736",
] as const;

export const nightInk = [
  "#e8eaef",
  "#c6cad4",
  "#9ba2b1",
  "#7c8496",
  "#2e3440",
  "#20242d",
  "#181b22",
  "#12141a",
  "#0e1015",
  "#0b0d11",
] as const;

/**
 * Shadows only where something really lies above the page: a faint one for a sheet that is lifted
 * (a card being dragged), a deeper one for menus and dialogs. The planes themselves have none. Cards
 * of overviews (D-141) rest on the page: in light a breath of shadow, in dark the edge of glass.
 */
export const shadows = {
  light: {
    sheet: "0 1px 2px rgba(19, 23, 41, 0.06), 0 4px 12px rgba(19, 23, 41, 0.06)",
    pop: "0 1px 3px rgba(19, 23, 41, 0.08), 0 12px 32px rgba(19, 23, 41, 0.14)",
    card: "0 1px 2px rgba(19, 23, 41, 0.04), 0 2px 10px rgba(19, 23, 41, 0.04)",
  },
  dark: {
    sheet: "0 1px 2px rgba(0, 0, 0, 0.4), 0 4px 12px rgba(0, 0, 0, 0.3)",
    pop: "0 1px 3px rgba(0, 0, 0, 0.5), 0 12px 32px rgba(0, 0, 0, 0.55)",
    card: "inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 1px 2px rgba(0, 0, 0, 0.35)",
  },
} as const;

/**
 * Movement is short and has a reason: `fast` answers the pointer (hover, press), `base` moves
 * something into place (a menu, a dialog, the sidebar). Switched off when the system asks for
 * reduced motion (global.css).
 */
export const motion = {
  fast: "120ms",
  base: "180ms",
  easing: "cubic-bezier(0.2, 0, 0, 1)",
} as const;

/** `motion.base` as a number, for the component library's own transitions. */
export const motionBaseMs = 180;

export const space = {
  // A hairline gap, e.g. between the squares of a tape.
  xxs: "2px",
  xs: "4px",
  sm: "8px",
  md: "12px",
  lg: "16px",
  xl: "24px",
  xxl: "32px",
  xxxl: "48px",
} as const;

// Rounder than the precise corners of D-105, like the brand image (D-141): small elements, rows and
// fields, dialogs and menus, and the cards and tiles of overviews.
export const radius = { sm: "4px", md: "8px", lg: "12px", xl: "16px" } as const;

export const layout = {
  // The bar above every view: sidebar switch, back and forward, the path, the view's own actions.
  topBarHeight: "44px",
  statusBarHeight: "26px",
  // Room left and right of a view; a narrow window takes the smaller one (Layout.module.css).
  contentInset: "40px",
  contentInsetNarrow: "16px",
  // A page of text stays this narrow so lines read well; overviews may use more.
  readingWidth: "820px",
  overviewWidth: "1040px",
  // The outline of a page (NAV-17) in the margin beside the text; below this room it moves behind a button.
  outlineWidth: "208px",
  // The cover across the head of a page (ED-35); a low window gives it less (PageCover.module.css).
  coverHeight: "240px",
  // The editor keeps this margin left and right for its block handle (the library's padding-inline);
  // the title and what stands below the blocks line up with the text by using it too.
  editorGutter: "54px",
  // One row of a list one works through with the pointer or the arrow keys (sidebar, menus, palette).
  rowHeight: "28px",
  // What one presses or types into: buttons, fields, selects.
  controlHeight: "32px",
} as const;

/** The sidebar's width in pixels: it can be dragged between these limits (Layout.tsx). */
export const sidebarWidthPx = { initial: 256, min: 208, max: 440 } as const;

/** Height of one page-tree row; a number because the virtualized list needs it for its math. */
export const treeRowHeightPx = 28;

/** Indentation per tree level in pixels. */
export const treeIndentPx = 14;

/** Room at the left of every tree row, inside the pill of the open page (D-141). */
export const treeRowInsetPx = 6;

/** Height of one hour in the calendar's week view; a number because events are placed with it. */
export const calendarHourPx = 44;

/** Sizes of a collection's table; numbers because the virtualized table needs them for its math. */
export const tableRowHeightPx = 38;
export const tableHeaderHeightPx = 34;
export const tableTitleWidthPx = 260;
export const tableColumnWidthPx = 180;
export const tableDateWidthPx = 150;
export const tableActionWidthPx = 44;
export const tableColumnMinWidthPx = 72;

/**
 * The sizes of type (D-127). The interface is set smaller than what one reads and writes: `ui` for
 * rows, buttons and fields, `body` for pages. `micro` and `small` carry labels and side notes;
 * `h3` to `h1` and `display` are the headings of views and the title of a page.
 */
export const fontSize = {
  micro: "11px",
  small: "12px",
  control: "13px",
  ui: "14px",
  body: "16px",
  h3: "18px",
  h2: "22px",
  h1: "28px",
  display: "40px",
} as const;

// The interface and running text in the system font: fast and familiar. On Windows 11 the variable
// Segoe UI, which has every weight between regular and bold (D-146); the older one has no medium.
export const fontFamily = [
  "-apple-system",
  "BlinkMacSystemFont",
  '"Segoe UI Variable Text"',
  '"Segoe UI"',
  "system-ui",
  "Ubuntu",
  "Cantarell",
  '"Noto Sans"',
  "sans-serif",
].join(", ");

/**
 * Titles and headings in Space Grotesk, a technical grotesque with typewriter roots, built into the
 * app (SIL OFL 1.1, D-105).
 */
export const titleFontFamily =
  '"Space Grotesk Variable", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
export const titleFontSettings = "normal";

/** Emoji in the colors of the system's own emoji font (D-136); none is built in. */
export const emojiFontFamily =
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';

/** Numbers, shortcuts and code in IBM Plex Mono, a typewriter face (SIL OFL 1.1, D-105). */
export const monoFontFamily =
  '"IBM Plex Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/**
 * The typefaces page text can take on this device (D-134), all from the system or built in: nothing
 * is loaded from the network and no font file is added. `ui-serif` is the system's own serif where
 * the webview knows it (macOS); the names after it cover Windows and Linux.
 */
export const textFonts = {
  sans: fontFamily,
  serif:
    'ui-serif, "Iowan Old Style", Charter, Georgia, Cambria, "Noto Serif", "DejaVu Serif", "Liberation Serif", serif',
  mono: monoFontFamily,
} as const satisfies Record<TextFont, string>;

/** The size of page text in four steps; `normal` is the size pages always had. */
export const textSizes = {
  small: "14px",
  normal: fontSize.body,
  large: "18px",
  larger: "20px",
} as const satisfies Record<TextSize, string>;

/** How wide page text runs: the measure for reading, the width of overviews, or all there is. */
export const pageWidths = {
  normal: layout.readingWidth,
  wide: layout.overviewWidth,
  full: "100%",
} as const satisfies Record<PageWidth, string>;

/** CSS variable name for a color token, e.g. cssVar("sidebar") → "--bw-sidebar". */
export function cssVar(token: ColorToken): `--bw-${string}` {
  return `--bw-${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}
