// What a workspace or a profile shows as its picture (D-129, D-136), kept as one string: none for the
// first letter of the name, the id of a symbol, `emoji:` with the emoji, or an image – an attachment
// of the workspace, or for a profile a small image held in the value itself. A value this version
// cannot read shows the letter, so a picture from a later version never breaks the tile.
import { attachmentHash } from "../editor/attachments";
import { type WorkspaceIcon, workspaceIcon } from "./workspaceIcons";

export type Picture =
  | { kind: "letter" }
  | { kind: "symbol"; icon: WorkspaceIcon }
  | { kind: "emoji"; emoji: string }
  | { kind: "image"; url: string };

const EMOJI = "emoji:";
/**
 * The first letter, chosen for a workspace, whose tile shows the logo of the app when it has no picture
 * (D-141). No symbol has this id, so earlier versions show the letter for it too.
 */
export const LETTER_PICTURE = "letter";
/** Long enough for any emoji sequence (a family or a flag of a region takes about a dozen units). */
const MAX_EMOJI_UNITS = 32;
const HASH = /^[0-9a-f]{64}$/;
const DATA_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/** An image of 256 × 256 pixels held in a value takes well under this (D-136). */
export const MAX_IMAGE_VALUE_CHARS = 300_000;

export function emojiPicture(emoji: string): string {
  return `${EMOJI}${emoji}`;
}

export function pictureOf(value: string | null | undefined): Picture {
  if (!value) return { kind: "letter" };
  if (value.startsWith(EMOJI)) {
    const emoji = value.slice(EMOJI.length);
    return emoji && emoji.length <= MAX_EMOJI_UNITS ? { kind: "emoji", emoji } : { kind: "letter" };
  }
  const hash = attachmentHash(value);
  if (hash !== null) return HASH.test(hash) ? { kind: "image", url: value } : { kind: "letter" };
  if (value.startsWith("data:")) {
    return value.length <= MAX_IMAGE_VALUE_CHARS && DATA_IMAGE.test(value)
      ? { kind: "image", url: value }
      : { kind: "letter" };
  }
  const icon = workspaceIcon(value);
  return icon ? { kind: "symbol", icon } : { kind: "letter" };
}

/** The first letter of a name for its tile (a whole character, also an emoji). */
export function initialOf(name: string): string {
  const [first] = Array.from(name.trim());
  return (first ?? "?").toLocaleUpperCase();
}
