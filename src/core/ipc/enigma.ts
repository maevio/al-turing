// ENIGMA, the password vault (M23, docs/ENIGMA.md): one typed function per command of
// src-tauri/src/commands/enigma.rs. Passwords cross this line only for the entry being shown or
// edited; copying happens in Rust without a detour through the interface.
import { invoke } from "@tauri-apps/api/core";

/** Settings that belong to the vault and travel with it. */
export interface VaultSettings {
  /** Minutes without any use after which the vault locks itself. */
  autoLockMinutes: number;
  /** Lock when the ENIGMA area is left. */
  lockOnLeave: boolean;
  /** Seconds after which a copied secret is removed from the clipboard. */
  clipboardSeconds: number;
}

export interface VaultStatus {
  /** A vault file is there (readable or not). */
  exists: boolean;
  unlocked: boolean;
  settings: VaultSettings | null;
  /** Seconds until the vault locks itself if it is not used. */
  locksInSeconds: number | null;
  /** Seconds to wait before the next master password is taken (after wrong ones). */
  waitSeconds: number;
}

/** An entry in the list: nothing secret. */
export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  url: string;
  tags: string[];
  favorite: boolean;
  modifiedAt: number;
  passwordChangedAt: number;
  deletedAt: number | null;
  hasTotp: boolean;
  hasNotes: boolean;
  /** 0 (very weak) to 4 (very strong); null without a password. */
  strength: number | null;
  /** Another entry outside the trash has the same password. */
  reused: boolean;
}

/** An opened entry: the note too, passwords only on request ({@link enigmaReveal}). */
export interface VaultEntryDetail extends VaultEntry {
  notes: string;
  createdAt: number;
  /** When each earlier password was replaced, newest first. */
  history: number[];
}

/** An entry as it is saved. */
export interface VaultEntryDraft {
  /** null for a new entry. */
  id: string | null;
  title: string;
  username: string;
  /** null keeps the stored password. */
  password: string | null;
  url: string;
  notes: string;
  /** null keeps the stored secret; an empty text removes it. */
  totp: string | null;
  tags: string[];
  favorite: boolean;
}

export interface TotpCode {
  code: string;
  secondsLeft: number;
  period: number;
}

export interface GeneratorOptions {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  /** Leaves out characters that look alike (l, 1, I, O, 0 ...). */
  avoidAmbiguous: boolean;
}

export interface GeneratedPassword {
  password: string;
  strength: number;
}

/** What an import changed. */
export interface VaultMergeCount {
  added: number;
  updated: number;
  unchanged: number;
}

export type VaultCopyField = "password" | "username" | "totp";

/** Whether there is a vault, whether it is unlocked and when it locks. Does not count as use. */
export function enigmaStatus(): Promise<VaultStatus> {
  return invoke<VaultStatus>("enigma_status");
}

/** The user is active in the ENIGMA area: the idle time starts again. */
export function enigmaTouch(): Promise<void> {
  return invoke<void>("enigma_touch");
}

/** Makes a new vault with this master password and leaves it unlocked. */
export function enigmaCreate(password: string): Promise<VaultStatus> {
  return invoke<VaultStatus>("enigma_create", { password });
}

/** Fails with the kind "wrongPassword", or "vaultWait" while wrong tries are being slowed down. */
export function enigmaUnlock(password: string): Promise<VaultStatus> {
  return invoke<VaultStatus>("enigma_unlock", { password });
}

export function enigmaLock(): Promise<void> {
  return invoke<void>("enigma_lock");
}

/** All entries, those in the trash included. Fails with "vaultLocked" once the vault is locked. */
export function enigmaEntries(): Promise<VaultEntry[]> {
  return invoke<VaultEntry[]>("enigma_entries");
}

export function enigmaEntry(id: string): Promise<VaultEntryDetail> {
  return invoke<VaultEntryDetail>("enigma_entry", { id });
}

/** The password of an entry; `old` picks an earlier one (0 = the one replaced last). */
export function enigmaReveal(id: string, old: number | null = null): Promise<string> {
  return invoke<string>("enigma_reveal", { id, old });
}

/** Adds or changes an entry; returns its id. Saved means: encrypted on the disk. */
export function enigmaSaveEntry(draft: VaultEntryDraft): Promise<string> {
  return invoke<string>("enigma_save_entry", { draft });
}

/** Moves entries into the vault's trash or back. */
export function enigmaTrash(ids: string[], trashed: boolean): Promise<void> {
  return invoke<void>("enigma_trash", { ids, trashed });
}

/** Removes entries in the trash for good. Ask before. */
export function enigmaPurge(ids: string[]): Promise<number> {
  return invoke<number>("enigma_purge", { ids });
}

export function enigmaTotp(id: string): Promise<TotpCode> {
  return invoke<TotpCode>("enigma_totp", { id });
}

/**
 * Copies a field of an entry into the clipboard, in Rust. Passwords and codes are cleared again
 * after the returned number of seconds; null means it stays (a user name is no secret).
 */
export async function enigmaCopy(id: string, field: VaultCopyField): Promise<number | null> {
  const copied = await invoke<{ clearsInSeconds: number | null }>("enigma_copy", { id, field });
  return copied.clearsInSeconds;
}

export function enigmaGenerate(options: GeneratorOptions): Promise<GeneratedPassword> {
  return invoke<GeneratedPassword>("enigma_generate", { options });
}

/** How hard a password is to guess, 0 to 4 – a careful estimate. */
export function enigmaStrength(password: string): Promise<number> {
  return invoke<number>("enigma_strength", { password });
}

export function enigmaSetSettings(settings: VaultSettings): Promise<VaultStatus> {
  return invoke<VaultStatus>("enigma_set_settings", { settings });
}

export interface PasswordChanged {
  /** Copies of the vault in the backups that were removed. */
  removedBackups: number;
  /** Older copies that should have gone but could not be removed; the new password counts anyway. */
  oldCopiesLeft: boolean;
}

/**
 * Changes the master password. An error means it was not changed. With `removeBackups` the vault's
 * older copies in the backups are removed too (they still open with the old password).
 */
export function enigmaChangePassword(
  current: string,
  next: string,
  removeBackups: boolean,
): Promise<PasswordChanged> {
  return invoke<PasswordChanged>("enigma_change_password", {
    current,
    new: next,
    removeBackups,
  });
}

/** Writes an encrypted copy to a file the user picks; null if cancelled. */
export function enigmaExport(): Promise<string | null> {
  return invoke<string | null>("enigma_export");
}

/** Reads a browser's CSV export the user picks; null if cancelled. */
export function enigmaImportCsv(): Promise<VaultMergeCount | null> {
  return invoke<VaultMergeCount | null>("enigma_import_csv");
}

/** Lets the user pick another vault file; returns its name, null if cancelled. */
export function enigmaPickVault(): Promise<string | null> {
  return invoke<string | null>("enigma_pick_vault");
}

/** Merges the picked vault file, opened with its master password. */
export function enigmaImportVault(password: string): Promise<VaultMergeCount> {
  return invoke<VaultMergeCount>("enigma_import_vault", { password });
}
