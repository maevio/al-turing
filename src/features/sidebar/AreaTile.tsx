// The tile of an area (M20-1): its symbol on its color, like the quick-access tiles (D-92).
import {
  BookOpen,
  Briefcase,
  Folder,
  GraduationCap,
  Heart,
  House,
  Leaf,
  type LucideIcon,
  Music,
  Plane,
  ShoppingCart,
  Star,
  User,
} from "lucide-react";
import type { CSSProperties } from "react";
import { cssVar } from "../../ui/tokens";
import type { AreaColor, AreaSymbol } from "../workspace/areas";
import classes from "./Sidebar.module.css";

export const SYMBOL_ICONS: Record<AreaSymbol, LucideIcon> = {
  home: House,
  briefcase: Briefcase,
  user: User,
  heart: Heart,
  book: BookOpen,
  folder: Folder,
  graduation: GraduationCap,
  plane: Plane,
  cart: ShoppingCart,
  music: Music,
  leaf: Leaf,
  star: Star,
};

const TOKENS = {
  green: "optionGreen",
  blue: "optionBlue",
  purple: "optionPurple",
  orange: "optionOrange",
  red: "optionRed",
  yellow: "optionYellow",
  brown: "optionBrown",
  gray: "optionGray",
} as const;

/** The color as a CSS value (the quiet option tints, readable with text; contrast.test.ts). */
export const areaTint = (color: AreaColor): CSSProperties =>
  ({ "--area": `var(${cssVar(TOKENS[color])})` }) as CSSProperties;

export function AreaTile({ color, symbol }: { color: AreaColor; symbol: AreaSymbol }) {
  const Icon = SYMBOL_ICONS[symbol];
  return (
    <span className={classes.areaTile} style={areaTint(color)} aria-hidden>
      <Icon size={13} />
    </span>
  );
}
