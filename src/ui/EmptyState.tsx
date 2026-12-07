// An empty view: the message in muted text. It carries the meaning alone; the view stays calm.
import type { ReactNode } from "react";
import classes from "./EmptyState.module.css";

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className={classes.empty}>
      <p className={classes.text}>{children}</p>
    </div>
  );
}
