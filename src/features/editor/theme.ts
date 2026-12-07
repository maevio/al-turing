// Editor colors from our design tokens (D-16) instead of the editor library's default look.
import type { Theme } from "@blocknote/mantine";
import { fontFamily, overlay, palette, radius } from "../../ui/tokens";

function editorTheme(scheme: "light" | "dark"): Theme {
  const colors = palette[scheme];
  // Menus answer the pointer with the same light veil as the sidebar and the palette (D-127).
  const veil = overlay[scheme];
  return {
    colors: {
      editor: { text: colors.text, background: colors.paper },
      menu: { text: colors.text, background: colors.surface },
      tooltip: { text: colors.paper, background: colors.text },
      hovered: { text: colors.text, background: veil.active },
      // A pressed button (bold, the alignment) in a wash of the accent; one that cannot be used now
      // simply fades on the menu's own surface instead of sitting in a grey box. The accent is the
      // user's choice (D-129), so it comes from the CSS variables instead of the fixed palette.
      selected: { text: "var(--bw-accent)", background: "var(--bw-accent-soft)" },
      disabled: { text: colors.textMuted, background: colors.surface },
      shadow: colors.border,
      border: colors.border,
      sideMenu: colors.textMuted,
    },
    borderRadius: Number.parseInt(radius.md, 10),
    fontFamily,
  };
}

export const editorThemes = { light: editorTheme("light"), dark: editorTheme("dark") } as const;
