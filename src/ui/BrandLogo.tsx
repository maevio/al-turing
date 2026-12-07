// The logo of al:turing at the top of the sidebar (D-141): the triangle of glass with its ball, from
// the owner's artwork, at 256 px with a transparent background. It stands beside the workspace's name
// while the workspace has no picture of its own. Decoration only: the name always stands beside it.
import classes from "./BrandLogo.module.css";
import logo from "./brand-logo.png";

export function BrandLogo({ size = "small" }: { size?: "small" | "large" }) {
  return (
    <img
      src={logo}
      alt=""
      aria-hidden
      draggable={false}
      className={classes.logo}
      data-size={size}
      data-brand-logo
    />
  );
}
