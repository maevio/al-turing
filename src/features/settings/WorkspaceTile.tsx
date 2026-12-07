// The tile beside the workspace's name (D-129, D-136): its picture as stored with the workspace. Without
// one it shows the logo of the app (D-141); the first letter of the name is a choice of its own.
import { BrandLogo } from "../../ui/BrandLogo";
import type { WorkspaceLook } from "../workspace/tree";
import { PictureTile, type TileSize } from "./PictureTile";

export function WorkspaceTile({
  name,
  look,
  size = "small",
}: {
  name: string;
  look: WorkspaceLook;
  size?: TileSize;
}) {
  if (!look.icon) return <BrandLogo size={size} />;
  return <PictureTile name={name} picture={look.icon} color={look.iconColor} size={size} />;
}
