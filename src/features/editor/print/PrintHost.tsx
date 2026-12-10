// Printing a page (IO-14, D-144): a request from the sidebar or the command palette, or ⌘P (Ctrl+P)
// on an open block page, lays out the print sheet beside the app and opens the system's print
// dialog, which also saves the page as a PDF. On macOS the app's webview answers `window.print()`
// with the system's print panel, which runs beside the page: the sheet stays in place until the
// next print, so the panel never finds it gone.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../../i18n/I18nProvider";
import { showNotice } from "../../../ui/notice";
import { hotkeys } from "../../../ui/shortcutBindings";
import { useWindowShortcuts } from "../../../ui/useWindowShortcuts";
import { canPrint, onPrintRequest, requestPrint } from "../../workspace/printRequest";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
import { loadKatex } from "../mathRender";
import { PrintSheet } from "./PrintSheet";

interface Job {
  id: number;
  pageId: string;
}

/** Opens the print dialog; a promise where the dialog does not hold up the page (macOS). */
function openPrintDialog(): Promise<void> | undefined {
  const result: unknown = window.print();
  return result instanceof Promise ? result.then(() => undefined) : undefined;
}

export function PrintHost() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [job, setJob] = useState<Job | null>(null);
  const counter = useRef(0);

  useEffect(
    () =>
      onPrintRequest((pageId) => {
        // KaTeX loads on first use; loaded before the sheet is laid out, formulas print at once.
        void loadKatex()
          .catch(() => undefined)
          .then(() => setJob({ id: ++counter.current, pageId }));
      }),
    [],
  );

  // KB: ⌘P/Ctrl+P prints the open block page, also while typing in it; not behind a dialog.
  useWindowShortcuts(
    hotkeys("print", () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const id = workspace.selectedId;
      const page = id ? workspace.pages.get(id) : undefined;
      if (page && canPrint(page) && workspace.visibleIds.has(page.id)) requestPrint(page.id);
    }),
  );

  // The print layout leaves the app out only while there is a sheet to print instead.
  useEffect(() => {
    if (!job) return;
    const root = document.documentElement;
    root.dataset.printing = "";
    return () => {
      delete root.dataset.printing;
    };
  }, [job]);

  if (!job) return null;
  const failed = (message: string) => {
    showNotice(t("print.failed", { message }));
    setJob((current) => (current?.id === job.id ? null : current));
  };
  const ready = () => {
    // The dialog names the PDF after the page, and on Windows heads every sheet with it, instead of
    // with the app's name (D-146).
    const appTitle = document.title;
    document.title = workspace.pages.get(job.pageId)?.title || t("sidebar.untitled");
    const restore = () => {
      document.title = appTitle;
    };
    try {
      const open = openPrintDialog();
      if (open) {
        open.then(restore, (error: unknown) => {
          restore();
          failed(String(error));
        });
      } else {
        restore();
      }
    } catch (error) {
      restore();
      failed(String(error));
    }
  };
  return createPortal(
    <PrintSheet key={job.id} pageId={job.pageId} onReady={ready} onFailed={failed} />,
    document.body,
  );
}
