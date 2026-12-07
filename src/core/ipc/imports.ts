// Imports of documents and archives (IO-01, IO-10, D-83) with progress and cancelling.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** The report's texts in the user's language: the core has none of its own (D-83). */
export interface ImportLabels {
  title: string;
  summary: string;
  complete: string;
  problems: string;
  findings: Record<string, string>;
}

export interface ImportProgress {
  phase: "reading" | "storing";
  done: number;
  total: number;
}

export interface ImportFinding {
  code: string;
  location: string;
  detail: string | null;
}

export interface ImportRun {
  rootId: string;
  pages: number;
  attachments: number;
  findings: ImportFinding[];
}

export type ImportOutcome = ({ status: "done" } & ImportRun) | { status: "cancelled" };

/** Lets the user pick an archive and imports it (IO-01, IO-10); `null` if no file was chosen. */
export function startImport(labels: ImportLabels): Promise<ImportOutcome | null> {
  return invoke<ImportOutcome | null>("import_start", { labels });
}

export function cancelImport(): Promise<void> {
  return invoke("import_cancel");
}

/** In web mode (tests) the fake backend tells how far an import is with this window event. */
export const FAKE_IMPORT_PROGRESS_EVENT = "fake:import-progress";

export async function onImportProgress(
  handler: (progress: ImportProgress) => void,
): Promise<() => void> {
  if (!isTauri()) {
    const listener = (event: Event) => handler((event as CustomEvent<ImportProgress>).detail);
    globalThis.addEventListener?.(FAKE_IMPORT_PROGRESS_EVENT, listener);
    return () => globalThis.removeEventListener?.(FAKE_IMPORT_PROGRESS_EVENT, listener);
  }
  return listen<ImportProgress>("import-progress", (event) => handler(event.payload));
}
