// The tile of a workspace or a profile (D-129, D-136): its symbol, emoji or own picture, or the first
// letter of its name, on the accent or on a color of its own. Decoration only – the name always stands
// beside it, so the tile is hidden from screen readers.
import { useComputedColorScheme } from "@mantine/core";
import { type CSSProperties, useState } from "react";
import { accentColors, isAccentChoice } from "../../ui/accentColors";
import { usePictureUrl } from "../editor/usePictureUrl";
import { initialOf, pictureOf } from "./picture";
import classes from "./settings.module.css";

export type TileSize = "small" | "large";

/** Workspaces have square tiles, profiles – people – round ones. */
export function PictureTile({
  name,
  picture,
  color,
  size = "small",
  round = false,
}: {
  name: string;
  picture: string | null;
  color: string | null;
  size?: TileSize;
  round?: boolean;
}) {
  const scheme = useComputedColorScheme("light");
  const shown = pictureOf(picture);
  const imageUrl = usePictureUrl(shown.kind === "image" ? shown.url : null);
  // A picture that cannot be shown (its attachment is gone) falls back to the letter.
  const [failed, setFailed] = useState<string | null>(null);
  const image = imageUrl && imageUrl !== failed ? imageUrl : null;
  // A color of its own comes from the same computed accents, so its symbol stays readable.
  const own = color && isAccentChoice(color) ? color : null;
  const colors = own ? accentColors(own)[scheme] : null;
  const style = colors
    ? ({
        "--bw-tile": colors.accent,
        "--bw-tile-text": colors.accentText,
        "--bw-tile-soft": colors.accentSoft,
      } as CSSProperties)
    : undefined;
  const letter =
    image || shown.kind === "symbol" || shown.kind === "emoji" ? null : initialOf(name);
  return (
    <span
      className={classes.avatar}
      data-size={size}
      data-round={round || undefined}
      data-initial={letter ?? undefined}
      data-emoji={shown.kind === "emoji" || undefined}
      data-image={image ? true : undefined}
      style={style}
      aria-hidden
    >
      {shown.kind === "symbol" && (
        <shown.icon.Icon size={size === "large" ? 22 : 14} strokeWidth={2.2} />
      )}
      {shown.kind === "emoji" && shown.emoji}
      {image && <img src={image} alt="" draggable={false} onError={() => setFailed(image)} />}
    </span>
  );
}
