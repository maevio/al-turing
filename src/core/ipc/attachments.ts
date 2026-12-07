// Attachments (MED-02, MED-03, D-67, D-68): storing, reading, opening and cleaning up.
import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { frame, splitFrame } from "./frame";

/** A stored attachment: content address (SHA-256, hex) and size in bytes. */
export interface StoredAttachment {
  hash: string;
  size: number;
}

/** Stores a file byte for byte in the attachment store (MED-03). */
export function putAttachment(
  bytes: Uint8Array,
  meta: { mime: string; name?: string },
): Promise<StoredAttachment> {
  return invoke<StoredAttachment>("put_attachment", frame(JSON.stringify(meta), bytes));
}

/** What is known about a stored attachment (MED-02). */
export interface AttachmentDetails {
  size: number;
  mime: string;
  /** The file name at insertion, if known. */
  name: string | null;
}

export function attachmentDetails(hash: string): Promise<AttachmentDetails | null> {
  return invoke<AttachmentDetails | null>("attachment_details", { hash });
}

/**
 * Opens an attachment with the system's default app, through a read-only copy named `name`
 * (D-65). Files that can run programs fail with the kind "unsafeType": show them instead.
 */
export function openAttachment(hash: string, name: string): Promise<void> {
  return invoke("open_attachment", { hash, name });
}

/** Shows the attachment's read-only copy in the file manager. */
export function revealAttachment(hash: string, name: string): Promise<void> {
  return invoke("reveal_attachment", { hash, name });
}

/**
 * Address under which the desktop app's window loads an image itself, straight from the
 * attachment store (D-66): a preview for large photos, the original otherwise. `null` in web mode,
 * which has no such address. No bytes pass through JavaScript, so the webview can load images
 * only when shown and drop them again.
 */
export function attachmentImageUrl(hash: string): string | null {
  if (!isTauri()) return null;
  return `${convertFileSrc(hash, "bwfile")}?v=preview`;
}

/** Attachments nothing refers to any more (D-67), as the last scan found them. */
export interface UnusedAttachments {
  /** Unused for 90 days or longer: may be deleted after confirmation. */
  due: number;
  dueBytes: number;
  /** Unused for a shorter time. */
  waiting: number;
  waitingBytes: number;
  scannedAt: number | null;
}

export function unusedAttachments(): Promise<UnusedAttachments> {
  return invoke<UnusedAttachments>("unused_attachments");
}

/** Looks for unused attachments now (pages, trash, versions and every kept backup). */
export function scanAttachments(): Promise<UnusedAttachments> {
  return invoke<UnusedAttachments>("scan_attachments");
}

/** Deletes the attachments unused for 90 days. Only after the user confirmed it. */
export function deleteUnusedAttachments(): Promise<{ files: number; bytes: number }> {
  return invoke("delete_unused_attachments");
}

/** A page that uses an attachment named in the check of the workspace. */
export interface InventoryPage {
  id: string;
  title: string;
}

export interface InventoryProblem {
  hash: string;
  name: string | null;
  /** The first few pages whose current content uses it. */
  pages: InventoryPage[];
}

/** What the check of the whole workspace found (OFF-06, D-128). */
export interface InventoryReport {
  /** What the database check reported; empty when the database is sound. */
  databaseProblems: string[];
  attachmentsChecked: number;
  attachmentBytes: number;
  missing: InventoryProblem[];
  damaged: InventoryProblem[];
  checkedAt: number;
}

/** Checks the database in full and every attachment against its name. Only reads; slow. */
export function checkInventory(): Promise<InventoryReport> {
  return invoke<InventoryReport>("check_inventory");
}

/** Size of the pieces in which large files travel to the core (D-68). */
export const UPLOAD_PIECE_BYTES = 8 * 1024 * 1024;

/**
 * Stores a large file in pieces (M6-4, D-68): only one piece at a time is read from the file and
 * sent, so files of several gigabytes never sit in memory as a whole. Cancelled on any error.
 */
export async function putAttachmentInPieces(
  file: Blob,
  meta: { mime: string; name?: string },
  onProgress?: (sent: number) => void,
): Promise<StoredAttachment> {
  const id = await invoke<number>("upload_begin");
  try {
    for (let offset = 0; offset < file.size; offset += UPLOAD_PIECE_BYTES) {
      const piece = new Uint8Array(
        await file.slice(offset, offset + UPLOAD_PIECE_BYTES).arrayBuffer(),
      );
      // Sent first, reported after: `onProgress?.(…)` would skip the sending without a listener.
      const sent = await invoke<number>("upload_chunk", frame(String(id), piece));
      onProgress?.(sent);
    }
    return await invoke<StoredAttachment>("upload_finish", {
      id,
      mime: meta.mime,
      name: meta.name ?? null,
    });
  } catch (error) {
    await invoke("upload_abort", { id }).catch(() => undefined);
    throw error;
  }
}

/** Loads an attachment's bytes (checked against its hash in Rust) and its media type. */
export async function loadAttachment(hash: string): Promise<{ mime: string; bytes: Uint8Array }> {
  const buffer = await invoke<ArrayBuffer | number[]>("load_attachment", { hash });
  const data = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : Uint8Array.from(buffer);
  const parts = splitFrame(data);
  if (!parts) throw { kind: "damaged", message: "malformed attachment response" };
  return { mime: parts.header, bytes: parts.payload };
}
