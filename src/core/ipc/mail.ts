// Mail (M26, docs/MAIL.md): one typed function per command of src-tauri/src/commands/mail.rs.
// Passwords cross this line only once, when an account is set up; they never come back.
import { invoke } from "@tauri-apps/api/core";

export type MailSecurity = "tls" | "startTls";

export interface MailServer {
  host: string;
  port: number;
  security: MailSecurity;
}

/** An account as the interface sees it: everything but the password. */
export interface MailAccountView {
  id: string;
  /** The name in the list of accounts, e.g. "Privat". */
  name: string;
  /** The name recipients see next to the address. */
  displayName: string;
  address: string;
  username: string;
  imap: MailServer;
  smtp: MailServer;
  signature: string;
}

/** An account as it is saved. */
export interface MailAccountDraft {
  /** null for a new account. */
  id: string | null;
  name: string;
  displayName: string;
  address: string;
  username: string;
  /** null keeps the stored password of an existing account. */
  password: string | null;
  imap: MailServer;
  smtp: MailServer;
  signature: string;
}

export type MailRole = "inbox" | "sent" | "drafts" | "trash" | "junk" | "archive";

export interface MailFolder {
  id: number;
  account: string;
  /** The readable name with its parents, e.g. "Archiv/2026". */
  label: string;
  delimiter: string | null;
  role: MailRole | null;
  selectable: boolean;
  /** Mails in the folder on the server. */
  total: number;
  /** Unread mails among those kept in the app. */
  unread: number;
}

export interface MailPerson {
  name: string;
  address: string;
}

export interface MailSummary {
  subject: string;
  from: MailPerson | null;
  to: MailPerson[];
  cc: MailPerson[];
  replyTo: MailPerson[];
  /** Date the sender gave, in ms; 0 if there is none. */
  date: number;
  messageId: string;
  inReplyTo: string;
  references: string[];
  /** The head says the mail has attachments; a guess until it is opened. */
  attachments: boolean;
}

/** Flags of a mail as bits (imap.rs). */
export const MAIL_FLAG = { seen: 1, answered: 2, flagged: 4, deleted: 8, draft: 16 } as const;

export interface MailItem {
  folder: number;
  uid: number;
  flags: number;
  /** Arrival at the server, in ms. */
  received: number;
  size: number;
  summary: MailSummary;
}

export interface MailAttachment {
  index: number;
  name: string;
  mime: string;
  size: number;
  /** A file type that can run programs: it is only saved, never opened. */
  risky: boolean;
}

export interface MailMessage {
  summary: MailSummary;
  text: string;
  /** The cleaned HTML as a complete document for the mail's frame; null for text mails. */
  html: string | null;
  /** Images from outside that were left out. */
  blockedImages: number;
  attachments: MailAttachment[];
}

/** A mail being written; also what a draft holds. */
export interface MailDraft {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  /** Message-ID of the mail this one answers; empty for a new mail. */
  inReplyTo: string;
  references: string[];
}

export interface MailDraftItem {
  id: string;
  account: string;
  modified: number;
  draft: MailDraft;
}

/** A file picked for attaching: the interface holds a token, never a path. */
export interface MailPickedFile {
  token: string;
  name: string;
  size: number;
}

export type MailFlagName = "seen" | "flagged" | "answered";

/** The accounts. Fails with "vaultLocked" while the password manager is locked. */
export function mailAccounts(): Promise<MailAccountView[]> {
  return invoke<MailAccountView[]>("mail_accounts");
}

/**
 * Checks the account at both servers and saves it only if both accept it. Fails with
 * "mailAuth", "mailTls", "mailConnect" or "mailServer" when a server does not.
 */
export function mailSaveAccount(draft: MailAccountDraft): Promise<MailAccountView> {
  return invoke<MailAccountView>("mail_save_account", { draft });
}

/** Removes an account from the app; its mails on the server stay. */
export function mailRemoveAccount(id: string): Promise<void> {
  return invoke<void>("mail_remove_account", { id });
}

/** The folders of an account as kept in the app (no connection). */
export function mailFolders(account: string): Promise<MailFolder[]> {
  return invoke<MailFolder[]>("mail_folders", { account });
}

/**
 * Matches the folder list and the given folders (always with the inbox) with the server.
 * `background` fetching does not keep the password manager open.
 */
export function mailSync(
  account: string,
  folders: number[],
  background: boolean,
): Promise<MailFolder[]> {
  return invoke<MailFolder[]>("mail_sync", { account, folders, background });
}

/** A page of a folder's list, newest first. */
export function mailList(folder: number, offset: number, limit: number): Promise<MailItem[]> {
  return invoke<MailItem[]>("mail_list", { folder, offset, limit });
}

/** Mails of an account whose subject, sender or recipients hold every word of the query. */
export function mailSearch(account: string, query: string): Promise<MailItem[]> {
  return invoke<MailItem[]>("mail_search", { account, query });
}

/** One mail for reading; with `markSeen` it counts as read. */
export function mailMessage(folder: number, uid: number, markSeen: boolean): Promise<MailMessage> {
  return invoke<MailMessage>("mail_message", { folder, uid, markSeen });
}

export function mailSetFlag(
  folder: number,
  uids: number[],
  flag: MailFlagName,
  on: boolean,
): Promise<void> {
  return invoke<void>("mail_set_flag", { folder, uids, flag, on });
}

export function mailMove(folder: number, uids: number[], target: number): Promise<void> {
  return invoke<void>("mail_move", { folder, uids, target });
}

/** Moves mails into the trash of their account ("mailNoTrash" if it has none). */
export function mailDelete(folder: number, uids: number[]): Promise<void> {
  return invoke<void>("mail_delete", { folder, uids });
}

/** Deletes mails in the trash for good. Ask before. */
export function mailDeleteForever(folder: number, uids: number[]): Promise<void> {
  return invoke<void>("mail_delete_forever", { folder, uids });
}

/** Keeps 500 more mails of the folder; returns the folders of its account. */
export function mailLoadOlder(folder: number): Promise<MailFolder[]> {
  return invoke<MailFolder[]>("mail_load_older", { folder });
}

/** Saves an attachment where the user picks; null if cancelled. */
export function mailSaveAttachment(
  folder: number,
  uid: number,
  index: number,
): Promise<string | null> {
  return invoke<string | null>("mail_save_attachment", { folder, uid, index });
}

/** Opens an attachment with the system's app; fails with "unsafeType" for programs. */
export function mailOpenAttachment(folder: number, uid: number, index: number): Promise<void> {
  return invoke<void>("mail_open_attachment", { folder, uid, index });
}

export function mailPickFiles(): Promise<MailPickedFile[]> {
  return invoke<MailPickedFile[]>("mail_pick_files");
}

/** Sends a mail; afterwards the draft `draftId` is removed. */
export async function mailSend(
  account: string,
  draft: MailDraft,
  files: string[],
  draftId: string | null,
): Promise<{ savedCopy: boolean }> {
  return invoke<{ savedCopy: boolean }>("mail_send", { account, draft, files, draftId });
}

/** Saves a draft (a new one with `id` null); returns its id. */
export function mailSaveDraft(
  id: string | null,
  account: string,
  draft: MailDraft,
): Promise<string> {
  return invoke<string>("mail_save_draft", { id, account, draft });
}

export function mailDrafts(account: string): Promise<MailDraftItem[]> {
  return invoke<MailDraftItem[]>("mail_drafts", { account });
}

/** Removes a draft. Ask before. */
export function mailDeleteDraft(id: string): Promise<void> {
  return invoke<void>("mail_delete_draft", { id });
}
