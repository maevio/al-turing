// The desktop window around the app (D-146): on Windows it opens hidden and shows once the app has
// drawn, so it never flashes white; keys and menus a browser would answer are held back. In a plain
// browser (web mode) nothing changes.
import { useEffect } from "react";
import { runsInDesktopApp, showWindow } from "../core/ipc";
import { installWindowGuards } from "./windowInput";

export function DesktopWindow() {
  useEffect(() => {
    if (!runsInDesktopApp()) return;
    const stop = installWindowGuards();
    // Should this fail, the core shows the window a moment later all the same.
    showWindow().catch(() => undefined);
    return stop;
  }, []);
  return null;
}
