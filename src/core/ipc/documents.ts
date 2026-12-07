// Documents (Yjs updates, D-11) and their versions (OFF-03).
import { invoke } from "@tauri-apps/api/core";
import { frameUpdate } from "./frame";

export type DocKind = "workspace" | "page" | "canvas" | "database";

/** Result of storing an update: only "saved" may be shown as saved (docs/DEVELOPMENT.md, BH-SAVE-04/05). */
export type SaveResult =
  | { status: "saved"; lastSeq: number }
  | { status: "journaled"; kind: string; message: string };

/** Error shape of failed commands (see CommandError in src-tauri/src/commands/mod.rs). */
export interface CommandError {
  kind: string;
  message: string;
}

export function createDoc(kind: DocKind): Promise<string> {
  return invoke<string>("create_doc", { kind });
}

/** Sends one Yjs update as a binary message (D-11). */
export function appendUpdate(docId: string, update: Uint8Array): Promise<SaveResult> {
  return invoke<SaveResult>("append_update", frameUpdate(docId, update));
}

/** Loads the merged document state as one Yjs update. */
export async function loadDoc(docId: string): Promise<Uint8Array> {
  const buffer = await invoke<ArrayBuffer | number[]>("load_doc", { docId });
  return buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : Uint8Array.from(buffer);
}

/** A version of a page (see `VersionInfo` in crates/notiz-core/src/snapshot.rs). */
export interface VersionInfo {
  id: number;
  kind: "auto" | "named" | "pre-restore" | "pre-migration";
  label: string | null;
  /** Milliseconds since 1970. */
  createdAt: number;
}

/** The versions of a page, newest first (OFF-03). */
export function listVersions(docId: string): Promise<VersionInfo[]> {
  return invoke<VersionInfo[]>("list_versions", { docId });
}

/** One version's full state, as one Yjs update. */
export async function loadVersion(docId: string, versionId: number): Promise<Uint8Array> {
  const buffer = await invoke<ArrayBuffer | number[]>("load_version", { docId, versionId });
  return buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : Uint8Array.from(buffer);
}

/** Stores a version of the current state: named by the user, or right before a restore. */
export function createVersion(
  docId: string,
  kind: "named" | "pre-restore",
  label?: string,
): Promise<VersionInfo> {
  return invoke<VersionInfo>("create_version", { docId, kind, label: label ?? null });
}

/** Stores an automatic version if the page changed since its last one (leaving the page). */
export function versionPoint(docId: string): Promise<boolean> {
  return invoke<boolean>("version_point", { docId });
}
