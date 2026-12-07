// The one import that can run at a time (D-83), apart from any dialog: it goes on while the user works
// on, and the status bar shows it wherever one is.
import { useSyncExternalStore } from "react";
import {
  cancelImport,
  type ImportLabels,
  type ImportProgress,
  type ImportRun,
  onImportProgress,
  startImport,
  workspaceInfo,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";

export type ImportJob =
  | { kind: "idle" }
  | { kind: "running"; progress: ImportProgress | null; cancelling: boolean }
  | { kind: "done"; result: ImportRun }
  | { kind: "cancelled" }
  | { kind: "failed"; message: string };

let job: ImportJob = { kind: "idle" };
const listeners = new Set<() => void>();

function set(next: ImportJob): void {
  job = next;
  for (const listener of listeners) listener();
}

export function useImportJob(): ImportJob {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => job,
    () => job,
  );
}

export function dismissImport(): void {
  if (job.kind !== "running") set({ kind: "idle" });
}

export function stopImport(): void {
  if (job.kind !== "running") return;
  set({ ...job, cancelling: true });
  void cancelImport();
}

export async function runImport(labels: ImportLabels): Promise<void> {
  if (job.kind === "running") return;
  set({ kind: "running", progress: null, cancelling: false });
  const unlisten = await onImportProgress((progress) => {
    if (job.kind === "running") set({ ...job, progress });
  });
  try {
    const outcome = await startImport(labels);
    if (!outcome) {
      set({ kind: "idle" });
    } else if (outcome.status === "cancelled") {
      set({ kind: "cancelled" });
    } else {
      // The core added the pages to the tree; show them without reloading the app.
      await documents.refresh((await workspaceInfo()).workspaceDocId);
      set({ kind: "done", result: outcome });
    }
  } catch (error) {
    set({
      kind: "failed",
      message: String((error as { message?: unknown } | null)?.message ?? error),
    });
  } finally {
    unlisten();
  }
}
