// Carries the size of the window's content (D-134) to the webview and answers Cmd + / − / 0 (Ctrl on
// Windows and Linux) – also while typing, as a browser does. On a canvas the same keys zoom the
// drawing: the canvas handles them first and they do not arrive here. In a plain browser (web mode,
// for the UI tests) the keys change the setting only: the page keeps its size.
import { useEffect, useRef } from "react";
import { applyInterfaceZoom } from "../core/ipc";
import { useI18n } from "../i18n/I18nProvider";
import {
  DEFAULT_ZOOM,
  setInterfaceZoom,
  stepInterfaceZoom,
  useInterfaceZoom,
  zoomKey,
} from "../ui/interfaceZoom";
import { showNotice } from "../ui/notice";
import { isMac } from "../ui/shortcuts";

export function InterfaceZoom() {
  const { t } = useI18n();
  const zoom = useInterfaceZoom();
  // The webview starts at its usual size: only a different size needs a call.
  const applied = useRef(DEFAULT_ZOOM);
  useEffect(() => {
    if (zoom === applied.current) return;
    applyInterfaceZoom(zoom).then(
      () => {
        applied.current = zoom;
      },
      // The window keeps its size; the next change of the setting tries again.
      (error: unknown) => showNotice(t("zoom.failed", { message: String(error) })),
    );
  }, [zoom, t]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const action = zoomKey(event, isMac);
      if (!action) return;
      event.preventDefault();
      if (action === "reset") setInterfaceZoom(DEFAULT_ZOOM);
      else stepInterfaceZoom(action === "in" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
