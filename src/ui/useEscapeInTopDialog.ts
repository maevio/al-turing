// Escape for a dialog that opens dialogs of its own, like the settings: every Mantine modal closes on
// Escape, so a dialog opened from the settings took the settings with it.
import { type RefObject, useEffect, useRef } from "react";

const DIALOG = '[role="dialog"][aria-modal="true"]';

/** The dialog shown on top; one kept mounted while closed stays in the page, hidden. */
function topDialog(): Element | undefined {
  const shown = [...document.querySelectorAll(DIALOG)].filter(
    (dialog) => dialog.getClientRects().length > 0,
  );
  return shown.at(-1);
}

/**
 * Closes a modal on Escape only when the key was pressed in it, not in a dialog opened from it. The
 * modal gets `closeOnEscape={false}` and `root` as its ref. As in Mantine's own handling, an open
 * list of a select field keeps its Escape.
 */
export function useEscapeInTopDialog(
  opened: boolean,
  onClose: () => void,
  root: RefObject<HTMLElement | null>,
): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!opened) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      const own = root.current?.querySelector(DIALOG);
      const target = event.target instanceof Element ? event.target : null;
      if (!own || target?.getAttribute("data-mantine-stop-propagation") === "true") return;
      // The target stays where the key was pressed, also when its dialog has closed on it already.
      if ((target?.closest(DIALOG) ?? topDialog()) === own) close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [opened, root]);
}
