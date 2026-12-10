// Settings of this device, backups, storage location, workspaces, export and import of archives.
import { invoke } from "@tauri-apps/api/core";
import type { CsvHeaders } from "./records";

export interface BackupStatus {
  /** Milliseconds since the epoch; null if there is no backup yet. */
  lastBackupAt: number | null;
  /** Why the last backup or its copy to the second place failed; null if it worked (D-125). */
  problem: string | null;
}

export function backupStatus(): Promise<BackupStatus> {
  return invoke<BackupStatus>("backup_status");
}

/** What an export archive holds (see `ExportReport` in crates/notiz-core/src/export.rs). */
export interface ExportResult {
  path: string;
  pages: number;
  attachments: number;
  bytes: number;
}

/** What an import added. */
export interface ImportResult {
  pages: number;
  attachments: number;
}

/**
 * Lossless export of the whole workspace (IO-15) to a file the user picks in a system dialog;
 * null if cancelled. Only a file name is suggested.
 */
export function exportWorkspace(suggestedName: string): Promise<ExportResult | null> {
  return invoke<ExportResult | null>("export_workspace", { suggestedName });
}

/** Markdown export (IO-11) of everything or of one page with its sub-pages; null if cancelled. */
export function exportMarkdown(options: {
  suggestedName: string;
  /** Only this page and its sub-pages; null for everything. */
  root: string | null;
  /** File name for pages without a title, in the UI language. */
  untitled: string;
  /** Folder for images, in the UI language. */
  attachmentsFolder: string;
  /** Column names in the CSV file of a collection, in the UI language. */
  collectionHeaders: CsvHeaders;
  /** Added to the tag of a ticked-off marker (`#aufgabe/erledigt`), in the UI language. */
  doneTag: string;
}): Promise<ExportResult | null> {
  return invoke<ExportResult | null>("export_markdown", options);
}

/**
 * HTML export (IO-13, D-147) of everything or of one page with its sub-pages, laid out like the
 * Markdown export with an overview `index.html`; null if cancelled.
 */
export function exportHtml(options: {
  suggestedName: string;
  /** Only this page and its sub-pages; null for everything. */
  root: string | null;
  /** File name and title for pages without a title, in the UI language. */
  untitled: string;
  /** Folder for images and files, in the UI language. */
  attachmentsFolder: string;
  /** The title column of a collection's table, in the UI language. */
  collectionHeaders: CsvHeaders;
  /** Added to the tag of a ticked-off marker, in the UI language. */
  doneTag: string;
  /** Language of the pages (`<html lang>`). */
  language: string;
  /** Heading of the overview: the workspace's name, or the exported page's title. */
  title: string;
  /** The link back to the overview, in the UI language. */
  overview: string;
  /** The heading above the pages below a page, in the UI language. */
  subpages: string;
}): Promise<ExportResult | null> {
  return invoke<ExportResult | null>("export_html", { options });
}

/** Imports an export the user picks into this workspace, which must have no pages yet. */
export function importWorkspace(): Promise<ImportResult | null> {
  return invoke<ImportResult | null>("import_workspace");
}

/** What kind of place a folder is (see `LocationKind` in crates/notiz-core/src/location.rs). */
export type LocationKind =
  | { kind: "local" }
  | { kind: "cloudSync"; service: string }
  | { kind: "network" }
  | { kind: "removable" };

/** Settings of this device (SET-01, SET-06, SET-10), as `get_settings` reports them. */
export interface SettingsView {
  workspaceDir: string | null;
  defaultLocation: boolean;
  location: LocationKind | null;
  /** False if the workspace could not be opened (e.g. its folder is not reachable). */
  available: boolean;
  openError: string | null;
  backupIntervalMinutes: number;
  backupIntervals: number[];
  secondLocation: string | null;
  secondLocationKind: LocationKind | null;
  /** Why the last automatic backup or its copy failed, if it did. */
  backupProblem: string | null;
  network: { linkPreviews: boolean; remoteImages: boolean; updateCheck: boolean };
  /** The welcome view was answered once (first start). */
  welcomeDone: boolean;
}

export interface BackupInfo {
  file: string;
  createdAt: number;
  size: number;
  /** Taken right before an app update changed the database format; never rotated away. */
  beforeUpdate: boolean;
}

export interface BackupNowResult {
  /** null: nothing changed since the newest backup. */
  created: BackupInfo | null;
  mirrored: { backup: boolean; attachments: number } | null;
  mirrorError: string | null;
}

export interface LocationCheck {
  path: string;
  location: LocationKind;
  problem: "notEmpty" | "insideWorkspace" | null;
}

export const getSettings = () => invoke<SettingsView>("get_settings");

export const setBackupInterval = (minutes: number) =>
  invoke<SettingsView>("set_backup_interval", { minutes });

/** System folder dialog; null if cancelled. */
export const chooseSecondLocation = () => invoke<SettingsView | null>("choose_second_location");

export const clearSecondLocation = () => invoke<SettingsView>("clear_second_location");

export const listBackups = () => invoke<BackupInfo[]>("list_backups");

/** Fired on `window` after every `backupNow`, also a failed one, so views of the last backup and of a
 * backup problem refresh at once. */
export const BACKUP_DONE_EVENT = "notiz:backup-done";

export async function backupNow(): Promise<BackupNowResult> {
  try {
    return await invoke<BackupNowResult>("backup_now");
  } finally {
    globalThis.dispatchEvent?.(new Event(BACKUP_DONE_EVENT));
  }
}

/** Test restore: complete, unchanged, opens as a database. */
export const verifyBackup = (file: string) => invoke<BackupInfo>("verify_backup", { file });

/** Replaces the workspace with a backup; the frontend must reload afterwards. */
export const restoreBackup = (file: string) =>
  invoke<{ safetyCopy: string }>("restore_backup", { file });

/** System folder dialog and check of the new place; null if cancelled. */
export const chooseWorkspaceLocation = () =>
  invoke<LocationCheck | null>("choose_workspace_location");

/** Moves the workspace to the place checked last; the frontend must reload afterwards. */
export const moveWorkspace = () => invoke<{ oldDir: string; newDir: string }>("move_workspace");

export const resetToDefaultLocation = () => invoke<SettingsView>("use_default_location");

export const revealFolder = (which: "workspace" | "backups" | "secondLocation") =>
  invoke<void>("reveal_folder", { which });

/** A workspace on this device (NAV-25): the open one first, then the others, newest first. */
export interface WorkspaceEntry {
  path: string;
  name: string;
  current: boolean;
  /** False if its folder is not reachable right now (e.g. an external drive). */
  available: boolean;
}

export interface SwitchResult {
  path: string;
  name: string;
}

export const listWorkspaces = () => invoke<WorkspaceEntry[]>("list_workspaces");

/** A new workspace named `name` in a folder the user picks; null if cancelled. Reload after. */
export const createWorkspace = (name: string) =>
  invoke<SwitchResult | null>("create_workspace", { name });

/** Opens a workspace from a folder the user picks; null if cancelled. Reload after. */
export const openWorkspaceFolder = () => invoke<SwitchResult | null>("open_workspace_folder");

/** Switches to a workspace opened on this device before. Reload after. */
export const switchWorkspace = (path: string) => invoke<SwitchResult>("switch_workspace", { path });

/** The welcome view was answered; it does not come back. */
export const finishWelcome = () => invoke<void>("finish_welcome");

/** The workspace with this id, if it is the open one or was opened on this device before. */
export function findWorkspace(id: string): Promise<WorkspaceEntry | null> {
  return invoke<WorkspaceEntry | null>("find_workspace", { id });
}
